import {spawnSync} from 'node:child_process';
import {mkdtempSync, readdirSync, readFileSync, rmdirSync, unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import coverage from 'istanbul-lib-coverage';
import libReport from 'istanbul-lib-report';
import reports from 'istanbul-reports';
import {instrument, sourceFiles} from './instrument.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const counters = mkdtempSync(path.join(tmpdir(),'issue-tracker-coverage-'));
const map = coverage.createCoverageMap({});
for (const filename of sourceFiles) map.addFileCoverage(instrument(readFileSync(filename,'utf8'), filename).initial);

function measure(name, args) {
  const result = spawnSync(process.execPath, ['--import', './scripts/coverage/register.mjs', ...args], {
    cwd:root, stdio:'inherit', env:{...process.env, TRACKER_COVERAGE_DIR:counters},
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(name+' tests failed');
  const files = readdirSync(counters);
  if (!files.length || (name==='combined' && !files.includes('worker.json'))) throw Error('Missing '+name+' coverage counters');
  for (const file of files) {
    const filename=path.join(counters,file);
    map.merge(JSON.parse(readFileSync(filename,'utf8')));
    unlinkSync(filename);
  }
  const context = libReport.createContext({dir:path.join(root,'coverage',name), coverageMap:map});
  console.log('\n'+name+' coverage');
  for (const report of ['text','json-summary','html']) reports.create(report).execute(context);
}
try {
  measure('unit', ['--test', ...readdirSync(path.join(root,'scripts')).filter(name=>name.endsWith('.test.mjs')).map(name=>'scripts/'+name)]);
  measure('combined', ['scripts/verify-api.mjs']);
} finally {
  for (const file of readdirSync(counters)) unlinkSync(path.join(counters,file));
  rmdirSync(counters);
}
