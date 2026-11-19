import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

// The page head is what WhatsApp, Flight and other chat apps read to draw a link preview. They
// read it without running scripts, and need an absolute address for the picture.
const html = await readFile('app/tracker-shell.html', 'utf8');
const head = html.slice(0, html.indexOf('</head>'));
const tags = [...head.matchAll(/<(meta|link)\b([^>]*)>/g)].map(([, tag, attributes]) =>
  ({tag, ...Object.fromEntries([...attributes.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, key, value]) => [key, value]))}));
const meta = key => tags.find(t => t.tag === 'meta' && (t.property === key || t.name === key))?.content;
const link = rel => tags.find(t => t.tag === 'link' && t.rel === rel)?.href;

async function png(path) {
  const bytes = await readFile(path);
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], path + ' is not a PNG');
  return {width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), size: bytes.length};
}

test('the page describes itself for link previews in the same words everywhere', () => {
  const description = meta('description');
  assert.ok(description && description.length >= 50 && description.length <= 200, 'a one-to-two-line description');
  assert.equal(meta('og:description'), description);
  assert.equal(meta('og:site_name'), 'Issue tracker');
  assert.match(meta('og:title'), /^Issue tracker · /);
  assert.equal(meta('og:type'), 'website');
  assert.equal(meta('twitter:card'), 'summary_large_image');
  assert.ok(meta('og:image:alt'));
});

test('the preview picture has an absolute production address, real dimensions and a small file', async () => {
  const address = new URL(meta('og:image'));
  assert.equal(address.protocol, 'https:');
  assert.equal(address.host, 'issue-tracker-uat.vercel.app');
  const picture = await png('public' + address.pathname);
  assert.deepEqual([picture.width, picture.height], [Number(meta('og:image:width')), Number(meta('og:image:height'))]);
  assert.deepEqual([picture.width, picture.height], [1200, 630]);
  assert.equal(meta('og:image:type'), 'image/png');
  // WhatsApp leaves out pictures much over 300 KB.
  assert.ok(picture.size < 300 * 1024, 'social-preview.png is ' + picture.size + ' bytes');
});

test('phones and chat apps get a square PNG icon, while browsers keep the SVG favicon', async () => {
  assert.equal(link('apple-touch-icon'), '/apple-touch-icon.png');
  const icon = await png('public/apple-touch-icon.png');
  assert.deepEqual([icon.width, icon.height], [180, 180]);
  assert.equal(link('icon'), '/favicon.svg');
});

test('the public directory badge is discoverable in static HTML with a narrow image policy', () => {
  const body=html.slice(html.indexOf('<body'));
  const footer=body.match(/<footer\b[^>]*id="directory-badge"[^>]*>([\s\S]*?)<\/footer>/)?.[1];
  assert.ok(footer);
  assert.match(footer,/<a href="https:\/\/xinquji\.com" target="_blank" rel="noopener noreferrer">/);
  assert.match(footer,/<img src="https:\/\/xinquji\.com\/badge" alt="Featured on 新趣集" width="200" height="54" loading="lazy" referrerpolicy="no-referrer">/);
  const csp=tags.find(tag=>tag['http-equiv']==='Content-Security-Policy')?.content?.split(';').map(part=>part.trim());
  assert.ok(csp.includes("img-src 'self' data: https://xinquji.com/badge"));
  assert.deepEqual(csp.filter(part=>part.includes('xinquji.com')),["img-src 'self' data: https://xinquji.com/badge"]);
});
