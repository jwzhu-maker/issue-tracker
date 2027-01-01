import {articleText,checkActivity,commentBatch,commentCursor,commentInput,commentParent,invalidLabel,labelFull,labelKey,
  labelLimit,missingComment,pageChanged,reactions,replyPreview,validLabel} from '../public/knowledge-activity.js';
import {pageSize,positiveInteger} from '../public/knowledge-model.js';
import {addNotification} from './knowledge-notifications.mjs';
import {isWorkspaceAdmin} from '../public/project-admins.js';
import {hasHiddenCharacters} from './hidden-characters.mjs';
import {readable} from './knowledge-sharing.mjs';

// Each correlated lookup starts with the page and audience prefix of its index.
// The list doesn't load any bodies, discussion text or per-reader data.
export const audience='a.page_id=p.id AND a.visibility=p.visibility';
const commentTotal=`(SELECT count(*) FROM knowledge_comments a WHERE ${audience} AND a.comment IS NOT NULL)`;
const summary=`'viewers',(SELECT count(*) FROM knowledge_readers a WHERE ${audience}),
  'comments',${commentTotal},
  'labels',(SELECT json_group_array(label ORDER BY key) FROM knowledge_labels a WHERE ${audience})`;
export const listActivity=`json_object(${summary}) AS activity`;
// ?1 is always the authenticated member, never an ID supplied in the request.
export const pageActivity=`json_object(${summary},
  'readers',(SELECT count(*) FROM knowledge_readers a WHERE ${audience} AND a.read_version=p.version),
  'viewed',EXISTS(SELECT 1 FROM knowledge_readers a WHERE ${audience} AND a.user_id=?1),
  'read',EXISTS(SELECT 1 FROM knowledge_readers a WHERE ${audience} AND a.user_id=?1 AND a.read_version=p.version),
  'reactions',(SELECT json_group_array(json_object('reaction',reaction,'count',total,'mine',mine)) FROM (
    SELECT reaction,count(*) AS total,max(user_id=?1) AS mine FROM knowledge_reactions a WHERE ${audience} GROUP BY reaction))
  ) AS activity`;
export const withActivity=row=>({...row,activity:JSON.parse(row.activity)});
const children='c.page_id=a.page_id AND c.visibility=a.visibility AND c.parent_id=a.id';
const commentFields=`a.id,a.parent_id AS parentId,a.author_id,u.name AS author,a.created,a.version,a.comment,a.anchor,
  (SELECT count(*) FROM knowledge_comments c WHERE ${children}) AS replyCount`;
const withAnchor=row=>row.comment===null?{...row,author:null,author_id:null}:
  {...row,anchor:row.anchor&&JSON.parse(row.anchor)};

async function discussion({db,sql,user,params,fail},id){
  const cursor=commentCursor(params.get('before'),fail), parent=commentParent(params.get('parentId'),fail);
  const scope=`p.workspace=? AND p.id=?${readable(user)}`, args=[user.workspace,id];
  if(params.has('notification')){
    const notification=Number(params.get('notification'));
    if(parent||cursor||!positiveInteger(notification))fail(400,'Choose a page action.');
    // A notification may point beyond the first page or several levels deep.
    // Fetch just the selected message and its closest ancestors, in one read.
    const [page,thread]=await db.batch([
      sql(`SELECT p.version,${commentTotal} AS total FROM knowledge_pages p WHERE ${scope}`,...args),
      sql(`WITH RECURSIVE path AS (
        SELECT a.*,0 AS depth FROM knowledge_notifications n
        JOIN knowledge_pages p ON p.id=n.page_id AND p.visibility=n.visibility
        JOIN knowledge_comments a ON ${audience} AND a.id=n.comment_id
        WHERE ${scope} AND p.archived=0 AND n.recipient_id=? AND n.id=? AND a.comment IS NOT NULL
        UNION ALL
        SELECT b.*,c.depth+1 FROM path c JOIN knowledge_comments b
          ON b.page_id=c.page_id AND b.visibility=c.visibility AND b.id=c.parent_id WHERE c.depth<?
      ) SELECT ${commentFields} FROM path a JOIN users u ON u.id=a.author_id ORDER BY a.depth DESC`,
      ...args,user.id,notification,pageSize-1),
    ]);
    if(!thread.results.length)fail(404,missingComment);
    return {...page.results[0],thread:thread.results.map(withAnchor)};
  }
  // Page each set of siblings independently. Include the latest few replies
  // per item in one query, without walking entire subtrees on article open.
  const [page,comments]=await db.batch([
    sql(`SELECT p.version,${commentTotal} AS total FROM knowledge_pages p WHERE ${scope}
      AND (? IS NULL OR EXISTS(SELECT 1 FROM knowledge_comments a WHERE ${audience} AND a.id=?))`,...args,parent,parent),
    sql(`WITH selected AS (
        SELECT a.* FROM knowledge_pages p JOIN knowledge_comments a ON ${audience}
        WHERE ${scope} AND a.parent_id IS ?${cursor?' AND (a.created,a.id)<(?,?)':''}
        ORDER BY a.created DESC,a.id DESC LIMIT ?
      ), messages AS (
        SELECT * FROM selected UNION ALL
        SELECT b.* FROM selected a JOIN knowledge_comments b ON b.rowid IN
          (SELECT c.rowid FROM knowledge_comments c WHERE ${children} ORDER BY c.created DESC,c.id DESC LIMIT ?)
      ) SELECT ${commentFields} FROM messages a JOIN users u ON u.id=a.author_id ORDER BY a.created DESC,a.id DESC`,
      ...args,parent,...(cursor?[cursor.created,cursor.id]:[]),pageSize+1,replyPreview),
  ]);
  if(!page.results.length)fail(404,parent?missingComment:'Knowledge page not found.');
  const rows=comments.results.map(withAnchor);
  const batch=commentBatch(rows.filter(row=>row.parentId===parent));
  for(const item of batch.items)if(item.replyCount)item.replies=rows.filter(row=>row.parentId===item.id);
  return {...page.results[0],...batch};
}

// The guarded UPDATE erases the text and quote. Drop the resulting placeholder
// only when it has no replies, then prune any empty deleted ancestors.
const prune=`WITH RECURSIVE empty(id,parent_id) AS (
  SELECT a.id,a.parent_id FROM knowledge_comments a
    WHERE changes()=1 AND a.page_id=?1 AND a.visibility=?2 AND a.id=?3 AND a.comment IS NULL
      AND NOT EXISTS (SELECT 1 FROM knowledge_comments c WHERE ${children})
  UNION ALL
  SELECT a.id,a.parent_id FROM empty e JOIN knowledge_comments a ON a.id=e.parent_id
    WHERE a.page_id=?1 AND a.visibility=?2 AND a.comment IS NULL
      AND NOT EXISTS (SELECT 1 FROM knowledge_comments c WHERE ${children} AND c.id<>e.id)
) DELETE FROM knowledge_comments WHERE page_id=?1 AND visibility=?2 AND id IN (SELECT id FROM empty) RETURNING id`;

export async function knowledgeActivity(context,id,section,commentId,markdown){
  const {db,sql,user,method,fail,limit,readBody,guard,now}=context;
  if(section==='comments'&&!commentId&&method==='GET')return discussion(context,id);
  if(method!==(section==='comments'?(commentId?'DELETE':'POST'):'PATCH'))fail(405,'Unsupported operation.');
  const input=await readBody();
  const scope=`p.workspace=? AND p.id=?${readable(user)}`, args=[user.workspace,id];
  const needsText=section==='comments'&&!commentId&&input.anchor!=null;
  const page=await sql(`SELECT p.version,p.archived,p.visibility${needsText?',p.body':''} FROM knowledge_pages p WHERE ${scope}`,...args).first();
  checkActivity(page,input,fail);
  const opening=section==='readership'&&!Object.hasOwn(input,'read');
  await limit((opening?'knowledge-view:':'knowledge-activity:')+user.id,opening?600:120,600000);

  // Check membership, the exact revision and visibility again in the same
  // transaction as the write. Activity never updates knowledge_pages itself.
  const from=`FROM knowledge_pages p WHERE ${scope} AND p.version=? AND p.archived=0 AND ${guard.sql}`;
  const bindings=[...args,page.version,...guard.args];
  const add=(table,columns,values,extra='',...params)=>sql(`INSERT INTO ${table}(page_id,visibility,${columns})
    SELECT p.id,p.visibility,${values.map(()=>'?').join(',')} ${from} ${extra}`,...values,...bindings,...params);
  const remove=(table,where,...values)=>sql(`DELETE FROM ${table}
    WHERE page_id=? AND visibility=(SELECT p.visibility ${from}) AND ${where}`,id,...bindings,...values);
  let write,comment,key;
  if(section==='readership'){
    if(!opening&&typeof input.read!=='boolean')fail(400,'Choose a page action.');
    write=add('knowledge_readers','user_id,read_version',[user.id,input.read?page.version:0],
      'ON CONFLICT DO '+(opening?'NOTHING':'UPDATE SET read_version=excluded.read_version'));
  }else if(section==='comments'){
    if(commentId){
      write=sql(`UPDATE knowledge_comments SET comment=NULL,anchor=NULL
        WHERE page_id=? AND visibility=(SELECT p.visibility ${from}) AND id=? AND comment IS NOT NULL
        AND (author_id=? OR ?)`,id,...bindings,commentId,user.id,Number(isWorkspaceAdmin(user)));
    }else{
      comment=commentInput(input,needsText?articleText(markdown,page.body):'',fail);
      write=add('knowledge_comments','id,author_id,created,version,comment,anchor,parent_id',
        [comment.id,user.id,now,page.version,comment.comment,comment.anchor&&JSON.stringify(comment.anchor),comment.parentId],
        `AND (? IS NULL OR EXISTS(SELECT 1 FROM knowledge_comments a
          WHERE ${audience} AND a.id=? AND a.comment IS NOT NULL)) ON CONFLICT DO NOTHING`,comment.parentId,comment.parentId);
    }
  }else{
    const {active,reaction}=input;
    if(typeof active!=='boolean')fail(400,'Choose a page action.');
    if(section==='labels'){
      const label=typeof input.label==='string'?input.label.trim().normalize('NFC'):'';
      if(!validLabel(label,hasHiddenCharacters))fail(400,invalidLabel);
      key=labelKey(label);
      write=active?add('knowledge_labels','key,label',[key,label],
        `AND (SELECT count(*) FROM knowledge_labels a WHERE ${audience})<${labelLimit} ON CONFLICT DO NOTHING`):
        remove('knowledge_labels','key=?',key);
    }else{
      if(typeof reaction!=='string'||!Object.hasOwn(reactions,reaction))fail(400,'Choose a reaction.');
      write=active?add('knowledge_reactions','reaction,user_id',[reaction,user.id],'ON CONFLICT DO NOTHING'):
        remove('knowledge_reactions','reaction=? AND user_id=?',reaction,user.id);
    }
  }
  const statements=[write];
  if(commentId)statements.push(sql(prune,id,page.visibility,commentId));
  if(comment)statements.push(addNotification(sql,id,page.visibility,comment.id),
    sql(`SELECT ${commentFields} FROM knowledge_comments a JOIN users u ON u.id=a.author_id
    JOIN knowledge_pages p ON ${audience} WHERE ${scope} AND a.id=?`,...args,comment.id));
  statements.push(sql(`SELECT ${pageActivity} ${from}`,user.id,...bindings));
  const results=await db.batch(statements), status=results.at(-1);
  if(!status.results.length)fail(409,pageChanged);
  const {activity}=withActivity(status.results[0]);
  if(commentId){
    if(!results[0].meta.changes)fail(404,missingComment);
    return {activity,removed:results[1].results.map(row=>row.id)};
  }
  if(key&&input.active&&!activity.labels.some(label=>labelKey(label)===key))fail(409,labelFull);
  if(!comment)return {activity};
  // A lost response can be retried with the same ID. A different draft or
  // another member must not be mistaken for the comment just submitted.
  const notification=results[1].results[0], row=results[2].results[0];
  if(!row&&comment.parentId)fail(404,missingComment);
  if(!row||row.author_id!==user.id||row.version!==page.version||row.comment!==comment.comment||row.parentId!==comment.parentId||
    row.anchor!==(comment.anchor&&JSON.stringify(comment.anchor)))fail(409,pageChanged);
  if(notification)await context.notify(notification.id);
  return {activity,comment:withAnchor(row)};
}
