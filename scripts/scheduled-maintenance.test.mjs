import assert from 'node:assert/strict';
import test from 'node:test';
import {runMaintenanceJobs} from '../server/scheduled-maintenance.mjs';

test('a failing maintenance job does not stop the jobs after it',async t=>{
  t.mock.method(console,'error',()=>{});
  const ran=[], outage=new Error('R2 unavailable');
  const failure=await runMaintenanceJobs({
    projects:async()=>{ran.push('projects');},
    bmps:async()=>{ran.push('bmps');throw outage;},
    thumbnails:async()=>{ran.push('thumbnails');},
  }).catch(error=>error);
  assert.deepEqual(ran,['projects','bmps','thumbnails']);
  assert.ok(failure instanceof AggregateError);
  assert.deepEqual(failure.errors,[outage]);
  assert.equal(await runMaintenanceJobs({projects:async()=>{}}),undefined);
});
