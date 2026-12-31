import {articleText,checkActivity,commentBatch,commentCursor,commentInput,invalidLabel,labelFull,labelKey,
  labelLimit,pageChanged,reactions,validLabel} from '../public/knowledge-activity.js';
import {pageSize} from '../public/knowledge-model.js';
import {isWorkspaceAdmin} from '../public/project-admins.js';
import {hasHiddenCharacters} from './hidden-characters.mjs';
import {readable} from './knowledge-sharing.mjs';

// Each correlated lookup starts with the page and audience prefix of its index.
// The list doesn't load any bodies, discussion text or per-reader data.
export const audience='a.page_id=p.id AND a.visibility=p.visibility';
const summary=`'viewers',(SELECT count(*) FROM knowledge_readers a WHERE ${audience}),
  'comments',(SELECT count(*) FROM knowledge_comments a WHERE ${audience}),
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
const commentFields='a.id,a.author_id,u.name AS author,a.created,a.version,a.comment,a.anchor';
const withAnchor=row=>({...row,anchor:row.anchor&&JSON.parse(row.anchor)});

async function discussion({db,sql,user,params,fail},id){
  const cursor=commentCursor(params.get('before'),fail);
  const scope=`p.workspace=? AND p.id=?${readable(user)}`, args=[user.workspace,id];
  const [page,comments]=await db.batch([
    sql(`SELECT p.version,(SELECT count(*) FROM knowledge_comments a WHERE ${audience}) AS total
      FROM knowledge_pages p WHERE ${scope}`,...args),
    sql(`SELECT ${commentFields} FROM knowledge_pages p JOIN knowledge_comments a ON ${audience}
      JOIN users u ON u.id=a.author_id WHERE ${scope}${cursor?' AND (a.created,a.id)<(?,?)':''}
      ORDER BY a.created DESC,a.id DESC LIMIT ?`,...args,...(cursor?[cursor.created,cursor.id]:[]),pageSize+1),
  ]);
  if(!page.results.length)fail(404,'Knowledge page not found.');
  return {...page.results[0],...commentBatch(comments.results.map(withAnchor))};
}

export async function knowledgeActivity(context,id,section,commentId,markdown){
  const {db,sql,user,method,fail,limit,readBody,guard,now}=context;
  if(section==='comments'&&!commentId&&method==='GET')return discussion(context,id);
  if(method!==(section==='comments'?(commentId?'DELETE':'POST'):'PATCH'))fail(405,'Unsupported operation.');
  const input=await readBody();
  const scope=`p.workspace=? AND p.id=?${readable(user)}`, args=[user.workspace,id];
  const needsText=section==='comments'&&!commentId&&input.anchor!=null;
  const page=await sql(`SELECT p.version,p.archived${needsText?',p.body':''} FROM knowledge_pages p WHERE ${scope}`,...args).first();
  checkActivity(page,input,fail);
  const opening=section==='readership'&&!Object.hasOwn(input,'read');
  await limit((opening?'knowledge-view:':'knowledge-activity:')+user.id,opening?600:120,600000);

  // Check membership, the exact revision and visibility again in the same
  // transaction as the write. Activity never updates knowledge_pages itself.
  const from=`FROM knowledge_pages p WHERE ${scope} AND p.version=? AND p.archived=0 AND ${guard.sql}`;
  const bindings=[...args,page.version,...guard.args];
  const add=(table,columns,values,extra='')=>sql(`INSERT INTO ${table}(page_id,visibility,${columns})
    SELECT p.id,p.visibility,${values.map(()=>'?').join(',')} ${from} ${extra}`,...values,...bindings);
  const remove=(table,where,...values)=>sql(`DELETE FROM ${table}
    WHERE page_id=? AND visibility=(SELECT p.visibility ${from}) AND ${where}`,id,...bindings,...values);
  let write,comment,key;
  if(section==='readership'){
    if(!opening&&typeof input.read!=='boolean')fail(400,'Choose a page action.');
    write=add('knowledge_readers','user_id,read_version',[user.id,input.read?page.version:0],
      'ON CONFLICT DO '+(opening?'NOTHING':'UPDATE SET read_version=excluded.read_version'));
  }else if(section==='comments'){
    if(commentId){
      write=isWorkspaceAdmin(user)?remove('knowledge_comments','id=?',commentId):
        remove('knowledge_comments','id=? AND author_id=?',commentId,user.id);
    }else{
      comment=commentInput(input,needsText?articleText(markdown,page.body):'',fail);
      write=add('knowledge_comments','id,author_id,created,version,comment,anchor',
        [comment.id,user.id,now,page.version,comment.comment,comment.anchor&&JSON.stringify(comment.anchor)],'ON CONFLICT DO NOTHING');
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
  const statements=[write,sql(`SELECT ${pageActivity} ${from}`,user.id,...bindings)];
  if(comment)statements.push(sql(`SELECT ${commentFields} FROM knowledge_comments a JOIN users u ON u.id=a.author_id
    JOIN knowledge_pages p ON ${audience} WHERE ${scope} AND a.id=? AND a.author_id=?`,...args,comment.id,user.id));
  const [result,status,saved]=await db.batch(statements);
  if(!status.results.length)fail(409,pageChanged);
  const {activity}=withActivity(status.results[0]);
  if(commentId&&!result.meta.changes)fail(404,'Comment not found.');
  if(key&&input.active&&!activity.labels.some(label=>labelKey(label)===key))fail(409,labelFull);
  if(!comment)return {activity};
  // A lost response can be retried with the same ID. A different draft or
  // another member must not be mistaken for the comment just submitted.
  const row=saved.results[0];
  if(!row||row.version!==page.version||row.comment!==comment.comment||
    row.anchor!==(comment.anchor&&JSON.stringify(comment.anchor)))fail(409,pageChanged);
  return {activity,comment:withAnchor(row)};
}
