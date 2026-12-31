import {positiveInteger} from '../public/knowledge-model.js';
import {deliverTrackerEmail,emailSubject} from './email.mjs';
import {escape,notificationMessage} from './notification-email.mjs';
import {readable} from './knowledge-sharing.mjs';

const batchSize=20;
const membership=`u.workspace=p.workspace AND u.blocked=0 AND u.pending=0
  AND (p.visibility='members' OR u.role IN ('admin','project-admin','sub-admin'))`;
const message=`a.page_id=n.page_id AND a.visibility=n.visibility AND a.id=n.comment_id AND a.comment IS NOT NULL`;
const article='p.id=n.page_id AND p.visibility=n.visibility AND p.archived=0';
const inbox=user=>`FROM knowledge_notifications n JOIN knowledge_pages p ON ${article}
  JOIN knowledge_comments a ON ${message}
  WHERE n.recipient_id=? AND p.workspace=?${readable(user)}`;

// This immediately follows the guarded comment insert in the same D1 batch.
// A retried request inserts zero messages and cannot enqueue another alert.
export function addNotification(sql,pageId,visibility,commentId){
  return sql(`INSERT INTO knowledge_notifications(recipient_id,page_id,visibility,comment_id)
    SELECT u.id,a.page_id,a.visibility,a.id
    FROM knowledge_comments a JOIN knowledge_pages p ON p.id=a.page_id AND p.visibility=a.visibility
    LEFT JOIN knowledge_comments parent ON parent.page_id=a.page_id AND parent.visibility=a.visibility
      AND parent.id=a.parent_id
    JOIN users u ON u.id=CASE WHEN a.parent_id IS NULL THEN p.author_id ELSE parent.author_id END
    WHERE changes()=1 AND a.page_id=? AND a.visibility=? AND a.id=? AND a.author_id<>u.id
      AND ${membership} RETURNING id`,pageId,visibility,commentId);
}

export function unreadKnowledge(sql,user){
  return sql(`SELECT count(*) AS unread ${inbox(user)} AND n.read_at IS NULL`,user.id,user.workspace);
}

export async function knowledgeNotifications({sql,db,params,user,method,readBody,fail,limit,guard,now}){
  const args=[user.id,user.workspace], count=unreadKnowledge(sql,user);
  if(method==='GET'){
    if(params.get('count')==='1')return count.first();
    const before=params.get('before');
    if(before!==null&&!positiveInteger(Number(before)))fail(400,'Invalid page offset.');
    const [summary,rows]=await db.batch([count,sql(`SELECT n.id,n.read_at AS readAt,n.page_id AS pageId,p.title,
      a.created,a.parent_id IS NOT NULL AS reply,substr(a.comment,1,180) AS excerpt,
      (SELECT name FROM users WHERE id=a.author_id) AS author
      ${inbox(user)}${before?' AND n.id<?':''} ORDER BY n.id DESC LIMIT ?`,
      ...args,...(before?[Number(before)]:[]),batchSize+1)]);
    const items=rows.results.slice(0,batchSize);
    return {...summary.results[0],items,next:rows.results.length>batchSize?items.at(-1).id:null};
  }
  if(method!=='PATCH')fail(405,'Unsupported operation.');
  const {id,through}=await readBody();
  const all=through!==undefined;
  if(!positiveInteger(all?through:id)||all&&id!==undefined)fail(400,'Choose a page action.');
  await limit('knowledge-notification:'+user.id,240,600000);
  // A new arrival after the list was loaded must stay unread. Hidden audiences
  // and other accounts are excluded from both individual and bulk updates.
  const [,summary]=await db.batch([sql(`UPDATE knowledge_notifications SET read_at=?
    WHERE id IN (SELECT n.id ${inbox(user)} AND n.read_at IS NULL AND n.id${all?'<=':'='}?)
      AND ${guard.sql}`,now,...args,all?through:id,...guard.args),count]);
  return summary.results[0];
}

export const knowledgeMailEnabled=user=>user.knowledge_mail==null
  ? !['daily','off'].includes(user.issue_mail) : user.knowledge_mail===1;

// Only deliver after commit. Recheck the current audience and recipient before
// making a provider request. No comment text, quotes or public sharing grants
// ever leave the project in an email.
export async function alertKnowledge(env,origin,notificationId){
  if(!env.RESEND_API_KEY||!env.WORKSPACE_EMAIL_FROM)return;
  const row=await env.DB.prepare(`SELECT u.email,u.issue_mail,u.knowledge_mail,n.page_id,
    a.parent_id,author.name AS author,p.title,p.visibility,w.name AS project,coalesce(w.current_code,w.code) AS code
    FROM knowledge_notifications n JOIN knowledge_pages p ON ${article}
    JOIN knowledge_comments a ON ${message} JOIN users author ON author.id=a.author_id
    JOIN users u ON u.id=n.recipient_id JOIN workspaces w ON w.code=p.workspace
    LEFT JOIN workspace_lifecycle l ON l.workspace=p.workspace
    WHERE n.id=? AND ${membership} AND l.delete_at IS NULL`).bind(notificationId).first();
  if(!row||!knowledgeMailEnabled(row))return;
  const url=new URL('/',env.TRUSTED_FRONTEND_ORIGIN||origin);
  url.searchParams.set('workspace',row.code);
  url.searchParams.set('knowledge',row.page_id);
  url.searchParams.set('notification',notificationId);
  const action=row.parent_id?'replied to your comment':'commented on your article';
  const heading=row.parent_id?'New reply to your Knowledge comment':'New comment on your Knowledge article';
  const detail=row.visibility==='admins'?'Sign in to read the discussion on this restricted article.'
    :emailSubject(row.author)+' '+action+' in “'+emailSubject(row.title)+'”.';
  const link='View the discussion in Knowledge';
  const body=notificationMessage(row,heading,[{
    text:[detail,link,url.href].join('\n\n'),
    html:`<p style="margin:20px 0 14px">${escape(detail)}</p>
      <a style="color:#69368e;font-weight:bold;text-decoration:underline" href="${escape(url.href)}">${link} &rarr;</a>`,
  }],'Manage Knowledge emails in Settings.');
  const result=await deliverTrackerEmail(env,{to:[row.email],subject:heading+' · '+row.project,...body},
    'knowledge/'+row.page_id+'/'+notificationId);
  if(result!=='sent')console.error('Knowledge email failed',notificationId,result);
}
