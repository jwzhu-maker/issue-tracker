import {newPageId,pageBatch,pageSize,positiveInteger} from '../public/knowledge-model.js';
import {isWorkspaceAdmin} from '../public/project-admins.js';

const unavailable='This public link is unavailable.';
const changed='Sharing changed. Open Share again to review access.';
const active=`NOT EXISTS (SELECT 1 FROM workspace_lifecycle l WHERE l.workspace=s.workspace AND l.delete_at IS NOT NULL)`;
// Every read of a page goes through this. To anyone else an admins-only page is missing: a
// refusal would confirm that the address exists.
export const readable=(user,table='p')=>isWorkspaceAdmin(user)?'':` AND ${table}.visibility='members'`;
// Limiting a page to admins deletes its public link. Check again wherever a link is read.
const published="p.archived=0 AND p.visibility='members'";
const validToken=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);

// A signed-in editor can convert a pasted public URL from the same project
// into a normal internal reference without storing the grant in a draft.
export async function resolveShare({method,sql,readBody,user,limit,fail}){
  if(method!=='POST')fail(405,'Unsupported operation.');
  await limit('knowledge-search:'+user.id,300,600000);
  const {token}=await readBody();
  if(!validToken(token))fail(404,unavailable);
  const row=await sql(`SELECT s.page_id,p.title FROM knowledge_shares s
    LEFT JOIN knowledge_pages p ON p.id=s.page_id AND p.workspace=s.workspace AND ${published}
    WHERE s.token=? AND s.workspace=? AND ${active}`,token,user.workspace).first();
  if(!row||row.page_id&&!row.title)fail(404,unavailable);
  return row.page_id?{id:row.page_id,title:row.title}:{id:'all'};
}

// Do not accept a project, page ID or user identity from a public reader. The
// secret in the URL fragment is the only grant. Neither response includes a
// project identifier, member, folder, version history or related issue data.
export async function sharedKnowledge(sql,fail,{token,offset=0}){
  if(!validToken(token))fail(404,unavailable);
  if(!Number.isSafeInteger(offset)||offset<0)fail(400,'Invalid page offset.');
  const item=await sql(`SELECT s.page_id,p.title,p.kind,p.body,p.updated FROM knowledge_shares s
    LEFT JOIN knowledge_pages p ON p.id=s.page_id AND p.workspace=s.workspace AND ${published}
    WHERE s.token=? AND ${active}`,token).first();
  if(!item)fail(404,unavailable);
  if(item.page_id){
    if(!item.title)fail(404,unavailable);
    const {title,kind,body,updated}=item;
    return {type:'page',title,kind,body,updated};
  }
  // Check the library grant again in the same statement that reads the list.
  // A library grant never implies access to any individual page.
  const {results}=await sql(`SELECT grant_page.token,p.title,p.kind,p.updated FROM knowledge_shares s
    JOIN knowledge_shares grant_page ON grant_page.workspace=s.workspace
    JOIN knowledge_pages p ON p.id=grant_page.page_id AND p.workspace=s.workspace
    WHERE s.token=? AND s.page_id IS NULL AND ${published} AND ${active}
    ORDER BY p.updated DESC,p.id DESC LIMIT ? OFFSET ?`,token,pageSize+1,offset).all();
  return {type:'library',...pageBatch(results,offset)};
}

export async function shareKnowledge({method,user,sql,readBody,limit,guard,now,fail},id){
  const workspace=user.workspace;
  const page=id?await sql(`SELECT author_id,archived,visibility,version FROM knowledge_pages p WHERE workspace=? AND id=?${readable(user)}`,
    workspace,id).first():null;
  if(id&&!page)fail(404,'Knowledge page not found.');
  // An archived or admins-only page has to be opened to the team before it can go public.
  const manage=!page?.archived&&(!page||page.visibility==='members')&&(isWorkspaceAdmin(user)||page?.author_id===user.id);
  if(method==='GET'){
    const share=await sql('SELECT token FROM knowledge_shares WHERE workspace=? AND page_id IS ?',workspace,id).first();
    return {manage,token:share?.token??null};
  }
  if(method!=='PATCH')fail(405,'Unsupported operation.');
  if(!manage)fail(403,'You cannot change public access.');
  await limit('knowledge-share:'+user.id,60,600000);
  const {audience,version,token}=await readBody();
  if(audience==='team'){
    if(typeof token!=='string')fail(400,'Choose a public link to revoke.');
    // Never let a stale dialog revoke a replacement link.
    const result=await sql(`DELETE FROM knowledge_shares WHERE token=? AND workspace=? AND page_id IS ? AND ${guard.sql}`,
      token,workspace,id,...guard.args).run();
    if(!result.meta.changes)fail(409,changed);
    return {manage,token:null};
  }
  if(audience!=='anyone'||token!==null)fail(400,'Choose a sharing option.');
  if(page&&(!positiveInteger(version)||version!==page.version))fail(409,'This page changed. Open the latest version before sharing.');
  const next=newPageId()+newPageId();
  const condition=page?`AND EXISTS (SELECT 1 FROM knowledge_pages p WHERE p.workspace=? AND p.id=? AND ${published} AND p.version=?)`:'';
  const result=await sql(`INSERT OR IGNORE INTO knowledge_shares(token,workspace,page_id,created_by,created)
    SELECT ?,?,?,?,? WHERE ${guard.sql} ${condition}`,
    next,workspace,id,user.id,now,...guard.args,...(page?[workspace,id,version]:[])).run();
  if(!result.meta.changes)fail(409,changed);
  return {manage,token:next};
}
