import {checks,collect,incomplete,reviews,sameHead,timestamp} from './signal-summary.mjs';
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
  const list=(path,field)=>collect(async page=>{
    const response=await read(`/commits/${source}/${path}${path.includes('?')?'&':'?'}per_page=100&page=${page}`);
    if(field==='statuses')sameHead(response.sha,source);
    const items=response[field],total=response.total_count;
    if(!Array.isArray(items)||!Number.isSafeInteger(total)||total<0||
      items.length!==Math.min(100,total-(page-1)*100))incomplete();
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
  // A suite may already be queued before its first check run exists. Do not
  // double count covered suites or infer success from a suite with no runs.
  for(const suite of suites){
    sameHead(suite.head_sha,source);
    const state=runState(suite);
    if(covered.has(suite.id)||state==='passed'||state==='skipped')continue;
    items.push({state,updated:timestamp(suite.updated_at)});
  }
  // The combined status endpoint already keeps the latest state per context.
  const contexts=new Set();
  const states=new Map([['error','failed'],['failure','failed'],['pending','pending'],['success','passed']]);
  for(const status of statuses){
    if(!status.context||contexts.has(status.context))incomplete();
    contexts.add(status.context);
    items.push({state:states.get(status.state),updated:timestamp(status.updated_at)});
  }
  return checks(items,url+'/checks');
}
