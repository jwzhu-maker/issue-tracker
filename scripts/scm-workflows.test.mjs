import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,source,next,merge} from './scm-workflow-fixture.mjs';
import {reportDeployment} from './report-scm-deployment.mjs';

test('the deployment job example signs the exact bytes accepted by the tracker and keeps retries stable',async t=>{
  const {connect,pull,hook,pulls,db}=await setup(t);
  const c=await connect('bitbucket');
  pull(c);
  const env={SCM_RELEASE_URL:c.url,SCM_RELEASE_SIGNING_KEY:c.signingKey,SCM_RELEASE_SOURCE:source,
    SCM_RELEASE_OUTCOME:'deployed',SCM_RELEASE_OCCURRED:String(Date.now()),SCM_RELEASE_ENVIRONMENT:'QA',
    SCM_RELEASE_ID:'project-21/stage/attempt-1/success'};
  let sent=0;
  const post=async(url,options)=>{
    assert.equal(url.href,c.url);
    assert.equal(options.redirect,'error');
    assert.ok(!options.body.includes(c.signingKey));
    await hook('release/'+c.id,options.headers,options.body);
    sent++;
    return {status:202};
  };
  await reportDeployment(env,post);
  await reportDeployment(env,post);
  assert.equal((await pulls()).pulls[0].deployments[0].outcome,'deployed');
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_receipts').get().n,1);
  for(const [name,value] of [['ID',''],['URL',c.url.replace('https','http')],['URL',c.url+'?a=b'],
    ['SOURCE','abc123'],['OCCURRED','1700000000'],['OUTCOME','unconfirmed'],['SIGNING_KEY','']]){
    await assert.rejects(reportDeployment({...env,['SCM_RELEASE_'+name]:value},post),/SCM_RELEASE/);
  }
  assert.equal(sent,2);
  await assert.rejects(reportDeployment(env,async()=>({status:503})),/HTTP 503/);
});

test('preview uses every selected repository, excludes private metadata and has no workflow side effects',async t=>{
  const {settings,connect,pull,config,preview,db,events,ticket,log}=await setup(t);
  assert.equal((await settings()).writes,false);
  const a=await connect(),b=await connect('bitbucket');
  const empty=await settings({operation:'preview',mode:'suggest',config:config([])},1,400);
  assert.equal(empty.error,'Select at least one repository.');
  const rule=config([a.id,b.id]);
  assert.deepEqual((await preview(rule)).results,[]);
  const first=pull(a);
  const check=async reason=>{
    const {results}=await preview(rule);
    assert.equal(results[0]?.reason,reason);
    assert.doesNotMatch(JSON.stringify(results),/private-group|private title|aaaaaaaaa|test-token/);
  };
  await check('missing');
  const second=pull(b,2,source,'Draft');
  await check('unmerged');
  db.prepare("UPDATE scm_pulls SET snapshot=json_set(snapshot,'$.state','Merged'),destination='test' WHERE id=?").run(second);
  await check('branch');
  db.prepare("UPDATE scm_pulls SET destination='main' WHERE id=?").run(second);
  await check('writeStop');
  db.prepare("UPDATE scm_signals SET source=? WHERE pull=? AND kind='checks'").run(next,first);
  await check('refresh');
  db.prepare("UPDATE scm_signals SET source=?,summary=json_set(summary,'$.state','failed') WHERE pull=? AND kind='checks'").run(source,first);
  await check('checks');
  assert.equal((await preview({...rule,exclude:[7]})).results[0].reason,'excluded');
  assert.equal((await preview({...rule,areas:['General']})).results[0].reason,'excluded');
  assert.equal((await settings()).rules.length,0);
  assert.equal(ticket().version,1);
  assert.equal(log().length+events().length,0);
});

test('project and repository opt-in is independent, versioned and audited, and a stale preview cannot save changes',async t=>{
  const {settings,connect,pull,call,config,preview,save,writes,db}=await setup(t);
  const c=await connect('gitlab',[1,2],null);
  const proposal={operation:'policy',enable:true,connection:c.id,revision:1,disclose:true};
  await settings(proposal,2,403);
  await settings(proposal,1,400);
  await settings({...proposal,approved:true},1,400);
  await settings({...proposal,approved:true,confirmDisclosure:true});
  await settings({...proposal,approved:true,confirmDisclosure:true},1,409);
  await call('/'+c.id,'PATCH',{revision:2,readers:[1,2,4],approved:true,signalApproval:true},1,400);
  const cfg=config([c.id]);
  pull(c);
  const {token}=await preview(cfg);
  await settings({operation:'save',mode:'suggest',config:{...cfg,branches:['other']},token},1,409);
  await settings({operation:'save',mode:'automatic',config:cfg,token},1,409);
  const rule=await save(cfg);
  await writes();
  await settings({operation:'project',writes:false,revision:0},1,409);
  assert.equal((await preview(cfg)).results[0].reason,'ready');
  await settings({operation:'pause',...rule});
  const current=await settings();
  assert.equal(current.rules[0].mode,'paused');
  assert.equal(current.log.find(l=>l.action==='suggest').rule,rule.id);
  assert.doesNotMatch(JSON.stringify(current),/test-token|test-secret|private title/);
  db.exec("UPDATE scm_connections SET readers='[2]'");
  assert.equal((await settings()).rules[0].config,undefined);
  await settings({operation:'preview',config:cfg,mode:'suggest'},1,403);
  await settings(null,3,200);
  assert.deepEqual((await settings(null,3)).rules,[]);
});

test('signed deployments require a mapped environment and exact revision, reject replay and keep rollback distinct',async t=>{
  const {connect,pull,deliver,pulls,preview,config,db}=await setup(t);
  const c=await connect();
  pull(c);
  const current=async()=>(await pulls()).pulls[0].deployments;
  await deliver(c,{},401,'bad key');
  await deliver(c,{},401,c.signingKey,'1700000000');
  await deliver(c,{source:next});
  await deliver(c,{environment:'unknown'});
  assert.equal(await current(),undefined);
  const release={id:'event-1',source:merge,occurred:Date.now()};
  await deliver(c,release);
  await deliver(c,{...release,outcome:'failed',occurred:release.occurred+100});
  assert.deepEqual(await current(),[{stage:'staging',source:merge,outcome:'deployed',occurred:release.occurred}]);
  const rule=config([c.id],{trigger:'staging'});
  assert.equal((await preview(rule)).results[0].state,'eligible');
  await deliver(c,{outcome:'rolled_back',occurred:release.occurred+20});
  await deliver(c,{occurred:release.occurred+10});
  assert.equal((await current())[0].outcome,'rolled_back');
  assert.equal((await preview(rule)).results[0].reason,'rollback');
  await deliver(c,{environment:'Live',outcome:'failed'});
  assert.equal((await current()).length,2);
  db.exec("UPDATE scm_connections SET state='paused',epoch=epoch+1");
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_releases').get().n,0);
  assert.equal(db.prepare('SELECT head FROM scm_pulls').get().head,null);
  await deliver(c,{},401);
});

test('no public change before owner disclosure or project opt-in, and decisions are browser-only',async t=>{
  const {connect,config,pull,save,action,top,settings,writes,ticket,log,events,env,tokens}=await setup(t);
  const a=await connect('gitlab',[1,2],{disclose:false});
  pull(a);
  await save(config([a.id]));
  await writes();
  const row=await top();
  assert.equal(row.reason,'disclosure');
  await action({...row,operation:'apply',comment:'Done'},2,409);
  await action({...row,operation:'apply',comment:'Done'},4,403);
  const {api}=await import('../server/api.mjs');
  const request=new Request('https://tracker.test/api/v2/issues/7/workflows?workspace=app',{method:'POST',
    headers:{authorization:'Bearer '+tokens[2],origin:'https://tracker.test'},body:JSON.stringify({...row,operation:'apply'})});
  assert.ok([401,403].includes((await api(request,env,{})).status));
  assert.equal(log().length+events().length,0);
  await action({...row,operation:'dismiss'});
  assert.equal((await top()).state,'dismissed');
  assert.equal(ticket().version,1);
  assert.equal(events().length,0);
  assert.equal(log()[0].action,'dismiss');
  assert.equal((await settings()).log[0].actor,'User 2');
});

test('the same change on two issues requires a separate confirmation for each issue',async t=>{
  const {connect,config,pull,save,writes,top,pulls,call,db}=await setup(t);
  const c=await connect();
  db.prepare("INSERT INTO scm_links(issue,pull,code) SELECT id,?,'app' FROM issues WHERE workspace='app' AND number=8")
    .run(pull(c));
  await writes();await save(config([c.id]));
  const first=await top(),second=(await pulls(8)).workflows[0];
  assert.ok(first.canApply&&second.canApply);
  assert.equal(first.version,second.version);
  const apply=(row,status)=>call('issues/8/workflows','POST',{...row,operation:'apply',comment:'Fix for issue 8.'},2,status);
  await apply(first,409);
  assert.equal(db.prepare('SELECT count(*) AS n FROM events').get().n,0);
  await apply(second,200);
  assert.equal((await top()).state,'eligible');
  assert.equal((await pulls(8)).workflows[0].state,'applied');
});

test('a member must supply the fix note, one revision wins, undo restores the previous status and build exactly once',async t=>{
  const {connect,config,pull,save,writes,action,top,ticket,db,events,log}=await setup(t);
  const c=await connect();
  pull(c);
  db.exec("UPDATE issues SET fixed_in_build_version='old-build' WHERE workspace='app'");
  await writes();await save(config([c.id]));
  const row=await top();
  assert.equal(row.canApply,true);
  await action({...row,operation:'apply'},2,400);
  const apply={...row,operation:'apply',comment:'Handle a missing contact record.'};
  await action(apply);
  await action(apply,2,409);
  assert.equal(ticket().status,'Fixed');
  assert.equal(ticket().fixed_in_build_version,null);
  assert.equal(events().length,1);
  assert.equal(events()[0].actor_id,2);
  assert.match(events()[0].comment,/Project workflow #1 v1/);
  assert.doesNotMatch(events()[0].comment,/private|gitlab|group|aaaaaaaa/i);
  assert.equal(log()[0].action,'apply');
  const applied=await top();
  assert.equal(applied.canUndo,true);
  assert.equal(applied.undoTarget,'Open');
  await action({...applied,operation:'undo'});
  assert.equal(ticket().status,'Open');
  assert.equal(ticket().fixed_in_build_version,'old-build');
  assert.equal(ticket().version,3);
  assert.deepEqual(log().map(a=>a.action),['apply','undo']);
  assert.equal(events().length,2);
  assert.equal((await top()).state,'undone');
  await action({...applied,operation:'undo'},2,409);
});

test('handoff, workflow order, disabled providers and intervening edits remain authoritative',async t=>{
  const {env,db,connect,pull,config,save,top,suggestions,action,writes,ticket,issue}=await setup(t);
  const c=await connect();
  pull(c);
  await save(config([c.id]));
  await writes();
  db.exec(`INSERT INTO workspace_work_areas(workspace,project_type,handoff_rule)
    VALUES('app','Software engineering',1) ON CONFLICT(workspace) DO UPDATE SET handoff_rule=1`);
  assert.equal((await top()).reason,'handoff');
  db.prepare("UPDATE issues SET assignee_id=2,version=version+1 WHERE id=?").run(issue);
  assert.equal((await top()).canApply,true);
  assert.equal((await top(1)).reason,'handoff');
  const body={...await top(),operation:'apply',comment:'Done.'};
  env.SCM_PROVIDERS='github';
  assert.equal((await suggestions()).length,0);
  await action(body,2,403);
  delete env.SCM_PROVIDERS;
  env.SCM_WORKFLOW_WRITES='false';
  await action(body,2,409);
  delete env.SCM_WORKFLOW_WRITES;
  db.exec(`UPDATE workspace_work_areas SET statuses='["Open","In progress","Closed"]',revision=revision+1 WHERE workspace='app'`);
  assert.equal((await top()).reason,'order');
  await action(body,2,409);
  db.exec("UPDATE workspace_work_areas SET statuses=NULL,revision=revision+1 WHERE workspace='app'");
  await action({...body,...await top()});
  const fixed=await top(1);
  assert.equal(fixed.canUndo,true);
  db.prepare("UPDATE issues SET priority='Low',version=version+1 WHERE id=?").run(issue);
  await action({...fixed,operation:'undo'},1,409);
  assert.equal((await top()).canUndo,false);
  assert.equal(ticket().status,'Fixed');
});

test('the write predicate fences a permission loss, an unrelated edit, a new link, a rerun and a rule pause after evaluation',async t=>{
  for(const change of ['permission','edit','link','rerun','pause','session']){
    const {env,db,connect,config,pull,save,writes,top,action,ticket,events,log}=await setup(t);
    const c=await connect();
    pull(c);
    await save(config([c.id]));await writes();
    const request={...await top(),operation:'apply',comment:'Corrected truncation.'};
    const batch=env.DB.batch;
    let fired=false;
    env.DB.batch=queries=>{
      if(!fired&&queries.length===3){
        fired=true;
        if(change==='permission')db.exec("UPDATE scm_connections SET readers='[1]'");
        if(change==='edit')db.exec("UPDATE issues SET version=version+1 WHERE workspace='app'");
        if(change==='link')pull(c,2,next,'Draft');
        if(change==='rerun')db.exec("UPDATE scm_signals SET error='refreshing' WHERE kind='checks'");
        if(change==='pause')db.exec("UPDATE scm_rules SET mode='paused',revision=revision+1");
        if(change==='session')db.exec('DELETE FROM sessions WHERE user_id=2');
      }
      return batch(queries);
    };
    await action(request,2,409);
    assert.ok(fired,change);
    assert.equal(ticket().status,'Open');
    assert.equal(events().length+log().length,0);
  }
});

test('a verified release may suggest Fixed, then rollback prompts review without reopening or disclosing release data',async t=>{
  const {connect,deliver,config,pull,save,top,writes,action,ticket,events}=await setup(t);
  const c=await connect();
  pull(c);
  await save(config([c.id],{trigger:'production'}));await writes();
  assert.equal((await top()).reason,'release');
  await deliver(c,{environment:'Live'});
  const row=await top();
  await action({...row,operation:'apply',comment:'Fixed the display calculation.'});
  await deliver(c,{environment:'Live',outcome:'rolled_back',occurred:Date.now()+1});
  assert.equal((await top()).state,'review');
  assert.equal(ticket().status,'Fixed');
  assert.equal(events().length,1);
});

test('a rollback invalidates a merge suggestion and asks for human review after application',async t=>{
  const {connect,deliver,config,pull,save,top,writes,action,ticket,events}=await setup(t);
  const c=await connect();
  pull(c);await save(config([c.id]));await writes();
  const before=await top(),now=Date.now();
  await deliver(c,{outcome:'rolled_back',occurred:now});
  assert.equal((await top()).reason,'rollback');
  await action({...before,operation:'apply',comment:'Saved earlier'},2,409);
  await deliver(c,{occurred:now+10});
  await action({...await top(),operation:'apply',comment:'Retested on staging'});
  await deliver(c,{outcome:'rolled_back',occurred:now+20});
  assert.equal((await top()).state,'review');
  assert.equal(ticket().status,'Fixed');
  assert.equal(events().length,1);
});

test('deployment approvals require an active approver and signing keys survive site key rollover',async t=>{
  const {connect,pull,deliver,env,db,pulls}=await setup(t);
  const c=await connect();
  pull(c);
  const envelope=()=>db.prepare('SELECT secret FROM scm_policies').get().secret;
  const first=envelope();
  env.SCM_PREVIOUS_CONNECTION_KEY=env.SCM_CONNECTION_KEY;
  env.SCM_CONNECTION_KEY='12'.repeat(32);
  await deliver(c,{},401,'incorrect');
  assert.equal(envelope(),first);
  await deliver(c);
  assert.notEqual(envelope(),first);
  assert.ok(!envelope().includes(c.signingKey));
  delete env.SCM_PREVIOUS_CONNECTION_KEY;
  await deliver(c,{environment:'Live'});
  assert.equal((await pulls()).pulls[0].deployments.length,2);
  db.exec("UPDATE users SET role='reporter' WHERE id=1");
  await deliver(c,{outcome:'rolled_back'},401);
  assert.equal((await pulls()).pulls[0].deployments,undefined);
  db.exec("UPDATE users SET role='admin' WHERE id=1");
  assert.equal(db.prepare("SELECT count(*) AS n FROM scm_releases").get().n,0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM scm_policies").get().n,0);
  assert.equal(db.prepare("SELECT reason FROM scm_actions WHERE action='revoke'").get().reason,'authority');
  await deliver(c,{},401);
});

test('undoing a resolution uses the ordinary assignee alert once and keeps private evidence out of mail',async t=>{
  const {db,env,connect,config,pull,save,writes,action,top,issue,drain}=await setup(t);
  const deliveries=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    deliveries.push({url,body:JSON.parse(options.body),key:options.headers['Idempotency-Key']});
    return Response.json({id:'mail-test'});
  });
  Object.assign(env,{RESEND_API_KEY:'fixture',WORKSPACE_EMAIL_FROM:'tracker@example.invalid'});
  const c=await connect();
  pull(c);
  db.prepare('UPDATE issues SET assignee_id=4 WHERE id=?').run(issue);
  await save(config([c.id]));await writes();
  await action({...await top(),operation:'apply',comment:'Release completed.'});
  await drain();
  assert.equal(deliveries.length,0);
  const undo={...await top(),operation:'undo'};
  await action(undo);
  await action(undo,2,409);
  await drain();
  assert.equal(deliveries.length,1);
  assert.deepEqual(deliveries[0].body.to,['member4@test.example']);
  assert.match(deliveries[0].body.subject,/Issue reopened/);
  assert.equal(deliveries[0].key,'issue-alert/app7/3');
  assert.doesNotMatch(JSON.stringify(deliveries),/private-group|private title|Release to QA|aaaaaaa|gitlab/);
});

test('disconnect removes the whole dependent rule without narrowing it or trapping the project at its rule limit',async t=>{
  const {connect,call,pull,config,save,settings,writes,top,ticket}=await setup(t);
  const a=await connect(),b=await connect('bitbucket');
  pull(a);pull(b);
  await writes();
  const independent=await save(config([a.id]));
  for(let i=1;i<8;i++)await save(config([a.id,b.id],{name:'Both '+i}));
  assert.equal((await settings()).rules.length,8);
  await call('/'+b.id,'DELETE',{revision:2});
  assert.deepEqual((await settings()).rules.map(row=>row.id),[independent.id]);
  assert.equal((await top()).rule,independent.id);
  const next=await save(config([a.id],{name:'Staging',trigger:'staging'}));
  assert.ok(next.id>8);
  assert.equal(ticket().version,1);
});

test('merge suggestions identify only pending requests in the authorized rule scope',async t=>{
  const {connect,pull,config,save,preview,suggestions,db}=await setup(t);
  const a=await connect('gitlab',[1,2,4]),b=await connect('bitbucket');
  pull(a,1);
  const open=pull(a,2,source,'Open','release');
  pull(b,2,source,'Draft','main');
  const rule=config([a.id,b.id],{branches:['main','release']});
  assert.equal((await preview(rule)).results[0].pendingMerges,undefined);
  await save(rule);
  assert.deepEqual(await suggestions(4),[]);
  const [row]=await suggestions();
  assert.equal(row.reason,'unmerged');
  assert.equal(row.state,'blocked');
  assert.deepEqual(row.pendingMerges.sort((x,y)=>x.provider.localeCompare(y.provider)),[
    {provider:'bitbucket',repository:'group/bitbucket',number:'2',state:'Draft',destination:'main'},
    {provider:'gitlab',repository:'group/gitlab',number:'2',state:'Open',destination:'release'},
  ]);
  assert.doesNotMatch(JSON.stringify(row),/private title|aaaaaaaa|test-token/);
  db.prepare("UPDATE scm_pulls SET destination='unrelated' WHERE id=?").run(open);
  const [retarget]=await suggestions();
  assert.equal(retarget.pendingMerges.find(r=>r.provider==='gitlab').destination,null);
  assert.deepEqual(retarget.allowedBranches,['main','release']);
  db.prepare('UPDATE scm_pulls SET verified=1 WHERE id=?').run(open);
  assert.equal((await suggestions())[0].pendingMerges,undefined);
});

test('reporter assignment uses ordinary handoff history and restores the original member on undo',async t=>{
  const {db,issue,connect,pull,config,preview,save,writes,top,action,ticket,events,log}=await setup(t);
  const c=await connect();
  pull(c);
  db.prepare('UPDATE issues SET assignee_id=2 WHERE id=?').run(issue);
  const rule=config([c.id],{targetAssignee:'reporter'});
  await writes();
  assert.equal((await preview(rule)).results[0].targetAssignee,'User 1');
  assert.equal(ticket().assignee_id,2);
  await save(rule);
  const suggestion=await top();
  assert.equal(suggestion.targetAssignee,'User 1');
  const saved=await action({...suggestion,operation:'apply',comment:'Verified.',assignee_id:4});
  assert.equal(saved.version,3);
  assert.equal(ticket().assignee_id,1);
  assert.equal(ticket().assigned_at,ticket().updated);
  assert.deepEqual(events().map(e=>[e.version,e.kind,e.status]),[[2,'status','Fixed'],[3,'triage','Fixed']]);
  assert.equal(events()[1].comment,'Assignee: User 2 → User 1');
  assert.equal(log()[0].previous_assignee,2);
  assert.equal(log()[0].target_assignee,1);
  const undo=await top();
  assert.equal(undo.undoAssignee,'User 2');
  await action({...undo,operation:'undo'});
  assert.equal(ticket().assignee_id,2);
  assert.equal(ticket().status,'Open');
  assert.equal(ticket().version,5);
  assert.equal(events()[2].comment,'Assignee: User 1 → User 2');
});

test('PR author mapping validates provider and project membership and blocks unresolved or conflicting authors',async t=>{
  const {db,connect,pull,config,preview,settings,save,writes,top,action,ticket,events}=await setup(t);
  const c=await connect();
  pull(c);
  const mapping={provider:'gitlab',login:'DeVeloper',member:4};
  const cfg=config([c.id],{targetAssignee:'author',authors:[mapping,{...mapping,login:'other',member:2}]});
  for(const patch of [{targetAssignee:'other'},{authors:[]},{authors:[{...mapping,member:3}]},
    {authors:[mapping,{...mapping,login:'developer'}]},{authors:[{...mapping,provider:'github'}]}])
    await settings({operation:'preview',mode:'suggest',config:{...cfg,...patch}},1,400);
  await writes();
  const {token,results}=await preview(cfg);
  assert.equal(results[0].targetAssignee,'User 4');
  await settings({operation:'save',mode:'suggest',config:{...cfg,authors:[mapping]},token},1,409);
  await save(cfg);
  const second=pull(c,2);
  const setAuthor=login=>db.prepare("UPDATE scm_pulls SET snapshot=json_set(snapshot,'$.author',?) WHERE id=?").run(login,second);
  const ready=await top();
  assert.equal(ready.targetAssignee,'User 4');
  for(const login of ['other','unknown','Deleted user']){
    setAuthor(login);
    assert.equal((await top()).reason,'author');
    await action({...ready,operation:'apply',comment:'Verified.'},2,409);
  }
  setAuthor('developer');
  db.exec('UPDATE users SET blocked=1 WHERE id=4');
  assert.equal((await top()).canApply,false);
  db.exec('UPDATE users SET blocked=0 WHERE id=4');
  await action({...await top(),operation:'apply',comment:'Verified.'});
  assert.equal(ticket().assignee_id,4);
  assert.equal(events()[0].comment,'Assignee: Unassigned → User 4');
  assert.doesNotMatch(JSON.stringify(events()),/developer|gitlab/i);
  const undo=await top();
  assert.equal(undo.undoAssignee,null);
  await action({...undo,operation:'undo'});
  assert.equal(ticket().assignee_id,null);
  assert.equal(ticket().assigned_at,null);
});

test('assignment is guarded through commit and does not add an event for an unchanged assignee',async t=>{
  const {db,env,connect,pull,config,save,writes,top,action,ticket,events,issue}=await setup(t);
  const c=await connect();
  pull(c);
  db.prepare('UPDATE issues SET reporter_id=4 WHERE id=?').run(issue);
  await writes();
  await save(config([c.id],{targetAssignee:'reporter'}));
  const request={...await top(),operation:'apply',comment:'Done.'};
  const batch=env.DB.batch;
  env.DB.batch=queries=>{
    if(queries.length===4)db.exec('UPDATE users SET pending=1 WHERE id=4');
    return batch(queries);
  };
  await action(request,2,409);
  env.DB.batch=batch;
  assert.equal((await top()).reason,'reporter');
  assert.equal(ticket().status,'Open');
  assert.equal(events().length,0);
  db.exec('UPDATE users SET pending=0 WHERE id=4');
  db.prepare('UPDATE issues SET assignee_id=4,assigned_at=1 WHERE id=?').run(issue);
  await action({...request,...await top()});
  assert.equal(ticket().assigned_at,1);
  assert.equal(events().length,1);
  assert.equal(ticket().version,2);
});

test('dismissing an assignment suggestion leaves both fields and history alone',async t=>{
  const {connect,pull,config,save,writes,top,action,ticket,events}=await setup(t);
  const c=await connect();
  pull(c);
  await writes();
  await save(config([c.id],{targetAssignee:'reporter'}));
  await action({...await top(),operation:'dismiss'});
  const dismissed=await top();
  assert.equal(dismissed.state,'dismissed');
  assert.equal(dismissed.targetAssignee,undefined);
  assert.equal(ticket().assignee_id,null);
  assert.equal(ticket().status,'Open');
  assert.equal(events().length,0);
});

test('handoff allows the incoming or outgoing assignee to act but not an unrelated reader',async t=>{
  for(const previous of [null,4,2]){
    const {db,connect,pull,config,preview,save,writes,top,action,issue,ticket,events}=await setup(t);
    const c=await connect('gitlab',[1,2,4]);
    pull(c);
    db.exec(`INSERT INTO workspace_work_areas(workspace,project_type,handoff_rule)
      VALUES('app','Software engineering',1) ON CONFLICT(workspace) DO UPDATE SET handoff_rule=1`);
    db.prepare("UPDATE issues SET assignee_id=?,status='In progress' WHERE id=?").run(previous,issue);
    const assignment=previous===2?{targetAssignee:'reporter'}:
      {targetAssignee:'author',authors:[{provider:'gitlab',login:'developer',member:2}]};
    const rule=config([c.id],assignment);
    await writes();
    assert.equal((await preview(rule)).results[0].reason,previous===2?'ready':'handoff');
    await save(rule);
    const blocked=await top(previous===2?4:1);
    assert.equal(blocked.reason,'handoff');
    assert.equal(blocked.canApply,false);
    const apply=await top();
    assert.equal(apply.canApply,true);
    await action({...apply,operation:'apply',comment:'Verified.'});
    assert.equal(ticket().assignee_id,previous===2?1:2);
    assert.equal(events()[0].kind,previous===2?'status':'triage');
    const undo=await top();
    assert.equal(undo.canUndo,true);
    await action({...undo,operation:'undo'});
    assert.equal(ticket().assignee_id,previous);
    assert.equal(ticket().status,'In progress');
  }
});
