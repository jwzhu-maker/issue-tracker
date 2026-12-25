import {accessToken,page,pageSize,positive,request} from './http.mjs';
import {authentic,callbackOrigin,randomSecret} from './security.mjs';

const uuid=/^\{[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}$/i;
const validPath=path=>typeof path==='string'&&path.length<=255&&
  /^[\w.-]+\/[\w.-]+$/.test(path)&&path.split('/').every(v=>v!=='.'&&v!=='..');
const states=new Map([['OPEN','Open'],['MERGED','Merged'],['DECLINED','Closed'],['SUPERSEDED','Closed']]);
const api=(path,token)=>request('bitbucket','/repositories/'+path,{Authorization:'Bearer '+token});
function normalize(pr,repo,external){
  const state=states.get(pr.state);
  // A path can be reused after a rename or transfer. Never accept data from
  // the replacement repository under the previous owner's sharing policy.
  if(pr.destination?.repository?.uuid&&pr.destination.repository.uuid!==repo.repository)
    throw Object.assign(Error('Bitbucket repository changed'),{status:403});
  if(!state||!positive(pr.id)||String(pr.id)!==external||pr.destination?.repository?.uuid!==repo.repository)
    throw Error('Unexpected Bitbucket pull request');
  return {provider:'Bitbucket',repository:repo.path,number:external,title:pr.title,branch:pr.source?.branch?.name,
    author:pr.author?.display_name||pr.author?.nickname||'Deleted user',updated:Date.parse(pr.updated_on)||0,
    state:state==='Open'&&pr.draft?'Draft':state,
    url:`https://bitbucket.org/${repo.path}/pull-requests/${external}`};
}

export const bitbucket={
  configured:env=>Boolean(callbackOrigin(env)),
  async begin(env,input,fail){
    if(!validPath(input.path))fail(400,'Enter the Bitbucket workspace and repository slug.');
    const token=accessToken(input.token,fail);
    const repo=await api(input.path,token);
    if(!uuid.test(repo.uuid)||!validPath(repo.full_name)||repo.full_name.toLowerCase()!==input.path.toLowerCase())
      fail(400,'Check the Bitbucket repository path.');
    const test=await api(repo.full_name+'/pullrequests?pagelen=1',token);
    if(!Array.isArray(test.values))throw Error('Cannot read pull requests');
    const secret=randomSecret();
    return {path:repo.full_name,repository:repo.uuid,credentials:{token,secret},setup:{secret}};
  },
  async receive(req,bytes,env,[repo]){
    if(!await authentic(bytes,req.headers.get('x-hub-signature'),repo.secret))return null;
    const type=req.headers.get('x-event-key');
    if(type&&!['pullrequest:created','pullrequest:updated','pullrequest:fulfilled','pullrequest:rejected'].includes(type))return [];
    const body=JSON.parse(new TextDecoder().decode(bytes));
    const pr=body?.pullrequest;
    if(!positive(pr?.id)||body.repository?.uuid!==repo.repository||
      pr.destination?.repository?.uuid!==repo.repository)return [];
    return [{repo,external:String(pr.id)}];
  },
  async load(env,repo,external){
    return normalize(await api(repo.path+'/pullrequests/'+external,repo.token),repo,external);
  },
  async list(env,repo,{mode,number}){
    const selected=mode==='open'?'state=OPEN':'state=OPEN&state=MERGED&state=DECLINED&state=SUPERSEDED';
    const result=await api(`${repo.path}/pullrequests?${selected}&sort=-updated_on&pagelen=${pageSize}&page=${number}`,repo.token);
    // Only use the presence of "next". Never send credentials to a supplied URL.
    return page(result.values,pr=>normalize(pr,repo,String(pr.id)),Boolean(result.next));
  },
};
