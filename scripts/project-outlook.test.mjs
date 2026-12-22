import assert from 'node:assert/strict';
import test from 'node:test';
import {aiProjectComments, projectOutlook} from '../server/project-outlook.mjs';

const snapshot = Date.parse('2026-11-10T12:00:00Z');
const project = {created: Date.parse('2026-11-01T23:59:59Z'), deadline:'2026-11-14'};
const group = (High=0, Medium=0, Low=0) => ({High, Medium, Low});
const counts = {Open:group(1), 'In progress':group(0,1), Fixed:group(0,2), Closed:group(0,0,2)};
const metrics = projectOutlook(project, snapshot, counts, 5, [{module:'Backend', n:2}]);

test('outlook separates recorded work from current status across the inclusive UTC project window', () => {
  assert.equal(metrics['Calendar days (inclusive)'],10);
  assert.equal(metrics['Average issues raised per day'],0.6);
  assert.equal(metrics['Average issues resolved per day'],0.5);
  assert.equal(metrics['Fixed or closed'],4);
  assert.match(metrics['Project comments'],/2 remain, including 1 high priority.*Backend \(2\)/);
  assert.match(metrics['Deadline assessment'],/On track.*4.0 days.*4.5 days/);
  for (const [deadline, resolutions, expected] of [
    ['2026-11-10',5,/At risk/], ['2026-11-09',0,/Deadline passed/],
    [null,0,/Set a project deadline/], ['2026-11-14',0,/Insufficient history/],
  ]) assert.match(projectOutlook({...project,deadline},snapshot,counts,resolutions,[])['Deadline assessment'], expected);
});

test('empty, completed and just-created projects have defined outlooks', () => {
  const empty = Object.fromEntries(Object.keys(counts).map(status => [status,group()]));
  const report = projectOutlook({...project,created:snapshot},snapshot,empty,0,[]);
  assert.equal(report['Calendar days (inclusive)'],1);
  assert.equal(report['Average issues raised per day'],0);
  assert.match(report['Deadline assessment'],/No issues/);
  assert.match(projectOutlook(project,snapshot,{...empty,Fixed:group(1)},1,[])['Deadline assessment'],/All tracked issues/);
});

test('AI reviews the full statistical breakdown and reports provider failure without losing the export', async t => {
  const fetch = t.mock.method(globalThis,'fetch',async (url,init) => {
    const body = JSON.parse(init.body);
    assert.equal(body.store,false);
    assert.deepEqual(JSON.parse(body.messages[1].content),{metrics,counts});
    return Response.json({choices:[{finish_reason:'stop',message:{content:'Prioritize the outstanding high-priority issue.'}}]});
  });
  assert.match(await aiProjectComments('fixture',metrics,counts),/^Prioritize/);
  fetch.mock.mockImplementation(async () => new Response(null,{status:503}));
  assert.match(await aiProjectComments('fixture',metrics,counts),/^Unavailable/);
});

test('non-software outlook uses completion terminology with unchanged resolution totals',()=>{
  const report=projectOutlook({...project,projectType:'Event planning'},snapshot,counts,5,[]);
  assert.equal(report['Currently completed'],2);
  assert.equal(report['Completed or closed'],metrics['Fixed or closed']);
  assert.equal(report['Outstanding issues'],metrics['Outstanding issues']);
  assert.doesNotMatch(JSON.stringify(report),/fixed/i);
});
