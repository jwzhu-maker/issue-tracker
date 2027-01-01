import {statusName} from '../public/issue-workflow.js';
import {emailSubject} from './email.mjs';
import {escape,notificationMessage} from './notification-email.mjs';

function issueBlock(origin,code,issue){
  const url=new URL('/',origin);
  url.searchParams.set('issue',issue.number);
  url.searchParams.set('workspace',code);
  const title=`#${issue.number} ${emailSubject(issue.title)}`;
  const by='Raised by '+emailSubject(issue.reporter||'Unknown reporter');
  const due=[issue.due_date,issue.due_time].filter(Boolean).join(' ');
  const details=`${issue.priority} priority · ${statusName(issue.status,issue)}${due?' · Due '+due:''}`;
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

export function issueMessage(origin,workspace,heading,groups,calendar){
  const date=calendar?`${calendar.today} · ${calendar.zone}`:'';
  const sections=[];
  for(const [name,issues] of groups){
    if(name){
      const label=`${name} (${issues.length})`;
      sections.push({text:label,html:`<h2 style="margin:24px 0 0;font-size:16px;color:#69368e">${escape(label)}</h2>`});
    }
    for(const issue of issues)sections.push(issueBlock(origin,workspace.code,issue));
  }
  return notificationMessage(workspace,heading,sections,'Manage issue emails in Settings.',date);
}
