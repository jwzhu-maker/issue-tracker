// Load generator for the issue tracker: creates realistic dummy issues, moves a share of them
// through the workflow, and records the latency of every request plus periodic read probes.
// Every issue it creates is permanent (Delete only closes an issue), so point it at a dedicated
// workspace created for load testing, never at a workspace with real data.
//
// Example (one API token per account; each account may make 120 issue writes per 10 minutes):
//   BASE=https://your-site.example WORKSPACE=load-test TOKENS=token1,token2 \
//     RUN_ID=mac1 COUNT=2000 node scripts/load-test.mjs
// With several tokens, issues are assigned across the workspace's members, assignees move their
// issues to In progress and Fixed with their own token, and reporters then close or reopen them.
//
// Env:
//   BASE        site origin (required)
//   WORKSPACE   workspace code (default: load-test)
//   COUNT       issues to create in total (default: 5000)
//   TOKENS      optional comma-separated API tokens (one worker per token). When unset, one worker
//               runs with no Authorization header (a proxy injects it).
//   RUN_ID      idempotency prefix; re-running with the same RUN_ID and OUT resumes without duplicates
//   OUT         output directory for metrics and resumable state (default: ./load-test-output).
//               A new run needs a new RUN_ID and a new OUT: the script refuses state saved by another
//               run or by an earlier version of the script.
//   PER_WINDOW  writes per token per 10 minutes (server limit is 120; default 115)
//   UPDATE_RATIO share of issues assigned to one of this run's accounts that the assignee moves to
//               In progress and Fixed, and the reporter then closes or reopens (default 0.25)
import {mkdirSync, appendFileSync, writeFileSync, readFileSync, existsSync, renameSync} from 'node:fs';
import {join} from 'node:path';

const BASE = (process.env.BASE || '').replace(/\/$/, '');
if (!BASE) { console.error('Set BASE to the site origin, for example BASE=https://your-site.example'); process.exit(2); }
const WS = process.env.WORKSPACE || 'load-test';
const COUNT = Number(process.env.COUNT || 5000);
const TOKENS = (process.env.TOKENS || '').split(',').map(s => s.trim()).filter(Boolean);
const RUN_ID = process.env.RUN_ID || 'lt1';
const OUT = process.env.OUT || './load-test-output';
const PER_WINDOW = Number(process.env.PER_WINDOW || 115);
const UPDATE_RATIO = Number(process.env.UPDATE_RATIO || 0.25);
const PROBE_EVERY = Number(process.env.PROBE_EVERY || 500);
const WINDOW = 600_000;
mkdirSync(OUT, {recursive: true});
const reqLog = join(OUT, 'requests.jsonl'), probeLog = join(OUT, 'probes.jsonl'), stateFile = join(OUT, 'state.json');

// ---------- deterministic pseudo-random content ----------
let seed = 20261206;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = a => a[Math.floor(rnd() * a.length)];
const weighted = pairs => { let r = rnd() * pairs.reduce((s, [, w]) => s + w, 0); for (const [v, w] of pairs) if ((r -= w) <= 0) return v; return pairs.at(-1)[0]; };

const SCREENS = {
  Web: ['checkout page', 'login form', 'dashboard', 'settings page', 'search results', 'profile editor', 'invoice list', 'onboarding wizard'],
  iOS: ['home tab', 'push notification sheet', 'camera upload', 'Face ID prompt', 'offline banner', 'share extension', 'widget'],
  Android: ['bottom navigation', 'deep link handler', 'file picker', 'back gesture', 'notification channel', 'split-screen layout'],
  Public: ['landing page', 'pricing table', 'signup form', 'blog index', 'contact form', 'cookie banner'],
  'Staff access': ['roster view', 'shift calendar', 'leave request form', 'timesheet export', 'staff directory'],
  'Admin access': ['user management table', 'role editor', 'audit log', 'bulk import dialog', 'billing settings'],
  Backend: ['orders API', 'webhook dispatcher', 'auth token refresh', 'report generator job', 'email queue worker', 'rate limiter'],
  Database: ['orders table migration', 'nightly backup', 'reporting view', 'index on created_at', 'connection pool'],
  'Cache/Redis': ['session cache', 'feature-flag cache', 'leaderboard sorted set', 'cache invalidation on update'],
  'Load Balancer': ['health check', 'TLS termination', 'sticky sessions', 'blue/green switch', 'HTTP/2 upstream'],
  General: ['release notes', 'error messages', 'date formatting', 'accessibility labels', 'translations'],
};
const PROBLEMS = [
  ['crashes when', 'the app terminates immediately'], ['shows a blank screen after', 'nothing renders and the console logs an error'],
  ['returns HTTP 500 for', 'the request fails with an internal server error'], ['is very slow after', 'it takes more than 10 seconds to respond'],
  ['loses unsaved input when', 'the form resets and typed data is gone'], ['displays the wrong total after', 'the amount is off by the last line item'],
  ['ignores the selected language after', 'labels stay in English'], ['overlaps the header on', 'text is cut off and buttons cannot be tapped'],
  ['times out during', 'the spinner never stops'], ['duplicates records when', 'two identical entries are saved'],
  ['rejects a valid value during', 'a validation error appears for correct input'], ['leaks memory during', 'memory grows steadily until the tab is reloaded'],
];
const TRIGGERS = ['the user rotates the device', 'a second tab is open', 'the network drops briefly', 'a coupon code is applied', 'the session expires',
  'a file larger than 10 MB is uploaded', 'dark mode is enabled', 'the browser zoom is 150%', 'the list has more than 1,000 rows', 'a name contains emoji',
  'two admins edit at the same time', 'the time zone is UTC+13', 'the cache is cold', 'the user signs in with SSO', 'a deploy is in progress'];
const ENVS = ['Chrome 131 on macOS 15', 'Safari 18 on iOS 18.2', 'Firefox 133 on Windows 11', 'Edge 131 on Windows 10', 'Android 15 on Pixel 9',
  'iPadOS 18 on iPad Air', 'Staging cluster eu-west-1', 'UAT build 2026.12.1', 'Production replica (read-only)'];
const TAGS = ['', '', '', '[Regression] ', '[Intermittent] ', '[Customer reported] ', '[Accessibility] ', '[Perf] '];
const UNICODE = ['', '', '', '', ' — 中文用户名', ' (José Müller)', ' 🚀', ' — Ünïcödé'];

function makeIssue(n) {
  const area = weighted([['Web', 18], ['Backend', 14], ['iOS', 10], ['Android', 10], ['Database', 8], ['Admin access', 8], ['Public', 7],
    ['Staff access', 6], ['Cache/Redis', 5], ['Load Balancer', 4], ['General', 10]]);
  const screen = pick(SCREENS[area]);
  const [problem, actual] = pick(PROBLEMS);
  const trigger = pick(TRIGGERS);
  const title = `${pick(TAGS)}${screen[0].toUpperCase() + screen.slice(1)} ${problem} ${trigger}${pick(UNICODE)}`.slice(0, 160);
  const steps = Array.from({length: 2 + Math.floor(rnd() * 4)}, (_, k) => `${k + 1}. ${pick(['Open', 'Navigate to', 'Refresh', 'Go back to', 'Submit'])} the ${pick(SCREENS[area])}.`);
  const long = rnd() < 0.1 ? '\n\nLogs:\n' + Array.from({length: 20 + Math.floor(rnd() * 60)}, (_, k) => `2026-12-06T0${k % 10}:${String(k % 60).padStart(2, '0')}:00Z WARN request id=${(n * 7919 + k).toString(36)} latency=${Math.floor(rnd() * 9000)}ms`).join('\n') : '';
  const description = `Load-test dummy issue #${n} (run ${RUN_ID}).\n\nSteps to reproduce:\n${steps.join('\n')}\n${steps.length + 1}. Repeat while ${trigger}.\n\nExpected: the ${screen} works normally.\nActual: ${actual}.\n\nEnvironment: ${pick(ENVS)}\nFrequency: ${pick(['Always', 'About 1 in 3 attempts', 'Rarely', 'Only on first load'])}${long}`;
  const priority = weighted([['High', 20], ['Medium', 55], ['Low', 25]]);
  const body = {title, description, priority, area};
  if (rnd() < 0.25) {
    const d = new Date(Date.UTC(2026, 11, 6) + Math.floor((rnd() * 70 - 20)) * 86400000);
    body.due_date = d.toISOString().slice(0, 10);
    if (rnd() < 0.4) body.due_time = `${String(9 + Math.floor(rnd() * 9)).padStart(2, '0')}:${pick(['00', '15', '30', '45'])}`;
  }
  return body;
}

// ---------- HTTP with metrics ----------
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function call(op, method, path, {token, body, headers = {}} = {}) {
  const url = BASE + path + (path.includes('?') ? '&' : '?') + 'workspace=' + WS;
  const h = {...headers};
  if (token) h.Authorization = 'Bearer ' + token;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  for (let attempt = 1; ; attempt++) {
    const t0 = performance.now();
    let res, text = '', err = null;
    try {
      res = await fetch(url, {method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(60_000)});
      text = await res.text();
    } catch (e) { err = e.name + ': ' + e.message; }
    const ms = Math.round(performance.now() - t0);
    appendFileSync(reqLog, JSON.stringify({t: Date.now(), op, method, status: res?.status ?? 0, ms, bytes: text.length, attempt, err}) + '\n');
    if (res && res.status === 429) {
      const wait = Number(res.headers.get('retry-after') || 30) * 1000 + 1000;
      console.log(`[${new Date().toISOString()}] 429 on ${op}; waiting ${wait / 1000}s`);
      await sleep(wait); continue;
    }
    // A failure while reading the body is a transport failure even after the status arrived.
    if ((err || res.status >= 500) && attempt < 6) { await sleep(2000 * attempt); continue; }
    let data = null; try { data = JSON.parse(text); } catch {}
    return {status: err ? 0 : res.status, data, ms, bytes: text.length, err};
  }
}

// ---------- state (resumable) ----------
const run = {base: BASE, workspace: WS, runId: RUN_ID};
const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : {run, created: [], probesAt: [], failures: 0};
// Earlier versions of this script saved no run record and numbered issues differently, so
// resuming their state would mistake new issues for replays and skip their workflow steps.
if (!state.run) {
  console.error(`${stateFile} was written by an earlier version of this script and cannot be resumed. Use a new OUT directory and a new RUN_ID.`);
  process.exit(2);
}
if (JSON.stringify(state.run) !== JSON.stringify(run)) {
  console.error(`${stateFile} belongs to ${JSON.stringify(state.run)}. Use another OUT directory for a different site, workspace or RUN_ID.`);
  process.exit(2);
}
// Write a sibling file and rename it over the checkpoint, so an interrupted write keeps the last good one.
const save = () => { writeFileSync(stateFile + '.tmp', JSON.stringify(state)); renameSync(stateFile + '.tmp', stateFile); };

// Per-token pacing: evenly spaced writes, PER_WINDOW per 10 minutes.
const gap = WINDOW / PER_WINDOW;
function makeWorker(token) {
  let nextAt = 0;
  return {token, user: null, queue: [], async slot() { const w = nextAt - Date.now(); if (w > 0) await sleep(w); nextAt = Date.now() + gap; }};
}
const workers = (TOKENS.length ? TOKENS : [null]).map(makeWorker);

// Issues are assigned across every eligible member. When the assignee is one of this run's
// accounts, that account moves the issue to In progress and then Fixed with a comment, and the
// reporter's account then closes it, or reopens it as a failed retest. Queued workflow steps live
// in memory: a restart keeps every created issue but drops the steps still waiting.
const FIX_COMMENTS = ['Fixed null check in handler.', 'Added index and retried query.', 'Patched layout overflow.',
  'Invalidated stale cache key.', 'Increased upstream timeout.', 'Rolled back the faulty migration.', 'Debounced duplicate submit.'];
const byUser = new Map();
let assignees = [], pendingTasks = 0, lastLogged = -1;
state.workflow ??= {assigned: {}, unassigned: 0, inProgress: 0, fixed: 0, closed: 0, reopened: 0, crossUser: 0};

async function refreshAssignees(w) {
  const r = await call('assignees', 'GET', '/api/assignees', {token: w.token});
  if (Array.isArray(r.data)) assignees = r.data.map(({id, name}) => ({id, name}));
}

async function patchStatus(w, task, status, comment) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await w.slot();
    const body = {status, version: task.version};
    if (comment) body.comment = comment;
    const r = await call('patch:' + status, 'PATCH', `/api/issues/${task.id}`, {token: w.token, body});
    if (r.status === 200) { task.version = r.data?.version ?? task.version + 1; return true; }
    if (r.status === 409) {
      const g = await call('get:issue', 'GET', `/api/issues/${task.id}`, {token: w.token});
      task.version = g.data?.version ?? task.version;
      // A retry after a lost response finds its own change already applied.
      if (g.data?.status === status) return true;
      continue;
    }
    state.failures++;
    console.log(`#${task.id} -> ${status} by ${w.user.name} failed`, r.status, JSON.stringify(r.data));
    return false;
  }
  state.failures++;
  console.log(`#${task.id} -> ${status} by ${w.user.name} failed: the issue kept changing during 3 attempts`);
  return false;
}

function enqueue(w, task) { pendingTasks++; w.queue.push(task); }

async function runTask(w, task) {
  if (task.type === 'fix') {
    if (!await patchStatus(w, task, 'In progress')) return;
    state.workflow.inProgress++;
    if (rnd() < 0.2) return; // Some work stays in progress.
    if (!await patchStatus(w, task, 'Fixed', pick(FIX_COMMENTS))) return;
    state.workflow.fixed++;
    if (task.reporterId !== w.user.id) state.workflow.crossUser++;
    const reporter = byUser.get(task.reporterId);
    if (reporter) enqueue(reporter, {...task, type: 'verify'});
  } else if (rnd() < 0.1) {
    if (await patchStatus(w, task, 'Open')) state.workflow.reopened++;
  } else if (await patchStatus(w, task, 'Closed')) state.workflow.closed++;
}

async function createOne(w, k) {
  // Content depends only on the issue number, so a resumed run resends the same body under
  // the same idempotency key and the server returns the original issue instead of a conflict.
  seed = (Math.imul(k, 2654435761) ^ 20261206) & 0x7fffffff;
  const body = makeIssue(k);
  if (assignees.length && rnd() < 0.75) {
    // Prefer someone other than the reporter so fixes cross accounts.
    const others = assignees.filter(a => a.id !== w.user.id);
    body.assignee_id = (others.length && rnd() < 0.8 ? pick(others) : pick(assignees)).id;
  }
  const workflow = rnd() < UPDATE_RATIO;
  await w.slot();
  const r = await call('create', 'POST', '/api/issues', {token: w.token, body, headers: {'Idempotency-Key': `${RUN_ID}-${k}`}});
  const recorded = state.created.find(i => i.n === k);
  if ((r.status === 201 || r.status === 200) && recorded) {
    // A replay after a restart returns the issue already recorded. Any other issue means the
    // saved state describes different submissions, and its workflow steps would be skipped.
    if (r.data?.id !== recorded.id) {
      throw new Error(`Issue #${k} was recorded as ${recorded.id} in ${stateFile}, but the server created ${r.data?.id}. The saved state does not match this run: use a new OUT directory and a new RUN_ID.`);
    }
  } else if (r.status === 201 || r.status === 200) {
    const issue = {n: k, id: r.data.id, version: r.data.version ?? 1, reporter: w.user.id, assignee: body.assignee_id ?? null};
    state.created.push(issue);
    const name = assignees.find(a => a.id === issue.assignee)?.name;
    if (name) state.workflow.assigned[name] = (state.workflow.assigned[name] || 0) + 1; else state.workflow.unassigned++;
    const fixer = byUser.get(issue.assignee);
    if (workflow && fixer) enqueue(fixer, {type: 'fix', id: issue.id, version: issue.version, reporterId: w.user.id});
  } else if (r.status === 409 && /submission key was used/.test(r.data?.error)) {
    // Created by an earlier version of this script whose content differed; the issue exists already.
    console.log(`create #${k}: already submitted by an earlier run`);
  } else if (r.status === 409 && /issue limit/.test(r.data?.error)) {
    throw new Error(`Stopped at issue #${k}: ${r.data.error}`);
  } else { state.failures++; console.log(`create #${k} failed`, r.status, r.err || JSON.stringify(r.data)); }
  w.next = k + w.stride;
  state.nextBySlot[w.index] = w.next;
  save();
}

async function probe(label) {
  const today = new Date().toISOString().slice(0, 10);
  const results = {};
  const token = workers[0].token;
  const probeOne = async (name, path) => { const r = await call('probe:' + name, 'GET', path, {token}); results[name] = {status: r.status, ms: r.ms, bytes: r.bytes}; };
  await probeOne('session', '/api/session');
  await probeOne('dashboard', `/api/dashboard?today=${today}`);
  await probeOne('search_newest_p1', '/api/issue-search?order=newest');
  await probeOne('search_priority_order', '/api/issue-search?order=priority');
  await probeOne('search_status_open', '/api/issue-search?status=Open');
  await probeOne('search_high_backend', '/api/issue-search?priority=High&area=Backend');
  await probeOne('search_text_common', '/api/issue-search?q=checkout');
  await probeOne('search_text_rare', '/api/issue-search?q=' + encodeURIComponent('中文用户名'));
  await probeOne('search_text_nomatch', '/api/issue-search?q=zzqxv-no-such-text');
  await probeOne('issue_areas', '/api/issue-areas');
  await probeOne('project_health', '/api/project-health');
  await probeOne('list_all_api_issues', '/api/issues');
  if (state.created.length) await probeOne('issue_detail', `/api/issues/${state.created[Math.floor(state.created.length / 2)].id}`);
  // Deep paging: follow 'next' cursors for up to 20 pages (1,000 issues) to time cursor pagination.
  let after = null, pages = 0, t0 = performance.now();
  do { const r = await call('probe:search_page', 'GET', '/api/issue-search?order=newest' + (after ? '&after=' + encodeURIComponent(after) : ''), {token}); after = r.data?.next ?? null; pages++; } while (after && pages < 20);
  results.paging_20_pages = {pages, ms: Math.round(performance.now() - t0)};
  const row = {t: Date.now(), label, issues: state.created.length, results};
  appendFileSync(probeLog, JSON.stringify(row) + '\n');
  console.log(`[${new Date().toISOString()}] probe @${label}:`, Object.entries(results).map(([k, v]) => `${k}=${v.ms}ms`).join(' '));
}

async function main() {
  for (const w of workers) {
    const s = await call('session', 'GET', '/api/session', {token: w.token});
    if (s.data?.user?.workspace !== WS) throw new Error('Not signed in to workspace ' + WS + ': ' + JSON.stringify(s.data).slice(0, 300));
    if (byUser.has(s.data.user.id)) throw new Error(`Two tokens belong to ${s.data.user.name}; use one token per account.`);
    w.user = s.data.user;
    byUser.set(w.user.id, w);
  }
  // Issue k always belongs to the same account, so a resumed run resends it under the same
  // reporter-scoped idempotency key. Resuming therefore needs the same accounts in the same order.
  const accounts = workers.map(w => w.user.id);
  state.accounts ??= accounts;
  if (JSON.stringify(state.accounts) !== JSON.stringify(accounts)) {
    throw new Error(`This run was started with account IDs ${state.accounts.join(', ')}; pass their tokens in that order or use another OUT directory.`);
  }
  state.nextBySlot ??= [];
  workers.forEach((w, index) => { w.index = index; w.stride = workers.length; w.next = state.nextBySlot[index] ?? index + 1; });
  await refreshAssignees(workers[0]);
  console.log(`Accounts: ${workers.map(w => `${w.user.name} (${w.user.role})`).join(', ')} in ${WS}. Assignees: ${assignees.map(a => a.name).join(', ')}.`);
  console.log(`Creating issues up to #${COUNT}, ${PER_WINDOW} writes per 10 minutes per account.`);
  if (!state.probesAt.includes(0)) { await probe('start'); state.probesAt.push(0); save(); }

  await Promise.all(workers.map(async w => {
    for (;;) {
      if (w.queue.length) { await runTask(w, w.queue.shift()); pendingTasks--; save(); continue; }
      if (w.next > COUNT) {
        // Another account may still queue a step for this one, so leave only when every account
        // has finished creating and no workflow step is waiting or running.
        if (pendingTasks === 0 && workers.every(x => x.next > COUNT)) break;
        await sleep(1000);
        continue;
      }
      await createOne(w, w.next);
      const created = state.created.length;
      if (created % 250 === 0) await refreshAssignees(w);
      if (created % 50 === 0 && created !== lastLogged) {
        lastLogged = created;
        console.log(`[${new Date().toISOString()}] created ${created}/${COUNT} (failures ${state.failures}) workflow ${JSON.stringify(state.workflow)}`);
      }
      const mark = Math.floor(created / PROBE_EVERY) * PROBE_EVERY;
      if (mark > 0 && !state.probesAt.includes(mark)) { state.probesAt.push(mark); save(); await probe(String(mark)); }
    }
  }));
  save();
  await probe('end');
  console.log(`Done: ${state.created.length} created, ${state.failures} failures. Workflow: ${JSON.stringify(state.workflow)}`);
}
main().catch(e => { save(); console.error(e); process.exit(1); });
