import MarkdownIt from 'markdown-it';
import {positiveInteger,linkedIds,newPageId,pageBatch,pageError,pageFields,pageKinds,pageSize,
  pageValues,trackerMarkdown} from '../public/knowledge-model.js';
import {isWorkspaceAdmin} from '../public/project-admins.js';
import {hasHiddenCharacters} from './hidden-characters.mjs';
import {substringMatch} from './issue-browser.mjs';
import {issueStatus,publicNumber} from './issue-reads.mjs';

const markdown=trackerMarkdown(MarkdownIt);
const missing='Knowledge page not found.';
const conflict='This page changed. Open the latest version before saving.';
const metadata=`p.id,p.title,p.folder,p.kind,p.archived,p.visibility,p.version,p.updated,p.created,p.author_id,
  p.editor_id,u.name AS editor`;
const pages=' FROM knowledge_pages p JOIN users u ON u.id=p.editor_id';
// Every read goes through this. To anyone else an admins-only page is missing: a refusal
// would confirm that the address exists.
const readable=(user,table='p')=>isWorkspaceAdmin(user)?'':` AND ${table}.visibility='members'`;
const recent=' ORDER BY p.updated DESC,p.id DESC LIMIT ? OFFSET ?';

// Append this *after* the event and any uploads. changes() carries the successful
// version check through the batch. The migration clears only the replaced source.
export function indexIssuePages(sql,workspace,ref,source,text){
  const ids=linkedIds(markdown,text,'knowledge');
  if(!ids.length)return null;
  return sql(`INSERT INTO knowledge_links(page_id,issue_id,source)
    SELECT p.id,i.id,? FROM issues i JOIN knowledge_pages p ON p.workspace=i.workspace
    WHERE changes()=1 AND i.workspace=? AND i.ref=? AND p.id IN (SELECT value FROM json_each(?))`,
    source,workspace,ref,JSON.stringify(ids));
}

function indexPageIssues(sql,workspace,id,body){
  const numbers=linkedIds(markdown,body,'issue');
  if(!numbers.length)return null;
  return sql(`INSERT INTO knowledge_links(page_id,issue_id,source)
    SELECT ?,i.id,-1 FROM issues i WHERE changes()=1 AND i.workspace=? AND
    (i.number IN (SELECT value FROM json_each(?)) OR
      (i.number IS NULL AND i.id IN (SELECT value FROM json_each(?))))`,
    id,workspace,JSON.stringify(numbers),JSON.stringify(numbers));
}

async function library({sql,db,limit,fail,params,user},offset){
  const workspace=user.workspace;
  if(params.has('issue')){
    const number=Number(params.get('issue'));
    if(!positiveInteger(number))fail(400,'Invalid issue number.');
    // Multiple comments, the description and the page itself can refer to the same pair.
    const {results}=await sql(`SELECT ${metadata}${pages} WHERE p.workspace=?${readable(user)} AND p.id IN (
      SELECT l.page_id FROM knowledge_links l JOIN issues i ON i.id=l.issue_id
      WHERE i.workspace=? AND (i.number=? OR (i.number IS NULL AND i.id=?)))${recent}`,
      workspace,workspace,number,number,pageSize+1,offset).all();
    return pageBatch(results,offset);
  }
  const query=params.get('q')?.trim(), kind=params.get('kind'), folder=params.get('folder');
  if(query?.length>512)fail(400,'Search text is too long.');
  if(kind&&!Object.hasOwn(pageKinds,kind))fail(400,'Choose a page type.');
  if(folder?.length>60)fail(400,'Use up to 60 characters for the folder name.');
  const values=[workspace,Number(params.get('archived')==='1')], where=['p.workspace=?1','p.archived=?2'];
  const bind=value=>'?'+values.push(value);
  if(!isWorkspaceAdmin(user))where.push("p.visibility='members'");
  if(folder!==null)where.push('p.folder='+bind(folder));
  if(kind)where.push('p.kind='+bind(kind));
  if(query){
    await limit('knowledge-search:'+user.id,300,600000,1,'Too many searches. Try again in a few minutes.');
    where.push(substringMatch(['p.title','p.folder','p.body'],query,bind,fail));
  }
  const statements=[sql(`SELECT ${metadata},substr(p.body,1,240) AS excerpt${pages}
    WHERE ${where.join(' AND ')}${recent}`,...values,pageSize+1,offset)];
  if(!offset&&!params.has('picker')){
    statements.push(sql(`SELECT folder,archived,count(*) AS count FROM knowledge_pages p
      WHERE workspace=?${readable(user)} GROUP BY archived,folder ORDER BY folder COLLATE NOCASE`,workspace));
  }
  const [list,groups]=await db.batch(statements);
  return {...pageBatch(list.results,offset),groups:groups?.results};
}

async function readPage(context,id,section,version){
  const {sql,params,user,fail}=context, workspace=user.workspace;
  const offset=Number(params.get('offset')??0);
  if(!Number.isSafeInteger(offset)||offset<0)fail(400,'Invalid page offset.');
  if(!id)return library(context,offset);
  if(section==='issues'){
    const {results}=await sql(`SELECT ${publicNumber} AS id,i.title,${issueStatus} AS status
      FROM issues i WHERE i.workspace=? AND i.id IN (
        SELECT l.issue_id FROM knowledge_links l JOIN knowledge_pages p ON p.id=l.page_id WHERE p.workspace=? AND p.id=?${readable(user)})
      ORDER BY i.updated DESC,i.id DESC LIMIT ? OFFSET ?`,workspace,workspace,id,pageSize+1,offset).all();
    return pageBatch(results,offset);
  }
  if(section==='versions'){
    // An older version stays with administrators if it was written before the page was opened to members.
    const select=`SELECT h.version,h.title,h.kind,h.folder,h.archived,h.visibility,h.editor_id,u.name AS editor,h.updated
      ${version?',h.body':''} FROM knowledge_history h JOIN knowledge_pages p ON p.id=h.page_id
      JOIN users u ON u.id=h.editor_id WHERE p.workspace=? AND p.id=?${readable(user)}${readable(user,'h')}`;
    if(!version)return {items:(await sql(select+' ORDER BY h.version DESC',workspace,id).all()).results};
    const snapshot=await sql(select+' AND h.version=?',workspace,id,version).first();
    if(!snapshot)fail(404,'Page version not found.');
    return snapshot;
  }
  const page=await sql(`SELECT ${metadata},p.body,a.name AS author${pages}
    JOIN users a ON a.id=p.author_id WHERE p.workspace=? AND p.id=?${readable(user)}`,workspace,id).first();
  if(!page)fail(404,missing);
  return page;
}

export async function knowledge(context){
  const {method,path,sql,db,fail,limit,user,readBody,guard,now}=context;
  const match=/^\/api\/knowledge(?:\/([a-f0-9]{32})(?:\/(issues|versions)(?:\/([1-9]\d{0,15}))?)?)?$/.exec(path);
  if(!match||(match[3]&&match[2]!=='versions'))fail(404,missing);
  const [,id,section,version]=match;
  if(method==='GET')return readPage(context,id,section,version);
  if(section||method!==(id?'PATCH':'POST'))fail(405,'Unsupported operation.');
  await limit('knowledge-write:'+user.id,120,600000);
  const input=await readBody(), workspace=user.workspace;
  const page=pageValues(input), pageId=id??newPageId();
  let write, next=1, archived=0;
  if(id){
    const current=await sql(`SELECT * FROM knowledge_pages p WHERE workspace=? AND id=?${readable(user)}`,workspace,id).first();
    if(!current)fail(404,missing);
    if(!positiveInteger(input.version))fail(400,'Provide the current page version.');
    if(input.version!==current.version)fail(409,conflict);
    if(Object.hasOwn(input,'archived')){
      if(typeof input.archived!=='boolean'||pageFields.some(key=>Object.hasOwn(input,key)))fail(400,'Choose a page action.');
      if(current.author_id!==user.id&&!isWorkspaceAdmin(user))fail(403,'Only the author or an administrator can archive or reopen this page.');
      archived=Number(input.archived);
      for(const key of pageFields)page[key]=current[key];
    }else{
      if(current.archived)fail(409,'Reopen this page before editing.');
      for(const key of pageFields)if(!Object.hasOwn(input,key))page[key]=current[key];
    }
    if(current.archived===archived&&pageFields.every(key=>page[key]===current[key]))return {id,version:current.version};
    next=current.version+1;
  }else if(Object.hasOwn(input,'archived'))fail(400,'Choose a page action.');
  const error=pageError(page,hasHiddenCharacters);
  if(error)fail(400,error);
  if(page.visibility!=='members'&&!isWorkspaceAdmin(user))fail(403,'Only an administrator can limit a page to admins.');
  const values=[page.title,page.folder,page.kind,page.body,page.visibility,archived,user.id,now];
  if(id){
    write=sql(`UPDATE knowledge_pages SET title=?,folder=?,kind=?,body=?,visibility=?,archived=?,editor_id=?,updated=?,version=version+1
      WHERE workspace=? AND id=? AND version=? AND ${guard.sql}`,...values,workspace,id,input.version,...guard.args);
  }else{
    write=sql(`INSERT INTO knowledge_pages(id,workspace,author_id,created,version,title,folder,kind,body,visibility,archived,editor_id,updated)
      SELECT ?,?,?,?,1,?,?,?,?,?,?,?,? WHERE ${guard.sql}`,pageId,workspace,user.id,now,...values,...guard.args);
  }
  const links=indexPageIssues(sql,workspace,pageId,page.body);
  const [changed]=await db.batch(links?[write,links]:[write]);
  if(!changed.meta.changes)fail(409,conflict);
  return {id:pageId,version:next};
}
