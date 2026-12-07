import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {mkdtempSync, writeFileSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const script = new URL('./load-test.mjs', import.meta.url).pathname;
const user = {id: 7, name: 'tester', role: 'reporter', workspace: 'load-test'};

// A stand-in for the tracker API: one signed-in account, and every new issue gets the next id.
async function fakeSite(t) {
  let nextId = 500;
  const creates = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const path = new URL(req.url, 'http://localhost').pathname;
      const send = (status, data) => { res.writeHead(status, {'Content-Type': 'application/json'}); res.end(JSON.stringify(data)); };
      if (path === '/api/session') return send(200, {user});
      if (path === '/api/assignees') return send(200, [{id: user.id, name: user.name}]);
      if (path === '/api/issues' && req.method === 'POST') {
        creates.push(JSON.parse(body));
        return send(201, {id: nextId++, version: 1, status: 'Open'});
      }
      if (path === '/api/issue-search') return send(200, {items: [], next: null});
      return send(200, {});
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return {base: `http://127.0.0.1:${server.address().port}`, creates};
}

function run(env) {
  const out = mkdtempSync(join(tmpdir(), 'load-test-'));
  const child = spawn(process.execPath, [script], {
    env: {PATH: process.env.PATH, OUT: out, WORKSPACE: 'load-test', TOKENS: 'token-a', PER_WINDOW: '600000', PROBE_EVERY: '100000', ...env},
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  const done = new Promise(resolve => child.on('close', code => resolve({code, output, out})));
  return {out, done};
}

function withState(env, state) {
  const out = mkdtempSync(join(tmpdir(), 'load-test-'));
  writeFileSync(join(out, 'state.json'), JSON.stringify(state));
  return {...env, OUT: out};
}

test('load test refuses a saved state written by an earlier version of the script',async t=>{
  const site = await fakeSite(t);
  // The format saved before runs were recorded: one shared counter and no run record.
  const env = withState({BASE: site.base, RUN_ID: 'handoff1', COUNT: '3'},
    {next: 301, created: [{n: 1, id: 10}, {n: 2, id: 11}, {n: 3, id: 12}], probesAt: [0], failures: 0});
  const {code, output} = await run(env).done;
  t.after(() => rmSync(env.OUT, {recursive: true, force: true}));
  assert.equal(code, 2);
  assert.match(output, /written by an earlier version of this script.*new OUT directory and a new RUN_ID/);
  assert.equal(site.creates.length, 0);
});

test('load test stops when the server creates a new issue for a number the saved state already holds',async t=>{
  const site = await fakeSite(t);
  const run_ = {base: site.base, workspace: 'load-test', runId: 'resume1'};
  const env = withState({BASE: site.base, RUN_ID: 'resume1', COUNT: '1'},
    {run: run_, accounts: [user.id], nextBySlot: [1], created: [{n: 1, id: 42, reporter: user.id}], probesAt: [0], failures: 0});
  const {code, output} = await run(env).done;
  t.after(() => rmSync(env.OUT, {recursive: true, force: true}));
  assert.equal(code, 1);
  assert.match(output, /Issue #1 was recorded as 42 .* but the server created 500\. The saved state does not match this run/);
  // The checkpoint keeps the original record rather than the stray issue.
  assert.deepEqual(JSON.parse(readFileSync(join(env.OUT, 'state.json'), 'utf8')).created.map(i => i.id), [42]);
});

test('load test starts a fresh run and records each new issue',async t=>{
  const site = await fakeSite(t);
  const {done, out} = run({BASE: site.base, RUN_ID: 'fresh1', COUNT: '2'});
  const {code, output} = await done;
  t.after(() => rmSync(out, {recursive: true, force: true}));
  assert.equal(code, 0, output);
  assert.match(output, /Done: 2 created, 0 failures/);
  assert.deepEqual(site.creates.length, 2);
  const state = JSON.parse(readFileSync(join(out, 'state.json'), 'utf8'));
  assert.deepEqual(state.run.runId, 'fresh1');
  assert.deepEqual(state.created.map(i => i.id), [500, 501]);
});
