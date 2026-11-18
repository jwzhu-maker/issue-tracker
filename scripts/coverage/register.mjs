import {register} from 'node:module';
import {writeFileSync} from 'node:fs';
import path from 'node:path';

register('./instrument.mjs', import.meta.url);
process.on('exit', () => {
  if (globalThis.__coverage__) {
    writeFileSync(path.join(process.env.TRACKER_COVERAGE_DIR, process.pid+'.json'), JSON.stringify(globalThis.__coverage__));
  }
});
