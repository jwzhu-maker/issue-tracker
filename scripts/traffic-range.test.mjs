import assert from 'node:assert/strict';
import test from 'node:test';
import {filterRange,rangePage,readRange} from '../public/traffic-range.js';

test('a full-range query crosses the former 20,000-row cap and paginates local blocks without more reads',async()=>{
  const range={from:'2026-12-31',to:'2027-01-01',hour:'08'};
  const reads=[];
  const data=await readRange(range,async params=>{
    reads.push(params);
    assert.equal(params.hour,'08');
    if(params.manifest)return {files:Array.from({length:64},(_,i)=>String(i)),nextCursor:null};
    return {records:params.batches.split(',').flatMap(file=>Array.from({length:256},(_,i)=>({
      time:params.date+'T08:00:00Z',method:'GET',layer:'worker',status:429,ip:'192.0.2.7',requestId:params.date+'-'+file+'-'+i,
    })))};
  },()=>{});
  assert.equal(data.count,32768);
  assert.equal(reads.length,6);
  const query={query:'192.0.2.7',method:'GET',layer:'worker',status:'4'};
  const matches=await filterRange(data,query,()=>true);
  assert.equal(matches.count,32768);
  const page=await rangePage(matches,16375,25);
  assert.equal(page.length,25);
  assert.equal(page[8].requestId,'2027-01-01-0-255');
  assert.equal(page[9].requestId,'2026-12-31-63-0');
  const last=await filterRange(data,{...query,query:'2026-12-31-0-255'},()=>true);
  assert.equal(last.count,1);
  assert.equal(JSON.parse(await last.blocks[0].blob.text()).requestId,'2026-12-31-0-255');
  assert.equal(reads.length,6);
});

test('range scans follow manifest cursors beyond 1000 files, even on empty pages',async()=>{
  const files=Array.from({length:1001},(_,i)=>String(i));
  const seen=[];
  const range=await readRange({from:'2026-12-01',to:'2026-12-01'},async params=>{
    if (params.manifest) {
      if (!params.cursor) return {files:[],nextCursor:'next'};
      if (params.cursor==='next') return {files:files.slice(0,1000),nextCursor:'last'};
      assert.equal(params.cursor,'last');
      return {files:files.slice(1000),nextCursor:null};
    }
    const names=params.batches.split(',');
    assert.ok(names.length<=32);
    seen.push(...names);
    return {records:[]};
  },()=>{});
  assert.deepEqual(seen,files.reverse());
  assert.deepEqual(range,{blocks:[],count:0});
});
