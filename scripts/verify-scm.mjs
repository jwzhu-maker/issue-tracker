import assert from 'node:assert/strict';
import {createHash,createHmac,generateKeyPairSync,randomBytes} from 'node:crypto';
import {api} from '../server/api.mjs';
import {refreshDue} from '../server/scm/index.mjs';

export async function verifyScm(db){
  const lifecycle=0;
  const binding={provider:'github',lifecycle,installation:123,repository:456,path:'team/demo',readers:[7]};
  const env={DB:db,SCM_REPOSITORIES:JSON.stringify([binding]),GITHUB_APP_ID:'1234',
    GITHUB_WEBHOOK_SECRET:randomBytes(32).toString('hex'),
    GITHUB_APP_PRIVATE_KEY:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'})};
  const session=randomBytes(32).toString('hex');
  const hash=createHash('sha256').update(session).digest('hex');
  await db.prepare("INSERT INTO sessions(token,user_id,expires,kind) VALUES(?,7,?,'browser')").bind(hash,Date.now()+60000).run();
  const read=(headers={cookie:'it_session='+session})=>api(new Request('https://tracker.test/api/v2/issues/17/pull-requests',{headers}),env);
  const rows=async()=>{const response=await read();assert.equal(response.status,200);return (await response.json()).pulls;};
  const jobs=[];
  async function deliver(body,bad=false){
    const raw=JSON.stringify(body);
    const signature=createHmac('sha256',env.GITHUB_WEBHOOK_SECRET).update(raw).digest('hex');
    const request=new Request('https://tracker.test/api/scm/hooks/github',{method:'POST',body:bad?raw+' ':raw,
      headers:{'x-hub-signature-256':'sha256='+signature}});
    const response=await api(request,env,{waitUntil:p=>jobs.push(p)});
    await Promise.all(jobs);
    return response.status;
  }
  const repo={id:456,full_name:'team/demo'};
  const pr={number:22,title:'Fix ISSUE-TRACKER-017',state:'open',user:{login:'dev'},base:{repo},head:{ref:'uat-17'}};
  const event={action:'opened',installation:{id:123},repository:repo,pull_request:structuredClone(pr)};
  const original=globalThis.fetch;
  let denied=false;
  try{
    globalThis.fetch=async(url,options)=>{
      if(url==='https://api.github.com/app/installations/123/access_tokens'){
        assert.deepEqual(JSON.parse(options.body),{repository_ids:[456],permissions:{pull_requests:'read'}});
        return Response.json({token:'scoped'});
      }
      assert.equal(url,'https://api.github.com/repos/team/demo/pulls/22');
      assert.equal(options.headers.Authorization,'Bearer scoped');
      return denied?new Response(null,{status:403}):Response.json(pr);
    };
    assert.equal((await read({})).status,401);
    assert.equal((await read({authorization:'Bearer '+session})).status,403);
    assert.equal(await deliver(event,true),401);
    assert.equal(await deliver({...event,installation:{id:999}}),202);
    assert.deepEqual(await rows(),[]);
    assert.equal(await deliver(event),202);
    assert.equal(await deliver(event),202);
    const pulls=await rows();
    assert.equal(pulls.length,1);
    assert.equal(pulls[0].url,'https://github.com/team/demo/pull/22');
    assert.equal(pulls[0].state,'Open');
    env.SCM_REPOSITORIES=JSON.stringify([{...binding,readers:[]}]);
    assert.deepEqual(await (await read()).json(),{enabled:false});
    env.SCM_REPOSITORIES=JSON.stringify([binding]);
    pr.merged_at='2026-01-01';pr.state='closed';
    await deliver(event);
    assert.equal((await rows())[0].state,'Merged');
    denied=true;
    await deliver(event);
    assert.deepEqual(await rows(),[]);
    denied=false;
    await db.prepare('UPDATE scm_pulls SET due=0').run();
    await refreshDue(env);
    assert.equal((await rows()).length,1);
    pr.title='OTHER-017';pr.head.ref='feature/unrelated';
    await deliver(event);
    assert.deepEqual(await rows(),[]);
    pr.title='UAT-17';
    await deliver(event);
    assert.equal((await rows()).length,1);
    await deliver({action:'removed',installation:{id:123},repositories_removed:[repo]});
    assert.deepEqual(await rows(),[]);
  }finally{
    globalThis.fetch=original;
    await db.prepare('DELETE FROM sessions WHERE token=?').bind(hash).run();
  }
}
