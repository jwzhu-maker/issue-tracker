import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {buildInfo, normalizeBuild, stampShell} from '../server/build-info.mjs';
import {buildDefines, readBuildInfo} from './build-info.mjs';
import {buildLabel, issueBuild, pageBuild} from '../public/build-label.js';
import {compareBuild, deployedBuild} from './check-deployed-version.mjs';

const sha = 'a'.repeat(40), other = 'b'.repeat(40);
const builtAt = '2026-12-06T10:00:00.000Z';
const shell = readFileSync(new URL('../app/tracker-shell.html', import.meta.url), 'utf8');

test('an unbundled server reports no build instead of guessing', () => {
  assert.deepEqual(buildInfo, {commit: null, builtAt: null});
});

test('only full commit SHAs and valid times are reported', () => {
  assert.deepEqual(normalizeBuild({commit: sha, builtAt}), {commit: sha, builtAt});
  assert.deepEqual(normalizeBuild({commit: 'c'.repeat(64), builtAt}).commit, 'c'.repeat(64));
  for (const commit of ['', 'abc1234', 'A'.repeat(40), sha + '-dirty', '"><script>', 42])
    assert.equal(normalizeBuild({commit, builtAt}).commit, null, String(commit));
  assert.equal(normalizeBuild({commit: sha, builtAt: 'yesterday'}).builtAt, null);
  assert.deepEqual(normalizeBuild(), {commit: null, builtAt: null});
});

test('the shell is stamped with the build and keeps empty tags without one', () => {
  const stamped = stampShell(shell, {commit: sha, builtAt});
  assert.match(stamped, new RegExp(`<meta name="build-commit" content="${sha}">`));
  assert.match(stamped, new RegExp(`<meta name="build-time" content="${builtAt}">`));
  assert.equal(stampShell(shell, {commit: 'not a commit'}), shell);
  assert.throws(() => stampShell('<html></html>', {commit: sha}), /no <meta name="build-commit"/);
});

test('the build commit comes from BUILD_COMMIT, then Vercel, then git', () => {
  const now = new Date(builtAt);
  assert.equal(readBuildInfo({env: {BUILD_COMMIT: sha, VERCEL_GIT_COMMIT_SHA: other}, now}).commit, sha);
  assert.deepEqual(readBuildInfo({env: {VERCEL_GIT_COMMIT_SHA: other.toUpperCase()}, now}), {commit: other, builtAt});
  // The Vercel build runs these tests too, and its checkout may have no .git directory.
  let head = null;
  try { head = execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim(); } catch { /* no git */ }
  assert.equal(readBuildInfo({env: {}, now}).commit, head);
  assert.equal(readBuildInfo({env: {}, cwd: '/', now}).commit, null);
  assert.deepEqual(buildDefines({commit: null, builtAt: null}), {__BUILD_COMMIT__: '""', __BUILD_TIME__: '""'});
  assert.deepEqual(buildDefines({commit: sha, builtAt}), {__BUILD_COMMIT__: `"${sha}"`, __BUILD_TIME__: `"${builtAt}"`});
});

test('the page reads its own build from the meta tags', () => {
  const tags = {'build-commit': sha, 'build-time': builtAt};
  const doc = {querySelector: selector => {
    const name = selector.match(/name="([^"]+)"/)[1];
    return name in tags ? {getAttribute: () => tags[name]} : null;
  }};
  assert.deepEqual(pageBuild(doc), {commit: sha, builtAt});
  assert.deepEqual(pageBuild({querySelector: () => ({getAttribute: () => ''})}), {commit: null, builtAt: null});
  assert.deepEqual(pageBuild(undefined), {commit: null, builtAt: null});
  // A short or malformed commit is not sent with reports, so it is not read at all.
  for (const commit of ['abc1234', sha.toUpperCase(), sha + '-dirty']) {
    tags['build-commit'] = commit;
    assert.equal(pageBuild(doc).commit, null, commit);
  }
});

test('an issue shows the builds it was reported from', () => {
  assert.equal(issueBuild({}), null);
  assert.equal(issueBuild({web_commit: null, api_commit: 'not a commit'}), null);
  assert.deepEqual(issueBuild({web_commit: sha, api_commit: sha}), {text: 'aaaaaaa', title: `Web ${sha}\nAPI ${sha}`});
  assert.deepEqual(issueBuild({web_commit: sha, api_commit: other}), {text: 'Web aaaaaaa · API bbbbbbb', title: `Web ${sha}\nAPI ${other}`});
  assert.deepEqual(issueBuild({web_commit: null, api_commit: other}), {text: 'Web ? · API bbbbbbb', title: `Web unknown\nAPI ${other}`});
});

test('the sidebar label shows one build, or both when they differ', () => {
  const web = {commit: sha, builtAt}, api = {commit: other, builtAt: null};
  assert.equal(buildLabel(null, null), null);
  assert.equal(buildLabel({commit: ''}, {commit: null}), null);
  const same = buildLabel(web, {commit: sha, builtAt});
  assert.equal(same.text, 'Build aaaaaaa');
  assert.equal(same.differ, false);
  assert.equal(same.title, `Web ${sha} built ${builtAt}\nAPI ${sha} built ${builtAt}`);
  const skew = buildLabel(web, api);
  assert.equal(skew.text, 'Web aaaaaaa · API bbbbbbb');
  assert.equal(skew.differ, true);
  assert.match(skew.title, /different commits/);
  const unknownApi = buildLabel(web, null);
  assert.equal(unknownApi.text, 'Web aaaaaaa · API ?');
  assert.equal(unknownApi.differ, false);
  assert.match(unknownApi.title, /API build unknown/);
  assert.equal(buildLabel(null, api).text, 'Web ? · API bbbbbbb');
});

test('the release check compares the live API with the expected commit', async () => {
  const requests = [];
  const fetchImpl = async url => {
    requests.push(String(url));
    return Response.json({commit: sha, builtAt});
  };
  const live = await deployedBuild('https://tracker.example/projects/x/login', fetchImpl);
  assert.deepEqual(requests, ['https://tracker.example/api/version']);
  assert.deepEqual(compareBuild(sha, live), {ok: true, message: `The deployment runs ${sha}, built ${builtAt}.`});
  assert.equal(compareBuild(other, live).ok, false);
  assert.match(compareBuild(sha, {commit: null}).message, /does not report a commit/);
  await assert.rejects(deployedBuild('https://tracker.example', async () => new Response('', {status: 404})), /HTTP 404/);
});
