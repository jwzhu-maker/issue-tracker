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
    assert.equal(options.redirect,'manual');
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

test('pagination orders active PRs first and hides rows immediately when grants change',async t=>{
  const {db,start,activate,call,pulls}=await githubFixture(t);
  const {id,revision}=await activate(await start());
  const shared=await call('/'+id,'PATCH',{revision,readers:[2],approved:true});
  const original=db.prepare('SELECT * FROM scm_pulls').get();
  db.exec("UPDATE workspaces SET current_code='mobile-app' WHERE code='app'");
  const issue=db.prepare("SELECT id FROM issues WHERE workspace='app' AND number=7").get().id;
  const now=Date.now();
  for(let n=101;n<155;n++){
    const snapshot=JSON.stringify({...JSON.parse(original.snapshot),number:String(n),state:n===102?'Draft':'Merged',updated:now+n});
    const p=db.prepare(`INSERT INTO scm_pulls(workspace,lifecycle,binding,external,snapshot,verified,due)
      VALUES('app',?,?,?,?,?,?) RETURNING id`).get(original.lifecycle,id,String(n),snapshot,now,now+10000);
    db.prepare("INSERT INTO scm_links(issue,pull,code) VALUES(?,?,'app'),(?,?,'mobile-app')").run(issue,p.id,issue,p.id);
  }
  const first=await pulls();
  assert.equal(first.pulls.length,50);
  assert.deepEqual(first.pulls.slice(0,2).map(item=>item.state).sort(),['Draft','Open']);
  const next='issues/7/pull-requests?cursor='+encodeURIComponent(first.nextCursor);
  const second=await call(next,'GET',undefined,2);
  assert.equal(second.nextCursor,null);
  assert.equal(new Set([...first.pulls,...second.pulls].map(row=>row.number)).size,55);
  await call('/'+id,'PATCH',{revision:shared.revision,readers:[],approved:true});
  assert.deepEqual(await call(next,'GET',undefined,2),{enabled:false});
});

test('scope, session and feature flags gate every read even after setup',async t=>{
  const {db,start,activate,call,pulls,env}=await githubFixture(t);
  const {id,revision}=await activate(await start());
  await call('/'+id,'PATCH',{revision,readers:[2],approved:true});
  assert.equal((await pulls()).pulls.length,1);
  db.exec("UPDATE issues SET reporter_id=3 WHERE workspace='app' AND number=7");
  await call('issues/7/pull-requests','GET',undefined,2,404);
  db.exec("UPDATE issues SET reporter_id=1 WHERE workspace='app' AND number=7");
  env.SCM_WORKSPACES='web';
  assert.deepEqual(await pulls(),{enabled:false});
  env.SCM_WORKSPACES='app';
  env.SCM_PROVIDERS='gitlab';
  assert.deepEqual(await pulls(),{enabled:false});
  env.SCM_PROVIDERS='github';
  db.exec('UPDATE scm_connections SET verified=1');
  assert.deepEqual(await pulls(),{enabled:false});
  db.prepare('UPDATE scm_connections SET verified=?').run(Date.now());
  db.exec('UPDATE scm_pulls SET verified=1');
  assert.deepEqual((await pulls()).pulls,[]);
  db.exec('UPDATE users SET blocked=1 WHERE id=2');
  await call('issues/7/pull-requests','GET',undefined,2,401);
});

test('the panel pages, retries failures and clears revoked data without touching adjacent fields',async t=>{
  const {JSDOM}=await import('jsdom');
  const {watchDevelopment}=await import('../public/development.js');
  const dom=new JSDOM('<dialog open><section></section><textarea>draft</textarea></dialog>',{pretendToBeVisual:true});
  t.after(()=>dom.window.close());
  const panel=dom.window.document.querySelector('section');
  const row={provider:'GitLab',repository:'acme/login',state:'Open',number:'9',title:'Login',author:'Alice',
    url:'https://gitlab.com/acme/login/-/merge_requests/9',verified:Date.now()};
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  let count=0;
  const load=async(active,cursor)=>{
    assert.ok(active());
    if(++count===1)return {enabled:true,pulls:[row],nextCursor:'next'};
    if(count===2)throw Error('outage');
    if(count===3){
      assert.equal(cursor,'next');
      return {enabled:true,pulls:[{...row,number:'11'}]};
    }
    throw Object.assign(Error('Session expired'),{status:403});
  };
  watchDevelopment(panel,load,String,()=>{},()=>true,'APP-007');
  await tick();
  assert.match(panel.textContent,/!9/);
  panel.querySelector('[data-pr-page=next]').click();
  await tick();
  assert.doesNotMatch(panel.textContent,/Alice/);
  panel.querySelector('[data-pr-page=retry]').click();
  await tick();
  assert.match(panel.textContent,/!11/);
  panel.querySelector('[data-pr-page=prev]').click();
  await tick();
  assert.equal(panel.textContent,'');
  assert.equal(dom.window.document.querySelector('textarea').value,'draft');
});

test('an administrator demoted during repository authorization cannot finish the connection',async t=>{
  const {start,call,db}=await githubFixture(t);
  const {github}=await import('../server/scm/github.mjs');
  const pending=await start();
  const started=Promise.withResolvers(),finished=Promise.withResolvers();
  t.mock.method(github,'verify',async()=>{
    started.resolve();
    return finished.promise;
  });
  const verifying=call('/'+pending.id+'/verify','POST',{revision:1},1,409);
  await started.promise;
  db.exec("UPDATE users SET role='reporter' WHERE id=1");
  finished.resolve({path:'team/mobile',repository:9,installation:102});
  await verifying;
  assert.equal(db.prepare('SELECT state FROM scm_connections').get().state,'pending');
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_audit').get().n,1);
});

test('signed installation removals invalidate all managed snapshots for that destination only',async t=>{
  const {env,call,start,activate,db,pulls,hook}=await githubFixture(t);
  const {id,revision}=await activate(await start());
  await call('/'+id,'PATCH',{revision,readers:[2],approved:true});
  const remove=async repository=>{
    const body=JSON.stringify({action:'removed',installation:{id:102},repositories_removed:[{id:repository}]});
    await hook('github',{'x-github-event':'installation_repositories',
      'x-hub-signature-256':sign(env.GITHUB_WEBHOOK_SECRET,body)},body);
  };
  await remove(77);
  assert.equal((await pulls()).pulls.length,1);
  await remove(9);
  assert.deepEqual(await pulls(),{enabled:false});
  assert.equal((await call()).connections[0].state,'denied');
  assert.equal(db.prepare('SELECT verified FROM scm_pulls').get().verified,null);
});

test('legacy issue numbers resolve through reserved aliases and stop matching on release',async t=>{
  const {db,state,call,pulls,start,activate}=await githubFixture(t);
  const legacy=db.prepare("SELECT id FROM issues WHERE workspace='app' AND number=7").get().id;
  db.prepare('UPDATE issues SET number=NULL WHERE id=?').run(legacy);
  db.exec(`UPDATE workspaces SET current_code='app-mobile' WHERE code='app';
    UPDATE workspaces SET current_code='new-app' WHERE code='app';`);
  state.pr.title='APP-MOBILE-'+legacy;
  state.pr.head.ref='other';
  const c=await activate(await start());
  await call('/'+c.id,'PATCH',{revision:c.revision,readers:[2],approved:true});
  assert.equal((await pulls(legacy)).pulls[0].number,'41');
  db.exec(`DELETE FROM workspace_codes WHERE code='app-mobile';
    UPDATE workspaces SET current_code='app-mobile' WHERE code='web';`);
  assert.deepEqual((await pulls(legacy)).pulls,[]);
  assert.deepEqual(await pulls(7,3),{enabled:false});
  await call('issues/0/pull-requests','GET',undefined,2,404);
  await call('issues/9999999999999999999/pull-requests','GET',undefined,2,404);
});
