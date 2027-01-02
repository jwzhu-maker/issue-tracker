import test from 'node:test';
import assert from 'node:assert/strict';
import {api} from '../server/api.mjs';
import {refreshDue} from '../server/scm/index.mjs';
import {githubFixture,sha,sign} from './scm-fixture.mjs';

test('the provider menu requires both site approval and a public webhook origin across projects',async t=>{
  const {call,env}=await githubFixture(t);
  const origin=env.SCM_WEBHOOK_ORIGIN;
  const providers=async as=>(await call('','GET',undefined,as)).providers;
  env.SCM_PROVIDERS='github';
  assert.deepEqual(await providers(1),['github']);
  env.SCM_PROVIDERS='github,gitlab,bitbucket,codecommit';
  delete env.SCM_WEBHOOK_ORIGIN;
  assert.deepEqual(await providers(1),['github']);
  env.SCM_WEBHOOK_ORIGIN=origin;
  for(const user of [1,3])assert.deepEqual(await providers(user),['github','gitlab','bitbucket','codecommit']);
  env.SCM_WORKSPACES='app';
  assert.deepEqual(await providers(3),[]);
});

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
  assert.match((await call('/'+setup.id+'/verify','POST',{revision:1},1,409)).error,/expired.*Restart authorization/);
  await call('/'+setup.id+'/verify','POST',{revision:1},4,403);
  await refreshDue(env);
  assert.equal((await call()).connections.length,0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_audit').get().n,1);
});

test('a duplicate GitHub setup points to the pending connection without requesting another code',async t=>{
  const {call,start,db,activate}=await githubFixture(t);
  const setup=await start();
  const duplicate=()=>call('','POST',{provider:'github',path:' Team/MOBILE ',approved:true},1,409);
  const before=fetch.mock.callCount();
  assert.match((await duplicate()).error,/Restart authorization/);
  assert.equal(fetch.mock.callCount(),before);
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_audit').get().n,1);
  assert.equal((await call()).connections[0].revision,1);
  const other=await call('','POST',{provider:'github',path:'team/mobile',approved:true},3);
  assert.notEqual(other.id,setup.id);
  const restarted=await call('/'+setup.id+'/rotate','POST',{revision:1,approved:true});
  assert.equal(restarted.id,setup.id);
  await activate(restarted);
  assert.match((await duplicate()).error,/already connected/);
  assert.match((await call('/'+setup.id+'/rotate','POST',{revision:1,approved:true},1,409)).error,/settings changed/);
});

test('a racing GitHub setup preserves the first saved connection and explains how to restart it',async t=>{
  const {call,start,db}=await githubFixture(t);
  const {github}=await import('../server/scm/github.mjs');
  const begin=github.begin,started=Promise.withResolvers(),release=Promise.withResolvers();
  t.mock.method(github,'begin',async(...args)=>{
    started.resolve();
    await release.promise;
    return begin(...args);
  },{times:1});
  const delayed=call('','POST',{provider:'github',approved:true,path:'Team/Mobile'},4,409);
  await started.promise;
  const winner=await start();
  release.resolve();
  assert.match((await delayed).error,/Restart authorization/);
  const {connections,audit}=await call();
  assert.deepEqual(connections.map(c=>c.id),[winner.id]);
  assert.equal(connections[0].canVerify,true);
  assert.equal(audit.length,1);
  assert.equal(db.prepare('SELECT revision FROM scm_connections').get().revision,1);
});

test('GitHub checks the app before issuing a device code and keeps the existing setup on failure',async t=>{
  const {state,call,start,activate,db}=await githubFixture(t);
  const input={provider:'github',path:'team/mobile',approved:true};
  state.app.permissions={};
  const blocked=await call('','POST',input,1,422);
  assert.match(blocked.error,/Permissions & events.*Pull requests.*Read-only/);
  assert.deepEqual(fetch.mock.calls.map(c=>c.arguments[0]),['https://api.github.com/app']);
  assert.equal((await call()).connections.length,0);
  state.app.permissions.pull_requests='read';
  state.app.client_id='other-app';
  assert.match((await call('','POST',input,1,422)).error,/App ID and client ID/);
  assert.equal((await call()).connections.length,0);
  state.app.client_id='client';
  const active=await activate(await start());
  state.app.permissions={metadata:'read'};
  await call('/'+active.id+'/rotate','POST',{approved:true,revision:active.revision},1,422);
  const row=(await call()).connections[0];
  assert.equal(row.state,'active');
  assert.equal(row.revision,active.revision);
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_audit').get().n,2);
});

test('GitHub distinguishes a missing installation from a pending permission update and can recover',async t=>{
  const {call,start,state,activate,clearLimits}=await githubFixture(t);
  let setup=await start();
  const route='/'+setup.id;
  const verify=()=>call(route+'/verify','POST',{revision:setup.revision},1,422);
  state.installStatus=404;
  assert.match((await verify()).error,/select this repository.*Restart authorization/);
  state.installStatus=200;
  state.installation.permissions={metadata:'read'};
  clearLimits();
  setup=await call(route+'/rotate','POST',{revision:setup.revision,approved:true});
  assert.match((await verify()).error,/approve.*Pull requests.*Restart authorization/);
  assert.ok(!fetch.mock.calls.some(c=>c.arguments[0].includes('/app/installations/')));
  assert.equal((await call()).connections[0].state,'pending');
  clearLimits();
  state.installation.permissions.pull_requests='read';
  await activate(await call(route+'/rotate','POST',{revision:setup.revision,approved:true}));
  assert.equal((await call()).connections[0].state,'active');
});

test('a small GitHub import with no matching requests can finish before the first scheduled run',async t=>{
  const {state,call,start,activate,db}=await githubFixture(t);
  state.pr.title='Unrelated internal cleanup';
  state.pr.head.ref='fix/cleanup';
  await activate(await start());
  const [row]=(await call()).connections;
  assert.equal(row.scanning,0);
  assert.ok(row.synced);
  assert.equal(state.reads,0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_pulls').get().n,0);
  const pages=fetch.mock.calls.map(c=>new URL(c.arguments[0]).searchParams.get('state')).filter(Boolean);
  assert.deepEqual(pages,['open','all']);
});

test('Sync now advances the pending import without taking over a running scan',async t=>{
  const {call,start,activate,drain,db,clearLimits}=await githubFixture(t);
  const {id,revision}=await activate(await start());
  const sync=revision=>call('/'+id+'/sync','POST',{revision});
  const read=()=>db.prepare('SELECT synced,cursor,lease,due FROM scm_connections').get();
  assert.equal(read().cursor,null);
  assert.ok(read().synced);
  // Simulate a larger import that still has a recent page to read.
  const pending={mode:'recent',number:2,start:Date.now(),since:0};
  db.prepare('UPDATE scm_connections SET cursor=?,synced=NULL').run(JSON.stringify(pending));
  db.prepare("UPDATE scm_connections SET lease='busy',due=?").run(Date.now()+60000);
  const active=read();
  const busy=await sync(revision);
  await drain();
  assert.deepEqual(read(),active);
  clearLimits();
  db.exec('UPDATE scm_connections SET lease=NULL,due=0');
  await sync(busy.revision);
  await drain();
  assert.equal(read().cursor,null);
  assert.equal(read().synced,pending.start);
  assert.ok(fetch.mock.calls.some(c=>c.arguments[0].includes('/pulls?state=all')));
});

test('Development offers sync only to administrators who can read the managed repository',async t=>{
  const {call,start,activate,pulls,db,drain}=await githubFixture(t);
  const {id,revision}=await activate(await start());
  const path='/'+id;
  const shared=await call(path,'PATCH',{revision,readers:[1,2,4],approved:true});
  const target={id,revision:shared.revision,provider:'github',path:'Team/Mobile'};
  assert.equal((await pulls(7,2)).syncTargets,undefined);
  const sync=path+'/sync-issue',body={revision:target.revision,issue:7};
  await call(sync,'POST',body,2,403);
  await call(sync,'POST',{revision:target.revision},4,400);
  await call(sync,'POST',{...body,revision},4,409);
  assert.deepEqual((await pulls(7,1)).syncTargets,[target]);
  assert.deepEqual((await pulls(7,4)).syncTargets,[target]);
  assert.equal((await call(sync,'POST',body,4)).queued,1);
  await drain();
  assert.equal((await call()).audit[0].action,'sync');
  await call(path+'/sync','POST',{revision:target.revision},4,429);
  const revoked=await call(path,'PATCH',{revision:target.revision,readers:[1],approved:true});
  assert.deepEqual(await pulls(7,4),{enabled:false});
  await call(sync,'POST',{issue:7,revision:revoked.revision},4,403);
  db.exec('DELETE FROM scm_links');
  assert.deepEqual((await pulls(7,1)).syncTargets,[{...target,revision:revoked.revision}]);
  assert.equal((await pulls(7,2)).syncTargets,undefined);
  assert.equal((await call('issues/7/pull-requests?cursor='+encodeURIComponent(btoa('50')))).syncTargets,undefined);
});

test('empty Development discovers only recent matches even mid-import and then uses direct refresh',async t=>{
  const {call,start,activate,pulls,state,drain,db,clearLimits}=await githubFixture(t);
  state.pr.title='Unrelated';
  state.pr.head.ref='cleanup';
  const {id,revision}=await activate(await start());
  const shared=await call('/'+id,'PATCH',{revision,readers:[1,2],approved:true});
  db.exec(`INSERT INTO workspace_codes(code,workspace) VALUES ('app-mobile','app');
    UPDATE scm_connections SET cursor='{"mode":"open","number":12}',lease='busy'`);
  const scan=()=>db.prepare('SELECT revision,cursor,synced,due,lease FROM scm_connections').get();
  const before=scan();
  const empty=await pulls(7,1);
  assert.deepEqual(empty.pulls,[]);
  assert.equal(empty.syncTargets[0].id,id);
  assert.equal((await pulls(7,2)).syncTargets,undefined);
  const sync=(status=200)=>call('/'+id+'/sync-issue','POST',{revision:shared.revision,issue:7},1,status);
  state.pr.title='Wrong workspace WEB-007 or issue APP-008';
  assert.equal((await sync()).queued,0);
  assert.equal(state.reads,0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_pulls').get().n,0);
  await sync(429);
  clearLimits();
  state.pr.title='New change';
  state.pr.head.ref='feature/APP-MOBILE-007-fix';
  const lists=()=>fetch.mock.calls.map(c=>new URL(c.arguments[0])).filter(u=>u.pathname.endsWith('/pulls'));
  const count=lists().length;
  assert.equal((await sync()).queued,1);
  await drain();
  assert.equal(lists().length,count+1);
  assert.equal(lists().at(-1).searchParams.get('page'),'1');
  assert.equal((await pulls(7,1)).pulls[0].number,'41');
  assert.equal(state.reads,1);
  clearLimits();
  await sync();
  await drain();
  assert.equal(state.reads,2);
  assert.equal(lists().length,count+1);
  assert.deepEqual(scan(),before);
});

test('Development discards discovery results when the reader grant changes during the provider request',async t=>{
  const {call,start,activate,db}=await githubFixture(t);
  const {id,revision}=await activate(await start());
  const shared=await call('/'+id,'PATCH',{revision,readers:[1],approved:true});
  db.exec('DELETE FROM scm_pulls');
  const {github}=await import('../server/scm/github.mjs');
  const list=github.list;
  t.mock.method(github,'list',async(...args)=>{
    const page=await list(...args);
    await call('/'+id,'PATCH',{revision:shared.revision,readers:[],approved:true});
    return page;
  });
  await call('/'+id+'/sync-issue','POST',{revision:shared.revision,issue:7},1,409);
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_pulls').get().n,0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM scm_audit WHERE action='sync'").get().n,0);
});

test('Development matches the issue to its connected repository even when PR numbers repeat',async t=>{
  const {call,start,activate,pulls,db,state,drain}=await githubFixture(t);
  const {id,revision}=await activate(await start());
  await call('/'+id,'PATCH',{revision,readers:[1],approved:true});
  const other=crypto.randomUUID();
  db.prepare(`INSERT INTO scm_connections(id,workspace,lifecycle,provider,path,repository,readers,state,creator,created,verified)
    SELECT ?,workspace,lifecycle,provider,'Team/Server','10',readers,state,creator,created,verified
    FROM scm_connections WHERE id=?`).run(other,id);
  const second=db.prepare(`INSERT INTO scm_pulls(workspace,lifecycle,binding,external,snapshot,verified,due)
    SELECT workspace,lifecycle,?,external,json_set(snapshot,'$.repository','Team/Server'),verified,due
    FROM scm_pulls WHERE binding=? RETURNING id`).get(other,id);
  db.prepare(`INSERT INTO scm_links(issue,pull,code)
    SELECT id,?,'app' FROM issues WHERE workspace='app' AND number=8`).run(second.id);
  const app=await pulls(7,1);
  assert.deepEqual(app.syncTargets.map(r=>r.id),[id]);
  assert.deepEqual((await pulls(8,1)).syncTargets.map(r=>r.id).sort(),[id,other].sort());
  const target=app.syncTargets[0];
  state.pr.title='APP-007 Updated';
  // A change to reviews or CI need not advance the PR's updated timestamp.
  state.pr.updated_at=new Date(Date.now()-60000).toISOString();
  const before=fetch.mock.calls.length;
  const scan=()=>db.prepare('SELECT revision,cursor,synced,due,lease FROM scm_connections WHERE id=?').get(id);
  const initial=scan();
  await call('/'+target.id+'/sync-issue','POST',{revision:target.revision,issue:7});
  await drain();
  assert.deepEqual(fetch.mock.calls.slice(before).map(c=>new URL(c.arguments[0]).pathname),
    ['/app/installations/102/access_tokens','/repos/Team/Mobile/pulls/41']);
  assert.deepEqual(scan(),initial);
  assert.equal((await pulls(7,1)).pulls[0].title,state.pr.title);
  assert.equal(db.prepare('SELECT revision FROM scm_connections WHERE id=?').get(other).revision,1);
});

test('issue sync queues all linked pages, keeps unrelated jobs intact and bounds immediate reads',async t=>{
  const {call,start,activate,db,drain,state,clearLimits}=await githubFixture(t);
  const {github}=await import('../server/scm/github.mjs');
  const {id,revision}=await activate(await start());
  const shared=await call('/'+id,'PATCH',{revision,readers:[1],approved:true});
  const sync=(issue,status=200)=>call('/'+id+'/sync-issue','POST',{issue,revision:shared.revision},1,status);
  const seen=[];
  t.mock.method(github,'load',async(_env,repo,number)=>{
    seen.push(number);
    return {number,provider:'GitHub',repository:repo.path,state:'Open',branch:'main',title:'APP-007',author:'Dev'};
  });
  const add=db.prepare(`INSERT INTO scm_pulls(workspace,lifecycle,binding,external,snapshot,verified,due)
    SELECT workspace,lifecycle,binding,?,json_set(snapshot,'$.number',?),verified,due
    FROM scm_pulls WHERE external='41' RETURNING id`);
  const link=db.prepare(`INSERT INTO scm_links(issue,pull,code)
    SELECT id,?,'app' FROM issues WHERE workspace='app' AND number=?`);
  for(let n=42;n<=96;n++){
    const copy=add.get(String(n),String(n));
    link.run(copy.id,n===42?8:7);
  }
  db.exec(`UPDATE scm_pulls SET due=1 WHERE external='42';
    UPDATE scm_pulls SET attempts=1 WHERE external='43';
    UPDATE scm_pulls SET lease='busy' WHERE external='44'`);
  const protectedRows=()=>db.prepare("SELECT * FROM scm_pulls WHERE external IN ('42','43','44') ORDER BY id").all();
  const before=protectedRows();
  await sync(999,409);
  await drain();
  assert.equal(seen.length,0);
  clearLimits();
  assert.equal((await sync(7)).queued,53);
  await drain();
  assert.equal(seen.length,4);
  assert.equal(state.reads,1);
  assert.deepEqual(protectedRows(),before);
  assert.equal(db.prepare("SELECT count(*) AS n FROM scm_pulls WHERE external<>'42' AND due<=?").get(Date.now()).n,49);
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
