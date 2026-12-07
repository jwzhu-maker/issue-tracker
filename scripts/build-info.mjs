import {execFileSync} from 'node:child_process';
import {normalizeBuild} from '../server/build-info.mjs';

// The commit a build is made from. BUILD_COMMIT lets a release name it explicitly, Vercel
// provides VERCEL_GIT_COMMIT_SHA, and a git checkout such as the Sites release answers itself.
// Anything that is not a full commit SHA is dropped, so the page shows no build rather than a wrong one.
export function readBuildInfo({env = process.env, cwd = process.cwd(), now = new Date()} = {}) {
  let commit = env.BUILD_COMMIT || env.VERCEL_GIT_COMMIT_SHA || null;
  if (!commit) {
    try {
      commit = execFileSync('git', ['rev-parse', 'HEAD'], {cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim();
    } catch {
      commit = null;
    }
  }
  return normalizeBuild({commit: commit?.toLowerCase(), builtAt: now.toISOString()});
}

// Bundler `define` entries for server/build-info.mjs.
export function buildDefines(info) {
  return {
    __BUILD_COMMIT__: JSON.stringify(info.commit ?? ''),
    __BUILD_TIME__: JSON.stringify(info.builtAt ?? ''),
  };
}
