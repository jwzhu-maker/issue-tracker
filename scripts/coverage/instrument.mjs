import path from 'node:path';
import {readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import instrumentation from 'istanbul-lib-instrument';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const sourceFiles = ['public','server'].flatMap(directory => {
  const base = path.join(root,directory);
  // Skip generated bundles of third-party libraries and the duplicate server writer.
  const bundles=['demo-export.js','markdown.js'].map(file=>path.join('vendor',file));
  return readdirSync(base,{recursive:true}).filter(file=>/\.m?js$/.test(file)&&!bundles.includes(file))
    .map(file=>path.join(base,file));
});

export function instrument(source, filename) {
  const instrumenter = instrumentation.createInstrumenter({
    esModules: true, coverageGlobalScope: 'globalThis', coverageGlobalScopeFunc: false,
  });
  const code = instrumenter.instrumentSync(source, filename);
  return {code, initial: instrumenter.lastFileCoverage()};
}

export async function load(url, context, nextLoad) {
  const result = await nextLoad(url, context);
  if (!url.startsWith('file:')) return result;
  const filename = fileURLToPath(url);
  // The form tests import a fresh tracker module for each case. All instances
  // should increment counters for the same physical source file.
  if (!sourceFiles.includes(filename)) return result;
  return {...result, source: instrument(Buffer.from(result.source).toString('utf8'), filename).code};
}
