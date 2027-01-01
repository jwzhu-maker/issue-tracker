const encoder=new TextEncoder();
const keyPattern=/^[\da-f]{64}$/i;
const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
const unhex=value=>Uint8Array.from(value.match(/../g),pair=>parseInt(pair,16));

export const randomSecret=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
export const digest=async bytes=>hex(await crypto.subtle.digest('SHA-256',bytes));

export const configuredWorkspace=code=>code==='uat'?'issue-tracker':code;
export const allowedWorkspaces=env=>env.SCM_WORKSPACES?.split(',').map(v=>configuredWorkspace(v.trim()));

export function managedEnabled(env,workspace){
  const allowed=allowedWorkspaces(env);
  return keyPattern.test(env.SCM_CONNECTION_KEY||'')&&(workspace===undefined||!allowed||allowed.includes(workspace));
}
export function callbackOrigin(env){
  try{
    const url=new URL(env.SCM_WEBHOOK_ORIGIN);
    if(url.protocol==='https:'&&url.origin===env.SCM_WEBHOOK_ORIGIN.replace(/\/$/,''))return url.origin;
  }catch{ /* Do not infer a public hook destination from an incoming Host header. */ }
  return null;
}

function context(row){
  // Keep the original authenticated context for the built-in project only.
  const workspace=row.lifecycle===0&&row.workspace==='issue-tracker'?'uat':row.workspace;
  return encoder.encode(JSON.stringify(['scm-v1',row.id,workspace,row.lifecycle,row.provider]));
}
async function key(value,operation){
  return crypto.subtle.importKey('raw',unhex(value),'AES-GCM',false,[operation]);
}

export async function seal(env,row,credentials){
  if(!credentials)return null;
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context(row)},
    await key(env.SCM_CONNECTION_KEY,'encrypt'),encoder.encode(JSON.stringify(credentials)));
  return 'v1.'+btoa(String.fromCharCode(...iv,...new Uint8Array(data)));
}

export async function unseal(env,row){
  if(!row.credentials)return {value:{},previous:false};
  if(!row.credentials.startsWith('v1.'))throw Error('Unknown repository credential format');
  const bytes=Uint8Array.from(atob(row.credentials.slice(3)),c=>c.charCodeAt(0));
  for(const value of [env.SCM_CONNECTION_KEY,env.SCM_PREVIOUS_CONNECTION_KEY]){
    if(!keyPattern.test(value||''))continue;
    try{
      const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:context(row)},
        await key(value,'decrypt'),bytes.slice(12));
      return {value:JSON.parse(new TextDecoder().decode(data)),previous:value!==env.SCM_CONNECTION_KEY};
    }catch{ /* During a rotation the previous key can still read older rows. */ }
  }
  throw Error('Repository credentials unavailable');
}

export async function authentic(bytes,signature,secret){
  if(!secret||!/^sha256=[a-f0-9]{64}$/.test(signature))return false;
  const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  return crypto.subtle.verify('HMAC',key,unhex(signature.slice(7)),bytes);
}

// GitLab sends a shared header rather than a payload signature. Use Web Crypto's
// verification primitive so the comparison cannot short-circuit on a prefix.
export async function tokenMatches(value,secret){
  if(!value||!secret||value.length!==secret.length)return false;
  const key=await crypto.subtle.importKey('raw',crypto.getRandomValues(new Uint8Array(32)),
    {name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
  const expected=await crypto.subtle.sign('HMAC',key,encoder.encode(secret));
  return crypto.subtle.verify('HMAC',key,expected,encoder.encode(value));
}

export async function readBody(req){
  const reader=req.body?.getReader();
  if(!reader)return new Uint8Array();
  const chunks=[];
  let size=0;
  while(true){
    const {done,value}=await reader.read();
    if(done)break;
    size+=value.length;
    if(size>1024*1024){await reader.cancel();return null;}
    chunks.push(value);
  }
  const bytes=new Uint8Array(size);
  let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  return bytes;
}
