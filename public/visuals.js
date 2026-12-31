// Line icons and dashboard artwork.
const paths={
 upload:'<path d="M12 16V4m-5 5 5-5 5 5M4 17v4h16v-4"/>',
 share:'<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.5 6.8-4M8.6 13.5l6.8 4"/>',
 globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
 maximize:'<path d="M14 4h6v6m0-6-7 7M10 20H4v-6m0 6 7-7"/>',
 restore:'<path d="M20 10h-6V4m0 6 7-7M4 14h6v6m0-6-7 7"/>',
 knowledge:'<path d="M12 6c-3-2-6-2.5-10-1v14c4-1.5 7-1 10 1 3-2 6-2.5 10-1V5c-4-1.5-7-1-10 1v14"/>',
 lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
 folder:'<path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
 archive:'<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8m-9 5h4"/>',
 edit:'<path d="m4 16 12-12a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4M4 16l4 4"/>',
 link:'<path d="m9 15 6-6m-4-3 2-2a5 5 0 0 1 7 7l-3 3m-4 4-2 2a5 5 0 0 1-7-7l3-3"/>',
 decision:'<path d="m12 2 10 10-10 10L2 12zM8.5 12l2.5 2.5 4.5-5"/>',
 release:'<path d="M5 21V4m0 1c5-5 9 4 15 0v10c-6 4-10-5-15 0"/>',
 home:'<path d="m3 11 9-8 9 8M5.5 9v11h13V9M10 20v-6h4v6"/>',
 rotate:'<path d="M21 4v6h-6M21 10a9 9 0 1 0-.6 6"/>',
 rows:'<path d="M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11"/>',
 columns:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m6-16v16"/>',
 move:'<path d="M4 8h16l-4-4M20 16H4l4 4"/>',
 monitor:'<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4m-5 0h10"/>',
 phone:'<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>',
 play:'<path d="M6 4 20 12 6 20Z" fill="currentColor"/>',
 images:'<rect x="6" y="3" width="15" height="15" rx="2"/><path d="m6 14 4-4 3 3 2-2 6 5M3 7v12a2 2 0 0 0 2 2h12"/><circle cx="16" cy="7" r="1"/>',
 sparkles:'<path d="m10 4 2.2 5.8L18 12l-5.8 2.2L10 20l-2.2-5.8L2 12l5.8-2.2zM19 2l.9 2.1L22 5l-2.1.9L19 8l-.9-2.1L16 5l2.1-.9z"/>',
 layers:'<path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
 overview:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
 issues:'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 13h5"/>',
 assigned:'<circle cx="9" cy="7" r="4"/><path d="M2 21v-2a6 6 0 0 1 6-6h2a6 6 0 0 1 4 1.5M15 9l2 2 5-5"/>',
 mine:'<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h7M8 17h5"/>',
 users:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M17 14a5 5 0 0 1 4 5"/>',
 code:'<path d="m8 8-4 4 4 4m8-8 4 4-4 4m-3-12-3 16"/>',chev:'<path d="m9 5 7 7-7 7"/>',down:'<path d="m6 9 6 6 6-6"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/>',
 user:'<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
 activity:'<path d="M2 12h5l3-8 4 16 3-8h5"/>',circle:'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', check:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
 list:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h4"/>',
 arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',search:'<circle cx="10" cy="10" r="6.5"/><path d="m15 15 5 5"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.1"/>',
 warning:'<path d="M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3zM12 9v4m0 4v.1"/>',
 xCircle:'<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6m0-6-6 6"/>',
 x:'<path d="m6 6 12 12M18 6 6 18"/>',menu:'<path d="M3 6h18M3 12h18M3 18h18"/>',filter:'<path d="M3 6h18M6 12h12M9 18h6"/>',
 shield:'<path d="m12 3 8 3v5c0 5-4 8-8 10-4-2-8-5-8-10V6z"/><path d="m8 12 3 3 5-6"/>',
 board:'<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 3v18M12 8h5M12 12h3"/>',logout:'<path d="M10 4H4v16h6M9 12h12m-5-5 5 5-5 5"/>',
 bug:'<rect x="7" y="7" width="10" height="13" rx="5"/><path d="m9 7-2-3m8 3 2-3M3 11h4m10 0h4M3 16h4m10 0h4"/>',
 clip:'<path d="m8 14 7-7a3 3 0 0 1 4 4l-9 9a5 5 0 0 1-7-7L13 3"/>',copy:'<rect x="8" y="8" width="11" height="11" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',download:'<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>',
 bars:'<path d="M5 19v-4m7 4V9m7 10V4"/>',key:'<circle cx="8" cy="9" r="5"/><path d="m12 13 8 8m-3-3 3-3"/>',
 settings:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 9 4.6 1.7 1.7 0 0 0 10 3v-.2h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1z"/>',
 eye:'<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.5"/>',
 'eye-off':'<path d="m3 3 18 18M10.6 6.1A10.7 10.7 0 0 1 12 6c6 0 9.5 6 9.5 6a16 16 0 0 1-2.1 2.7M6.2 6.2C3.8 8 2.5 12 2.5 12s3.5 6 9.5 6a9.8 9.8 0 0 0 3.2-.5M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'};
export function iconMask(name){
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
export function ic(name,size=18){return '<svg aria-hidden="true" class="icon" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+paths[name]+'</svg>';}
export const brand='<svg class="brandmark" width="36" height="40" viewBox="0 0 36 40" aria-hidden="true"><path fill="#6235bf" d="m2 22 16-9 16 9v7l-16 9L2 29z"/><path fill="#ab8add" d="m2 22 16-9 16 9-16 9z"/><path fill="#794cc4" d="m2 12 16-9 16 9v7l-16 9-16-9z"/><path fill="#c1a6ee" d="m2 12 16-9 16 9-16 9z"/><path fill="#835ac6" d="m18 21 16-9v7l-16 9z"/></svg>';
export const artwork='<svg class="hero-art" viewBox="0 0 420 175" fill="none" aria-hidden="true"><defs><pattern id="grid" width="34" height="20" patternUnits="userSpaceOnUse"><path d="m-17 0 51 30m-34 0L51 0" stroke="#ac88d7" opacity=".14"/></pattern><linearGradient id="surface" x2="1" y2="1"><stop stop-color="#f2e6ff"/><stop offset="1" stop-color="#bca1ef"/></linearGradient></defs><path fill="url(#grid)" d="M0 0h420v175H0z"/><g transform="translate(13,-5)"><path d="m85 116 119-65 106 56-120 68z" fill="#291744" opacity=".5"/><path d="m86 104 118-66 105 56v10l-118 66-105-56z" fill="#7851a8"/><path d="m86 104 118-66 105 56-118 66z" fill="#9470bd"/><path d="m85 88 119-66 105 56v10l-118 66-106-56z" fill="#a886cf"/><path d="m85 88 119-66 105 56-118 66z" fill="#c6afe5"/><path d="m84 70 120-66 106 57v9l-119 67L84 80z" fill="#a98acb"/><path d="m84 70 120-66 106 57-119 67z" fill="url(#surface)"/><g transform="matrix(.94 .5 -.94 .53 201 20)" fill="#9d7eb6"><rect width="58" height="5" rx="2"/><rect y="9" width="41" height="3" rx="1.5" opacity=".6"/><rect y="28" width="12" height="12" rx="3" fill="#9b79ba"/><path d="m3 33 3 3 5-6" stroke="white" stroke-width="2"/><rect x="19" y="31" width="54" height="4" rx="2"/><rect y="48" width="12" height="12" rx="3" fill="#9b79ba"/><path d="m3 53 3 3 5-6" stroke="white" stroke-width="2"/><rect x="19" y="51" width="45" height="4" rx="2"/><rect y="68" width="12" height="12" rx="3" fill="#b8a1ce"/><rect x="19" y="71" width="52" height="4" rx="2"/></g><g transform="translate(287,63) rotate(14)"><rect x="0" y="6" width="39" height="39" rx="11" fill="#3f8c73"/><rect width="39" height="39" rx="11" fill="#9be1bf"/><path d="m11 20 6 6 12-15" stroke="#28694d" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></g><g stroke="#ceb4e7" stroke-width="2"><path d="M65 46h10m-5-5v10m258 67h8m-4-4v8"/></g><circle cx="310" cy="30" r="2" fill="#c4acdf"/></g></svg>';

