import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {planReconciliation} from './plan-sites-reconciliation.mjs';

// Some hosted builds have neither a Git checkout nor a Git executable.
const skip = spawnSync('git', ['--version']).error?.code === 'ENOENT' && 'Git unavailable';
const git = (cwd, ...args) => execFileSync('git', args, {cwd, encoding: 'utf8'}).trim();
function commit(dir, contents, message) {
  writeFileSync(join(dir, 'file'), contents);
  git(dir, 'add', 'file');
  git(dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', message);
  return git(dir, 'rev-parse', 'HEAD');
}

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'sites-compare-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const github = join(root, 'github'), sites = join(root, 'sites');
  for (const dir of [github, sites]) {
    mkdirSync(dir);
    git(dir, 'init', '-q', '--initial-branch=main', '--object-format=sha1');
  }
  const published = commit(sites, 'same', 'published');
  const equivalent = commit(github, 'same', 'canonical');
  const main = commit(github, 'new', 'next release');
  return {root, github, sites, published, equivalent, main};
}

test('matches a shallow Sites snapshot to the full mainline without changing either ref', {skip}, t => {
  const {root, github, sites, published, equivalent, main} = fixture(t);
  const copy = join(root, 'checkout');
  git(root, 'clone', '-q', '--depth=1', pathToFileURL(sites).href, copy);
  const plan = planReconciliation(github, copy, published, main);
  assert.notEqual(equivalent, published);
  assert.equal(plan.equivalent, equivalent);
  assert.equal(plan.commitsSinceMatch, 1);
  assert.equal(plan.changes, 'M\tfile');
  assert.equal(git(copy, 'rev-parse', 'HEAD'), published);
  assert.equal(git(github, 'rev-parse', 'HEAD'), main);
  assert.throws(() => planReconciliation(copy, github, main, published), /full GitHub clone/);
});

test('rejects stale or abbreviated inputs and uncommitted changes', {skip}, t => {
  const {github, sites, published, equivalent, main} = fixture(t);
  assert.throws(() => planReconciliation(github, sites, published.slice(0, 8), main), /full commit/);
  assert.throws(() => planReconciliation(github, sites, equivalent, main), /Sites HEAD/);
  assert.throws(() => planReconciliation(github, sites, published, equivalent), /GitHub HEAD/);
  writeFileSync(join(sites, 'local'), 'untracked');
  assert.throws(() => planReconciliation(github, sites, published, main), /local changes/);
});

test('stops for a Sites-only change or a repeated snapshot', {skip}, t => {
  const {github, sites, published} = fixture(t);
  const reverted = commit(github, 'same', 'revert');
  assert.throws(() => planReconciliation(github, sites, published, reverted), /found 2/);
  const different = commit(sites, 'other', 'Sites-only change');
  assert.throws(() => planReconciliation(github, sites, different, reverted), /found 0/);
});
