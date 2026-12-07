/* global __BUILD_COMMIT__, __BUILD_TIME__ */
// The bundler replaces these names with the commit and time of the build (see
// scripts/build-info.mjs). Unbundled, as in the unit tests, they are undeclared, so read them
// through typeof and report null instead of a guess.
const commitPattern = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
export const isCommit = value => typeof value === 'string' && commitPattern.test(value);

export function normalizeBuild({commit, builtAt} = {}) {
  const sha = isCommit(commit) ? commit : null;
  const time = typeof builtAt === 'string' && !Number.isNaN(Date.parse(builtAt)) ? new Date(builtAt).toISOString() : null;
  return Object.freeze({commit: sha, builtAt: time});
}

export const buildInfo = normalizeBuild({
  commit: typeof __BUILD_COMMIT__ === 'string' ? __BUILD_COMMIT__ : null,
  builtAt: typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : null,
});

const placeholders = {
  commit: '<meta name="build-commit" content="">',
  builtAt: '<meta name="build-time" content="">',
};

// Writes the build into the empty meta tags of app/tracker-shell.html, so the page records
// which commit its own frontend came from. The API's /api/version names the backend's commit.
export function stampShell(html, info) {
  const build = normalizeBuild(info);
  let stamped = html;
  for (const [field, tag] of Object.entries(placeholders)) {
    if (!stamped.includes(tag)) throw new Error('The tracker shell has no ' + tag + ' placeholder.');
    stamped = stamped.replace(tag, tag.replace('content=""', 'content="' + (build[field] ?? '') + '"'));
  }
  return stamped;
}
