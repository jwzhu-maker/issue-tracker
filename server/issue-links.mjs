import {isRelation,linkNote,maxLinks,relationFrom,sortLinks,storedLink} from '../public/issue-links.js';

// Every linked issue as one JSON value, so a detail read keeps its single snapshot. `id` is an SQL
// expression for the internal ID of the issue being read.
export const linksPayload=id=>`(SELECT json_group_array(json_object('source',l.source,'self',${id},'kind',l.kind,
    'id',COALESCE(o.number,o.id),'title',o.title,'status',CASE o.status WHEN 'New' THEN 'Open' ELSE o.status END))
  FROM issue_links l JOIN issues o ON o.id=CASE l.source WHEN ${id} THEN l.target ELSE l.source END
  WHERE l.source=${id} OR l.target=${id})`;
export const readLinks=rows=>sortLinks(rows.map(({source,self,kind,...issue})=>
  ({...issue,relation:relationFrom(self,{source,kind})})));

// Add or remove a link. Both issues move to a new version and keep a line in their history, in one
// transaction, so neither can show a link that its own history does not explain.
export async function changeIssueLink({sql,db,fail,find,user,now,guard,issueKey,number,other,body}){
  const removed=other!==null;
  if(!Number.isSafeInteger(body.version))fail(400,'Provide the current issue version.');
  const otherNumber=removed?other:body.issue;
  if(!Number.isSafeInteger(otherNumber)||otherNumber<1)fail(400,'Choose an issue in this project.');
  if(!removed&&!isRelation(body.relation))fail(400,'Choose how the issues are related.');
  const issue=await find(number);
  if(!issue)fail(404,'Issue not found.');
  if(body.version!==issue.version)fail(409,'This issue changed. Reopen it to get the latest version.');
  const linked=await find(otherNumber);
  if(!linked)fail(404,'Choose an issue in this project.');
  const id=issue.internalId, otherId=linked.internalId;
  if(id===otherId)fail(400,'An issue cannot be linked to itself.');
  const current=await sql('SELECT source,target,kind FROM issue_links WHERE source=? AND target=?',Math.min(id,otherId),Math.max(id,otherId)).first();
  if(removed&&!current)fail(404,'These issues are not linked.');
  if(!removed){
    if(current)fail(409,'These issues are already linked. Remove that link first.');
    const {n}=await sql(`SELECT max((SELECT count(*) FROM issue_links WHERE source=?1 OR target=?1),
      (SELECT count(*) FROM issue_links WHERE source=?2 OR target=?2)) AS n`,id,otherId).first();
    if(n>=maxLinks)fail(400,'An issue can have up to 50 linked issues.');
  }
  const link=current??storedLink(id,otherId,body.relation);
  const pair=[link.source,link.target];
  // The first update decides the whole change. It repeats what was read about the link and the other issue,
  // whose version it does not check, so a change another member made to them meanwhile writes nothing here.
  const room='(SELECT count(*) FROM issue_links WHERE source=? OR target=?)<?';
  const present=removed?' AND EXISTS (SELECT 1 FROM issue_links WHERE source=? AND target=? AND kind=?)'
    :` AND NOT EXISTS (SELECT 1 FROM issue_links WHERE source=? AND target=?)
      AND EXISTS (SELECT 1 FROM issues WHERE id=?) AND ${room} AND ${room}`;
  const expected=removed?[...pair,link.kind]:[...pair,otherId,id,id,maxLinks,otherId,otherId,maxLinks];
  const event=(issueId,relatedNumber)=>sql(`INSERT INTO events(issue_id,actor_id,status,created,version,comment,kind)
    SELECT id,?,status,?,version,?,'triage' FROM issues WHERE id=? AND changes()=1`,
    user.id,now,linkNote(relationFrom(issueId,link),issueKey(relatedNumber),removed),issueId);
  const [changed]=await db.batch([
    sql(`UPDATE issues SET updated=?,version=version+1 WHERE id=? AND version=? AND ${guard.sql}${present}`,
      now,id,issue.version,...guard.args,...expected),
    removed?sql('DELETE FROM issue_links WHERE source=? AND target=? AND changes()=1',...pair)
      :sql('INSERT INTO issue_links(source,target,kind) SELECT ?,?,? WHERE changes()=1',...pair,link.kind),
    event(id,otherNumber),
    sql('UPDATE issues SET updated=?,version=version+1 WHERE id=? AND changes()=1',now,otherId),
    event(otherId,number),
  ]);
  if(!changed.meta.changes)fail(409,'This issue or your access changed. Reopen it to get the latest version.');
  return {id,version:issue.version+1};
}
