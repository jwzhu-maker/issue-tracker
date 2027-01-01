import {emailSubject} from './email.mjs';

const entities={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
export const escape=value=>emailSubject(value).replace(/[&<>"']/g,char=>entities[char]);

// Each section provides matching plain text and trusted HTML. Escape all
// dynamic values before including them in a section's markup.
export function notificationMessage({project,code},heading,sections,footer,date=''){
  const workspace=`${emailSubject(project)} (${emailSubject(code)})`;
  const text=[workspace,heading,date,...sections.map(section=>section.text),footer].filter(Boolean);
  return {text:text.join('\n\n'),html:`<!doctype html>
<html lang="en"><body style="margin:0;background:#f5f3f8;color:#302938;font:15px/1.5 Arial,sans-serif">
  <div style="max-width:600px;margin:20px auto;background:white;overflow-wrap:anywhere;word-break:break-word">
    <div style="padding:22px 24px;background:#512d70;color:white">
      <div style="font-weight:bold">${escape(workspace)}</div>
      <h1 style="margin:6px 0 0;font-size:24px;line-height:1.3">${escape(heading)}</h1>
      ${date?`<div style="margin-top:6px">${escape(date)}</div>`:''}
    </div>
    <div style="padding:0 24px 22px">${sections.map(section=>section.html).join('')}
      <p style="margin:20px 0 0;color:#655d6e;font-size:13px">${escape(footer)}</p>
    </div>
  </div>
</body></html>`};
}
