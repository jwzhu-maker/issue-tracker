import {accessToken,measured,page,pageSize,positive,request} from './http.mjs';
import {authentic,callbackOrigin,randomSecret} from './security.mjs';
import {sourceHash} from './signal-policy.mjs';
import {checks,collect,incomplete,reviews,sameHead,timestamp} from './signal-summary.mjs';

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
    workflow:{destination:pr.destination.branch?.name,mergedCommit:pr.merge_commit?.hash,
      requested:pr.participants?.some(p=>p.role==='REVIEWER'&&!p.approved&&!p.state)},
    author:pr.author?.display_name||pr.author?.nickname||'Deleted user',updated:Date.parse(pr.updated_on)||0,
    source:pr.source?.commit?.hash,
    state:state==='Open'&&pr.draft?'Draft':state,
    url:`https://bitbucket.org/${repo.path}/pull-requests/${external}`};
}

// A pull request names its commits by their first 12 characters. Commit
// statuses, pipelines and deployments need the full hash, so ask for it.
const shortHash=value=>typeof value==='string'&&/^[0-9a-f]{12,63}$/i.test(value)?value.toLowerCase():null;
async function fullHash(repo,value){
  const known=sourceHash(value), short=shortHash(value);
  if(known||!short)return known;
  try{
    const commit=await api(repo.path+'/commit/'+short+'?fields=hash',repo.token);
    const full=sourceHash(commit.hash);
    return full?.startsWith(short)?full:null;
  }catch(error){
    // The commit can be gone, for example with a deleted fork. That must not
    // suspend the connection, because the pull request itself was readable.
    if([403,404,410].includes(error.status))return null;
    throw error;
  }
}

async function participants(repo,external,source,read){
  const pr=await read(repo.path+'/pullrequests/'+external,repo.token);
  const current=normalize(pr,repo,external), short=shortHash(current.source);
  sameHead(short&&source.startsWith(short)?source:current.source,source);
  if(!Array.isArray(pr.participants))incomplete();
  const people=new Map();
  let updated=0;
  for(const entry of pr.participants){
    const user=entry.user?.uuid||entry.user?.account_id;
    if(!user||entry.role==='AUTHOR'||user===pr.author?.uuid)continue;
    const time=timestamp(entry.participated_on);
    if(!people.has(user)||people.get(user).time<=time)
      people.set(user,{time,changes:entry.state==='changes_requested',approved:entry.state==='approved'||entry.approved===true});
    updated=Math.max(updated,time);
  }
  const votes=[...people.values()];
  return reviews({approvals:votes.filter(v=>v.approved&&!v.changes).length,
    changes:votes.filter(v=>v.changes).length,updated},current.url);
}

function buildState(state){
  switch(state){
    case 'SUCCESSFUL':return 'passed';
    case 'FAILED':case 'ERROR':return 'failed';
    case 'INPROGRESS':case 'IN_PROGRESS':case 'PENDING':case 'PAUSED':return 'pending';
    case 'STOPPED':return 'cancelled';
    default:return 'unknown';
  }
}
async function builds(env,repo,source,read){
  const list=path=>collect(async n=>{
    const data=await read(repo.path+path+'pagelen=100&page='+n,repo.token);
    return {items:data.values,more:Boolean(data.next)};
  });
  const statuses=await list('/commit/'+source+'/statuses?');
  const latest=new Map();
  for(const status of statuses){
    if(status.commit?.hash)sameHead(status.commit.hash,source);
    if(typeof status.key!=='string'||!status.key)incomplete();
    const updated=timestamp(status.updated_on||status.created_on);
    if(!latest.has(status.key)||latest.get(status.key).updated<updated)
      latest.set(status.key,{state:buildState(status.state),updated});
  }
  const items=[...latest.values()];
  // Pipelines requires an extra read scope. Never infer that a pipeline
  // belongs to this PR from the branch name, a build URL or the query filter.
  if(env.SCM_BITBUCKET_PIPELINES==='true'){
    const pipelines=await list('/pipelines/?target.commit.hash='+source+'&sort=-created_on&');
    const current=pipelines.filter(p=>sourceHash(p.target?.commit?.hash)===source&&
      (!p.repository?.uuid||p.repository.uuid===repo.repository)).sort((a,b)=>b.build_number-a.build_number)[0];
    if(current)items.push({state:buildState(current.state?.result?.name||current.state?.name),
      updated:timestamp(current.completed_on||current.created_on)});
  }
  return checks(items,`https://bitbucket.org/${repo.path}/commits/${source}`);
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
    const votes=['pullrequest:approved','pullrequest:unapproved','pullrequest:changes_request_created','pullrequest:changes_request_removed'];
    const statusEvents=['repo:commit_status_created','repo:commit_status_updated'];
    if(type&&!['pullrequest:created','pullrequest:updated','pullrequest:fulfilled','pullrequest:rejected',...votes,...statusEvents].includes(type))return [];
    const body=JSON.parse(new TextDecoder().decode(bytes));
    if(body?.repository?.uuid!==repo.repository)return [];
    if(statusEvents.includes(type)){
      const status=body.commit_status;
      // Some events give only a commit link. Extract the hash and discard
      // the entire URL. The authenticated REST origin is fixed by the adapter.
      const source=sourceHash(status?.commit?.hash??status?.links?.commit?.href?.match?.(/\/commit\/([a-f0-9]+)\/?$/i)?.[1]);
      return source?[{repo,kind:'checks',source}]:[];
    }
    const pr=body?.pullrequest;
    if(!positive(pr?.id)||pr.destination?.repository?.uuid!==repo.repository)return [];
    if(votes.includes(type))return [{repo,kind:'reviews',external:String(pr.id)}];
    return [{repo,external:String(pr.id)}];
  },
  async signal(env,repo,kind,external,source,metrics){
    const read=measured(api,metrics);
    return kind==='reviews'?participants(repo,external,source,read):builds(env,repo,source,read);
  },
  async load(env,repo,external){
    const pr=normalize(await api(repo.path+'/pullrequests/'+external,repo.token),repo,external);
    pr.source=await fullHash(repo,pr.source);
    pr.workflow.mergedCommit=pr.state==='Merged'?await fullHash(repo,pr.workflow.mergedCommit):null;
    return pr;
  },
  async list(env,repo,{mode,number}){
    const selected=mode==='open'?'state=OPEN':'state=OPEN&state=MERGED&state=DECLINED&state=SUPERSEDED';
    const result=await api(`${repo.path}/pullrequests?${selected}&sort=-updated_on&pagelen=${pageSize}&page=${number}`,repo.token);
    // Only use the presence of "next". Never send credentials to a supplied URL.
    return page(result.values,pr=>normalize(pr,repo,String(pr.id)),Boolean(result.next));
  },
};
