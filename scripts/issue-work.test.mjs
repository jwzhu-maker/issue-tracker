import assert from 'node:assert/strict';
import test from 'node:test';
import {demoWork,workPeriod} from '../public/issue-work.js';

test('personal activity uses local calendar days, including both ends of a custom range',t=>{
  const original=process.env.TZ;
  t.after(()=>{if(original===undefined)delete process.env.TZ;else process.env.TZ=original;});
  process.env.TZ='America/New_York';
  const now=new Date(2026,2,9,19,20);
  const day=n=>+new Date(2026,2,n);
  for(const days of [1,3,7]){
    assert.deepEqual(workPeriod({period:String(days)},now),{start:day(10-days),end:day(10)});
  }
  assert.deepEqual(workPeriod({period:'yesterday'},now),{start:day(8),end:day(9)});
  assert.deepEqual(workPeriod({period:'custom',from:'2026-03-07',to:'2026-03-08'}),{start:day(7),end:day(9)});
  assert.deepEqual(workPeriod({period:'custom',from:'2026-11-01',to:'2026-11-01'}),
    {start:+new Date(2026,10,1),end:+new Date(2026,10,2)});
  assert.equal(workPeriod({period:'custom',from:'2026-03-09',to:'2026-03-07'}),null);
  assert.equal(workPeriod({period:'custom',from:'',to:'2026-03-07'}),null);
  assert.deepEqual(workPeriod({period:'all'}),{});
});

test('demo work includes local comment revisions and moderation, once per issue',()=>{
  const rows=[
    {id:1,history:[{actor_id:1,kind:'comment',created:10,edited_at:30,revisions:[{created:10},{created:20}]},{actor_id:2,created:29}]},
    {id:2,history:[{actor_id:2,created:15,deleted:{actor_id:1,created:25}}]},
    {id:3,assignee_id:1,history:[{actor_id:2,created:22}]},
  ];
  const summary=period=>demoWork(rows,1,period).map(i=>[i.id,i.workedAt]);
  assert.deepEqual(summary({start:20,end:30}),[[2,25],[1,20]]);
  assert.deepEqual(summary({}),[[1,30],[2,25]]);
  const [own,moderated]=demoWork(rows,1,{});
  assert.deepEqual(own.workActions,[
    {kind:'comment',status:null,count:1,lastAt:10},
    {kind:'comment-edit',status:null,count:2,lastAt:30},
  ]);
  assert.deepEqual(moderated.workActions,[{kind:'comment-delete',status:null,count:1,lastAt:25}]);
});
