import {accessToken,measured,page,pageSize,positive,request} from './http.mjs';
import {callbackOrigin,randomSecret,tokenMatches} from './security.mjs';
import {sourceHash} from './signal-policy.mjs';
import {checks,collect,count,incomplete,reviews,sameHead,timestamp} from './signal-summary.mjs';

const api=(path,token)=>request('gitlab','/projects/'+path,{'PRIVATE-TOKEN':token});
const states=new Map([['opened','Open'],['merged','Merged'],['closed','Closed']]);
function validPath(path){
  if(typeof path!=='string'||path.length>255||!path.includes('/'))return false;
  return path.split('/').every(part=>/^[\w.-]+$/.test(part)&&part!=='.'&&part!=='..');
}

// A GitLab MR has a global id and a project-local iid. URLs and API lookups
// must use the iid in the destination project, even for requests from forks.
function normalize(mr,repo,external){
  const state=states.get(mr.state);
  if(!state||!positive(mr.iid)||String(mr.iid)!==external||
    String(mr.target_project_id??mr.project_id)!==repo.repository||
    (mr.project_id!=null&&String(mr.project_id)!==repo.repository))throw Error('Unexpected merge request');
  return {provider:'GitLab',repository:repo.path,number:external,title:mr.title,branch:mr.source_branch,
    workflow:{destination:mr.target_branch,mergedCommit:mr.merge_commit_sha||mr.squash_commit_sha,
      mergedAt:Date.parse(mr.merged_at),requested:!!mr.reviewers?.length},
    author:mr.author?.username||'Deleted user',updated:Date.parse(mr.updated_at)||0,source:sourceHash(mr.sha??mr.diff_refs?.head_sha),
    state:state==='Open'&&(mr.draft||mr.work_in_progress)?'Draft':state,
    url:`https://gitlab.com/${repo.path}/-/merge_requests/${external}`};
}

async function approvals(repo,external,source,read){
  const path=repo.repository+'/merge_requests/'+external;
  const votes=await read(path+'/approvals',repo.token);
  if(String(votes.iid)!==external||String(votes.project_id)!==repo.repository||!Array.isArray(votes.approved_by))incomplete();
  if(votes.sha)sameHead(votes.sha,source);
  let required=count(votes.approvals_required)?votes.approvals_required:undefined;
  let satisfied=typeof votes.approved==='boolean'?votes.approved:undefined;
  try{
    const policy=await read(path+'/approval_state',repo.token);
    if(!Array.isArray(policy.rules))incomplete();
    const rules=policy.rules.filter(rule=>rule.approvals_required>0);
    if(rules.length){
      // A single vote can satisfy several rules. Adding their thresholds
      // would invent a minimum number of distinct people.
      required=rules.length===1?rules[0].approvals_required:undefined;
      satisfied=rules.every(rule=>rule.approved===true);
    }
  }catch(error){
    // The detailed rules endpoint depends on the project plan. The simpler
    // approvals response is still usable when that endpoint is unavailable.
    if(![403,404].includes(error.status))throw error;
  }
  // Approvals are scoped to an MR, not a SHA. Verify its head after both reads.
  const current=normalize(await read(path,repo.token),repo,external);
  sameHead(current.source,source);
  const people=new Set(votes.approved_by.map(v=>v.user?.id).filter(positive));
  return reviews({approvals:people.size,required,satisfied,updated:timestamp(votes.updated_at)},current.url);
}

const pipelineState=state=>{
  switch(state){
    case 'success':return 'passed';
    case 'failed':return 'failed';
    case 'canceled':case 'canceling':return 'cancelled';
    case 'skipped':return 'skipped';
    case 'running':case 'pending':case 'manual':case 'created':case 'waiting_for_resource':
    case 'preparing':case 'scheduled':return 'pending';
    default:return 'unknown';
  }
};
async function pipeline(repo,external,source,get){
  const read=path=>collect(async n=>({items:await get(repo.repository+path+'?per_page=100&page='+n,repo.token)}));
  const runs=await read('/merge_requests/'+external+'/pipelines');
  const latest=runs.filter(p=>positive(p.id)&&sourceHash(p.sha)===source&&
    (p.project_id==null||String(p.project_id)===repo.repository)).sort((a,b)=>b.id-a.id)[0];
  const root='https://gitlab.com/'+repo.path+'/-/';
  if(!latest)return checks([],root+'merge_requests/'+external+'/pipelines');
  const jobs=await read('/pipelines/'+latest.id+'/jobs');
  const items=jobs.map(job=>{
    if(job.pipeline?.id!=null&&job.pipeline.id!==latest.id)incomplete();
    if(job.commit?.id)sameHead(job.commit.id,source);
    if(job.pipeline?.sha)sameHead(job.pipeline.sha,source);
    const state=pipelineState(job.status);
    return {state:job.allow_failure&&['failed','pending'].includes(state)?'skipped':state,
      updated:timestamp(job.finished_at||job.started_at||job.created_at)};
  });
  const required=jobs.every(j=>typeof j.allow_failure==='boolean')?jobs.filter(j=>!j.allow_failure).length:undefined;
  const result=checks(items,root+'pipelines/'+latest.id,pipelineState(latest.status),required);
  result.updated=Math.max(result.updated,timestamp(latest.updated_at));
  return result;
}

export const gitlab={
  configured:env=>Boolean(callbackOrigin(env)),
  async begin(env,input,fail){
    if(!validPath(input.path))fail(400,'Enter a GitLab project path including its group.');
    const token=accessToken(input.token,fail);
    const project=await api(encodeURIComponent(input.path),token);
    if(!positive(project.id)||!validPath(project.path_with_namespace)||
      project.path_with_namespace.toLowerCase()!==input.path.toLowerCase())
      fail(400,'Check the GitLab project path.');
    const test=await api(project.id+'/merge_requests?scope=all&state=opened&per_page=1',token);
    if(!Array.isArray(test))throw Error('Cannot read merge requests');
    const secret=randomSecret();
    return {path:project.path_with_namespace,repository:String(project.id),credentials:{token,secret},setup:{secret}};
  },
  async receive(req,bytes,env,[repo]){
    if(!await tokenMatches(req.headers.get('x-gitlab-token'),repo.secret))return null;
    const type=req.headers.get('x-gitlab-event');
    if(type&&!['Merge Request Hook','Pipeline Hook','Job Hook','Deployment Hook'].includes(type))return [];
    const body=JSON.parse(new TextDecoder().decode(bytes));
    const mr=body?.object_attributes;
    if(body?.object_kind==='deployment'){
      if(String(body.project?.id)!==repo.repository||!positive(body.deployment_id))return [];
      return [{repo,release:async()=>{
        const deployment=await api(repo.repository+'/deployments/'+body.deployment_id,repo.token);
        if(deployment.id!==body.deployment_id||deployment.status!==body.status)return null;
        const results=new Map([['success','deployed'],['failed','failed'],['canceled','inactive'],
          ['running','pending'],['created','pending'],['blocked','pending']]);
        return {source:deployment.sha,environment:deployment.environment?.name,outcome:results.get(deployment.status),
          occurred:Date.parse(deployment.updated_at||deployment.finished_at||body.status_changed_at)};
      }}];
    }
    if(body?.object_kind==='pipeline'||body?.object_kind==='build'){
      const source=sourceHash(body.object_kind==='pipeline'?mr?.sha:body.sha);
      if(!source||String(body.project?.id??body.project_id)!==repo.repository)return [];
      return [{repo,kind:'checks',source}];
    }
    if(body?.object_kind!=='merge_request'||!positive(mr?.iid)||
      String(mr.target_project_id)!==repo.repository||String(body.project?.id)!==repo.repository)return [];
    return [{repo,external:String(mr.iid)}];
  },
  async signal(env,repo,kind,external,source,metrics){
    return (kind==='reviews'?approvals:pipeline)(repo,external,source,measured(api,metrics));
  },
  async load(env,repo,external){
    return normalize(await api(repo.repository+'/merge_requests/'+external,repo.token),repo,external);
  },
  async list(env,repo,{mode,number}){
    const endpoint=`${repo.repository}/merge_requests?scope=all&state=${mode==='open'?'opened':'all'}&order_by=updated_at&sort=desc&per_page=${pageSize}&page=${number}`;
    return page(await api(endpoint,repo.token),mr=>normalize(mr,repo,String(mr.iid)));
  },
};
