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
  return {...f,repo,pr,event,send,setup,pages,second,input};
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
