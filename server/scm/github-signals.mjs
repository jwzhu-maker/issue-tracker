import {checkStates,checks,collect,incomplete,reviews,sameHead,timestamp} from './signal-summary.mjs';
import {sourceHash} from './signal-policy.mjs';

export async function githubReviews(read,external,source,url){
  const rows=await collect(async page=>({items:await read(`/pulls/${external}/reviews?per_page=100&page=${page}`)}));
  const latest=new Map();
  let updated=0;
  // GitHub lists reviews in chronological order. A later comment is not a
  // vote. A dismissal does supersede the reviewer's previous decision.
  for(const row of rows){
    if(['COMMENTED','PENDING'].includes(row.state))continue;
    if(!['APPROVED','CHANGES_REQUESTED','DISMISSED'].includes(row.state))incomplete();
    if(!row.user?.id)continue;
    latest.set(row.user.id,row);
    updated=Math.max(updated,timestamp(row.submitted_at));
  }
  let approvals=0,changes=0,previous=0;
  for(const row of latest.values()){
    if(row.state==='DISMISSED')continue;
    if(sourceHash(row.commit_id)!==source){previous++;continue;}
    if(row.state==='APPROVED')approvals++;
    else changes++;
  }
  return reviews({approvals,changes,previous,updated},url);
}

function runState(row){
  if(row.status!=='completed')return ['queued','in_progress','requested','waiting','pending'].includes(row.status)?'pending':'unknown';
  switch(row.conclusion){
    case 'success':return 'passed';
    case 'action_required':case 'failure':case 'timed_out':case 'startup_failure':return 'failed';
    case 'cancelled':return 'cancelled';
    case 'neutral':case 'skipped':return 'skipped';
    default:return 'unknown';
  }
}

export async function githubChecks(read,source,url){
  const overall=new Set();
  const states=new Map([['error','failed'],['failure','failed'],['pending','pending'],['success','passed']]);
  const list=(path,field)=>collect(async page=>{
    const response=await read(`/commits/${source}/${path}${path.includes('?')?'&':'?'}per_page=100&page=${page}`);
    const items=response[field],total=response.total_count;
    if(!Array.isArray(items)||!Number.isSafeInteger(total)||total<0||
      items.length!==Math.min(100,total-(page-1)*100))incomplete();
    if(field==='statuses'){
      sameHead(response.sha,source);
      // GitHub returns "pending" for a commit without any status contexts.
      if(total&&response.state)overall.add(states.get(response.state)||'unknown');
    }
    return {items,more:total>page*100};
  });
  const runs=await list('check-runs?filter=latest','check_runs');
  const suites=await list('check-suites','check_suites');
  const statuses=await list('status','statuses');
  const items=[],covered=new Set();
  for(const run of runs){
    sameHead(run.head_sha,source);
    if(run.check_suite?.id)covered.add(run.check_suite.id);
    items.push({state:runState(run),updated:timestamp(run.completed_at||run.started_at)});
  }
  // A suite can be queued for a rerun while the API still lists the previous
  // completed runs. Its new state matters, but it isn't another check.
  let updated=0;
  for(const suite of suites){
    sameHead(suite.head_sha,source);
    // GitHub opens a suite for every installed app that can write checks. An app
    // that reports nothing leaves it queued without runs for good. GitHub Actions
    // opens one only when a workflow is about to start.
    if(suite.status==='queued'&&suite.latest_check_runs_count===0&&suite.app?.slug!=='github-actions')continue;
    const state=runState(suite);
    updated=Math.max(updated,timestamp(suite.updated_at));
    if(state==='passed'||state==='skipped')continue;
    if(covered.has(suite.id))overall.add(state);
    else items.push({state,updated:timestamp(suite.updated_at)});
  }
  // The combined status endpoint already keeps the latest state per context.
  const contexts=new Set();
  for(const status of statuses){
    if(!status.context||contexts.has(status.context))incomplete();
    contexts.add(status.context);
    items.push({state:states.get(status.state),updated:timestamp(status.updated_at)});
  }
  const result=checks(items,url+'/checks',checkStates.find(state=>overall.has(state)));
  result.updated=Math.max(result.updated,updated);
  return result;
}
