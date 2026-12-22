import {statusName} from '../public/issue-workflow.js';
import {emailSubject} from './email.mjs';

const entities={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const escape=value=>emailSubject(value).replace(/[&<>"']/g,char=>entities[char]);

function issueBlock(origin,code,issue){
  const url=new URL('/',origin);
  url.searchParams.set('issue',issue.number);
  url.searchParams.set('workspace',code);
  const title=`#${issue.number} ${emailSubject(issue.title)}`;
  const by='Raised by '+emailSubject(issue.reporter||'Unknown reporter');
  const due=[issue.due_date,issue.due_time].filter(Boolean).join(' ');
  const details=`${issue.priority} priority · ${statusName(issue.status,issue.projectType)}${due?' · Due '+due:''}`;
  const link='View issue #'+issue.number;
  return {
    text:[title,by,details,link+' — '+url.href].join('\n'),
    html:`<div style="border-bottom:1px solid #e4dfeb;padding:18px 0">
      <h3 style="font-size:17px;line-height:1.4;margin:0 0 6px">${escape(title)}</h3>
      <div>${escape(by)}</div>
      <div style="color:#595164;margin:2px 0 12px">${escape(details)}</div>
      <a href="${escape(url.href)}" style="color:#69368e;font-weight:bold;text-decoration:underline">${escape(link)} &rarr;</a>
    </div>`,
  };
}

export function issueMessage(origin,{project,code},heading,groups,calendar){
  const workspace=`${emailSubject(project)} (${emailSubject(code)})`;
  const date=calendar?`${calendar.today} · ${calendar.zone}`:'';
  const footer='Manage issue emails in Settings.';
  const text=[workspace,heading,date].filter(Boolean);
  const sections=[];
  for(const [name,issues] of groups){
    const label=name?`${name} (${issues.length})`:'';
    const blocks=issues.map(issue=>issueBlock(origin,code,issue));
    if(label){
      text.push(label);
      sections.push(`<h2 style="margin:24px 0 0;font-size:16px;color:#69368e">${escape(label)}</h2>`);
    }
    for(const block of blocks){
      text.push(block.text);
      sections.push(block.html);
    }
  }
  text.push(footer);
  return {text:text.join('\n\n'),html:`<!doctype html>
<html lang="en"><body style="margin:0;background:#f5f3f8;color:#302938;font:15px/1.5 Arial,sans-serif">
  <div style="max-width:600px;margin:20px auto;background:white;overflow-wrap:anywhere;word-break:break-word">
    <div style="padding:22px 24px;background:#512d70;color:white">
      <div style="font-weight:bold">${escape(workspace)}</div>
      <h1 style="margin:6px 0 0;font-size:24px;line-height:1.3">${escape(heading)}</h1>
      ${date?`<div style="margin-top:6px">${escape(date)}</div>`:''}
    </div>
    <div style="padding:0 24px 22px">${sections.join('')}
      <p style="margin:20px 0 0;color:#655d6e;font-size:13px">${footer}</p>
    </div>
  </div>
</body></html>`};
}
