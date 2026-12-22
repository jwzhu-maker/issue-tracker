import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';

// The tracker runs as static ES modules on both hosts. Ship the locked packages
// and their notices locally so descriptions and drafts never need a CDN.
export async function buildMarkdown(directory){
  const notices=await Promise.all([
    'markdown-it/LICENSE','dompurify/LICENSE','linkify-it/LICENSE','mdurl/LICENSE',
    'punycode.js/LICENSE-MIT.txt','uc.micro/LICENSE.txt','markdown-it/node_modules/entities/LICENSE',
  ].map(async path=>'/*! '+path+'\n'+await readFile('node_modules/'+path,'utf8')+'\n*/'));
  return build({
    stdin:{contents:`export {default as MarkdownIt} from 'markdown-it';
      export {default as createDOMPurify} from 'dompurify';`,resolveDir:process.cwd()},
    outfile:directory+'/vendor/markdown.js',banner:{js:notices.join('\n')},
    bundle:true,minify:true,platform:'browser',format:'esm',target:'es2022',
  });
}
