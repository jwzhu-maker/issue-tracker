const encoder=new TextEncoder();
const base64url=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const encode=value=>base64url(encoder.encode(JSON.stringify(value)));
const positive=n=>Number.isSafeInteger(n)&&n>0;

export async function authentic(bytes,signature,secret){
  if(!secret || !/^sha256=[a-f0-9]{64}$/.test(signature))return false;
  const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  const mac=Uint8Array.from(signature.slice(7).match(/../g),v=>parseInt(v,16));
  return crypto.subtle.verify('HMAC',key,mac,bytes);
}

async function appToken(env){
  const now=Math.floor(Date.now()/1000);
  const input=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iat:now-60,exp:now+540,iss:env.GITHUB_APP_ID});
  const pem=env.GITHUB_APP_PRIVATE_KEY.replace(/-----[\w ]+-----|\s/g,'');
  const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(pem),c=>c.charCodeAt(0)),
    {name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
  return input+'.'+base64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,encoder.encode(input)));
}

async function request(path,token,body){
  const response=await fetch('https://api.github.com'+path,{
    method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{Authorization:'Bearer '+token,'User-Agent':'issue-tracker-scm',
      Accept:'application/vnd.github+json','Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined,
  });
  if(!response.ok)throw Object.assign(new Error('GitHub refresh failed'),{status:response.status});
  return response.json();
}

export function normalize(pr,repo,external){
  const base=pr.base?.repo;
  if(base?.id!==repo.repository || String(pr.number)!==external ||
    base.full_name?.toLowerCase()!==repo.path.toLowerCase() ||
    !['open','closed'].includes(pr.state) || typeof pr.title!=='string' || typeof pr.head?.ref!=='string')
    throw new Error('Unexpected pull request');
  const state=pr.merged_at?'Merged':pr.state==='closed'?'Closed':pr.draft?'Draft':'Open';
  return {provider:'GitHub',repository:base.full_name,number:external,title:pr.title,
    author:pr.user?.login||'Deleted user',branch:pr.head.ref,state,
    url:'https://github.com/'+repo.path+'/pull/'+external};
}

export const github={
  valid:r=>positive(r.installation)&&positive(r.repository)&&typeof r.path==='string'&&
    /^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(r.path)&&!['.','..'].includes(r.path.split('/')[1]),
  identity:r=>['github',r.installation,r.repository,r.path.toLowerCase()].join(':'),
  async receive(req,bytes,env,repos){
    if(!await authentic(bytes,req.headers.get('x-hub-signature-256'),env.GITHUB_WEBHOOK_SECRET))return null;
    const body=JSON.parse(new TextDecoder().decode(bytes));
    const installation=repos.filter(r=>r.installation===body?.installation?.id);
    // Event headers are unsigned. Validate the signed body before routing any action.
    if(['deleted','suspend'].includes(body?.action)&&body.installation&&!body.repository)
      return installation.map(repo=>({repo,revoke:true}));
    if(body?.action==='removed'&&Array.isArray(body.repositories_removed))
      return installation.filter(r=>body.repositories_removed.some(x=>x.id===r.repository)).map(repo=>({repo,revoke:true}));
    const pr=body?.pull_request;
    if(!positive(pr?.number)||pr.base?.repo?.id!==body.repository?.id)return [];
    return installation.filter(r=>r.repository===body.repository.id).map(repo=>({repo,external:String(pr.number)}));
  },
  async load(env,repo,external){
    const {token}=await request('/app/installations/'+repo.installation+'/access_tokens',await appToken(env),
      {repository_ids:[repo.repository],permissions:{pull_requests:'read'}});
    if(!token)throw new Error('Missing installation token');
    const pr=await request('/repos/'+repo.path+'/pulls/'+external,token);
    return normalize(pr,repo,external);
  },
};
