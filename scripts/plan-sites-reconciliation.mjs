#!/usr/bin/env node
// Run from a full GitHub checkout. Inspect the two repositories independently
// so the Sites history never has to be imported into the public branch.
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

function git(cwd, ...args) {
  return execFileSync('git', ['--no-replace-objects', '--no-optional-locks', ...args], {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
  }).trim();
}

export function planReconciliation(github, sites, published, main) {
  if (!sites || ![published, main].every(sha => /^[0-9a-f]{40}$/.test(sha))) {
    throw new Error('Provide the Sites checkout path and both full commit SHAs.');
  }
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE']) {
    if (process.env[key]) throw new Error('Run outside a Git hook with no Git directory or index overrides.');
  }
  for (const [directory, expected, name] of [[sites, published, 'Sites'], [github, main, 'GitHub']]) {
    if (git(directory, 'rev-parse', '--verify', 'HEAD^{commit}') !== expected) {
      throw new Error(name + ' HEAD differs from the supplied commit.');
    }
    if (git(directory, 'status', '--porcelain', '--untracked-files=normal')) {
      throw new Error(name + ' checkout has local changes.');
    }
  }
  if (git(github, 'rev-parse', '--is-shallow-repository') !== 'false') {
    throw new Error('Use a full GitHub clone to check the complete first-parent history.');
  }
  const tree = git(sites, 'rev-parse', '--verify', published + '^{tree}');
  const history = git(github, 'log', '--first-parent', '--format=%H %T', main).split('\n');
  const matches = history.filter(line => line.split(' ')[1] === tree);
  if (matches.length !== 1) {
    throw new Error('Expected one matching mainline tree, found ' + matches.length + '. Stop for manual review.');
  }
  const equivalent = matches[0].split(' ')[0];
  const range = equivalent + '..' + main;
  return {
    tree, equivalent, main,
    commitsSinceMatch: Number(git(github, 'rev-list', '--count', range)),
    changes: git(github, 'diff', '--no-ext-diff', '--no-textconv', '--name-status', equivalent, main),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    if (process.argv.length !== 5) throw new Error('Usage: node scripts/plan-sites-reconciliation.mjs SITES_DIR PUBLISHED_SHA MAIN_SHA');
    const plan = planReconciliation(process.cwd(), ...process.argv.slice(2));
    console.log(JSON.stringify(plan, null, 2));
    console.log('Read-only comparison. Matching trees do not establish ancestry or authorize a release.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
