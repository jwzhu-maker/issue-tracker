import {assignmentEvent} from '../../public/issue-workflow.js';
import {alertAssignee} from '../issue-mail.mjs';
import {evaluate,evaluateAll} from './evaluate.mjs';
import {workflowContext,databaseTime,workflowRoles} from './workflow-access.mjs';
import {configuredWorkspace,unseal} from './security.mjs';
import {publicNumber} from '../issue-reads.mjs';

const outdated='The issue, rule or repository evidence changed. Refresh and try again.';
const parse=row=>({...row,config:JSON.parse(row.config)});
const decisions="action IN ('apply','automatic','dismiss','undo')";
const hour=3600000;

export async function suggestions(ctx,number){
  if(!ctx.active)return [];
  const {results}=await ctx.sql(`SELECT * FROM scm_rules WHERE workspace=? AND ${ctx.access} ORDER BY id`,
    ctx.workspace,...ctx.args).all();
  const evaluations=await evaluateAll(results.map(row=>({ctx,rule:parse(row),number})));
  return evaluations.flatMap((evaluation,i)=>evaluation&&(results[i].mode!=='paused'||evaluation.result.canUndo)?
    [evaluation.result]:[]);
}

// Stop writes when the Worker can no longer open the repository credential.
// Provider denials, rotation and pausing also change the SQL proof below.
async function credentialsAvailable(ctx,ids){
  const {results}=await ctx.sql(`SELECT id,lifecycle,workspace,provider,credentials FROM scm_connections
    WHERE workspace=? AND state='active' AND id IN (SELECT value FROM json_each(?))`,
    ctx.workspace,JSON.stringify(ids)).all();
  if(results.length!==ids.length)return false;
  try{
    for(const row of results){
      if(row.provider==='github')continue;
      const {value}=await unseal(ctx.env,row);
      if(!(row.provider==='codecommit'?value.secret:value.token))return false;
    }
    return true;
  }catch{return false;}
}

function deadline(ctx,rule,issue){
  const deadlines=[];
  for(const r of issue.changes){
    const age=ctx.scheduled?hour:24*hour;
    deadlines.push(r.verified+hour,r.confirmed+age,r.due);
    if(rule.config.checks)deadlines.push(r.ci.verified+age);
    if(rule.config.approvals||(rule.mode==='automatic'&&r.reviews))deadlines.push(r.votes.verified+age);
  }
  return Math.min(...deadlines);
}

const automaticSet=`SELECT group_concat(item,',') FROM (SELECT id||'.'||revision AS item
  FROM scm_rules WHERE workspace=? AND mode='automatic' ORDER BY id)`;

// Only this function changes issues. The update, ordinary history entries and
// restricted audit entry must all succeed or all roll back in the D1 batch.
async function commit(ctx,rule,evaluation,action,note,job){
  const {issue,guard,encoded,evidence,decision}=evaluation;
  const {sql,user,workspace,db}=ctx;
  const undo=action==='undo',dismiss=action==='dismiss';
  const target=undo?decision.previous:rule.config.target;
  const restore=undo&&decision.targetAssignee!==null;
  const recipient=undo?(restore?{id:decision.previousAssignee,name:decision.previousName}:null):issue.recipient;
  const handoff=!dismiss&&recipient&&recipient.id!==issue.assignee_id
    ?assignmentEvent(issue,user.id,recipient.name,target):null;
  const assignee=handoff?recipient.id:issue.assignee_id;
  const version=issue.version+(dismiss?0:handoff?2:1),now=Date.now();
  const scope=JSON.stringify(rule.config.repositories);
  if(!dismiss&&!await credentialsAvailable(ctx,rule.config.repositories))return false;
  const condition=`EXISTS (SELECT 1 FROM scm_rules r
    WHERE r.workspace=? AND r.id=? AND r.revision=? AND r.mode=?)
    AND coalesce((SELECT max(id) FROM scm_actions WHERE issue=? AND rule=? AND ${decisions}),0)=?
    AND (${guard.query})=?
    ${!undo?`AND NOT EXISTS (SELECT 1 FROM scm_actions WHERE issue=? AND rule=? AND evidence=? AND ${decisions})`:''}
    ${!undo&&!dismiss?`AND ${databaseTime}<?`:''}
    ${job?`AND EXISTS (SELECT 1 FROM scm_queue WHERE issue=? AND stamp=? AND version=?)
      AND (${automaticSet})=?`:''}`;
  const args=[workspace,rule.id,rule.revision,rule.mode,issue.id,rule.id,decision?.id||0,...guard.args,encoded,
    ...(!undo?[issue.id,rule.id,evidence]:[]),...(!undo&&!dismiss?[deadline(ctx,rule,issue)]:[]),
    ...(job?[issue.id,job.stamp,issue.version,workspace,job.rules]:[])];
  const steps=[];
  if(!dismiss){
    const build=undo?decision.build:target==='Fixed'?null:issue.build;
    const annotation=`Project workflow #${rule.id} v${rule.revision} · ${undo?'Manual undo':job?'Automatic':'Member applied'}`;
    const comment=note?note+'\n\n'+annotation:annotation;
    steps.push(sql(`UPDATE issues SET status=?,fixed_in_build_version=?,updated=?,version=?
      ${handoff?',assignee_id=?,assigned_at=?':''}
      WHERE id=? AND version=? AND workspace=? AND ${condition}`,
      target,build,now,version,...(handoff?[assignee,assignee?now:null]:[]),issue.id,issue.version,workspace,...args));
    const entries=[{kind:'status',status:target,comment,version:handoff?.version===version?version-1:version}];
    if(handoff)entries.push(handoff);
    for(const entry of entries.sort((a,b)=>a.version-b.version)){
      steps.push(sql(`INSERT INTO events(issue_id,actor_id,status,created,version,comment,kind,fixed_in_build_version)
        SELECT ?,?,?,?,?,?,?,? WHERE changes()=1`,issue.id,user.id,entry.status,now,entry.version,entry.comment,
        entry.kind,entry.kind==='status'&&target==='Fixed'?build:null));
    }
  }
  steps.push(sql(`INSERT INTO scm_actions(workspace,rule,revision,actor,scope,issue,evidence,action,created,
    version,previous,target,build,previous_assignee,target_assignee) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE
    ${dismiss?condition:'changes()=1'}`,
    workspace,rule.id,rule.revision,user.id,scope,issue.id,evidence,action,now,version,issue.status,target,issue.build,
    handoff?issue.assignee_id:null,handoff?assignee:null,
    ...(dismiss?args:[])));
  const saved=await db.batch(steps);
  if(saved.at(-1).meta.changes!==1)return false;
  const reopened=undo&&issue.status==='Fixed';
  return {version,notify:handoff||reopened?assignee:null,reopened};
}

export async function decide(ctx,number,body,notifyAssignment){
  const {fail,sql,workspace}=ctx;
  const {operation,rule:id,revision,token,version}=body;
  if(!ctx.active||!Number.isSafeInteger(number)||number<1||!Number.isSafeInteger(id)||
    !Number.isSafeInteger(revision)||!Number.isSafeInteger(version)||!['apply','dismiss','undo'].includes(operation))
    fail(400,'Invalid workflow action.');
  const found=await sql('SELECT * FROM scm_rules WHERE id=? AND workspace=? AND revision=?',id,workspace,revision).first();
  if(!found)fail(409,outdated);
  const rule=parse(found);
  const evaluation=await evaluate(ctx,rule,number);
  if(!evaluation)fail(403,'Repository reader access required.');
  const {result}=evaluation;
  if(result.token!==token||result.version!==version)fail(409,outdated);
  if(!(operation==='apply'?result.canApply:operation==='undo'?result.canUndo:result.canDismiss))fail(409,outdated);
  const note=operation==='apply'&&typeof body.comment==='string'?body.comment.trim():'';
  if(note.length>3800||(operation==='apply'&&rule.config.target==='Fixed'&&!note))
    fail(400,'Explain the resolution in up to 3,800 characters.');
  const saved=await commit(ctx,rule,evaluation,operation,note);
  if(!saved)fail(409,outdated);
  if(saved.notify)await notifyAssignment(evaluation.issue.ref,saved.version,saved.notify,saved.reopened);
  return {ok:true,version:saved.version};
}

function skipped(ctx,job,rule,reason,evidence){
  // Keep one explanation per run of identical decisions. Reconciliation
  // timestamps alone must not generate an unbounded audit history.
  return ctx.sql(`INSERT INTO scm_actions(workspace,rule,revision,actor,scope,issue,evidence,action,reason,created,version)
    SELECT ?,?,?,?,?,?,?,'skip',?,${databaseTime},?
    WHERE EXISTS (SELECT 1 FROM scm_queue WHERE issue=? AND stamp=?)
    AND EXISTS (SELECT 1 FROM scm_rules WHERE id=? AND revision=? AND mode='automatic')
    AND EXISTS (SELECT 1 FROM scm_links x JOIN scm_pulls p ON x.pull=p.id
      WHERE x.issue=? AND p.binding IN (SELECT value FROM json_each(?)))
    AND NOT EXISTS (SELECT 1 FROM scm_actions WHERE id=(SELECT max(id) FROM scm_actions WHERE issue=? AND rule=?)
      AND action='skip' AND reason=? AND revision=? AND evidence IS ? AND version=?)`,
    ctx.workspace,rule.id,rule.revision,rule.actor,JSON.stringify(rule.config.repositories),job.issue,evidence,reason,job.version,
    job.issue,job.stamp,rule.id,rule.revision,job.issue,JSON.stringify(rule.config.repositories),
    job.issue,rule.id,reason,rule.revision,evidence,job.version);
}

export async function runWorkflows(env){
  const workspace=configuredWorkspace(env.SCM_AUTOMATION_WORKSPACE);
  if(!workspace||env.SCM_WORKFLOWS==='false'||env.SCM_WORKFLOW_WRITES==='false')return;
  const db=env.DB;
  // Bound work in the five-minute SCM slot. Batch all rule snapshots per
  // issue, then all skipped decisions together with the queue acknowledgement.
  const [queue,rules]=await db.batch([
    db.prepare(`SELECT q.*,${publicNumber} AS number,i.version AS currentVersion,
    w.id AS lifecycleId FROM scm_queue q JOIN issues i ON i.id=q.issue AND i.workspace=q.workspace
    JOIN scm_projects s ON s.workspace=q.workspace AND s.writes=1
    LEFT JOIN workspace_lifecycle w ON w.workspace=q.workspace
    WHERE q.workspace=? AND (w.id IS NOT NULL OR q.workspace='issue-tracker') AND w.delete_at IS NULL AND q.due<=?
    ORDER BY q.due,q.issue LIMIT 3`).bind(workspace,Date.now()),
    db.prepare(`SELECT r.*,u.role FROM scm_rules r LEFT JOIN users u ON r.actor=u.id
    AND u.workspace=r.workspace AND u.blocked=0 AND u.pending=0 AND u.role IN ${workflowRoles}
    WHERE r.workspace=? AND r.mode='automatic' ORDER BY r.id`).bind(workspace),
  ]);
  for(const job of queue.results)await processJob(env,job,rules.results.map(parse));
}

// Merged PRs normally wait twelve hours between reads. A fresh trigger
// needs the older changes in the same rule rechecked within the hour.
// A normal PR read also queues its enabled signals (or the relay supplies
// them together). Leave provider calls to the bounded scheduler.
function requestRefresh(db,job,ids,now){
  return db.prepare(`UPDATE scm_pulls SET due=? WHERE workspace=? AND lease IS NULL AND attempts=0 AND due>?
    AND id IN (SELECT value FROM json_each(?))
    AND NOT EXISTS (SELECT 1 FROM scm_signals s WHERE s.pull=scm_pulls.id AND s.lease IS NOT NULL)
    AND EXISTS (SELECT 1 FROM scm_queue q JOIN issues i ON i.id=q.issue AND i.version=q.version
      WHERE q.issue=? AND q.stamp=?)
    AND (${automaticSet})=?`)
    .bind(now,job.workspace,now,JSON.stringify([...ids]),job.issue,job.stamp,job.workspace,job.rules);
}

function needsRefresh(rule,{issue,result},now){
  // Classification or a scan can finish without another event for this
  // issue. Only retry while a recent trigger is newer than the latest edit.
  const cutoff=Math.max(now-hour,rule.changed,issue.updated,issue.enabledAt);
  return result.reason==='refresh'&&issue.changes.some(r=>{
    const at=rule.config.trigger==='merged'?r.mergedAt:r.releases[rule.config.trigger]?.occurred;
    return at>cutoff&&at<=now;
  });
}

async function processJob(env,job,rules){
  const {workspace}=job,db=env.DB;
  job.rules=rules.map(r=>r.id+'.'+r.revision).join(',');
  const ready=[],statements=[];
  const inputs=rules.map(rule=>({rule,number:job.number,
    ctx:workflowContext(env,{id:rule.actor,role:rule.role,workspace,lifecycleId:job.lifecycleId},null)}));
  if(inputs.some(({ctx})=>!ctx.pilot))return;
  const evaluations=await evaluateAll(inputs);
  const now=Date.now(),refresh=new Set();
  // Queue updates keep the first issue version, even when a later merge
  // arrives after an edit. Only advance that version for a newer merge in
  // scope. A fresh stamp prevents an older worker from consuming the retry.
  if(job.version!==job.currentVersion&&evaluations.some((evaluation,index)=>
    evaluation&&rules[index].config.trigger==='merged'&&evaluation.issue.version===job.currentVersion&&
    (evaluation.result.canApply||needsRefresh(rules[index],evaluation,now)))){
    const updated=await db.prepare(`UPDATE scm_queue SET version=?,stamp=hex(randomblob(12))
      WHERE issue=? AND workspace=? AND stamp=? AND version=?
      AND EXISTS (SELECT 1 FROM issues WHERE id=scm_queue.issue AND version=?)
      AND (${automaticSet})=? RETURNING version,stamp`)
      .bind(job.currentVersion,job.issue,workspace,job.stamp,job.version,job.currentVersion,workspace,job.rules).first();
    if(!updated)return;
    Object.assign(job,updated);
  }
  const stale=slot=>slot.due===null&&!slot.error&&now-slot.verified>hour;
  let retry=false;
  for(const [index,{ctx,rule}] of inputs.entries()){
    const evaluation=evaluations[index];
    if(!evaluation){
      statements.push(skipped(ctx,job,rule,rule.role?'permissions':'authority',null));
      continue;
    }
    const {result,evidence}=evaluation;
    if(['applied','dismissed','undone'].includes(result.state))continue;
    if(job.currentVersion!==job.version||!result.canApply){
      const reason=job.currentVersion!==job.version?'superseded':result.reason;
      statements.push(skipped(ctx,job,rule,reason,evidence));
      if(reason==='refresh'&&needsRefresh(rule,evaluation,now)){
        retry=true;
        for(const r of evaluation.issue.changes){
          if(now-r.confirmed>hour||(rule.config.checks&&stale(r.ci))||(r.reviews&&stale(r.votes)))refresh.add(r.pull);
        }
      }
      continue;
    }
    ready.push({ctx,rule,evaluation});
  }
  for(const {ctx,rule,evaluation} of ready){
    if(ready.length>1)statements.push(skipped(ctx,job,rule,'conflict',evaluation.evidence));
    else{
      const saved=await commit(ctx,rule,evaluation,'automatic',rule.config.note,job);
      if(!saved)statements.push(skipped(ctx,job,rule,'changed',evaluation.evidence));
      else if(saved.notify&&saved.notify!==rule.actor&&env.TRUSTED_FRONTEND_ORIGIN)
        await alertAssignee(env,evaluation.issue.ref,saved.version,saved.notify,false,env.TRUSTED_FRONTEND_ORIGIN)
          .catch(()=>console.error('Issue notification failed',evaluation.issue.ref,saved.version));
    }
  }
  if(refresh.size&&!ready.length)statements.push(requestRefresh(db,job,refresh,now));
  statements.push(retry&&!ready.length?
    db.prepare('UPDATE scm_queue SET due=? WHERE issue=? AND stamp=?').bind(now+240000,job.issue,job.stamp):
    db.prepare('DELETE FROM scm_queue WHERE issue=? AND stamp=?').bind(job.issue,job.stamp));
  await db.batch(statements);
}
