import assert from 'node:assert/strict';
import test from 'node:test';
import {gzipSync,gunzipSync} from 'node:zlib';
import {checkTrafficExpiry,createTrafficArchive,expireTraffic,readTraffic} from '../server/traffic-archive.mjs';
import {withWorkerLog} from '../server/access-log.mjs';

const day=86400000;
const decode=bytes=>gunzipSync(bytes).toString().trim().split('\n').map(line=>JSON.parse(line));

function harness(){
  const timers=[],tasks=[],writes=[];
  const queue=createTrafficArchive(ms=>new Promise(resolve=>timers.push({ms,resolve})));
  const ctx={waitUntil:promise=>tasks.push(promise)};
  const bucket={put:async(key,bytes,options)=>writes.push({key,bytes,options})};
  return {queue,timers,tasks,ctx,bucket,writes};
}

test('a quiet batch is written without another request, using only the redacted access records',async t=>{
  const {queue,ctx,bucket,timers,tasks,writes}=harness();
  const output=[];
  t.mock.method(console,'info',line=>output.push(JSON.parse(line)));
  const req=new Request('https://tracker.test/api/v2/files/private-id?token=private-secret',{
    headers:{authorization:'Bearer private-token',cookie:'it_session=private-cookie','user-agent':'private-agent Linux'},
  });
  const log=respond=>withWorkerLog(req,{ip:'192.0.2.3',source:'cloudflare'},respond,record=>queue(bucket,ctx,record));
  const response=new Response('private-result',{status:429});
  assert.equal(await log(()=>response),response);
  assert.equal(response.bodyUsed,false);
  await assert.rejects(log(()=>{throw Error('private-error');}),/private-error/);
  assert.equal(writes.length,0);
  assert.equal(tasks.length,1);
  assert.equal(timers[0].ms,10000);
  timers[0].resolve();
  await Promise.all(tasks);
  assert.equal(writes.length,1);
  assert.equal(writes[0].options.httpMetadata.contentType,'application/gzip');
  assert.match(writes[0].key,/^!traffic\/v1\/\d{4}-\d\d-\d\d\/\d{9}-[a-f0-9-]{36}\.ndjson\.gz$/);
  assert.deepEqual(decode(writes[0].bytes),output);
  assert.deepEqual(output.map(record=>record.status),[429,500]);
  assert.doesNotMatch(gunzipSync(writes[0].bytes).toString(),/private/);
});

test('full batches detach before I/O and old timers cannot flush a newer batch or another bucket',async()=>{
  const {queue,ctx,bucket,timers,tasks,writes}=harness();
  const other=[];
  for(let i=0;i<257;i++)queue(bucket,ctx,{i});
  queue({put:async(key,bytes)=>other.push(decode(bytes))},ctx,{i:888});
  assert.equal(timers.length,3);
  await tasks[1];
  assert.deepEqual(decode(writes[0].bytes),Array.from({length:256},(_,i)=>({i})));
  timers[0].resolve();
  await tasks[0];
  assert.equal(writes.length,1);
  timers[1].resolve();
  timers[2].resolve();
  await Promise.all(tasks);
  assert.equal(writes.length,2);
  assert.notEqual(writes[0].key,writes[1].key);
  assert.deepEqual(decode(writes[1].bytes),[{i:256}]);
  assert.deepEqual(other,[[{i:888}]]);
});

test('a transient failure retries the same object and permanent failure leaves the next batch usable',async t=>{
  const errors=[],calls=[],tasks=[];
  t.mock.method(console,'error',(...args)=>errors.push(args));
  const queue=createTrafficArchive(async()=>{});
  const bucket={async put(key){
    calls.push(key);
    if([1,3,4].includes(calls.length))throw Error('private failure');
  }};
  for(let i=0;i<3;i++){
    queue(bucket,{waitUntil:p=>tasks.push(p)},{i});
    await tasks[i];
  }
  assert.equal(calls.length,5);
  assert.equal(calls[0],calls[1]);
  assert.equal(calls[2],calls[3]);
  assert.notEqual(calls[3],calls[4]);
  assert.deepEqual(errors,[['Traffic archive write failed',1]]);
});

test('expiry pages through old keys, skips unrelated files and never deletes a recent upload early',async()=>{
  const now=Date.parse('2026-09-12T12:00:00Z'),cutoff=now-31*day;
  const entry=(uploaded,day='2026-08-12')=>({
    key:'!traffic/v1/'+day+'/010203456-'+crypto.randomUUID()+'.ndjson.gz',uploaded:new Date(uploaded),
  });
  const old=entry(cutoff-1),boundary=entry(cutoff),recent=entry(cutoff+1);
  const removed=[];
  const bucket={
    async list({prefix,cursor}){
      assert.ok(['!traffic/v1/','!traffic/v1/2026-08-12/'].includes(prefix));
      if(!cursor)return {objects:[old,{key:prefix+'notes.txt'},recent],truncated:true,cursor:'next'};
      assert.equal(cursor,'next');
      return {objects:[boundary,entry(now,'2026-09-12')],truncated:true,cursor:'unneeded'};
    },
    async delete(keys){removed.push(...keys);},
  };
  await expireTraffic(bucket,now);
  assert.deepEqual(removed,[old.key,boundary.key]);
  const read=(params)=>readTraffic({...bucket,get:async()=>old},new URLSearchParams(params),now,
    status=>{throw Error(String(status));},value=>value);
  const list=await read({date:'2026-08-12'});
  assert.deepEqual(list.items.map(o=>o.file),[recent.key.slice('!traffic/v1/'.length)]);
  assert.equal(list.nextCursor,'next');
  await assert.rejects(read({file:old.key.slice('!traffic/v1/'.length)}),/404/);
  await assert.rejects(read({file:'../../thumbnails/123.jpg'}),/400/);
});

test('background cleanup shares one claim across instances and resumes after a failed sweep',async()=>{
  const {DatabaseSync}=await import('node:sqlite');
  const {readFile}=await import('node:fs/promises');
  const db=new DatabaseSync(':memory:');
  try {
    db.exec(await readFile('drizzle/0045_digest_schedule.sql','utf8'));
    let claims=0,lists=0;
    const instance=()=>({
      DB:{prepare:q=>({bind:slot=>({first:async()=>{claims++;return db.prepare(q).get(slot);}})})},
      BUCKET:{async list(){
        lists++;
        if(lists===1)throw Error('fixture');
        return {objects:[],truncated:true,cursor:'more'};
      }},
    });
    const env=instance(),now=Date.parse('2026-08-12T12:00:00Z');
    await assert.rejects(checkTrafficExpiry(env,now),/fixture/);
    await checkTrafficExpiry(env,now+1000);
    await checkTrafficExpiry(instance(),now+2000);
    assert.deepEqual([claims,lists],[2,1]);
    await checkTrafficExpiry(env,now+300000);
    assert.deepEqual([claims,lists],[3,2]);
    assert.equal(db.prepare("SELECT slot FROM digest_schedule WHERE job='traffic-expiry'").get().slot,now+300000);
  }finally{db.close();}
});

test('record pages constrain R2 reads to the selected hour and skip expired and removed batches',async()=>{
  const now=Date.parse('2026-09-12T12:00:00Z'),cutoff=now-31*day;
  const prefix='!traffic/v1/2026-08-12/12';
  const entry=(stamp,uploaded=cutoff+1000)=>({
    key:prefix+stamp+'-'+crypto.randomUUID()+'.ndjson.gz',uploaded:new Date(uploaded),
  });
  const expired=entry('0000000',cutoff),gone=entry('0000001'),current=entry('0000002');
  const other={...current,key:current.key.replace('/12','/13')};
  const reads=[];
  const bucket={
    async list(options){
      assert.deepEqual(options,{prefix,limit:12,cursor:'continue'});
      return {objects:[expired,other,gone,current],truncated:true,cursor:'next'};
    },
    async get(key){
      reads.push(key);
      if(key!==current.key)return null;
      return {...current,body:new Response(gzipSync('{"status":200}\n{"status":403}\n')).body};
    },
  };
  const params=new URLSearchParams({records:'1',date:'2026-08-12',hour:'12',cursor:'continue'});
  const page=await readTraffic(bucket,params,now,assert.fail,value=>value);
  assert.deepEqual(reads,[gone.key,current.key]);
  assert.deepEqual(page,{date:'2026-08-12',records:[{status:200},{status:403}],nextCursor:'next'});
});

test('range scans list up to 1000 keys, validate batches and never re-list for record reads',async()=>{
  const now=Date.parse('2026-09-12T12:00:00Z'),date='2026-08-12',hour='12';
  const prefix='!traffic/v1/'+date+'/';
  const files=Array.from({length:33},()=>hour+'0000000-'+crypto.randomUUID()+'.ndjson.gz');
  const gets=[];
  let lists=0;
  const bucket={
    async list(options){
      lists++;
      assert.deepEqual(options,{prefix:prefix+hour,limit:1000,cursor:'continue'});
      return {objects:files.map(file=>({key:prefix+file,uploaded:new Date(now)})),truncated:true,cursor:'next'};
    },
    async get(key){
      gets.push(key);
      if(key===prefix+files[1])return null;
      return {uploaded:new Date(key===prefix+files[0]?now-31*day:now),body:new Response(gzipSync('{"status":403}\n')).body};
    },
  };
  const read=params=>readTraffic(bucket,new URLSearchParams({date,hour,...params}),now,
    status=>{throw Error(String(status));},value=>value);
  assert.deepEqual(await read({manifest:1,cursor:'continue'}),{date,files,nextCursor:'next'});
  for(const batches of ['',files.join(','),files[0]+','+files[0],files[0]+',../bad','13'+files[0].slice(2)]){
    await assert.rejects(read({batches}),/400/);
  }
  assert.equal(gets.length,0);
  const page=await read({batches:files.slice(0,32).join(',')});
  assert.equal(page.records.length,30);
  assert.equal(lists,1);
  assert.deepEqual(gets,files.slice(0,32).map(name=>prefix+name));
});
