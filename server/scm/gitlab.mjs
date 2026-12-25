import {accessToken,page,pageSize,positive,request} from './http.mjs';
import {callbackOrigin,randomSecret,tokenMatches} from './security.mjs';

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
    author:mr.author?.username||'Deleted user',updated:Date.parse(mr.updated_at)||0,
    state:state==='Open'&&(mr.draft||mr.work_in_progress)?'Draft':state,
    url:`https://gitlab.com/${repo.path}/-/merge_requests/${external}`};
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
    if(type&&type!=='Merge Request Hook')return [];
    const body=JSON.parse(new TextDecoder().decode(bytes));
    const mr=body?.object_attributes;
    if(body?.object_kind!=='merge_request'||!positive(mr?.iid)||
      String(mr.target_project_id)!==repo.repository||String(body.project?.id)!==repo.repository)return [];
    return [{repo,external:String(mr.iid)}];
  },
  async load(env,repo,external){
    return normalize(await api(repo.repository+'/merge_requests/'+external,repo.token),repo,external);
  },
  async list(env,repo,{mode,number}){
    const endpoint=`${repo.repository}/merge_requests?scope=all&state=${mode==='open'?'opened':'all'}&order_by=updated_at&sort=desc&per_page=${pageSize}&page=${number}`;
    return page(await api(endpoint,repo.token),mr=>normalize(mr,repo,String(mr.iid)));
  },
};
