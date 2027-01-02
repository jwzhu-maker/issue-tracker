import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './scm-fixture.mjs';
import {refreshDue} from '../server/scm/index.mjs';

async function gitlab(t){
  const f=await fixture(t);
  const project={id:89,path_with_namespace:'acme/web/mobile'};
  const mr={project_id:89,target_project_id:89,source_project_id:91,iid:3,id:152,title:'APP-007 Fix',source_branch:'feat/login',
    draft:true,author:{username:'dev'},state:'opened',web_url:'https://example.invalid',updated_at:new Date().toISOString()};
  const event={object_kind:'merge_request',project:{id:89},object_attributes:{iid:3,target_project_id:89,source_project_id:91}};
  const input={provider:'gitlab',path:project.path_with_namespace,token:'project-access-token',approved:true};
  const state={reads:0,items:[mr],page:0};
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(options.redirect,'manual');
    assert.equal(options.headers['PRIVATE-TOKEN'],input.token);
    const u=new URL(url);
    assert.equal(u.origin,'https://gitlab.com');
    if(state.signal&&/\/(approvals|approval_state|pipelines|jobs|deployments)\b/.test(u.pathname))return state.signal(u);
    if(u.pathname==='/api/v4/projects/acme%2Fweb%2Fmobile')return Response.json(project);
    if(u.pathname==='/api/v4/projects/89/merge_requests'){
      if(u.searchParams.get('per_page')==='1')return Response.json([]);
      state.page=Number(u.searchParams.get('page'));
      return state.listFailure||Response.json(state.items);
    }
    assert.equal(u.pathname,'/api/v4/projects/89/merge_requests/3');
    state.reads++;
    if(state.failure)return state.failure;
    return Response.json(mr);
  });
  const setup=await f.call('','POST',input);
  const deliver=(payload=event,secret=setup.secret,status=202)=>f.hook('gitlab/'+setup.id,{'x-gitlab-token':secret},
    JSON.stringify(payload),status);
  return {...f,state,input,project,mr,event,setup,deliver};
}

test('GitLab setup pins the destination, never echoes credentials and maps fork MRs by iid',async t=>{
  const {setup,call,deliver,event,db,state,drain,pulls,mr,input}=await gitlab(t);
  const path='/'+setup.id;
  assert.equal(setup.hook,'https://worker.test/api/scm/hooks/gitlab'+path);
  assert.ok(setup.secret.length>=32);
  const listing=JSON.stringify(await call());
  const stored=db.prepare('SELECT credentials FROM scm_connections').get().credentials;
  for(const value of [setup.secret,input.token])assert.ok(!stored.includes(value)&&!listing.includes(value));
  await call(path,'PATCH',{revision:1,readers:[2],approved:true});
  await deliver(event,'incorrect',401);
  await deliver({...event,object_attributes:{...event.object_attributes,target_project_id:91}});
  await deliver({...event,object_kind:'push'});
  assert.equal((await call()).connections[0].state,'pending');
  assert.equal(state.reads,0);
  await deliver();
  await drain();
  assert.equal((await call()).connections[0].state,'active');
  const [pull]= (await pulls()).pulls;
  assert.equal(pull.url,'https://gitlab.com/acme/web/mobile/-/merge_requests/3');
  assert.equal(pull.author,'dev');
  assert.equal(pull.state,'Draft');
  assert.ok(!Object.hasOwn(pull,'branch'));
  await deliver();
  await drain();
  assert.equal(state.reads,1);
  for(const [i,s] of ['closed','opened','merged'].entries()){
    mr.draft=false;
    mr.state=s;
    await deliver({...event,event_id:i});
    await drain();
    assert.equal((await pulls()).pulls[0].state,['Closed','Open','Merged'][i]);
  }
  mr.title='other-007';
  await deliver({...event,event_id:'edited'});
  await drain();
  assert.equal((await pulls()).pulls.length,0);
});

test('replacement GitLab tokens invalidate old hooks and stale cache, access loss fails closed',async t=>{
  const {setup,env,call,deliver,event,db,state,drain,pulls,input}=await gitlab(t);
  const path='/'+setup.id;
  await deliver();
  await drain();
  await call(path,'PATCH',{revision:2,readers:[2],approved:true});
  assert.equal((await pulls()).pulls.length,1);
  input.token='new-access-token';
  const replacement=await call(path+'/rotate','POST',{...input,revision:3});
  assert.notEqual(replacement.secret,setup.secret);
  await deliver(event,setup.secret,401);
  assert.deepEqual(await pulls(),{enabled:false});
  await deliver({...event,event_id:2},replacement.secret);
  await drain();
  assert.equal((await pulls()).pulls.length,1);
  state.failure=new Response(null,{status:429,headers:{'retry-after':'120'}});
  await deliver({...event,event_id:3},replacement.secret);
  await drain();
  assert.ok(db.prepare('SELECT due FROM scm_pulls').get().due>Date.now()+100000);
  assert.equal((await pulls()).pulls.length,1);
  state.failure=new Response(null,{status:401});
  db.exec('UPDATE scm_pulls SET due=0');
  await refreshDue(env);
  assert.equal((await call()).connections[0].state,'denied');
  assert.deepEqual(await pulls(),{enabled:false});
});

test('malformed GitLab paths and inputs stay local and archive cancels queued work',async t=>{
  const {setup,call,deliver,db,drain,pulls,input}=await gitlab(t);
  for(const path of ['https://other.invalid','demo/../secret','group/%2Fid','a//b','a/b?x=y'])
    await call('','POST',{...input,path},1,400);
  await call('/'+setup.id,'PATCH',{revision:1,readers:[1,2],approved:true});
  await deliver();
  await drain();
  db.exec("UPDATE workspace_lifecycle SET delete_at=9999999999999 WHERE workspace='app'");
  assert.equal(db.prepare('SELECT state FROM scm_connections').get().state,'paused');
  assert.equal(db.prepare('SELECT verified FROM scm_pulls').get().verified,null);
  db.exec("UPDATE workspace_lifecycle SET delete_at=NULL WHERE workspace='app'");
  await call('issues/7/pull-requests','GET',undefined,2,401);
  assert.deepEqual(await pulls(7,1),{enabled:false});
});

test('an item 404 quarantines the cached PR and verifies repository access before retrying',async t=>{
  const {db,call,drain,env,deliver,setup,state,event,pulls}=await gitlab(t);
  await call('/'+setup.id,'PATCH',{revision:1,readers:[2],approved:true});
  await deliver();
  await drain();
  state.failure=new Response(null,{status:404});
  await deliver({...event,event_id:'not-found'});
  await drain();
  assert.deepEqual(await pulls(),{enabled:false});
  await refreshDue(env);
  assert.equal((await call()).connections[0].state,'active');
  assert.equal((await pulls()).pulls.length,0);
  state.failure=null;
  db.exec('UPDATE scm_pulls SET due=0');
  await refreshDue(env);
  assert.equal((await pulls()).pulls.length,1);
});

test('key rollover rewraps a scoped project token and rejects credential substitution',async t=>{
  const {env,deliver,event,drain,db,call,setup}=await gitlab(t);
  const read=()=>db.prepare('SELECT credentials FROM scm_connections').get().credentials;
  const before=read();
  env.SCM_PREVIOUS_CONNECTION_KEY=env.SCM_CONNECTION_KEY;
  env.SCM_CONNECTION_KEY='e'.repeat(64);
  await deliver();
  await drain();
  assert.notEqual(read(),before);
  delete env.SCM_PREVIOUS_CONNECTION_KEY;
  await deliver({...event,event_id:'new-key'});
  await drain();
  assert.equal((await call()).connections[0].state,'active');
  const {unseal}=await import('../server/scm/security.mjs');
  const row=db.prepare('SELECT * FROM scm_connections').get();
  await assert.rejects(unseal(env,{...row,workspace:'web'}));
  await assert.rejects(unseal(env,{...row,id:setup.id+'other'}));
});

test('unavailable providers do not block scheduled work for enabled repositories',async t=>{
  const {env,db,setup,state,deliver,drain}=await gitlab(t);
  await deliver();
  await drain();
  for(let i=0;i<10;i++){
    db.prepare(`INSERT INTO scm_connections(id,workspace,lifecycle,provider,path,state,creator,created,due)
      SELECT ?,workspace,lifecycle,'bitbucket','disabled','active',creator,created,0 FROM scm_connections WHERE id=?`)
      .run('disabled'+i,setup.id);
    db.prepare(`INSERT INTO scm_pulls(workspace,lifecycle,binding,external,due)
      SELECT workspace,lifecycle,?,'999',0 FROM scm_connections WHERE id=?`).run('disabled'+i,setup.id);
  }
  env.SCM_PROVIDERS='gitlab';
  db.prepare('UPDATE scm_pulls SET due=1 WHERE binding=?').run(setup.id);
  state.reads=0;
  await refreshDue(env);
  assert.equal(state.reads,1);
  assert.ok(db.prepare('SELECT synced FROM scm_connections WHERE id=?').get(setup.id).synced);
});

test('deduplicate delivery IDs, keep distinct events and enforce limits before reading the body',async t=>{
  const {env,state,event,drain,setup,hook,db}=await gitlab(t);
  const path='gitlab/'+setup.id;
  const headers={'x-gitlab-token':setup.secret,'x-gitlab-event':'Merge Request Hook','idempotency-key':'original'};
  const raw=JSON.stringify(event);
  await hook(path,{...headers,'x-gitlab-event':'Push Hook'},raw);
  await hook(path,headers,'x'.repeat(1024*1024+1),413);
  assert.equal((db.prepare('SELECT state FROM scm_connections').get()).state,'pending');
  for(let i=0;i<10;i++)await hook(path,headers,JSON.stringify({...event,retry:i}));
  await drain();
  assert.equal(state.reads,1);
  await hook(path,{...headers,'idempotency-key':'different'},raw);
  await drain();
  assert.equal(state.reads,2);
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_receipts').get().n,2);
  db.exec('UPDATE scm_receipts SET expires=0');
  await hook(path,headers,raw);
  await drain();
  assert.equal(state.reads,3);
  env.SCM_HOOK_LIMITER={limit:async({key})=>({success:key!=='gitlab:unknown'})};
  await hook(path,headers,'not-json',429);
  assert.equal(state.reads,3);
});

test('one invalid MR cannot block the next page or partially replace valid issue links',async t=>{
  const {db,env,state,deliver,mr,drain,call,setup,pulls,event}=await gitlab(t);
  await call('/'+setup.id,'PATCH',{revision:1,readers:[2],approved:true});
  const excess=Array.from({length:65},(_,i)=>'APP-'+(i+1)).join(' ');
  state.items=[...Array.from({length:49},()=>({...mr,iid:91,state:'locked'})),{...mr,iid:100,title:excess}];
  await deliver();
  await drain();
  assert.equal((await call()).connections[0].error,'invalid');
  assert.equal(JSON.parse(db.prepare('SELECT cursor FROM scm_connections').get().cursor).number,2);
  state.items=[mr];
  await refreshDue(env);
  assert.equal(state.page,2);
  assert.equal((await pulls()).pulls[0].number,'3');
  mr.title=excess;
  await deliver({...event,event_id:'too-many-keys'});
  await drain();
  assert.equal((await pulls()).pulls[0].title,'APP-007 Fix');
  assert.equal((await pulls(8)).pulls.length,0);
});

for(const status of [401,403,404]){
  test(`empty issue discovery invalidates cached PRs on a provider ${status}`,async t=>{
    const {setup,deliver,drain,db,call,state,pulls}=await gitlab(t);
    await deliver();
    await drain();
    const path='/'+setup.id;
    const {revision}=await call(path,'PATCH',{revision:2,readers:[1,2],approved:true});
    assert.equal((await pulls(7,2)).pulls.length,1);
    assert.deepEqual((await pulls(8,1)).pulls,[]);
    const connection=()=>db.prepare('SELECT * FROM scm_connections').get();
    const {epoch}=connection();
    state.listFailure=new Response(null,{status});
    await call(path+'/sync-issue','POST',{revision,issue:8},1,422);
    const row=connection();
    assert.equal(row.state,'denied');
    assert.equal(row.error,'access');
    assert.equal(row.epoch,epoch+1);
    assert.equal(row.revision,revision+1);
    assert.equal(row.verified,null);
    assert.equal(row.due,null);
    assert.equal(db.prepare('SELECT verified FROM scm_pulls').get().verified,null);
    assert.deepEqual(await pulls(7,2),{enabled:false});
  });
}

test('empty issue discovery preserves Retry-After for manual and scheduled scans',async t=>{
  const {setup,deliver,drain,db,env,call,state,clearLimits}=await gitlab(t);
  await deliver();
  await drain();
  const path='/'+setup.id;
  const {revision}=await call(path,'PATCH',{revision:2,readers:[1],approved:true});
  const sync=status=>call(path+'/sync-issue','POST',{revision,issue:8},1,status);
  db.exec("UPDATE scm_connections SET due=0,lease='old-scan'");
  const scan=()=>db.prepare('SELECT due,error,lease,cursor,attempts FROM scm_connections').get();
  const {cursor}=scan();
  state.listFailure=new Response(null,{status:429,headers:{'Retry-After':'900'}});
  const start=Date.now();
  await sync(429);
  const limited=scan();
  assert.ok(limited.due>=start+900000);
  assert.equal(limited.error,'throttled');
  assert.equal(limited.lease,null);
  assert.equal(limited.cursor,cursor);
  assert.equal(limited.attempts,1);
  const calls=fetch.mock.callCount();
  state.listFailure=null;
  clearLimits();
  await sync(429);
  await call(path+'/sync','POST',{revision},1,409);
  await refreshDue(env);
  assert.equal(fetch.mock.callCount(),calls);
  assert.deepEqual(scan(),limited);
  db.exec('UPDATE scm_connections SET due=0');
  await refreshDue(env);
  assert.ok(fetch.mock.callCount()>calls);
  assert.equal(scan().error,null);
});

test('a newer webhook respects an outstanding provider retry window',async t=>{
  const {db,deliver,drain,state,event,env}=await gitlab(t);
  await deliver();
  await drain();
  state.failure=new Response(null,{status:429,headers:{'retry-after':'900'}});
  await deliver({...event,event_id:'limited'});
  await drain();
  const due=()=>db.prepare('SELECT due,attempts FROM scm_pulls').get();
  const before=due(),reads=state.reads;
  assert.ok(before.due>Date.now()+800000);
  state.failure=null;
  await deliver({...event,event_id:'edited'});
  await drain();
  assert.deepEqual(due(),before);
  assert.equal(state.reads,reads);
  db.exec('UPDATE scm_pulls SET due=1');
  await refreshDue(env);
  assert.equal(state.reads,reads+1);
  assert.equal(due().attempts,0);
});

test('an expired rotation erases the pending credential and preserves access policy until reverified',async t=>{
  const {env,db,call,deliver,setup,input,pulls,drain}=await gitlab(t);
  const path='/'+setup.id;
  await deliver();
  await drain();
  await call(path,'PATCH',{revision:2,readers:[2],approved:true});
  const rotation=await call(path+'/rotate','POST',{...input,revision:3});
  db.exec('UPDATE scm_connections SET expires=1');
  await refreshDue(env);
  const expired=(await call()).connections[0];
  assert.equal(expired.state,'expired');
  assert.deepEqual(expired.readers,[2]);
  assert.equal(db.prepare('SELECT credentials FROM scm_connections').get().credentials,null);
  await deliver(undefined,rotation.secret,401);
  await call(path+'/resume','POST',{revision:expired.revision},1,400);
  assert.deepEqual(await pulls(),{enabled:false});
  const renewed=await call(path+'/rotate','POST',{...input,revision:expired.revision});
  await deliver(undefined,renewed.secret);
  await drain();
  assert.equal((await pulls()).pulls.length,1);
});

test('a disconnect during a managed provider read cannot recreate cached metadata',async t=>{
  const {db,deliver,drain,state,call,event,setup,mr,pulls}=await gitlab(t);
  await deliver();
  await drain();
  await call('/'+setup.id,'PATCH',{revision:2,readers:[2],approved:true});
  const late=Promise.withResolvers();
  state.failure=late.promise;
  await deliver({...event,event_id:'slow-read'});
  assert.ok(db.prepare('SELECT lease FROM scm_pulls').get().lease);
  await call('/'+setup.id,'DELETE',{revision:3});
  late.resolve(Response.json(mr));
  await drain();
  assert.deepEqual(await pulls(),{enabled:false});
  await deliver(undefined,undefined,404);
  for(const table of ['scm_pulls','scm_links','scm_receipts']){
    assert.equal(db.prepare('SELECT count(*) AS n FROM '+table).get().n,0);
  }
});

test('workspace deletion purges bindings and a reused workspace code cannot receive an old hook',async t=>{
  const {db,deliver,call,setup,drain}=await gitlab(t);
  await call('/'+setup.id,'PATCH',{revision:1,readers:[2],approved:true});
  await deliver();
  await drain();
  const lifecycle=()=>db.prepare("SELECT id FROM workspace_lifecycle WHERE workspace='app'").get().id;
  const old=lifecycle();
  db.exec(`UPDATE workspace_lifecycle SET delete_at=1 WHERE workspace='app';
    DELETE FROM issues WHERE workspace='app';
    DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE workspace='app');
    DELETE FROM users WHERE workspace='app';
    DELETE FROM workspaces WHERE code='app';
    INSERT INTO workspaces(code,name,created) VALUES ('app','New app',2);`);
  assert.notEqual(lifecycle(),old);
  await deliver(undefined,undefined,404);
  for(const table of ['scm_pulls','scm_links','scm_connections','scm_audit','scm_receipts']){
    assert.equal(db.prepare('SELECT count(*) AS n FROM '+table).get().n,0);
  }
});

test('a provider redirect suspends the binding without forwarding credentials',async t=>{
  const {call,setup,state,deliver,drain,pulls,event}=await gitlab(t);
  await call('/'+setup.id,'PATCH',{revision:1,readers:[2],approved:true});
  await deliver();
  await drain();
  assert.equal((await pulls()).pulls.length,1);
  state.failure=new Response(null,{status:302,headers:{location:'https://untrusted.invalid/'}});
  await deliver({...event,event_id:'redirect'});
  await drain();
  assert.equal((await call()).connections[0].state,'denied');
  assert.deepEqual(await pulls(),{enabled:false});
});

test('GitLab reports MR rules and only the current source pipeline, with plan-aware fallback',async t=>{
  const {mr,state,call,deliver,pulls,setup,drain,hook,project,db,env}=await gitlab(t);
  const source='a'.repeat(40),older='b'.repeat(40);
  mr.sha=source;
  await call('/'+setup.id,'PATCH',{revision:1,readers:[2],approved:true});
  await deliver();await drain();
  const routes=[];
  let denied=false,success=false;
  state.signal=url=>{
    routes.push(url.pathname);
    assert.ok(url.pathname.startsWith('/api/v4/projects/89/'));
    if(url.pathname.endsWith('/approvals'))return Response.json({iid:3,project_id:89,approved_by:[
      {user:{id:11,name:'Hidden reviewer'}},{user:{id:11}}],approvals_required:1,approved:true});
    if(url.pathname.endsWith('/approval_state'))return denied?new Response(null,{status:403}):
      Response.json({rules:[{approvals_required:2,approved:false}]});
    if(url.pathname.endsWith('/pipelines'))return Response.json([{id:205,project_id:89,sha:older,status:'success'},
      {id:206,project_id:91,sha:source,status:'success'},{id:203,project_id:89,sha:source,status:success?'success':'failed'}]);
    assert.equal(url.pathname,'/api/v4/projects/89/pipelines/203/jobs');
    return Response.json([{pipeline:{id:203,sha:source},status:success?'success':'failed',allow_failure:false},
      {status:'failed',allow_failure:true,commit:{id:source}}]);
  };
  await call('/'+setup.id,'PATCH',{revision:3,signalApproval:true,signals:{reviews:true,checks:true}});
  await drain();
  const {signals}= (await pulls()).pulls[0];
  assert.equal(signals.reviews.approvals,1);
  assert.equal(signals.reviews.required,2);
  assert.equal(signals.reviews.state,'pending');
  assert.equal(signals.checks.url,'https://gitlab.com/acme/web/mobile/-/pipelines/203');
  assert.equal(signals.checks.required,1);
  assert.equal(signals.checks.failed,1);
  assert.equal(signals.checks.state,'failed');
  assert.doesNotMatch(JSON.stringify(signals),/Hidden reviewer/);
  const sent=routes.length;
  const event=async(sha,destination=project)=>{
    await hook('gitlab/'+setup.id,{'x-gitlab-token':setup.secret,'x-gitlab-event':'Pipeline Hook'},
      JSON.stringify({object_kind:'pipeline',project:destination,object_attributes:{sha}}));
    await drain();
  };
  await event(older);
  await event(source,{id:91});
  assert.equal(routes.length,sent);
  success=true;
  await event(source);
  assert.equal((await pulls()).pulls[0].signals.checks.state,'passed');
  denied=true;
  db.exec('UPDATE scm_pulls SET due=1');
  await refreshDue(env);
  await refreshDue(env);
  assert.equal((await pulls()).pulls[0].signals.reviews.state,'approved');
  assert.equal((await pulls()).pulls[0].signals.reviews.required,1);
});

test('GitLab discards unpinned approvals if the MR moves during the provider reads',async t=>{
  const {mr,state,call,deliver,pulls,setup,drain,db}=await gitlab(t);
  mr.sha='b'.repeat(40);
  await call('/'+setup.id,'PATCH',{revision:1,readers:[2],approved:true});
  await deliver();await drain();
  state.signal=url=>{
    if(url.pathname.endsWith('/approvals'))return Response.json({iid:3,project_id:89,approved_by:[{user:{id:11}}]});
    mr.sha='c'.repeat(40);
    return Response.json({rules:[]});
  };
  await call('/'+setup.id,'PATCH',{revision:3,signalApproval:true,signals:{reviews:true,checks:false}});
  await drain();
  const row=(await pulls()).pulls[0];
  assert.equal(row.state,'Draft');
  assert.equal(row.signals.reviews.state,'unavailable');
  assert.equal(db.prepare('SELECT summary FROM scm_signals').get().summary,null);
  assert.ok(db.prepare('SELECT due FROM scm_pulls').get().due<=Date.now());
});

test('GitLab resolves a deployment ID against the bound project and never uses the hook’s short SHA',async t=>{
  const {setup,call,mr,event,deliver,drain,state,project,pulls,db}=await gitlab(t);
  const source='d'.repeat(40);
  Object.assign(mr,{target_branch:'stable',state:'merged',draft:false,sha:source,merged_at:new Date().toISOString()});
  await call('/'+setup.id,'PATCH',{revision:1,readers:[2],approved:true});
  await deliver();await drain();
  await call('scm/workflows','POST',{operation:'policy',connection:setup.id,revision:3,enable:true,approved:true,staging:'uat'});
  await deliver({...event,key:'updated'});await drain();
  assert.equal(db.prepare('SELECT destination FROM scm_pulls').get().destination,'stable');
  const deploy={object_kind:'deployment',project,deployment_id:56,short_sha:source.slice(0,8),status:'success'};
  let sha='f'.repeat(40);
  state.signal=u=>{
    assert.equal(u.pathname,'/api/v4/projects/89/deployments/56');
    return Response.json({id:56,sha,environment:{name:'uat'},status:'success',updated_at:new Date().toISOString()});
  };
  await deliver(deploy);
  assert.equal((await pulls()).pulls[0].deployments,undefined);
  sha=source;
  await deliver(deploy);
  const evidence=(await pulls()).pulls[0].deployments[0];
  assert.equal(evidence.stage,'staging');
  assert.equal(evidence.source,source);
});
