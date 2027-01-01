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

const project={id:52,path_with_namespace:'group/project'};
const mr={iid:8,target_project_id:52,state:'opened',source_branch:'uat-017',title:'Login',author:{username:'Sam'},sha:'a'.repeat(40)};

export function gitlabResponse(request){
  assert.equal(request.headers.get('PRIVATE-TOKEN'),'scoped-test-token');
  const path=new URL(request.url).pathname;
  if(path==='/api/v4/projects/group%2Fproject')return Response.json(project);
  if(path==='/api/v4/projects/52/merge_requests/8')return Response.json(mr);
  if(path==='/api/v4/projects/52/merge_requests/8/approvals')
    return Response.json({iid:8,project_id:52,approved_by:[{user:{id:7,username:'private-reviewer'}}]});
  if(path==='/api/v4/projects/52/merge_requests/8/approval_state')return Response.json({rules:[]});
  if(path==='/api/v4/projects/52/merge_requests/8/pipelines')return Response.json([]);
  assert.equal(path,'/api/v4/projects/52/merge_requests');
  return Response.json([mr]);
}

// Exercise outbound fetch in workerd as well as the D1 transaction and triggers.
// The Node and Worker runtimes do not support the same fetch redirect modes.
export async function verifyManagedScm(db,dispatch){
  const secret=randomBytes(32).toString('hex');
  const key=createHash('sha256').update(secret).digest('hex');
  const run=async(path,method='GET',body)=>{
    const response=await dispatch('https://tracker.test/api/v2/'+path+'?workspace=uat',{
      headers:{cookie:'it_session='+secret,origin:'https://tracker.test'},method,body:JSON.stringify(body),
    });
    const result=await response.json();
    assert.equal(response.status,200,JSON.stringify(result));
    return result;
  };
  const admin=-222;
  await db.batch([
    db.prepare("INSERT INTO users(id,workspace,role,name,email,password,salt,created) VALUES (?,'issue-tracker','admin','Sync Tester','sync@example.invalid','x','x',1)").bind(admin),
    db.prepare("INSERT INTO sessions(token,user_id,expires,kind) VALUES(?,?,?,'browser')").bind(key,admin,Date.now()+60000),
  ]);
  try{
    const base='scm/connections';
    const c=await run(base,'POST',{provider:'gitlab',path:'group/project',token:'scoped-test-token',approved:true});
    const path=base+'/'+c.id;
    const settings=await run(base);
    assert.equal(settings.connections[0].state,'pending');
    assert.ok(!JSON.stringify(settings).includes(c.secret));
    await run(path,'PATCH',{revision:1,readers:[admin],approved:true});
    for(let i=0;i<2;i++){
      const res=await dispatch(c.hook,{method:'POST',headers:{'x-gitlab-token':c.secret},
        body:JSON.stringify({object_kind:'merge_request',object_attributes:mr,project})});
      assert.equal(res.status,202);
    }
    // The webhook returns as soon as D1 queues the read. Wait for waitUntil.
    let visible;
    for(let poll=0;poll<100;poll++){
      visible=await run('issues/17/pull-requests');
      if(visible.pulls?.length)break;
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    assert.equal(visible.pulls?.[0]?.number,'8');
    assert.equal(await db.prepare('SELECT count(*) AS n FROM scm_receipts WHERE connection=?').bind(c.id).first('n'),1);
    assert.equal(visible.pulls[0].signals,undefined);
    await run(path,'PATCH',{revision:3,signals:{checks:true,reviews:true},signalApproval:true});
    for(let poll=0;poll<100;poll++){
      visible=await run('issues/17/pull-requests');
      const signals=visible.pulls[0].signals;
      if(signals.reviews.verified&&signals.checks.verified)break;
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    assert.equal(visible.pulls[0].signals.reviews.approvals,1);
    assert.equal(visible.pulls[0].signals.checks.state,'unknown');
    assert.doesNotMatch(JSON.stringify(visible),/private-reviewer|scoped-test-token/);
    await run(path,'PATCH',{revision:4,readers:[],approved:true});
    assert.deepEqual(await run('issues/17/pull-requests'),{enabled:false});
    await run(path,'DELETE',{revision:5});
    assert.equal(await db.prepare('SELECT count(*) AS n FROM scm_pulls WHERE binding=?').bind(c.id).first('n'),0);
    assert.equal(await db.prepare('SELECT count(*) AS n FROM scm_audit WHERE connection=?').bind(c.id).first('n'),5);
    assert.equal(await db.prepare('SELECT count(*) AS n FROM scm_signals').first('n'),0);
  }finally{
    await db.batch([
      db.prepare('DELETE FROM scm_audit WHERE actor=?').bind(admin),
      db.prepare('DELETE FROM scm_connections WHERE creator=?').bind(admin),
      db.prepare('DELETE FROM sessions WHERE token=?').bind(key),
      db.prepare('DELETE FROM users WHERE id=?').bind(admin),
    ]);
  }
}
