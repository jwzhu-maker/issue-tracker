import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';

// The same spreadsheet and ZIP writers run on-device for edited demos. No database code or
// demo issue text needs to cross the network. Load this bundle only on the first export.
export async function buildDemoExport(directory){
  const licenses=await Promise.all(['fflate','write-excel-file'].map(async name=>
    '/*! '+name+'\n'+await readFile('node_modules/'+name+'/LICENSE','utf8')+'\n*/'));
  return build({
    entryPoints:['server/statistics-export.mjs'],outfile:directory+'/vendor/demo-export.js',
    banner:{js:licenses.join('\n')},
    bundle:true,minify:true,platform:'browser',format:'esm',target:'es2022',
  });
}
