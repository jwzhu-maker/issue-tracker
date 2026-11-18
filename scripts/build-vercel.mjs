import { cp, mkdir } from 'node:fs/promises';

const output = 'dist/vercel';
await mkdir(output, { recursive: true });
await cp('public', output, { recursive: true });
await cp('app/tracker-shell.html', output + '/index.html');
