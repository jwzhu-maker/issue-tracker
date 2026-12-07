#!/usr/bin/env node
// Confirms that a deployment's API runs the expected commit.
//   node scripts/check-deployed-version.mjs https://SITE [COMMIT]
// COMMIT defaults to the current checkout's HEAD. Exits 1 when the live API reports another
// commit or none, so a release can wait for the new Worker before smoke-testing it.
import {pathToFileURL} from 'node:url';
import {readBuildInfo} from './build-info.mjs';

export async function deployedBuild(site, fetchImpl = fetch) {
  const url = new URL('/api/version', site);
  const response = await fetchImpl(url, {headers: {Accept: 'application/json'}, cache: 'no-store'});
  if (!response.ok) throw new Error(`${url} answered HTTP ${response.status}.`);
  const build = await response.json();
  return {commit: typeof build?.commit === 'string' ? build.commit : null, builtAt: build?.builtAt ?? null};
}

export function compareBuild(expected, live) {
  if (!live.commit) return {ok: false, message: 'The deployment does not report a commit; it predates /api/version or was built without one.'};
  if (live.commit !== expected) return {ok: false, message: `The deployment runs ${live.commit}, not ${expected}.`};
  return {ok: true, message: `The deployment runs ${live.commit}${live.builtAt ? ', built ' + live.builtAt : ''}.`};
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [site, commit = readBuildInfo().commit] = process.argv.slice(2);
  if (!site || !commit) {
    console.error('Usage: node scripts/check-deployed-version.mjs https://SITE [COMMIT]');
    process.exit(2);
  }
  const result = compareBuild(commit.toLowerCase(), await deployedBuild(site));
  (result.ok ? console.log : console.error)(result.message);
  process.exit(result.ok ? 0 : 1);
}
