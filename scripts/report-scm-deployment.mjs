// Node 22 example for a trusted deployment job. Do not pass signing keys
// as command line arguments or print the request, environment or response.
import {createHmac} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const outcomes=['pending','deployed','inactive','failed','rolled_back'];
function setting(env,name,max=200){
  const value=env['SCM_RELEASE_'+name];
  if(typeof value!=='string'||!value||value.length>max||value.trim()!==value||/[\x00-\x1f]/.test(value))
    throw Error('Invalid or missing SCM_RELEASE_'+name);
  return value;
}

export async function reportDeployment(env,send=fetch){
  const url=URL.parse(setting(env,'URL',2048));
  const connection=url?.pathname.match(/^\/api\/scm\/hooks\/release\/([0-9a-f-]{36})$/)?.[1];
  if(!connection||url.protocol!=='https:'||url.username||url.password||url.search||url.hash)
    throw Error('Invalid SCM_RELEASE_URL');
  const key=setting(env,'SIGNING_KEY');
  if(!/^[0-9a-f]{64}$/.test(key))throw Error('Invalid SCM_RELEASE_SIGNING_KEY');
  const source=setting(env,'SOURCE');
  if(!/^([0-9a-f]{40}|[0-9a-f]{64})$/i.test(source))throw Error('Use a full commit ID for SCM_RELEASE_SOURCE');
  const outcome=setting(env,'OUTCOME');
  if(!outcomes.includes(outcome))throw Error('Invalid SCM_RELEASE_OUTCOME');
  const occurred=Number(setting(env,'OCCURRED'));
  const now=Date.now();
  if(!Number.isSafeInteger(occurred)||occurred<1e12||occurred>now+60000)
    throw Error('Set SCM_RELEASE_OCCURRED to the event time in Unix milliseconds');
  const body=JSON.stringify({version:1,id:setting(env,'ID'),environment:setting(env,'ENVIRONMENT',80),source,outcome,occurred});
  const time=String(Math.floor(now/1000));
  // Sign the exact UTF-8 bytes sent. Only the transport time changes on retry.
  const mac=createHmac('sha256',key).update([connection,time,body].join('\n')).digest('hex');
  const response=await send(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),body,
    headers:{'content-type':'application/json','x-scm-time':time,'x-scm-signature':'sha256='+mac}});
  if(response.status!==202)throw Error('Deployment report rejected with HTTP '+response.status);
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  try{
    await reportDeployment(process.env);
    console.log('Deployment report accepted. Check the issue for a matching commit.');
  }catch(error){
    console.error(error.message);
    process.exitCode=1;
  }
}
