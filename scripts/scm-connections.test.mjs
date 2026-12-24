import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {api} from '../server/api.mjs';
import {refreshDue} from '../server/scm/index.mjs';
import {fixture,sha,sign} from './scm-fixture.mjs';

async function githubFixture(t){
  const f=await fixture(t);
  Object.assign(f.env,{GITHUB_APP_ID:'1234',GITHUB_APP_CLIENT_ID:'client',GITHUB_WEBHOOK_SECRET:'example',
    GITHUB_APP_PRIVATE_KEY:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'})});
  const repo={id:9,full_name:'Team/Mobile',permissions:{admin:true}};
  const pr={number:41,title:'Fix APP-007 and WEB-007',state:'open',base:{repo},head:{ref:'app-8'},user:{login:'dev'},
    updated_at:new Date().toISOString()};
  const state={repo,pr,reads:0};
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(options.redirect,'error');
    const u=new URL(url);
    if(u.hostname==='github.com'){
      if(u.pathname==='/login/device/code')return Response.json({device_code:'private_code',user_code:'AAAA-BBBB',expires_in:900});
      assert.equal(JSON.parse(options.body).device_code,'private_code');
      return Response.json({access_token:'user-token'});
    }
    assert.equal(u.hostname,'api.github.com');
    if(u.pathname==='/repos/team/mobile'){
      assert.equal(options.headers.Authorization,'Bearer user-token');
      return Response.json(repo);
    }
    if(u.pathname==='/repos/team/mobile/installation')return Response.json({id:102});
    if(u.pathname==='/app/installations/102/access_tokens'){
      assert.deepEqual(JSON.parse(options.body),{repository_ids:[9],permissions:{pull_requests:'read'}});
      return Response.json({token:'installation-token'});
    }
    assert.equal(options.headers.Authorization,'Bearer installation-token');
    if(u.pathname.endsWith('/pulls/41')){state.reads++;return Response.json(pr);}
    assert.ok(u.pathname.endsWith('/pulls'));
    return Response.json([pr]);
  });
  const start=async()=>f.call('','POST',{path:'team/mobile',provider:'github',approved:true});
  const activate=async c=>{
    const verified=await f.call('/'+c.id+'/verify','POST',{revision:c.revision});
    await f.drain();
    return verified;
  };
  return {...f,start,activate,state};
}

test('only a signed-in local administrator can manage bindings, with no secret readback',async t=>{
  const {env,start,call,db,ctx,tokens}=await githubFixture(t);
  await call('','GET',undefined,2,403);
  const bearer=await api(new Request('https://tracker.test/api/v2/scm/connections?workspace=app',
    {headers:{authorization:'Bearer '+tokens[1]}}),env,ctx);
  assert.equal(bearer.status,403);
  const setup=await start();
  assert.equal(setup.userCode,'AAAA-BBBB');
  const listing=await call();
  assert.equal(listing.connections[0].state,'pending');
  assert.doesNotMatch(JSON.stringify(listing),/private_code|AAAA-BBBB|credentials/);
  assert.doesNotMatch(db.prepare('SELECT credentials FROM scm_connections').get().credentials,/private_code/);
  await call('/'+setup.id+'/verify','POST',{revision:1},4,403);
  await call('/'+setup.id,'DELETE',{revision:1},3,404);
  assert.equal((await call('','GET',undefined,3)).connections.length,0);
  db.exec('UPDATE scm_connections SET expires=0');
  await refreshDue(env);
  assert.equal((await call()).connections.length,0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_audit').get().n,1);
});

test('GitHub connection requires a repository admin and never trusts supplied installation IDs',async t=>{
  const {start,call,state}=await githubFixture(t);
  state.repo.permissions.admin=false;
  const c=await start();
  await call('/'+c.id+'/verify','POST',{revision:1,installation:102},1,403);
  assert.equal((await call()).connections[0].state,'pending');
});

test('GitHub self-service imports open changes, grants readers, deduplicates, pauses and purges',async t=>{
  const {env,call,start,activate,db,pulls,hook,drain,state,tokens}=await githubFixture(t);
  const {id,revision}=await activate(await start());
  const path='/'+id;
  assert.equal(revision,2);
  assert.equal(db.prepare('SELECT credentials FROM scm_connections').get().credentials,null);
  assert.equal((await call()).connections[0].state,'active');
  assert.equal(state.reads,1);
  assert.deepEqual(await pulls(),{enabled:false});
  assert.deepEqual(await pulls(7,1),{enabled:false});
  await call(path,'PATCH',{revision,readers:[3],approved:true},1,409);
  await call(path,'PATCH',{revision,readers:[2]},1,400);
  const shared=await call(path,'PATCH',{revision,readers:[2],approved:true});
  await call(path,'PATCH',{revision,readers:[],approved:true},1,409);
  assert.equal((await pulls()).pulls[0].state,'Open');
  assert.equal((await pulls(8)).pulls.length,1);
  assert.deepEqual(await pulls(7,3),{enabled:false});
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_links').get().n,2);
  const raw=JSON.stringify({installation:{id:102},repository:state.repo,pull_request:state.pr});
  const headers={'x-hub-signature-256':sign(env.GITHUB_WEBHOOK_SECRET,raw)};
  state.pr.state='closed';
  state.pr.merged_at=new Date().toISOString();
  await hook('github',headers,raw);
  await drain();
  await hook('github',headers,raw);
  await drain();
  assert.equal(state.reads,2);
  assert.equal((await pulls()).pulls[0].state,'Merged');
  const paused=await call(path,'PATCH',{revision:shared.revision,paused:true});
  assert.deepEqual(await pulls(),{enabled:false});
  assert.equal(db.prepare('SELECT verified FROM scm_pulls').get().verified,null);
  const resumed=await call(path+'/resume','POST',{revision:paused.revision});
  await drain();
  assert.equal((await pulls()).pulls[0].state,'Merged');
  await call(path,'DELETE',{revision:resumed.revision});
  for(const table of ['scm_connections','scm_pulls','scm_links','scm_receipts']){
    assert.equal(db.prepare('SELECT count(*) AS n FROM '+table).get().n,0);
  }
  assert.equal((await call()).audit[0].action,'disconnect');
  assert.equal(db.prepare('SELECT version FROM issues LIMIT 1').get().version,1);
  db.prepare('DELETE FROM sessions WHERE token=?').run(sha(tokens[1]));
  await call('','GET',undefined,1,401);
});
