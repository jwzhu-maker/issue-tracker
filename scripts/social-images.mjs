// Renders the link-preview picture and the home-screen icon that messaging apps and phones show for
// this site. Run it after changing the artwork or wording, then commit the PNG files it writes:
//   node scripts/social-images.mjs
// sharp is installed with Miniflare. The fonts come from the machine that runs the script.
import sharp from 'sharp';
import {writeFile} from 'node:fs/promises';
import {artwork, brand} from '../public/visuals.js';

const font = "Inter, 'Helvetica Neue', Helvetica, Arial, sans-serif";
// Reuse the dashboard's own drawings so the preview matches the site.
const place = (svg, attributes) => svg.replace(/^<svg[^>]*?(viewBox="[^"]+")[^>]*>/, (_, viewBox) => `<svg ${attributes} ${viewBox}>`);
const chip = (x, y, width, label) => `<g transform="translate(${x},${y})"><rect width="${width}" height="48" rx="24" fill="#ffffff" fill-opacity="0.12" stroke="#e2cfe9" stroke-opacity="0.35"/><text x="24" y="31" font-family="${font}" font-size="20" font-weight="600" fill="#f3eaf7">${label}</text></g>`;

const preview = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="backdrop" x1="0" y1="0" x2="1" y2="0.36">
      <stop offset="0" stop-color="#382342"/><stop offset="0.6" stop-color="#51305e"/><stop offset="1" stop-color="#5b3669"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#backdrop)"/>
  ${place(artwork, 'x="610" y="135" width="620" height="258"')}
  ${place(brand, 'x="72" y="74" width="54" height="60"')}
  <text x="142" y="118" font-family="${font}" font-size="30" font-weight="700" fill="#e2cfe9" letter-spacing="0.5">Issue tracker</text>
  <text x="72" y="248" font-family="${font}" font-size="64" font-weight="700" fill="#ffffff" letter-spacing="-1">Report bugs.</text>
  <text x="72" y="324" font-family="${font}" font-size="64" font-weight="700" fill="#ffffff" letter-spacing="-1">Track every fix.</text>
  <text x="72" y="388" font-family="${font}" font-size="26" fill="#e2d5e7">Screenshots, video and history in one place,</text>
  <text x="72" y="424" font-family="${font}" font-size="26" fill="#e2d5e7">with a workspace for each project.</text>
  ${chip(72, 486, 214, 'Open → Closed')}
  ${chip(302, 486, 240, 'Evidence uploads')}
  ${chip(558, 486, 256, 'Testing statistics')}
</svg>`;

// iOS draws its own rounded corners and fills transparency with black, so the icon is a full square.
const icon = `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 40 40">
  <rect width="40" height="40" fill="#754d97"/>
  <g stroke="#e9d8f5" stroke-width="2" stroke-linejoin="round" fill="none"><path d="m7 13 13-7 13 7-13 7zM7 20l13 7 13-7M7 27l13 7 13-7"/></g>
</svg>`;

const png = (svg, size) => sharp(Buffer.from(svg), {density: 72}).resize(size.width, size.height).png({compressionLevel: 9, palette: true}).toBuffer();
await writeFile('public/social-preview.png', await png(preview, {width: 1200, height: 630}));
await writeFile('public/apple-touch-icon.png', await png(icon, {width: 180, height: 180}));
console.log('Wrote public/social-preview.png and public/apple-touch-icon.png');
