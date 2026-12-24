import test from 'node:test';
import assert from 'node:assert/strict';
import {githubFixture,sign} from './scm-fixture.mjs';
import {refreshDue} from '../server/scm/index.mjs';

const first='a'.repeat(40),second='b'.repeat(40);
const both={reviews:true,checks:true},neither={reviews:false,checks:false};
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
    if(endpoint==='check-suites')return Response.json({total_count:1,check_suites:[{...run,id:12}]});
    assert.equal(endpoint,'status');
    return Response.json({sha,total_count:1,statuses:[{state:data.context,context:'ci',target_url:'javascript:bad'}]});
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

test('permission failures and retry delays belong to one capability, recovery works without another delivery',async t=>{
  const {db,env,settings,read,data,call,deliver,drain,state,path}=await enabled(t);
  data.error=403;
  await settings();
  const firstRead=await read();
  assert.equal(firstRead.state,'Open');
  assert.equal(firstRead.signals.reviews.state,'unavailable');
  assert.equal(firstRead.signals.checks.state,'passed');
  assert.equal((await call()).connections[0].health.reviews.error,'access');
  data.error=429;
  db.exec("UPDATE scm_signals SET due=0 WHERE kind='reviews'");
  await refreshDue(env);
  const retry=db.prepare("SELECT due FROM scm_signals WHERE kind='reviews'").get().due;
  assert.ok(retry>Date.now()+390000);
  await deliver('pull_request_review',{pull_request:state.pr});
  await drain();
  assert.equal(db.prepare("SELECT due FROM scm_signals WHERE kind='reviews'").get().due,retry);
  data.error=0;
  db.exec("UPDATE scm_signals SET due=0 WHERE kind='reviews'");
  await refreshDue(env);
  assert.equal((await read()).signals.reviews.state,'approved');
  db.exec('UPDATE scm_signals SET verified=1');
  assert.equal((await read()).signals.checks.state,'stale');
  await call(path,'PATCH',{paused:true,revision:4});
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_signals').get().n,0);
});
