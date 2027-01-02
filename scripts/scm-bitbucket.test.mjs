import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,sign} from './scm-fixture.mjs';
import {refreshDue} from '../server/scm/index.mjs';

async function bitbucket(t){
  const f=await fixture(t);
  const repo={uuid:'{deadcafe-1111-1234-a398-123456789abc}',full_name:'team/site'};
  const pr={id:42,title:'Fix APP-007',state:'OPEN',draft:true,destination:{repository:repo},
    source:{branch:{name:'feature/login'},repository:{uuid:'fork'}},author:{display_name:'Dev'},
    links:{html:{href:'https://not-bitbucket.invalid'}},updated_on:new Date().toISOString()};
  const second={...pr,id:43,title:'APP-007 and APP-008',draft:false};
  const items=[pr,second];
  const signals={};
  // Bitbucket shortens the commits of a pull request to 12 characters.
  const commits=new Set();
  const short=hash=>{commits.add(hash);return {hash:hash.slice(0,12)};};
  const pages=[];
  const input={path:'team/site',provider:'bitbucket',token:'repository-read',approved:true};
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(opts.headers.Authorization,'Bearer '+input.token);
    assert.equal(opts.redirect,'manual');
    const u=new URL(url);
    assert.equal(u.origin,'https://api.bitbucket.org');
    const path='/2.0/repositories/team/site';
    assert.ok(u.pathname.startsWith(path));
    if(u.pathname===path)return Response.json(repo);
    if(signals.read&&/\/(statuses|pipelines)\b/.test(u.pathname))return signals.read(u);
    if(u.pathname===path+'/pullrequests'){
      if(u.searchParams.has('page')){
        const n=Number(u.searchParams.get('page'));
        pages.push(n);
        if(u.searchParams.getAll('state').length>1)return Response.json({values:items});
        if(n===1)return Response.json({values:[pr],next:'https://not-bitbucket.invalid/?page=3'});
        return Response.json({values:[second]});
      }
      return Response.json({values:[]});
    }
    const commit=u.pathname.match(/\/commit\/([0-9a-f]{12})$/)?.[1];
    if(commit){
      assert.equal(u.searchParams.get('fields'),'hash');
      const hash=[...commits].find(value=>value.startsWith(commit));
      return hash?Response.json({hash}):new Response(null,{status:signals.commitError??404});
    }
    const match=items.find(item=>u.pathname===path+'/pullrequests/'+item.id);
    assert.ok(match);
    return Response.json(match);
  });
  const setup=await f.call('','POST',input);
  const event={repository:repo,pullrequest:structuredClone(pr)};
  async function send(payload=event,valid=true){
    const data=JSON.stringify(payload);
    await f.hook('bitbucket/'+setup.id,{'x-hub-signature':sign(setup.secret,data)},data+(valid?'':' '),valid?202:401);
    await f.drain();
  }
  await f.call('/'+setup.id,'PATCH',{revision:1,readers:[2],approved:true});
  return {...f,repo,pr,event,send,setup,pages,second,input,signals,short,commits};
}

test('Bitbucket rejects tampered and wrong destination events, maps state and constructs safe links',async t=>{
  const {send,event,call,pulls,pr}=await bitbucket(t);
  await send(event,false);
  await send({...event,repository:{uuid:'other'}});
  await send({...event,pullrequest:{...pr,destination:{repository:{uuid:'other'}}}});
  assert.equal((await call()).connections[0].state,'pending');
  await send();
  const [row]=(await pulls()).pulls;
  assert.equal(row.state,'Draft');
  assert.equal(row.url,'https://bitbucket.org/team/site/pull-requests/42');
  pr.draft=false;
  for(const [state,expected] of [['OPEN','Open'],['MERGED','Merged'],['DECLINED','Closed'],['SUPERSEDED','Closed']]){
    pr.state=state;
    await send({...event,action:state});
    assert.equal((await pulls()).pulls[0].state,expected);
  }
});

test('paged imports continue from D1 and repair missed changes without following untrusted links',async t=>{
  const {send,env,pulls,db,pages,second}=await bitbucket(t);
  await send();
  assert.deepEqual(pages,[1]);
  assert.equal((await pulls(8)).pulls.length,0);
  await refreshDue(env);
  assert.deepEqual(pages,[1,2]);
  assert.equal((await pulls(8)).pulls[0].number,'43');
  second.state='MERGED';
  second.updated_on=new Date().toISOString();
  await refreshDue(env);
  assert.deepEqual(pages,[1,2,1]);
  assert.equal((await pulls(8)).pulls[0].state,'Merged');
  assert.equal(db.prepare('SELECT cursor FROM scm_connections').get().cursor,null);
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_receipts').get().n,1);
});

test('rotating a repository token cannot redirect grants to a different Bitbucket UUID',async t=>{
  const {send,repo,setup,input,call}=await bitbucket(t);
  await send();
  repo.uuid='{deadcafe-1111-1234-a398-aaaaaaaaaaaa}';
  await call('/'+setup.id+'/rotate','POST',{...input,revision:3},1,409);
  assert.equal((await call()).connections[0].revision,3);
});

test('Bitbucket path reuse suspends the old binding before importing another repository',async t=>{
  const {send,repo,call,pulls,env}=await bitbucket(t);
  await send();
  assert.equal((await pulls()).pulls.length,1);
  repo.uuid='{deadcafe-1111-1234-a398-aaaaaaaaaaaa}';
  await refreshDue(env);
  assert.equal((await call()).connections[0].state,'denied');
  assert.deepEqual(await pulls(),{enabled:false});
});

test('Bitbucket accepts only signed status and approval updates to the pinned destination and current commit',async t=>{
  const {pr,repo,event,send,setup,drain,call,hook,pulls,signals,env,short}=await bitbucket(t);
  const source='1'.repeat(40),different='2'.repeat(40);
  pr.source.commit=short(source);
  pr.participants=[{role:'AUTHOR',approved:true,user:{uuid:'author'}},
    {approved:true,user:{uuid:'approved'}},{state:'changes_requested',user:{uuid:'requester'}}];
  await send();
  const reads=[];
  let status='SUCCESSFUL';
  signals.read=url=>{
    reads.push(url.pathname);
    if(url.pathname.endsWith('/pipelines/')){
      assert.equal(url.searchParams.get('target.commit.hash'),source);
      return Response.json({values:[
        {build_number:7,target:{commit:{hash:different}},state:{result:{name:'SUCCESSFUL'}}},
        {build_number:3,target:{commit:{hash:source}},state:{result:{name:'STOPPED'}}},
      ]});
    }
    assert.equal(url.pathname,'/2.0/repositories/team/site/commit/'+source+'/statuses');
    return Response.json({values:[
      {key:'ci',state:'FAILED',updated_on:'2026-06-01',url:'https://private.invalid'},
      {key:'ci',state:status,updated_on:'2026-07-02'},
    ]});
  };
  await call('/'+setup.id,'PATCH',{revision:3,signals:{reviews:true,checks:true},signalApproval:true});
  await drain();
  const read=async()=>(await pulls()).pulls[0].signals;
  assert.equal((await read()).reviews.approvals,1);
  assert.equal((await read()).reviews.changes,1);
  assert.equal((await read()).checks.total,1);
  assert.equal((await read()).checks.state,'passed');
  assert.equal((await read()).checks.url,'https://bitbucket.org/team/site/commits/'+source);
  assert.equal(reads.length,1);
  const update=async(type,payload,valid=true)=>{
    const raw=JSON.stringify({repository:repo,...payload});
    await hook('bitbucket/'+setup.id,{'x-event-key':type,'x-hub-signature':sign(setup.secret,raw),
      'x-request-uuid':crypto.randomUUID()},valid?raw:raw+' ',valid?202:401);
    await drain();
  };
  pr.participants=[];
  await update('pullrequest:unapproved',event);
  assert.equal((await read()).reviews.approvals,0);
  const trigger=sha=>({commit_status:{links:{commit:{href:'https://ignore.invalid/commit/'+sha}}}});
  await update('repo:commit_status_updated',trigger(source),false);
  await update('repo:commit_status_updated',trigger(different));
  await update('repo:commit_status_updated',{...trigger(source),repository:{uuid:'elsewhere'}});
  assert.equal(reads.length,1);
  status='INPROGRESS';
  await update('repo:commit_status_created',trigger(source));
  assert.equal((await read()).checks.state,'pending');
  status='SUCCESSFUL';
  env.SCM_BITBUCKET_PIPELINES='true';
  await update('repo:commit_status_updated',trigger(source));
  assert.equal((await read()).checks.state,'cancelled');
  assert.equal((await read()).checks.total,2);
});

test('Bitbucket only stores the authoritative destination branch and commits under an approved workflow policy',async t=>{
  const {pr,event,call,setup,send,db,pulls,short}=await bitbucket(t);
  await send();
  await call('scm/workflows','POST',{operation:'policy',connection:setup.id,revision:3,enable:true,approved:true});
  const head='e'.repeat(40),merged='f'.repeat(40);
  pr.source.commit=short(head);
  pr.destination.branch={name:'release/v1'};
  await send({...event,nonce:'open'});
  pr.state='MERGED';pr.merge_commit=short(merged);
  await send({...event,nonce:'close'});
  const row=db.prepare("SELECT head,merged_commit,destination,merged_at FROM scm_pulls WHERE external='42'").get();
  assert.equal(row.head,head);assert.equal(row.merged_commit,merged);assert.equal(row.destination,'release/v1');
  assert.ok(row.merged_at);
  assert.doesNotMatch(JSON.stringify(await pulls()),/release\/v1|eeeeeee|fffffff/);
});

test('a Bitbucket commit that no longer exists hides its results without suspending the repository',async t=>{
  const {pr,event,send,setup,drain,call,pulls,signals,short,commits,db}=await bitbucket(t);
  const source='3'.repeat(40);
  pr.source.commit=short(source);
  signals.read=()=>Response.json({values:[{key:'ci',state:'SUCCESSFUL'}]});
  await send();
  await call('/'+setup.id,'PATCH',{revision:3,signals:{reviews:false,checks:true},signalApproval:true});
  await drain();
  const checks=async()=>(await pulls()).pulls[0].signals.checks.state;
  assert.equal(await checks(),'passed');
  // The source of a deleted fork cannot be read any more.
  commits.clear();
  await send({...event,nonce:'gone'});
  assert.equal(await checks(),'unavailable');
  assert.equal((await call()).connections[0].state,'active');
  // An outage keeps the last snapshot and retries instead.
  signals.commitError=503;
  await send({...event,nonce:'outage'});
  assert.equal((await pulls()).pulls.length,1);
  assert.equal(db.prepare("SELECT attempts FROM scm_pulls WHERE external='42'").get().attempts,1);
  assert.equal((await call()).connections[0].state,'active');
});

test('a Bitbucket review read stops when the pull request has moved to another commit',async t=>{
  const {pr,send,setup,drain,call,pulls,short,db,env}=await bitbucket(t);
  pr.source.commit=short('4'.repeat(40));
  pr.participants=[{approved:true,user:{uuid:'approved'}}];
  await send();
  await call('/'+setup.id,'PATCH',{revision:3,signals:{reviews:true,checks:false},signalApproval:true});
  await drain();
  const reviews=async()=>(await pulls()).pulls.find(pull=>pull.number==='42').signals.reviews;
  assert.equal((await reviews()).state,'approved');
  assert.equal((await reviews()).source,'4'.repeat(40));
  // The stored source is still the earlier commit when the review read runs.
  pr.source.commit=short('5'.repeat(40));
  db.exec('UPDATE scm_signals SET due=0');
  await refreshDue(env);
  assert.notEqual((await reviews()).state,'approved');
  // The next runs read the new commit first, then its reviews.
  await refreshDue(env);
  await refreshDue(env);
  assert.equal((await reviews()).state,'approved');
  assert.equal((await reviews()).source,'5'.repeat(40));
});
