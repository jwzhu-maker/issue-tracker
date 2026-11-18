import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const fromVite = createRequire(require.resolve('vite'));
const fromTinyglobby = createRequire(fromVite.resolve('tinyglobby'));
const fromFdir = createRequire(fromTinyglobby.resolve('fdir'));
const fromMicromatch = createRequire(require.resolve('micromatch'));

// Follow Node's actual resolution from each consumer, including fdir's optional peer.
for (const [name, consumer] of Object.entries({
  vite: fromVite, tinyglobby: fromTinyglobby, fdir: fromFdir, micromatch: fromMicromatch
})) {
  test(name + ' uses the guarded wildcard compiler', () => {
    const matcher = consumer('picomatch');
    // This filename glob already absorbs repetitions. The fixed compiler emits it once.
    const pattern = '+(report-*)';
    const finalGroup = matcher.parse(pattern).tokens.at(-1);
    assert.equal(finalGroup.type, 'paren');
    assert.equal(finalGroup.output, ')');
    assert.equal(matcher(pattern)('report-july.csv'), true);
    assert.equal(matcher(pattern)('july.csv'), false);
  });
}

test('lint file discovery preserves globstars, brace alternatives and ignored directories', () => {
  const micromatch = require('micromatch');
  const files = ['components/ui/button.tsx', 'app/page.tsx', 'app/example.js', 'dist/app/page.tsx'];
  assert.deepEqual(micromatch(files, ['**/*.{ts,tsx}', '!dist/**']), files.slice(0, 2));
});
