import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fixture,githubFixture,sign} from './scm-fixture.mjs';
import {refreshDue} from '../server/scm/index.mjs';

const first='a'.repeat(40),second='b'.repeat(40);
const both={reviews:true,checks:true},neither={reviews:false,checks:false};
test('upgrading an active Phase 1 repository preserves grants, snapshots and backoff without opting in',async t=>{
  const {db,call,pulls}=await fixture(t,52);
  const lifecycle=db.prepare("SELECT id FROM workspace_lifecycle WHERE workspace='app'").get().id;
  const id=crypto.randomUUID(),now=Date.now();
  db.prepare(`INSERT INTO scm_connections(id,workspace,lifecycle,provider,path,repository,readers,state,creator,created,verified)
    VALUES (?,'app',?,'gitlab','group/team','91','[2]','active',1,?,?)`).run(id,lifecycle,now,now);
  db.prepare(`INSERT INTO scm_audit(workspace,connection,actor,action,created,readers)
    VALUES('app',?,1,'share',?,'[2]')`).run(id,now);
  const old={title:'APP-007',provider:'GitLab',number:'7',state:'Open',url:'https://gitlab.com/group/team/-/merge_requests/7'};
  const link=db.prepare(`INSERT INTO scm_pulls(workspace,lifecycle,binding,external,snapshot,verified,due,attempts)
    VALUES ('app',?,?,'7',?,?,?,2) RETURNING id`).get(lifecycle,id,JSON.stringify(old),now,now+1800000);
  db.prepare(`INSERT INTO scm_links(issue,pull,code) SELECT id,?,'app' FROM issues WHERE workspace='app' AND number=7`).run(link.id);
  db.exec(await readFile('drizzle/0053_scm_signals.sql','utf8'));
  db.exec(await readFile('drizzle/0054_issue_links_and_views.sql','utf8'));
  db.exec(await readFile('drizzle/0055_scm_workflows.sql','utf8'));
  const list=await call();
  assert.deepEqual(list.connections[0].signals,neither);
  assert.equal(list.audit[0].signals,null);
  assert.deepEqual(list.connections[0].readers,[2]);
  assert.deepEqual((await pulls()).pulls,[{...old,verified:now}]);
  assert.deepEqual(await pulls(7,1),{enabled:false});
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_signals').get().n,0);
  assert.equal(db.prepare('SELECT due FROM scm_pulls').get().due,now+1800000);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
});
async function enabled(t){
  const f=await githubFixture(t);
  const {drain,hook,env,state,call,start,activate,pulls}=f;
  state.pr.head.sha=first;
  const {id,revision}=await activate(await start());
  const path='/'+id;
  await call(path,'PATCH',{revision,readers:[2],approved:true});
  const read=async()=>(await pulls()).pulls[0];
  const data={requests:[],votes:[{user:{id:5,login:'Private Person'},state:'APPROVED',commit_id:first,body:'review content'}],
    conclusion:'success',context:'success'};
  state.signal=async url=>{
    data.requests.push(url.pathname);
    assert.equal(url.searchParams.get('per_page'),'100');
    const endpoint=url.pathname.split('/').at(-1);
    if(endpoint==='reviews'){
      if(data.delay)return data.delay();
      if(data.error)return new Response(null,{status:data.error,headers:data.error===429?{'Retry-After':'400'}:{}});
      return Response.json(data.votes);
    }
    const sha=url.pathname.split('/').at(-2);
    assert.equal(sha,state.pr.head.sha);
    const run={status:'completed',conclusion:data.conclusion,head_sha:sha,check_suite:{id:12},details_url:'https://other.invalid'};
    if(endpoint==='check-runs')return Response.json({total_count:1,check_runs:[run]});
    if(endpoint==='check-suites'){
      const suites=[{...run,id:12,...data.suite},...(data.idle??[]).map((suite,i)=>({head_sha:sha,id:20+i,conclusion:null,...suite}))];
      return Response.json({total_count:suites.length,check_suites:suites});
    }
    assert.equal(endpoint,'status');
    return Response.json({sha,state:data.combined,total_count:1,statuses:[{state:data.context,context:'ci',target_url:'javascript:bad'}]});
  };
  const deliver=async(type,event,delivery=crypto.randomUUID())=>{
    const body=JSON.stringify({installation:{id:102},repository:state.repo,...event});
    await hook('github',{'x-github-event':type,'x-github-delivery':delivery,
      'x-hub-signature-256':sign(env.GITHUB_WEBHOOK_SECRET,body)},body);
  };
  const settings=async(signals=both,rev=3)=>{
    await call(path,'PATCH',{revision:rev,signals,signalApproval:true});
    await drain();
  };
  return {...f,settings,path,deliver,data,read};
}

test('a scheduled PR refresh verifies a new commit in the same run when slots are free',async t=>{
  const {settings,read,db,env,state,data}=await enabled(t);
  await settings();
  state.pr.head.sha=second;
  data.conclusion='failure';
  db.exec('UPDATE scm_pulls SET due=0');
  await refreshDue(env);
  const {signals}=await read();
  assert.equal(signals.checks.source,second);
  assert.equal(signals.checks.state,'failed');
  assert.equal(signals.reviews.source,second);
  assert.equal(signals.reviews.state,'outdated');
  assert.ok(signals.reviews.verified&&signals.checks.verified);
});

test('a workflow fallback refreshes only one due signal per run for opted-in projects',async t=>{
  const {settings,db,env}=await enabled(t);
  await settings();
  db.exec('UPDATE scm_signals SET due=0,summary=NULL,verified=NULL');
  const verified=()=>db.prepare('SELECT count(verified) AS n FROM scm_signals').get().n;
  await refreshDue(env,{fallback:true});
  assert.equal(verified(),0);
  db.exec(`INSERT INTO scm_projects VALUES('app',1,1,1);
    INSERT INTO scm_rules VALUES(1,'app','automatic',1,1,'{}',1)`);
  env.SCM_WORKSPACES='web';
  await refreshDue(env,{fallback:true});
  assert.equal(verified(),0);
  delete env.SCM_WORKSPACES;
  await refreshDue(env,{fallback:true});
  assert.equal(verified(),1);
  await refreshDue(env,{fallback:true});
  assert.equal(verified(),2);
});

test('older queued work keeps its slot when a new head needs both reviews and checks',async t=>{
  const {settings,db,env,state,read}=await enabled(t);
  await settings();
  const older=db.prepare(`INSERT INTO scm_pulls(workspace,lifecycle,binding,external,snapshot,verified,due)
    SELECT workspace,lifecycle,binding,'42',json_set(snapshot,'$.number','42'),verified,due FROM scm_pulls
    RETURNING id`).get();
  db.prepare("INSERT INTO scm_signals(pull,kind,source,due) VALUES (?,'reviews',?,0)").run(older.id,first);
  state.pr.head.sha=second;
  db.exec("UPDATE scm_pulls SET due=0 WHERE external='41'");
  await refreshDue(env);
  assert.ok(db.prepare('SELECT verified FROM scm_signals WHERE pull=?').get(older.id).verified);
  const results=Object.values((await read()).signals);
  assert.equal(results.filter(s=>s.verified).length,1);
  assert.equal(results.filter(s=>s.state==='pending'&&!s.verified).length,1);
  await refreshDue(env);
  assert.ok(Object.values((await read()).signals).every(s=>s.verified));
});

test('Sync now processes a changed head and picks up pending results even without a PR change',async t=>{
  const {settings,read,db,call,path,drain,state,clearLimits}=await enabled(t);
  await settings();
  state.pr.head.sha=second;
  state.pr.updated_at=new Date().toISOString();
  const sync=async revision=>{
    clearLimits();
    await call(path+'/sync','POST',{revision});
    await drain();
  };
  await sync(4);
  const {signals}=await read();
  assert.equal(signals.checks.source,second);
  assert.equal(signals.checks.state,'passed');
  assert.equal(signals.reviews.state,'outdated');
  assert.equal((await call()).connections[0].scanning,0);
  const reads=state.reads;
  state.pr.updated_at=new Date(Date.now()-60000).toISOString();
  db.exec('UPDATE scm_signals SET due=0,summary=NULL,verified=NULL');
  await sync(5);
  assert.equal(state.reads,reads);
  assert.equal((await read()).signals.checks.state,'passed');
  assert.equal((await read()).signals.reviews.state,'outdated');
});

test('Sync now respects retry deadlines and in-flight checks for an unchanged PR',async t=>{
  const {settings,db,call,path,drain,state,data}=await enabled(t);
  await settings();
  state.pr.updated_at=new Date(Date.now()-60000).toISOString();
  const before=data.requests.length;
  db.prepare("UPDATE scm_signals SET due=?,attempts=1,error='throttled' WHERE kind='reviews'").run(Date.now()+60000);
  db.prepare("UPDATE scm_signals SET due=?,lease='busy' WHERE kind='checks'").run(Date.now()+60000);
  await call(path+'/sync','POST',{revision:4});
  await drain();
  assert.equal(data.requests.length,before);
  assert.equal(db.prepare("SELECT lease FROM scm_signals WHERE kind='checks'").get().lease,'busy');
});

test('optional reviews and CI require separate owner consent and never expand Phase 1 access',async t=>{
  const {call,read,pulls,path,data,settings,env,db}=await enabled(t);
  assert.equal((await read()).signals,undefined);
  assert.deepEqual((await call()).connections[0].signals,neither);
  await call(path,'PATCH',{revision:3,signals:both,approved:true},1,400);
  await call(path,'PATCH',{revision:3,signals:both,signalApproval:true},2,403);
  await call(path,'PATCH',{revision:3,signals:{reviews:'yes',checks:false},signalApproval:true},1,400);
  env.SCM_SIGNALS='reviews';
  await call(path,'PATCH',{revision:3,signals:both,signalApproval:true},1,400);
  await settings({reviews:true,checks:false});
  assert.equal(data.requests.length,1);
  const pr=await read();
  assert.equal(pr.signals.reviews.approvals,1);
  assert.equal(pr.signals.reviews.state,'approved');
  assert.equal(pr.signals.checks,undefined);
  assert.deepEqual(await pulls(7,1),{enabled:false});
  assert.deepEqual(await pulls(7,3),{enabled:false});
  await call(path,'PATCH',{revision:4,readers:[1,2],approved:true},1,400);
  await call(path,'PATCH',{revision:3,signals:neither},1,409);
  assert.deepEqual((await call()).audit[0].signals,{reviews:true,checks:false});
  env.SCM_SIGNALS='';
  assert.equal((await read()).signals,undefined);
  await call(path,'PATCH',{revision:4,signals:neither});
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_signals').get().n,0);
  assert.equal(db.prepare("SELECT version FROM issues WHERE workspace='app' AND number=7").get().version,1);
});

test('GitHub counts the latest vote per person and rechecks reruns only on the subscribed head',async t=>{
  const {settings,read,data,deliver,drain,state,db}=await enabled(t);
  data.votes.push({user:{id:5},state:'COMMENTED',commit_id:first},{user:{id:6},state:'CHANGES_REQUESTED',commit_id:first});
  await settings();
  let result=await read();
  assert.equal(result.signals.reviews.state,'changes_requested');
  assert.equal(result.signals.reviews.approvals,1);
  assert.equal(result.signals.checks.state,'passed');
  assert.equal(result.signals.checks.total,2);
  assert.doesNotMatch(JSON.stringify(result),/Private Person|review content|other.invalid|javascript:/);
  assert.doesNotMatch(db.prepare('SELECT group_concat(summary) AS s FROM scm_signals').get().s,/Private Person|review content|other.invalid/);
  data.votes.push({user:{id:6},state:'DISMISSED',commit_id:first});
  await deliver('pull_request_review',{action:'dismissed',pull_request:state.pr});
  await drain();
  assert.equal((await read()).signals.reviews.state,'approved');
  const before=data.requests.length;
  await deliver('check_suite',{check_suite:{head_sha:second}});
  await deliver('status',{sha:first,repository:{id:500}});
  await drain();
  assert.equal(data.requests.length,before);
  data.conclusion='failure';
  await deliver('check_run',{check_run:{head_sha:first}},'same-delivery');
  await drain();
  assert.equal((await read()).signals.checks.state,'failed');
  assert.equal((await read()).signals.checks.failed,1);
  const calls=data.requests.length;
  await deliver('check_run',{check_run:{head_sha:first}},'same-delivery');
  await drain();
  assert.equal(data.requests.length,calls);
  data.conclusion='cancelled';
  await deliver('check_suite',{check_suite:{head_sha:first}});
  await drain();
  assert.equal((await read()).signals.checks.state,'cancelled');
  data.conclusion='success';
  data.context='pending';
  await deliver('status',{sha:first});
  await drain();
  assert.equal((await read()).signals.checks.state,'pending');
});

test('a rerun cannot appear green while its suite or combined status has moved ahead of successful jobs',async t=>{
  const {settings,read,data,deliver,drain}=await enabled(t);
  data.suite={status:'queued',conclusion:null};
  await settings();
  const result=async()=>(await read()).signals.checks;
  assert.equal((await result()).state,'pending');
  assert.equal((await result()).total,2);
  data.suite={status:'completed',conclusion:'failure'};
  await deliver('check_suite',{check_suite:{head_sha:first}});
  await drain();
  assert.equal((await result()).state,'failed');
  assert.equal((await result()).total,2);
  data.suite=undefined;
  data.combined='pending';
  await deliver('status',{sha:first});
  await drain();
  assert.equal((await result()).state,'pending');
  data.combined='success';
  data.conclusion='skipped';
  await deliver('check_run',{check_run:{head_sha:first}});
  await drain();
  assert.equal((await result()).state,'passed');
  assert.equal((await result()).passed,1);
  assert.equal((await result()).skipped,1);
});

test('suites that GitHub opens for apps without any runs do not hold back a finished build',async t=>{
  const {settings,read,data,deliver,drain}=await enabled(t);
  const idle=slug=>({app:{slug},status:'queued',latest_check_runs_count:0});
  const reread=async()=>{
    await deliver('check_suite',{check_suite:{head_sha:first}});
    await drain();
    return (await read()).signals.checks;
  };
  data.idle=[idle('vercel'),idle('codecov')];
  await settings();
  let result=(await read()).signals.checks;
  assert.equal(result.state,'passed');
  assert.equal(result.total,2);
  // GitHub Actions opens its suite just before it adds the jobs.
  data.idle=[idle('vercel'),idle('github-actions')];
  result=await reread();
  assert.equal(result.state,'pending');
  assert.equal(result.total,3);
  // An app that has started, or that does not say how many runs it has, still counts.
  for(const suite of [{...idle('codecov'),latest_check_runs_count:1},{...idle('codecov'),status:'in_progress'},{status:'queued'}]){
    data.idle=[suite];
    assert.equal((await reread()).state,'pending');
  }
});

test('a push replaces both summaries and fences a review response from the previous head',async t=>{
  const {settings,read,data,state,deliver,drain,db,ctx}=await enabled(t);
  await settings();
  const started=Promise.withResolvers(),finish=Promise.withResolvers();
  data.delay=()=>{started.resolve();return finish.promise;};
  const tasks=[];
  ctx.waitUntil=job=>tasks.push(job);
  await deliver('pull_request_review',{pull_request:state.pr});
  await started.promise;
  delete data.delay;
  state.pr.head.sha=second;
  data.conclusion='failure';
  await deliver('pull_request',{action:'synchronize',pull_request:state.pr});
  await tasks[1];
  const current=(await read()).signals;
  assert.equal(current.reviews.source,second);
  assert.equal(current.reviews.state,'outdated');
  assert.equal(current.reviews.approvals,0);
  assert.equal(current.checks.state,'failed');
  finish.resolve(Response.json(data.votes));
  await tasks[0];
  await drain();
  assert.deepEqual((await read()).signals,current);
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_signals WHERE source=?').get(first).n,0);
});

test('different webhook IDs during a provider read coalesce into one follow-up and a bounded retry',async t=>{
  const {settings,read,deliver,data,drain,state,env,db}=await enabled(t);
  await settings();
  const firstRead=Promise.withResolvers(),nextRead=Promise.withResolvers();
  const firstStart=Promise.withResolvers(),nextStart=Promise.withResolvers();
  let runs=0;
  data.delay=()=>{
    if(++runs===1){firstStart.resolve();return firstRead.promise;}
    nextStart.resolve();
    return nextRead.promise;
  };
  const event=()=>deliver('pull_request_review',{pull_request:state.pr});
  await event();
  await firstStart.promise;
  for(let i=0;i<6;i++)await event();
  assert.equal(runs,1);
  assert.equal((await read()).signals.reviews.state,'stale');
  firstRead.resolve(Response.json(data.votes));
  await nextStart.promise;
  assert.equal((await read()).signals.reviews.state,'stale');
  for(let i=0;i<4;i++)await event();
  nextRead.resolve(Response.json(data.votes));
  await drain();
  assert.equal(runs,2);
  assert.equal((await read()).signals.reviews.state,'stale');
  assert.ok(db.prepare("SELECT due FROM scm_signals WHERE kind='reviews' AND lease IS NULL").get().due<=Date.now());
  delete data.delay;
  data.votes=[{user:{id:5},state:'CHANGES_REQUESTED',commit_id:first}];
  await refreshDue(env);
  assert.equal((await read()).signals.reviews.state,'changes_requested');
});

test('a status for a shared commit refreshes each linked PR and leaves both review histories unchanged',async t=>{
  const {settings,deliver,data,drain,env,db,pulls}=await enabled(t);
  await settings();
  const prior=db.prepare('SELECT * FROM scm_pulls').get();
  const copy=db.prepare(`INSERT INTO scm_pulls(workspace,lifecycle,binding,external,snapshot,verified,due)
    SELECT workspace,lifecycle,binding,'42',json_set(snapshot,'$.number','42'),verified,due
    FROM scm_pulls WHERE id=? RETURNING id`).get(prior.id);
  db.prepare('INSERT INTO scm_links(issue,pull,code) SELECT issue,?,code FROM scm_links WHERE pull=?').run(copy.id,prior.id);
  db.prepare(`INSERT INTO scm_signals(pull,kind,source,summary,verified)
    SELECT ?,kind,source,summary,verified FROM scm_signals WHERE pull=?`).run(copy.id,prior.id);
  data.context='failure';
  await deliver('status',{sha:first});
  await drain();
  const states=async()=>(await pulls()).pulls.map(p=>p.signals.checks.state).sort();
  assert.deepEqual(await states(),['failed','stale']);
  await refreshDue(env);
  assert.deepEqual(await states(),['failed','failed']);
  assert.ok((await pulls()).pulls.every(p=>p.signals.reviews.approvals===1&&p.signals.checks.url.endsWith('/'+p.number+'/checks')));
});

test('permission failures and retry delays belong to one capability, recovery works without another delivery',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  const {db,env,settings,read,data,call,deliver,drain,state,path}=await enabled(t);
  data.error=403;
  await settings();
  const firstRead=await read();
  assert.equal(firstRead.state,'Open');
  assert.equal(firstRead.signals.reviews.state,'unavailable');
  assert.equal(firstRead.signals.checks.state,'passed');
  assert.equal((await call()).connections[0].health.reviews.error,'access');
  const reviewDue=()=>db.prepare("SELECT due FROM scm_signals WHERE kind='reviews'").get().due;
  data.error=429;
  t.mock.timers.tick(reviewDue()-Date.now());
  await refreshDue(env);
  const retry=reviewDue();
  assert.equal(retry,Date.now()+400000);
  await deliver('pull_request_review',{pull_request:state.pr});
  await drain();
  assert.equal(reviewDue(),retry);
  data.error=0;
  t.mock.timers.tick(retry-Date.now()-1);
  await refreshDue(env);
  assert.equal(reviewDue(),retry);
  t.mock.timers.tick(1);
  await refreshDue(env);
  assert.equal((await read()).signals.reviews.state,'approved');
  db.exec('UPDATE scm_signals SET verified=1');
  assert.equal((await read()).signals.checks.state,'stale');
  await call(path,'PATCH',{paused:true,revision:4});
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_signals').get().n,0);
});

test('disabling a capability during an in-flight review erases only the optional result, even after reauthorization',async t=>{
  const {settings,read,deliver,drain,data,state,call,db,path}=await enabled(t);
  await settings();
  const started=Promise.withResolvers(),finish=Promise.withResolvers();
  data.delay=()=>{started.resolve();return finish.promise;};
  await deliver('pull_request_review',{pull_request:state.pr});
  await started.promise;
  await call(path,'PATCH',{revision:4,signals:{reviews:false,checks:true}});
  assert.equal((await read()).signals.reviews,undefined);
  assert.equal((await read()).signals.checks.state,'passed');
  assert.equal(db.prepare("SELECT count(*) AS n FROM scm_signals WHERE kind='reviews'").get().n,0);
  delete data.delay;
  data.votes=[];
  await call(path,'PATCH',{revision:5,signals:both,signalApproval:true});
  finish.resolve(Response.json([{commit_id:first,state:'APPROVED',user:{id:91}}]));
  await drain();
  assert.equal((await read()).signals.reviews.approvals,0);
  await call(path,'PATCH',{revision:6,readers:[],approved:true});
  assert.equal((await call()).connections[0].signals.reviews,true);
  await call(path,'DELETE',{revision:7});
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_signals').get().n,0);
});

test('a missing commit, empty checks or incomplete data never produces an approval or passing check',async t=>{
  const {settings,read,state,deliver,drain}=await enabled(t);
  state.signal=url=>{
    if(url.pathname.endsWith('/reviews'))return Response.json([]);
    if(url.pathname.endsWith('/status'))return Response.json({sha:first,total_count:0,statuses:[]});
    return Response.json({total_count:0,check_runs:[],check_suites:[]});
  };
  await settings();
  assert.equal((await read()).signals.checks.state,'unknown');
  assert.equal((await read()).signals.reviews.state,'pending');
  state.signal=()=>Response.json({total_count:4,check_runs:[{head_sha:first,status:'completed',conclusion:'success'}]});
  await deliver('status',{sha:first});
  await drain();
  assert.equal((await read()).signals.checks.state,'unavailable');
  state.pr.head.sha='bad/source';
  await deliver('pull_request',{pull_request:state.pr});
  await drain();
  const pr=await read();
  assert.equal(pr.signals.reviews.state,'unavailable');
  assert.equal(pr.signals.checks.state,'unavailable');
  assert.equal(pr.state,'Open');
});

test('a throttled read loses its old decision on push but preserves the retry deadline for the new head',async t=>{
  const {data,settings,read,state,deliver,drain,db}=await enabled(t);
  await settings();
  data.error=429;
  await deliver('pull_request_review',{pull_request:state.pr});
  await drain();
  const before=db.prepare("SELECT due FROM scm_signals WHERE kind='reviews'").get().due;
  assert.equal((await read()).signals.reviews.state,'stale');
  state.pr.head.sha=second;
  delete data.error;
  await deliver('pull_request',{action:'synchronize',pull_request:state.pr});
  await drain();
  const after=db.prepare("SELECT * FROM scm_signals WHERE kind='reviews'").get();
  assert.equal(after.source,second);
  assert.equal(after.summary,null);
  assert.equal(after.due,before);
  assert.equal((await read()).signals.reviews.state,'unavailable');
  assert.equal((await read()).signals.checks.source,second);
});

test('an old status cannot start a new optional read while a newer PR detail is still pending',async t=>{
  const {data,settings,read,deliver,drain,db}=await enabled(t);
  await settings();
  db.exec("UPDATE scm_pulls SET lease='new-head-read'; UPDATE scm_signals SET error='refreshing'");
  const before=data.requests.length;
  await deliver('status',{sha:first});
  await drain();
  assert.equal(data.requests.length,before);
  assert.equal((await read()).signals.checks.state,'stale');
});

test('pilot measurements are optional and exclude request paths, reviewer identities, secrets and commits',async t=>{
  const {env,settings,read,db}=await enabled(t);
  const records=[];
  t.mock.method(console,'info',(label,data)=>{
    if(['SCM signal metrics','SCM development read'].includes(label))records.push({label,...data});
  });
  await read();
  assert.deepEqual(records,[]);
  env.SCM_SIGNAL_METRICS='true';
  await settings();
  await read();
  const jobs=records.filter(r=>r.label==='SCM signal metrics');
  assert.equal(jobs.length,2);
  assert.equal(jobs.find(r=>r.kind==='reviews').requests,2);
  assert.equal(jobs.find(r=>r.kind==='checks').requests,4);
  assert.ok(jobs.every(r=>r.provider==='github'&&r.outcome==='verified'&&r.durationMs>=0));
  assert.ok(records.some(r=>r.label==='SCM development read'&&r.durationMs>=0));
  db.prepare("UPDATE scm_signals SET due=? WHERE kind='checks'").run(Date.now()-60000);
  await refreshDue(env);
  assert.ok(records.some(r=>r.lagMs>=60000));
  assert.doesNotMatch(JSON.stringify(records),/mobile|private|APP-007|token|review content|aaaaaa/i);
});

test('GitHub stores private merge evidence only after consent and authenticates deployment statuses',async t=>{
  const {settings,call,path,state,read,db,deliver,drain,hook,env}=await enabled(t);
  state.pr.base.ref='main';
  state.pr.merged_at=new Date().toISOString();
  state.pr.merge_commit_sha=second;
  await settings();
  assert.equal(db.prepare('SELECT head FROM scm_pulls').get().head,null);
  await call('scm/workflows','POST',{operation:'policy',connection:path.slice(1),revision:4,enable:true,approved:true,
    staging:'smoke',production:'Live'});
  await deliver('pull_request',{pull_request:state.pr,action:'closed'});await drain();
  const pr=await read();
  assert.equal(pr.state,'Merged');
  assert.equal(pr.workflow,undefined);
  assert.equal(pr.deployments,undefined);
  assert.deepEqual({...db.prepare('SELECT head,merged_commit,destination FROM scm_pulls').get()},
    {head:first,merged_commit:second,destination:'main'});
  const event={action:'created',deployment:{id:101,sha:second,environment:'Live'},
    deployment_status:{id:301,state:'success',environment:'Live',updated_at:new Date().toISOString()}};
  await hook('github',{'x-github-event':'deployment_status','x-hub-signature-256':sign('other',JSON.stringify(event))},
    JSON.stringify(event),401);
  await deliver('deployment_status',{...event,repository:{id:10}});
  assert.equal((await read()).deployments,undefined);
  await deliver('deployment_status',event);
  assert.equal((await read()).deployments[0].outcome,'deployed');
  assert.equal((await read()).deployments[0].stage,'production');
  env.SCM_WORKFLOWS='false';
  assert.equal((await read()).deployments,undefined);
  assert.equal((await read()).signals.checks.state,'passed');
});
