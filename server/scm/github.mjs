import {authentic} from './security.mjs';
import {measured,page,pageSize,positive,request} from './http.mjs';
import {githubChecks,githubReviews} from './github-signals.mjs';
import {sourceHash} from './signal-policy.mjs';

export {authentic};
const encoder=new TextEncoder();
const base64url=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const encode=value=>base64url(encoder.encode(JSON.stringify(value)));
const pathOK=path=>typeof path==='string'&&path.length<=150&&
  /^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(path)&&!['.','..'].includes(path.split('/')[1]);
const api=(path,token,body)=>request('github',path,{Authorization:'Bearer '+token},body);
const canReadPulls=permissions=>['read','write'].includes(permissions?.pull_requests);
const selectRepo='Check the repository path and select this repository in the GitHub App installation. Then choose Restart authorization.';
const approveAccess='In GitHub, approve the updated Pull requests permission for this installation. Then choose Restart authorization.';

// Keep provider responses private and let the shared handler deal with outages and rate limits.
async function checkAccess(read,fail,message){
  try{return await read();}
  catch(error){
    if([403,404,422].includes(error.status))fail(422,message);
    throw error;
  }
}

async function appToken(env){
  const now=Math.floor(Date.now()/1000);
  const input=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iat:now-60,exp:now+540,iss:env.GITHUB_APP_ID});
  const pem=env.GITHUB_APP_PRIVATE_KEY.replace(/-----[\w ]+-----|\s/g,'');
  const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(pem),c=>c.charCodeAt(0)),
    {name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
  return input+'.'+base64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,encoder.encode(input)));
}

async function installationToken(env,repo,permissions={pull_requests:'read'},send=api){
  const {token}=await send('/app/installations/'+repo.installation+'/access_tokens',await appToken(env),
    {repository_ids:[repo.repository],permissions});
  if(!token)throw Error('Missing installation token');
  return token;
}

export function normalize(pr,repo,external){
  const base=pr.base?.repo;
  if(base?.id!==repo.repository||!positive(pr.number)||String(pr.number)!==external||
    base.full_name?.toLowerCase()!==repo.path.toLowerCase()||
    !['open','closed'].includes(pr.state)||typeof pr.title!=='string'||typeof pr.head?.ref!=='string')
    throw Error('Unexpected pull request');
  const state=pr.merged_at?'Merged':pr.state==='closed'?'Closed':pr.draft?'Draft':'Open';
  return {provider:'GitHub',repository:base.full_name,number:external,title:pr.title,
    workflow:{destination:pr.base.ref,mergedCommit:pr.merge_commit_sha,mergedAt:Date.parse(pr.merged_at),
      requested:!!(pr.requested_reviewers?.length||pr.requested_teams?.length)},
    author:pr.user?.login||'Deleted user',branch:pr.head.ref,source:sourceHash(pr.head.sha),state,updated:Date.parse(pr.updated_at)||0,
    url:'https://github.com/'+repo.path+'/pull/'+external};
}

export const github={
  configured:env=>Boolean(env.GITHUB_APP_CLIENT_ID&&env.GITHUB_APP_ID&&env.GITHUB_APP_PRIVATE_KEY&&env.GITHUB_WEBHOOK_SECRET),
  valid:r=>positive(r.installation)&&positive(r.repository)&&pathOK(r.path),
  identity:r=>['github',r.installation,r.repository,r.path.toLowerCase()].join(':'),
  async begin(env,input,fail){
    if(!pathOK(input.path))fail(400,'Enter a GitHub repository as owner/repository.');
    // The app registration can be installed with no repository permissions. Check
    // the app itself here, and defer all repository lookups until user authorization.
    const app=await api('/app',await appToken(env));
    if(app.client_id&&app.client_id!==env.GITHUB_APP_CLIENT_ID)
      fail(422,'Ask the site owner to check the GitHub App ID and client ID.');
    if(!canReadPulls(app.permissions))
      fail(422,'In the GitHub App’s Permissions & events, set Pull requests to Read-only. Then approve the update and select the repository.');
    const code=await request('githubLogin','/login/device/code',{}, {client_id:env.GITHUB_APP_CLIENT_ID});
    if(!code.device_code||!code.user_code||!positive(code.expires_in))throw Error('Device flow unavailable');
    return {path:input.path,credentials:{device:code.device_code},expires:Date.now()+Math.min(code.expires_in,900)*1000,
      setup:{userCode:code.user_code}};
  },
  // Only a GitHub administrator of this exact repository can claim it. Installation
  // IDs are public. They are neither an authorization credential nor a user input.
  async verify(env,repo,fail){
    const grant=await request('githubLogin','/login/oauth/access_token',{},{
      client_id:env.GITHUB_APP_CLIENT_ID,device_code:repo.device,grant_type:'urn:ietf:params:oauth:grant-type:device_code',
    });
    if(['authorization_pending','slow_down'].includes(grant.error))
      fail(409,'Finish authorization on GitHub, then wait a few seconds and check again.');
    if(!grant.access_token)fail(400,'GitHub authorization expired or was declined. Restart setup.');
    const target='/repos/'+repo.path;
    const info=await checkAccess(()=>api(target,grant.access_token),fail,selectRepo);
    if(!positive(info.id)||info.full_name?.toLowerCase()!==repo.path.toLowerCase()||info.permissions?.admin!==true)
      fail(403,'Authorize with a GitHub repository administrator account.');
    const installation=await checkAccess(async()=>api(target+'/installation',await appToken(env)),fail,selectRepo);
    if(!positive(installation.id)||installation.suspended_at)fail(409,selectRepo);
    if(installation.permissions&&!canReadPulls(installation.permissions))fail(422,approveAccess);
    const selected={repository:info.id,installation:installation.id,path:info.full_name};
    await checkAccess(async()=>api(target+'/pulls?per_page=1',await installationToken(env,selected)),fail,approveAccess);
    return selected;
  },
  async receive(req,bytes,env,repos){
    if(!await authentic(bytes,req.headers.get('x-hub-signature-256'),env.GITHUB_WEBHOOK_SECRET))return null;
    const type=req.headers.get('x-github-event');
    if(type&&!['pull_request','pull_request_review','check_run','check_suite','status','deployment_status','installation','installation_repositories'].includes(type))return [];
    const body=JSON.parse(new TextDecoder().decode(bytes));
    const id=body?.installation?.id;
    if(!positive(id))return [];
    // The Worker's GitHub App has a single hook for all selected repositories.
    if(env.SCM_CONNECTION_KEY){
      const {results}=await env.DB.prepare(`SELECT * FROM scm_connections WHERE provider='github'
        AND installation=? AND state='active'`).bind(id).all();
      for(const row of results)repos.push({...row,repository:Number(row.repository),binding:row.id,adapter:github});
    }
    const installation=repos.filter(r=>r.installation===id);
    // Event headers are unsigned. Validate the signed body before routing any action.
    if(['deleted','suspend'].includes(body.action)&&!body.repository)
      return installation.map(repo=>({repo,revoke:true}));
    if(body.action==='removed'&&Array.isArray(body.repositories_removed))
      return installation.filter(r=>body.repositories_removed.some(x=>x.id===r.repository)).map(repo=>({repo,revoke:true}));
    const destinations=installation.filter(r=>r.repository===body.repository?.id);
    if(type==='deployment_status'){
      const status=body.deployment_status,job=body.deployment;
      if(!positive(job?.id)||!positive(status?.id)||body.action!=='created'||
        (status.environment&&status.environment!==job.environment))return [];
      const results=new Map([['success','deployed'],['failure','failed'],['error','failed'],['inactive','inactive'],
        ['pending','pending'],['queued','pending'],['in_progress','pending']]);
      return destinations.map(repo=>({repo,release:{environment:job.environment,source:job.sha,
        outcome:results.get(status.state),occurred:Date.parse(status.updated_at||status.created_at)}}));
    }
    if(['check_run','check_suite','status'].includes(type)){
      const source=sourceHash(type==='status'?body.sha:body[type]?.head_sha);
      return source?destinations.map(repo=>({repo,kind:'checks',source})):[];
    }
    const pr=body.pull_request;
    if(!positive(pr?.number)||!positive(body.repository?.id)||pr.base?.repo?.id!==body.repository.id)return [];
    if(type==='pull_request_review')
      return destinations.map(repo=>({repo,kind:'reviews',external:String(pr.number)}));
    return destinations.map(repo=>({repo,external:String(pr.number)}));
  },
  async signal(env,repo,kind,external,source,metrics){
    const send=measured(api,metrics);
    const token=await installationToken(env,repo,kind==='checks'?{checks:'read',statuses:'read'}:undefined,send);
    const read=suffix=>send('/repos/'+repo.path+suffix,token);
    const url=`https://github.com/${repo.path}/pull/${external}`;
    return kind==='reviews'?githubReviews(read,external,source,url):githubChecks(read,source,url);
  },
  async load(env,repo,external){
    const pr=await api('/repos/'+repo.path+'/pulls/'+external,await installationToken(env,repo));
    return normalize(pr,repo,external);
  },
  async list(env,repo,{mode,number}){
    const path=`/repos/${repo.path}/pulls?state=${mode==='open'?'open':'all'}&sort=updated&direction=desc&per_page=${pageSize}&page=${number}`;
    return page(await api(path,await installationToken(env,repo)),pr=>normalize(pr,repo,String(pr.number)));
  },
};
