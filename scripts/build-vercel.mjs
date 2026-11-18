import { cp, mkdir, writeFile } from 'node:fs/promises';

const output = 'dist/vercel';
await mkdir(output, { recursive: true });
await cp('public', output, { recursive: true });
await writeFile(output + '/index.html', `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Issue tracker · UAT workspace</title>
  <link rel="icon" href="/favicon.svg">
  <link rel="stylesheet" href="/tracker.css">
</head>
<body><div id="tracker"></div><script type="module" src="/tracker.js"></script></body>
</html>`);

