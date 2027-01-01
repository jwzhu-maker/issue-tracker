import {checkReferences,commitPage,withPageFiles} from './knowledge-files.mjs';
import MarkdownIt from 'markdown-it';
import {importLimitMessage,importPageLimit,importTextLimit,isPageId,positiveInteger,linkedIds,newPageId,pageBatch,pageError,pageFields,pageKinds,pageSize,
  pageValues,trackerMarkdown} from '../public/knowledge-model.js';
import {isWorkspaceAdmin} from '../public/project-admins.js';
import {hasHiddenCharacters} from './hidden-characters.mjs';
import {substringMatch} from './issue-browser.mjs';
import {issueStatus,publicNumber} from './issue-reads.mjs';
import {readable,resolveShare,shareKnowledge} from './knowledge-sharing.mjs';
import {articleText,pageChanged,readingMinutes} from '../public/knowledge-activity.js';
import {audience,knowledgeActivity,listActivity,pageActivity,withActivity} from './knowledge-activity.mjs';
import {knowledgeNotifications} from './knowledge-notifications.mjs';

const markdown=trackerMarkdown(MarkdownIt);
const missing='Knowledge page not found.';
const conflict=pageChanged;
function checkVisibility({visibility},user,fail){
  if(visibility!=='members'&&!isWorkspaceAdmin(user))fail(403,'Only an administrator can limit a page to admins.');
}
const metadata=`p.id,p.title,p.folder,p.kind,p.archived,p.visibility,p.version,p.updated,p.created,p.author_id,
  p.editor_id,u.name AS editor,EXISTS(SELECT 1 FROM knowledge_shares s WHERE s.page_id=p.id) AS shared`;
const pages=' FROM knowledge_pages p JOIN users u ON u.id=p.editor_id';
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
    const content=substringMatch(['p.title','p.folder','p.body'],query,bind,fail);
    where.push(`(${content} OR EXISTS(SELECT 1 FROM knowledge_labels a WHERE ${audience}
      AND instr(a.key,${bind(query.normalize('NFC').toLowerCase())})>0))`);
  }
  const picker=params.has('picker');
  const preload=!offset&&!picker&&params.get('preload')==='1';
  const match=`WHERE ${where.join(' AND ')}${recent}`;
  const columns=`${metadata},substr(p.body,1,240) AS excerpt${picker?'':','+listActivity}`;
  // Bound the matching IDs before fetching bodies. Search runs once, even for a
  // label or body match, and the extra pagination row never carries a body.
  const select=preload?`WITH matches AS MATERIALIZED (
      SELECT p.id,p.updated FROM knowledge_pages p ${match}
    ) SELECT ${columns},a.name AS author,
      CASE WHEN p.id IN (SELECT id FROM matches ORDER BY updated DESC,id DESC LIMIT 10) THEN p.body END AS body
      ${pages} JOIN users a ON a.id=p.author_id
      WHERE p.id IN (SELECT id FROM matches) ORDER BY p.updated DESC,p.id DESC`:
    `SELECT ${columns}${pages} ${match}`;
  const statements=[sql(select,...values,pageSize+1,offset)];
  if(!offset&&!picker){
    statements.push(sql(`SELECT folder,archived,count(*) AS count FROM knowledge_pages p
      WHERE workspace=?${readable(user)} GROUP BY archived,folder ORDER BY folder COLLATE NOCASE`,workspace));
  }
  const [list,groups]=await db.batch(statements);
  return {...pageBatch(picker?list.results:list.results.map(withActivity),offset),groups:groups?.results};
}

async function readPage(context,id,section,version){
  const {sql,db,params,user,fail}=context, workspace=user.workspace;
  const offset=Number(params.get('offset')??0);
  if(!Number.isSafeInteger(offset)||offset<0)fail(400,'Invalid page offset.');
  if(!id)return library(context,offset);
  if(section==='issues'){
    const issues=sql(`SELECT ${publicNumber} AS id,i.title,${issueStatus} AS status
      FROM issues i WHERE i.workspace=? AND i.id IN (
        SELECT l.issue_id FROM knowledge_links l JOIN knowledge_pages p ON p.id=l.page_id WHERE p.workspace=? AND p.id=?${readable(user)})
      ORDER BY i.updated DESC,i.id DESC LIMIT ? OFFSET ?`,workspace,workspace,id,pageSize+1,offset);
    if(!offset&&params.get('reader')==='1'){
      // A cached article still needs current permissions, version and activity.
      const [links,reader]=await db.batch([issues,sql(`SELECT ${metadata},${pageActivity}${pages}
        WHERE p.workspace=? AND p.id=?${readable(user)}`,user.id,workspace,id)]);
      if(!reader.results.length)fail(404,missing);
      return {...pageBatch(links.results,offset),reader:withActivity(reader.results[0])};
    }
    return pageBatch((await issues.all()).results,offset);
  }
  if(section==='versions'){
    // An older version stays with administrators if it was written before the page was opened to members.
    const select=`SELECT h.version,h.title,h.kind,h.folder,h.archived,h.visibility,h.editor_id,u.name AS editor,h.updated
      ${version?',h.body':''} FROM knowledge_history h JOIN knowledge_pages p ON p.id=h.page_id
      JOIN users u ON u.id=h.editor_id WHERE p.workspace=? AND p.id=?${readable(user)}${readable(user,'h')}`;
    if(!version)return {items:(await sql(select+' ORDER BY h.version DESC',workspace,id).all()).results};
    const snapshot=await sql(select+' AND h.version=?',workspace,id,version).first();
    if(!snapshot)fail(404,'Page version not found.');
    return withPageFiles(context,id,snapshot);
  }
  const page=await sql(`SELECT ${metadata},p.body,a.name AS author,${pageActivity}${pages}
    JOIN users a ON a.id=p.author_id WHERE p.workspace=? AND p.id=?${readable(user)}`,user.id,workspace,id).first();
  if(!page)fail(404,missing);
  return withPageFiles(context,id,{...withActivity(page),minutes:readingMinutes(articleText(markdown,page.body))});
}

// The browser submits only the reviewed articles. One guarded insert and its
// reference index commit together, even when a workbook spans many sheets.
async function importPages({method,sql,db,fail,limit,user,readBody,guard,now,digest}){
  if(method!=='POST')fail(405,'Unsupported operation.');
  const {pages,requestId}=await readBody();
  if(!isPageId(requestId)||!Array.isArray(pages)||!pages.length||pages.length>importPageLimit)fail(400,importLimitMessage);
  await limit('knowledge-write:'+user.id,120,600000,pages.length);
  // A retry after a lost response must not duplicate articles. Scope the batch
  // key to its author and reserve a suffix for stable document order.
  const prefix=(await digest('knowledge-import:'+user.workspace+':'+user.id+':'+requestId)).slice(0,30);
  let length=0;
  const rows=pages.map((input,index)=>{
    if(!input||typeof input!=='object'||Array.isArray(input))fail(400,'Choose a page action.');
    const page=pageValues(input), error=pageError(page,hasHiddenCharacters);
    if(error)fail(400,error);
    checkVisibility(page,user,fail);
    length+=page.body.length;
    if(length>importTextLimit)fail(400,importLimitMessage);
    return {...page,id:prefix+(255-index).toString(16)};
  });
  const range=[prefix+'00',prefix+'ff'];
  const insert=sql(`INSERT INTO knowledge_pages(id,workspace,author_id,created,version,title,folder,kind,body,visibility,archived,editor_id,updated)
    SELECT json_extract(value,'$.id'),?,?,?,1,json_extract(value,'$.title'),json_extract(value,'$.folder'),
      json_extract(value,'$.kind'),json_extract(value,'$.body'),json_extract(value,'$.visibility'),0,?,? FROM json_each(?)
    WHERE ${guard.sql} AND NOT EXISTS (SELECT 1 FROM knowledge_pages WHERE id BETWEEN ? AND ?)`,
    user.workspace,user.id,now,user.id,now,JSON.stringify(rows),...guard.args,...range);
  const links=rows.flatMap(page=>linkedIds(markdown,page.body,'issue').map(number=>[page.id,number]));
  const statements=[insert];
  if(links.length)statements.push(sql(`INSERT INTO knowledge_links(page_id,issue_id,source)
    SELECT json_extract(ref.value,'$[0]'),i.id,-1 FROM json_each(?) ref
    JOIN issues i ON i.workspace=? AND (i.number=json_extract(ref.value,'$[1]')
      OR (i.number IS NULL AND i.id=json_extract(ref.value,'$[1]')))
    WHERE changes()=?`,JSON.stringify(links),user.workspace,rows.length));
  const [result]=await db.batch(statements);
  if(!result.meta.changes){
    const {results}=await sql(`SELECT id,title,folder,kind,body,visibility FROM knowledge_pages
      WHERE id BETWEEN ? AND ? AND workspace=? AND author_id=? AND version=1 AND ${guard.sql} ORDER BY id DESC`,
      ...range,user.workspace,user.id,...guard.args).all();
    if(results.length!==rows.length||rows.some((row,i)=>Object.keys(row).some(key=>row[key]!==results[i][key])))
      fail(409,'The import changed. Check the library before trying again.');
  }
  return {ids:rows.map(row=>row.id)};
}

export async function knowledge(context){
  const {method,path,sql,fail,limit,user,readBody,guard,now}=context;
  if(path==='/api/knowledge/import')return importPages(context);
  if(path==='/api/knowledge/notifications')return knowledgeNotifications(context);
  if(path==='/api/knowledge/resolve-share')return resolveShare(context);
  const share=/^\/api\/knowledge\/(all|[a-f0-9]{32})\/share$/.exec(path);
  if(share)return shareKnowledge(context,share[1]==='all'?null:share[1]);
  const activity=/^\/api\/knowledge\/([a-f0-9]{32})\/(readership|labels|reactions|comments)(?:\/([a-f0-9]{32}))?$/.exec(path);
  if(activity&&(!activity[3]||activity[2]==='comments'))return knowledgeActivity(context,activity[1],activity[2],activity[3],markdown);
  const match=/^\/api\/knowledge(?:\/([a-f0-9]{32})(?:\/(issues|versions)(?:\/([1-9]\d{0,15}))?)?)?$/.exec(path);
  if(!match||(match[3]&&match[2]!=='versions'))fail(404,missing);
  const [,id,section,version]=match;
  if(method==='GET')return readPage(context,id,section,version);
  if(section||method!==(id?'PATCH':'POST'))fail(405,'Unsupported operation.');
  await limit('knowledge-write:'+user.id,120,600000);
  const input=await readBody(), workspace=user.workspace;
  const page=pageValues(input), pageId=id??newPageId();
  if(context.files&&Object.hasOwn(input,'archived'))fail(400,'Choose a page action.');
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
    if(!context.files&&current.archived===archived&&pageFields.every(key=>page[key]===current[key]))return {id,version:current.version};
    next=current.version+1;
  }else if(Object.hasOwn(input,'archived'))fail(400,'Choose a page action.');
  const error=pageError(page,hasHiddenCharacters);
  if(error)fail(400,error);
  checkVisibility(page,user,fail);
  const values=[page.title,page.folder,page.kind,page.body,page.visibility,archived,user.id,now];
  if(id){
    // An editor that opened a private draft must not silently publish it if
    // someone turns on a public link meanwhile. Archiving a page or limiting it to
    // admins always revokes the link.
    const consent=Object.hasOwn(input,'archived')||page.visibility!=='members'?'':
      ' AND (NOT EXISTS (SELECT 1 FROM knowledge_shares WHERE page_id=knowledge_pages.id) OR ?)';
    write=sql(`UPDATE knowledge_pages SET title=?,folder=?,kind=?,body=?,visibility=?,archived=?,editor_id=?,updated=?,version=version+1
      WHERE workspace=? AND id=? AND version=? AND ${guard.sql}${consent}`,
      ...values,workspace,id,input.version,...guard.args,...(consent?[Number(input.shared===true)]:[]));
  }else{
    write=sql(`INSERT INTO knowledge_pages(id,workspace,author_id,created,version,title,folder,kind,body,visibility,archived,editor_id,updated)
      SELECT ?,?,?,?,1,?,?,?,?,?,?,?,? WHERE ${guard.sql}`,pageId,workspace,user.id,now,...values,...guard.args);
  }
  await checkReferences(context,id,page.body,input.uploads);
  const links=indexPageIssues(sql,workspace,pageId,page.body);
  await commitPage(context,write,links,pageId,next,input.uploads,conflict);
  return {id:pageId,version:next};
}
