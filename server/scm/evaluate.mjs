import {handoffRefusal,handoffSubject} from '../../public/issue-workflow.js';
import {isWorkspaceAdmin} from '../../public/project-admins.js';
import {issueTarget,issueStatus,publicNumber,reporterMatch,statuses} from '../issue-reads.mjs';
import {digest} from './security.mjs';
import {activeAdmin,canRead} from './workflow-access.mjs';

export const fingerprint=value=>digest(new TextEncoder().encode(JSON.stringify(value)));
const hour=3600000;
const maxChanges=64;

// Reuse this ordered projection in the write predicate. It covers the entire
// linked set, not just the changes on the current page of the issue panel.
// A new link, new lease, changed permission or newer verdict fences the write.
function proof(ctx,rule,number){
  const ids=rule.config.repositories;
  const grants=canRead(ctx,ids);
  const signal=alias=>`json_object('source',${alias}.source,'verified',${alias}.verified,'error',${alias}.error,
    'due',${alias}.due,'state',json_extract(${alias}.summary,'$.state'),
    'approvals',json_extract(${alias}.summary,'$.approvals'),'passed',json_extract(${alias}.summary,'$.passed'),
    'required',json_extract(${alias}.summary,'$.required'),'total',json_extract(${alias}.summary,'$.total'),
    'satisfied',json_extract(${alias}.summary,'$.satisfied'))`;
  const author=rule.config.targetAssignee==='author';
  const members=author?rule.config.authors.map(m=>m.member):[];
  // Restrict the proof to active members selected by this rule. Re-read the
  // same set at commit so deactivation cannot race the assignment.
  const candidates=author||rule.config.targetAssignee==='reporter'?`json((SELECT json_group_array(json(member)) FROM (
    SELECT json_object('id',u.id,'name',u.name) AS member FROM users u
    WHERE u.workspace=i.workspace AND u.blocked=0 AND u.pending=0
      AND u.id ${author?'IN (SELECT value FROM json_each(?))':'=i.reporter_id'} ORDER BY u.id)))`:'NULL';
  const query=`SELECT json_object('id',i.id,'ref',i.ref,'number',${publicNumber},'version',i.version,'status',${issueStatus},
    'updated',i.updated,'reporter_id',i.reporter_id,'assignee_id',i.assignee_id,'area',i.area,
    'assignee',(SELECT name FROM users WHERE id=i.assignee_id AND workspace=i.workspace),
    'candidates',${candidates},
    'build',i.fixed_in_build_version,'handoff',w.handoff_rule,'statuses',json(w.statuses),
    'settings',w.revision,'writes',s.writes,'projectRevision',s.revision,'enabledAt',s.changed,
    'decision',json((SELECT json_object('id',a.id,'revision',a.revision,'action',a.action,'evidence',a.evidence,
      'version',a.version,'previous',a.previous,'build',a.build,'target',a.target,'scope',a.scope,'actor',a.actor,
      'targetAssignee',a.target_assignee,'previousAssignee',a.previous_assignee,
      'previousName',(SELECT name FROM users WHERE id=a.previous_assignee AND workspace=i.workspace AND blocked=0 AND pending=0))
      FROM scm_actions a WHERE a.issue=i.id AND a.rule=? AND a.action IN ('apply','automatic','dismiss','undo')
      ORDER BY a.id DESC LIMIT 1)),
    'changes',json((SELECT json_group_array(json(change)) FROM (
      SELECT json_object('repository',c.id,'path',c.path,'provider',c.provider,'epoch',c.epoch,'revision',c.revision,
        'verified',c.verified,'error',c.error,'syncing',c.lease IS NOT NULL,'consent',b.consent,
        'incomplete',c.synced IS NULL OR c.cursor IS NOT NULL OR EXISTS (
          SELECT 1 FROM scm_pulls pending WHERE pending.lifecycle=c.lifecycle AND pending.binding=c.id
          AND pending.snapshot IS NULL),
        'owner',${activeAdmin('b.actor')},'disclose',b.disclose,'reviews',c.reviews,'checks',c.checks,
        'pull',p.id,'external',p.external,'head',p.head,'destination',p.destination,'merged',p.merged_commit,
        'author',${author?"json_extract(p.snapshot,'$.author')":"NULL"},
        'mergedAt',p.merged_at,'state',json_extract(p.snapshot,'$.state'),'confirmed',p.verified,
        'busy',p.lease IS NOT NULL OR p.attempts>0,'due',p.due,
        'votes',${signal('v')},'ci',${signal('t')},
        'releases',json((SELECT json_group_object(stage,json_object('source',source,'outcome',outcome,'occurred',occurred))
          FROM scm_releases WHERE pull=p.id AND (source=p.head OR source=p.merged_commit)))) AS change
      FROM json_each(?) selected JOIN scm_connections c ON c.id=selected.value
      LEFT JOIN scm_policies b ON b.connection=c.id
      LEFT JOIN scm_pulls p ON p.binding=c.id AND p.lifecycle=c.lifecycle AND p.workspace=c.workspace
        AND p.id IN (SELECT x.pull FROM scm_links x JOIN workspace_codes a ON a.code=x.code AND a.workspace=i.workspace WHERE x.issue=i.id)
      LEFT JOIN scm_signals v ON v.pull=p.id AND v.kind='reviews'
      LEFT JOIN scm_signals t ON t.pull=p.id AND t.kind='checks' AND ${rule.config.checks?1:0}
      ORDER BY c.id,p.id LIMIT ${maxChanges+1}
    )))) AS proof FROM issues i JOIN users reporter ON ${reporterMatch('reporter')}
    LEFT JOIN workspace_work_areas w ON w.workspace=i.workspace LEFT JOIN scm_projects s ON s.workspace=i.workspace
    WHERE i.workspace=? AND i.id=(${issueTarget('?','?')}) AND ${ctx.access} AND ${grants.sql}`;
  return {query,args:[...(author?[JSON.stringify(members)]:[]),rule.id,JSON.stringify(ids),
    ctx.workspace,ctx.workspace,number,ctx.workspace,number,...ctx.args,...grants.args]};
}

export function moveAllowed(issue,target,user,undo=false){
  const choices=issue.statuses||statuses;
  const before=choices.indexOf(issue.status),after=choices.indexOf(target);
  if(before<0||after<0||target==='Closed'||issue.status==='Closed'||target===issue.status)return false;
  if(!undo&&(target==='Open'||issue.status==='Fixed'||after<=before||
    (choices.includes('Fixed')&&after>choices.indexOf('Fixed'))))return false;
  return !issue.handoff||!handoffRefusal(issue,target,{id:user.id,admin:isWorkspaceAdmin(user)});
}

function resolveAssignee(config,issue){
  if(!config.targetAssignee||config.targetAssignee==='keep')return null;
  let id=issue.reporter_id;
  if(config.targetAssignee==='author'){
    const ids=new Set(issue.changes.map(row=>config.authors.find(m=>
      m.provider===row.provider&&m.login===row.author?.toLowerCase())?.member));
    if(ids.size!==1)return null;
    [id]=ids;
  }
  return issue.candidates.find(member=>member.id===id)??null;
}

function judge(ctx,rule,issue,now,preview=false){
  const config=rule.config,rows=issue.changes;
  const block=(reason,state='blocked')=>({state,reason});
  if(rows.length>maxChanges)return block('tooMany');
  if(config.exclude.includes(issue.number)||config.areas.includes(issue.area))return block('excluded');
  if(rows.some(r=>!r.consent||r.consent!==config.consents[r.repository]||!r.owner))return block('policy');
  if(rows.some(r=>!r.pull))return block('missing');
  if(rows.some(r=>r.state!=='Merged'))return block('unmerged');
  if(rows.some(r=>!r.head||!r.destination||r.busy||r.error||r.syncing||!r.confirmed||
    r.due<=now||now-r.verified>hour||now-r.confirmed>24*hour))return block('refresh','stale');
  if(rows.some(r=>!config.branches.includes(r.destination)))return block('branch');
  if(rows.some(r=>Object.values(r.releases).some(d=>d.outcome==='rolled_back')))return block('rollback');
  const automatic=rule.mode==='automatic';
  let triggered=0;
  for(const row of rows){
    const current=slot=>slot.source===row.head&&slot.verified&&!slot.error&&slot.due===null&&now-slot.verified<=24*hour;
    if(config.approvals||(automatic&&row.reviews)){
      if(!row.reviews||!ctx.signals.includes('reviews'))return block('permissions');
      if(!current(row.votes))return block('refresh','stale');
      if(row.votes.state==='changes_requested'||row.votes.satisfied===0||
        (row.votes.required>0&&row.votes.approvals<row.votes.required)||
        (config.approvals&&(row.votes.state!=='approved'||!row.votes.approvals||row.votes.approvals<config.approvals)))
        return block('votes');
    }
    if(config.checks){
      if(!row.checks||!ctx.signals.includes('checks'))return block('permissions');
      if(!current(row.ci))return block('refresh','stale');
      if(row.ci.state!=='passed'||!row.ci.passed||row.ci.passed<(row.ci.required||1)||
        (automatic&&row.ci.passed!==row.ci.total))return block('checks');
    }
    if(config.trigger!=='merged'){
      const release=row.releases[config.trigger];
      if(!release||release.outcome!=='deployed')return block('release');
      triggered=Math.max(triggered,release.occurred);
    }else triggered=Math.max(triggered,row.mergedAt||0);
  }
  if(config.from.length&&!config.from.includes(issue.status))return block('from');
  if(!moveAllowed({...issue,handoff:0},config.target,ctx.user))return block('order');
  if(config.targetAssignee&&config.targetAssignee!=='keep'&&!issue.recipient)
    return block(config.targetAssignee==='author'?'author':'reporter');
  const subject=issue.recipient?handoffSubject(issue,issue.recipient.id,ctx.user.id):issue;
  let reason='ready';
  if(!rows.every(r=>r.disclose))reason='disclosure';
  else if(!issue.writes||!ctx.writesAllowed)reason='writeStop';
  else if(!moveAllowed(subject,config.target,ctx.user)){
    // The exception belongs to a scheduled owner-approved merge only.
    // Manual apply and undo still enforce the normal handoff.
    const allowed=(ctx.scheduled||preview)&&automatic&&config.anyAssignee===true&&ctx.user.role==='admin'&&
      ctx.workspace==='issue-tracker'&&config.trigger==='merged'&&config.target==='Fixed';
    if(!allowed)reason='handoff';
  }
  if(automatic){
    // A recently received PR with no snapshot has not been matched to
    // issues yet. Do not act until classification and discovery finish.
    if(rows.some(r=>r.incomplete||now-r.confirmed>hour||(config.checks&&now-r.ci.verified>hour)||
      (r.reviews&&now-r.votes.verified>hour)))return block('refresh','stale');
  }
  if(ctx.scheduled){
    if(!ctx.pilot||rule.mode!=='automatic')return block('writeStop');
    if(reason!=='ready')return block(reason);
    if(!triggered||triggered>now||triggered<=Math.max(issue.updated,issue.enabledAt,rule.changed))return block('superseded');
  }
  return {state:'eligible',reason};
}

// One D1 round trip for all rules on an issue (or all issues in a preview).
// Use the same transaction snapshot for competing rules and their decisions.
export async function evaluateAll(inputs,preview=false){
  if(!inputs.length)return [];
  const guards=inputs.map(({ctx,rule,number})=>proof(ctx,rule,number));
  const {db,sql}=inputs[0].ctx;
  const rows=await db.batch(guards.map(g=>sql(g.query,...g.args)));
  return Promise.all(inputs.map(({ctx,rule},i)=>evaluateRow(ctx,rule,guards[i],rows[i].results[0],preview)));
}

export async function evaluate(ctx,rule,number){
  const guard=proof(ctx,rule,number);
  return evaluateRow(ctx,rule,guard,await ctx.sql(guard.query,...guard.args).first(),false);
}

async function evaluateRow(ctx,rule,guard,raw,preview){
  if(!raw)return null;
  const {repositories,trigger,target}=rule.config;
  const encoded=raw.proof,issue=JSON.parse(encoded);
  if(!issue.changes.some(r=>r.pull))return null;
  const now=Date.now();
  issue.recipient=resolveAssignee(rule.config,issue);
  const verdict=judge(ctx,rule,issue,now,preview);
  const identity=issue.changes.map(r=>[r.repository,r.external,r.head,r.merged,r.destination]);
  const evidence=await fingerprint(identity);
  const token=await fingerprint([rule.id,rule.revision,issue.id,issue.version,issue.projectRevision,issue.settings,evidence,
    issue.recipient,issue.decision?.previousName,
    issue.changes.map(r=>[r.state,r.consent,r.revision,r.ci.state,r.votes.state,r.votes.approvals,r.releases])]);
  const result={rule:rule.id,revision:rule.revision,name:rule.config.name,number:issue.number,version:issue.version,
    from:issue.status,target,trigger,count:issue.changes.filter(r=>r.pull).length,...verdict};
  if(verdict.state==='eligible'&&issue.recipient)result.targetAssignee=issue.recipient.name;
  if(preview)return result;
  const {decision}=issue;
  const applied=decision&&['automatic','apply'].includes(decision.action);
  if(applied){
    // Even if a rule was edited since application, never reveal an old
    // decision to a reader of only the new repositories.
    const prior=JSON.parse(decision.scope);
    if(prior.some(id=>!repositories.includes(id)))return null;
    const reassigned=decision.targetAssignee!==null;
    const unchanged=decision.version===issue.version&&issue.status===decision.target&&
      (!reassigned||issue.assignee_id===decision.targetAssignee);
    const recheck=judge({...ctx,scheduled:false},rule,{...issue,status:decision.previous},now);
    const sameRule=decision.revision===rule.revision||(rule.mode==='paused'&&decision.revision+1===rule.revision);
    const changed=decision.evidence!==evidence||!sameRule||
      recheck.state!=='eligible'||!unchanged||
      (issue.recipient&&issue.recipient.id!==issue.assignee_id);
    result.state=changed?'review':'applied';
    result.reason=changed?'changed':'applied';
    result.target=decision.target;
    const restored=reassigned?handoffSubject(issue,decision.previousAssignee,ctx.user.id):issue;
    result.canUndo=unchanged&&!!issue.writes&&ctx.writesAllowed&&sameRule&&issue.changes.length<=maxChanges&&
      (decision.actor===ctx.user.id||isWorkspaceAdmin(ctx.user))&&
      issue.changes.every(r=>r.disclose&&r.owner&&!r.error&&now-r.verified<=hour&&r.consent===rule.config.consents[r.repository])&&
      (!reassigned||decision.previousAssignee===null||!!decision.previousName)&&
      moveAllowed(restored,decision.previous,ctx.user,true);
    if(result.canUndo&&reassigned)result.undoAssignee=decision.previousName;
    if(result.canUndo)result.undoTarget=decision.previous;
  }else if(decision?.evidence===evidence){
    result.state=decision.action==='undo'?'undone':'dismissed';
    result.reason=result.state;
  }
  // Only the reader-authorized issue view gets merge details, never previews,
  // audit records or public issue activity. Respect Development's 24-hour cutoff.
  if(!ctx.scheduled&&result.reason==='unmerged'){
    const pending=issue.changes.filter(r=>r.state!=='Merged');
    if(pending.every(r=>r.state&&r.confirmed>now-24*hour)){
      const {branches}=rule.config;
      result.pendingMerges=pending.map(r=>({
        provider:r.provider,number:r.external,state:r.state,
        ...(repositories.length>1?{repository:r.path}:{}),
        destination:branches.includes(r.destination)?r.destination:null,
      }));
      if(result.pendingMerges.some(r=>!r.destination))result.allowedBranches=branches;
      result.automatic=rule.mode==='automatic';
    }
  }
  if(result.state!=='eligible')delete result.targetAssignee;
  result.token=token;
  result.canApply=result.state==='eligible'&&result.reason==='ready'&&rule.mode!=='paused';
  result.canDismiss=result.state==='eligible'&&rule.mode!=='paused'&&moveAllowed(issue,target,ctx.user);
  return {result,issue,guard,encoded,evidence,decision};
}
