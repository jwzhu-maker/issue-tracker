import {handoffRefusal} from '../../public/issue-workflow.js';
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
function proof(ctx,ids,number){
  const grants=canRead(ctx,ids);
  const signal=alias=>`json_object('source',${alias}.source,'verified',${alias}.verified,'error',${alias}.error,
    'due',${alias}.due,'state',json_extract(${alias}.summary,'$.state'),
    'approvals',json_extract(${alias}.summary,'$.approvals'),'passed',json_extract(${alias}.summary,'$.passed'),
    'required',json_extract(${alias}.summary,'$.required'),'total',json_extract(${alias}.summary,'$.total'))`;
  const query=`SELECT json_object('id',i.id,'number',${publicNumber},'version',i.version,'status',${issueStatus},
    'updated',i.updated,'reporter_id',i.reporter_id,'assignee_id',i.assignee_id,'area',i.area,
    'build',i.fixed_in_build_version,'handoff',w.handoff_rule,'statuses',json(w.statuses),
    'settings',w.revision,'writes',s.writes,'projectRevision',s.revision,'enabledAt',s.changed,
    'changes',json((SELECT json_group_array(json(change)) FROM (
      SELECT json_object('repository',c.id,'provider',c.provider,'epoch',c.epoch,'revision',c.revision,
        'verified',c.verified,'error',c.error,'syncing',c.lease IS NOT NULL,'consent',b.consent,
        'owner',${activeAdmin('b.actor')},'disclose',b.disclose,'reviews',c.reviews,'checks',c.checks,
        'pull',p.id,'external',p.external,'head',p.head,'destination',p.destination,'merged',p.merged_commit,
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
      LEFT JOIN scm_signals t ON t.pull=p.id AND t.kind='checks'
      ORDER BY c.id,p.id LIMIT ${maxChanges+1}
    )))) AS proof FROM issues i JOIN users reporter ON ${reporterMatch('reporter')}
    LEFT JOIN workspace_work_areas w ON w.workspace=i.workspace LEFT JOIN scm_projects s ON s.workspace=i.workspace
    WHERE i.workspace=? AND i.id=(${issueTarget('?','?')}) AND ${ctx.access} AND ${grants.sql}`;
  return {query,args:[JSON.stringify(ids),ctx.workspace,ctx.workspace,number,ctx.workspace,number,...ctx.args,...grants.args]};
}

export function moveAllowed(issue,target,user,undo=false){
  const choices=issue.statuses||statuses;
  const before=choices.indexOf(issue.status),after=choices.indexOf(target);
  if(before<0||after<0||target==='Closed'||issue.status==='Closed'||target===issue.status)return false;
  if(!undo&&(target==='Open'||issue.status==='Fixed'||after<=before||
    (choices.includes('Fixed')&&after>choices.indexOf('Fixed'))))return false;
  return !issue.handoff||!handoffRefusal(issue,target,{id:user.id,admin:isWorkspaceAdmin(user)});
}

function judge(ctx,rule,issue,now){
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
  let triggered=0;
  for(const row of rows){
    const current=slot=>slot.source===row.head&&slot.verified&&!slot.error&&slot.due===null&&now-slot.verified<=24*hour;
    if(config.approvals){
      if(!row.reviews||!ctx.signals.includes('reviews'))return block('permissions');
      if(!current(row.votes))return block('refresh','stale');
      if(row.votes.state!=='approved'||row.votes.approvals<config.approvals)return block('votes');
    }
    if(config.checks){
      if(!row.checks||!ctx.signals.includes('checks'))return block('permissions');
      if(!current(row.ci))return block('refresh','stale');
      if(row.ci.state!=='passed'||!row.ci.passed||row.ci.passed<(row.ci.required||1))return block('checks');
    }
    if(config.trigger!=='merged'){
      const release=row.releases[config.trigger];
      if(!release||release.outcome!=='deployed')return block(release?.outcome==='rolled_back'?'rollback':'release');
      triggered=Math.max(triggered,release.occurred);
    }else triggered=Math.max(triggered,row.mergedAt||0);
  }
  if(config.from.length&&!config.from.includes(issue.status))return block('from');
  if(!moveAllowed({...issue,handoff:0},config.target,ctx.user))return block('order');
  let reason='ready';
  if(!rows.every(r=>r.disclose))reason='disclosure';
  else if(!issue.writes||!ctx.writesAllowed)reason='writeStop';
  else if(!moveAllowed(issue,config.target,ctx.user))reason='handoff';
  if(ctx.scheduled){
    if(!ctx.pilot||rule.mode!=='automatic'||!config.checks)return block('writeStop');
    if(reason!=='ready')return block(reason);
    if(!triggered||triggered>now||triggered<=Math.max(issue.updated,issue.enabledAt,rule.changed))return block('superseded');
    // Automatic changes require recently verified inputs even for closed PRs.
    if(rows.some(r=>now-r.confirmed>hour||now-r.ci.verified>hour||
      (config.approvals&&now-r.votes.verified>hour)))return block('refresh','stale');
  }
  return {state:'eligible',reason};
}

export async function evaluate(ctx,rule,number,preview=false){
  const {repositories,trigger,target}=rule.config;
  const guard=proof(ctx,repositories,number);
  const raw=await ctx.sql(guard.query,...guard.args).first();
  if(!raw)return null;
  const encoded=raw.proof,issue=JSON.parse(encoded);
  if(!issue.changes.some(r=>r.pull))return null;
  const now=Date.now();
  const verdict=judge(ctx,rule,issue,now);
  const identity=issue.changes.map(r=>[r.repository,r.external,r.head,r.merged,r.destination]);
  const evidence=await fingerprint(identity);
  const token=await fingerprint([rule.id,rule.revision,issue.version,issue.projectRevision,issue.settings,evidence,
    issue.changes.map(r=>[r.state,r.consent,r.revision,r.ci.state,r.votes.state,r.votes.approvals,r.releases])]);
  const result={rule:rule.id,revision:rule.revision,name:rule.config.name,number:issue.number,version:issue.version,
    from:issue.status,target,trigger,count:issue.changes.filter(r=>r.pull).length,...verdict};
  if(preview)return result;
  const decision=await ctx.sql(`SELECT id,revision,action,evidence,version,previous,build,target,scope,actor FROM scm_actions
    WHERE issue=? AND rule=? AND action IN ('apply','automatic','dismiss','undo')
    ORDER BY id DESC LIMIT 1`,issue.id,rule.id).first();
  const applied=decision&&['automatic','apply'].includes(decision.action);
  if(applied){
    // Even if a rule was edited since application, never reveal an old
    // decision to a reader of only the new repositories.
    const prior=JSON.parse(decision.scope);
    if(prior.some(id=>!repositories.includes(id)))return null;
    const unchanged=decision.version===issue.version&&issue.status===decision.target;
    const recheck=judge({...ctx,scheduled:false},rule,{...issue,status:decision.previous},now);
    const sameRule=decision.revision===rule.revision||(rule.mode==='paused'&&decision.revision+1===rule.revision);
    const changed=decision.evidence!==evidence||!sameRule||
      recheck.state!=='eligible'||!unchanged;
    result.state=changed?'review':'applied';
    result.reason=changed?'changed':'applied';
    result.target=decision.target;
    result.canUndo=unchanged&&!!issue.writes&&ctx.writesAllowed&&sameRule&&
      (decision.actor===ctx.user.id||isWorkspaceAdmin(ctx.user))&&
      issue.changes.every(r=>r.disclose&&r.owner&&r.consent===rule.config.consents[r.repository])&&
      moveAllowed(issue,decision.previous,ctx.user,true);
    if(result.canUndo)result.undoTarget=decision.previous;
  }else if(decision?.evidence===evidence){
    result.state=decision.action==='undo'?'undone':'dismissed';
    result.reason=result.state;
  }
  result.token=token;
  result.canApply=result.state==='eligible'&&result.reason==='ready'&&rule.mode!=='paused';
  result.canDismiss=result.state==='eligible'&&rule.mode!=='paused'&&moveAllowed(issue,target,ctx.user);
  return {result,issue,guard,encoded,evidence,decision};
}
