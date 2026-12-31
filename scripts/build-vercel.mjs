import {buildKnowledgeDocuments} from './build-knowledge-documents.mjs';
import {buildMarkdown} from './build-markdown.mjs';
import {buildDemoExport} from './build-demo-export.mjs';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { stampShell } from '../server/build-info.mjs';
import { readBuildInfo } from './build-info.mjs';

const output = 'dist/vercel';
await mkdir(output, { recursive: true });
await cp('public', output, { recursive: true });
await Promise.all([buildDemoExport(output),buildMarkdown(output),buildKnowledgeDocuments(output)]);
// The page names the commit it was built from, so the frontend's build can be compared with the API's.
const build = readBuildInfo();
await writeFile(output + '/index.html', stampShell(await readFile('app/tracker-shell.html', 'utf8'), build));
console.log('Frontend build', build.commit ?? 'without a commit', build.builtAt);
