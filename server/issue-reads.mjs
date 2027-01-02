import {commentHistory} from '../public/issue-history.js';
import {readWorkflow} from './status-rules.mjs';
import {defaultStatuses as statuses,statusKey} from '../public/issue-workflow.js';
import {linksPayload,readLinks} from './issue-links.mjs';
import {recordProjectActivity} from './project-lifecycle.mjs';
import {accountCookie,browserCookies,cookieHashes} from './browser-sessions.mjs';

// All issue data is selected through the authorized workspace in the same SQLite snapshot.
export const publicNumber = 'COALESCE(i.number,i.id)';
// files_issue indexes the internal issue ID. Public issue numbers repeat across workspaces.
export const attachmentCount = '(SELECT COUNT(*) FROM files f WHERE f.issue_id=i.id)';
export const issueStatus = "CASE i.status WHEN 'New' THEN 'Open' ELSE i.status END";
export const canonicalStatus = value => value==='New' ? 'Open' : statusKey(value);
export {statuses};

// A retired status stays searchable while issues still use it.
export async function checkStatusFilters(db,workspace,values,fail){
  const custom=values.filter(s=>!statuses.includes(s));
  if(!custom.length)return;
  const unknown=await db.prepare(`SELECT 1 FROM json_each(?1) requested
    WHERE requested.value NOT IN (SELECT value FROM workspace_work_areas w,json_each(w.statuses) WHERE w.workspace=?2)
    AND NOT EXISTS (SELECT 1 FROM issues i WHERE i.workspace=?2 AND i.status=requested.value) LIMIT 1`)
    .bind(JSON.stringify(custom),workspace).first();
  if(unknown)fail(400,'Unknown status.');
}

const issueFields = {
  id:publicNumber, title:'i.title', description:'i.description', priority:'i.priority', area:'i.area',
  status:issueStatus, reporter_id:'i.reporter_id', created:'i.created', updated:'i.updated',
  version:'i.version', reporter:'u.name', assignee_id:'i.assignee_id', assignee:'a.name',
  due_date:'i.due_date', due_time:'i.due_time', build_version:'i.build_version', fixed_in_build_version:'i.fixed_in_build_version',
  attachment_count:attachmentCount,
  // The page the reporter used and the API that received the report, each a full commit SHA or null.
  web_commit:'i.web_commit', api_commit:'i.api_commit',
};
// Feedback from other workspaces is filed in the built-in one by an account in ':feedback'.
export const reporterMatch = user=>`${user}.id=i.reporter_id
    AND (${user}.workspace=i.workspace OR (i.workspace='issue-tracker' AND ${user}.workspace=':feedback'))`;
export const issueJoins = `FROM issues i JOIN users u ON ${reporterMatch('u')}
  LEFT JOIN users a ON a.id=i.assignee_id AND a.workspace=i.workspace`;
const columns=fields=>fields.map(([name,expr])=>expr+' AS '+name).join(',');
const issueColumns=columns(Object.entries(issueFields));
// Dashboard rows leave out the description. Search rows keep it (projection below), so an issue opened
// from search results shows its full text at once and the browser can match it before the server answers.
export const summaryColumns=columns(Object.entries(issueFields).filter(([name])=>name!=='description'));
export const summaryProjection='SELECT '+summaryColumns+' '+issueJoins;
export const projection = 'SELECT '+issueColumns+' '+issueJoins;

// Use the same credential precedence for issue reads and the rest of the API. A
// cookie can only use a browser session. A bearer lookup checks both stores in
// one snapshot and prefers a session, even when its workspace is archived.
export function credentialUserSelect(key, now, bearer, fields) {
  const select=(table,alias,named)=>`SELECT ${fields},l.id AS lifecycleId,l.activity_at AS activityAt,
    ${alias}.expires AS sessionExpires,${named} AS namedToken,
    COALESCE(${named?'t.last_used':'s.last_seen'},-1)<${now}-${now}%60000 AS useDue FROM ${table} ${alias} JOIN users u ON u.id=${alias}.user_id
    LEFT JOIN workspace_lifecycle l ON l.workspace=u.workspace
    WHERE ${alias}.token=${key} AND ${alias}.expires>${now} AND u.blocked=0 AND u.pending=0`;
  const session=select('sessions','s',0);
  if(!bearer)return session+" AND s.kind='browser'";
  return session+' UNION ALL '+select('api_tokens','t',1)+' ORDER BY namedToken LIMIT 1';
}

// One write per active minute preserves local date boundaries and avoids writes on every poll.
export async function recordCredentialUse(db,key,now,named) {
  await db.prepare(named
    ? 'UPDATE api_tokens SET last_used=? WHERE token=? AND (last_used IS NULL OR last_used<?)'
    : 'UPDATE sessions SET last_seen=? WHERE token=? AND (last_seen IS NULL OR last_seen<?)')
    .bind(now,key,now-now%60000).run();
}

async function credentialKeys(headers, digest, requested, accountId) {
  const authorization=headers.get('authorization');
  if(authorization!==null) {
    const match=/^Bearer ([a-f0-9]{64})$/i.exec(authorization);
    return match && {bearer:1, key:await digest(match[1]), cookies:'{}'};
  }
  // The canonical cookie name can be known only after D1 resolves a workspace alias.
  // Keep the first valid cookie of each name, as the ordinary session reader does.
  const cookies=browserCookies(headers);
  const named=accountId && cookies.get(accountCookie(accountId));
  const legacy=named?[]:Array.from(cookies).filter(([name])=>name==='it_session' || (requested && name.startsWith('it_session_')));
  if(!named && !legacy.length)return null;
  const hashes=await cookieHashes(legacy,digest);
  return {bearer:0,key:named?await digest(named):null,cookies:JSON.stringify({...hashes,accountId})};
}

const actorFields='u.workspace,u.role,l.delete_at';
const tokenKey='(SELECT token FROM credential)';
const pageLimit=500;
const scope='(SELECT workspace FROM access WHERE accessStatus=200)';

function accessQuery(bearer,accountId) {
  return `WITH selected AS (
      SELECT COALESCE((SELECT workspace FROM workspace_codes WHERE code=?1),?1,?2) AS workspace
    ), credential AS (
      SELECT COALESCE(?3,(SELECT value FROM json_each(?4)
        WHERE key=CASE WHEN selected.workspace=?2 THEN 'it_session' ELSE 'it_session_'||selected.workspace END)) AS token
      FROM selected
    ), actor AS (
      ${credentialUserSelect(tokenKey,'?5',bearer,actorFields)}
      ${accountId?"AND u.id=json_extract(?4,'$.accountId')":''}
    ), access AS (
      SELECT actor.workspace,actor.namedToken,actor.useDue,CASE WHEN actor.delete_at IS NULL AND actor.activityAt<=?5-86400000 THEN actor.lifecycleId END AS activityDue,CASE
        WHEN actor.workspace IS NULL OR (actor.delete_at AND
          (actor.delete_at<=?5 OR actor.role NOT IN ('admin','project-admin','sub-admin'))) THEN 401
        WHEN (?1 IS NOT NULL OR ${bearer}=0) AND actor.workspace<>selected.workspace THEN 403
        ELSE 200 END AS accessStatus
      FROM selected LEFT JOIN actor ON true
    )`;
}

function listQuery(params) {
  const status=canonicalStatus(params.get('status'));

  const limit=params.has('limit')?Number(params.get('limit')):pageLimit;
  const before=params.has('before')?Number(params.get('before')):null;
  if(!Number.isInteger(limit)||limit<1||limit>pageLimit||(before!==null&&(!Number.isSafeInteger(before)||before<1))){
    return {error:`Choose a limit from 1 to ${pageLimit} and a positive issue number for before.`};
  }
  const args=[];
  // The access CTE binds parameters 1–5. Both index ranges share the remaining bindings.
  const bind=value=>'?'+(5+args.push(value));
  const statusFilter=status?' AND '+issueStatus+'='+bind(status):'';
  const cutoff=before===null?null:bind(before);
  const maximum=bind(limit+1);
  const branch=(sortNumber,numberCondition)=>`SELECT ${sortNumber} AS sortNumber,${issueColumns}
    ${issueJoins} WHERE i.workspace=${scope} AND i.number ${numberCondition}${statusFilter}`+
    (cutoff?' AND '+sortNumber+'<'+cutoff:'');
  // SQLite can merge the indexed workspace/number range with the NULL-number rowid
  // range directly. Both use the same public number as the detail route and cursor.
  return {limit,args,sql:`, page AS (
    ${branch('i.number','IS NOT NULL')} UNION ALL ${branch('i.id','IS NULL')}
    ORDER BY sortNumber DESC LIMIT ${maximum}
  ) SELECT accessStatus,namedToken,workspace,useDue,activityDue,${Object.keys(issueFields).join(',')} FROM access LEFT JOIN page ON true ORDER BY sortNumber DESC`};
}

// Detail reads and edits resolve legacy row IDs and workspace numbers the same way.
export const issueTarget=(workspace,number)=>`
    SELECT id FROM issues WHERE id=${number} AND number IS NULL AND workspace=${workspace}
    UNION ALL
    SELECT id FROM issues WHERE workspace=${workspace} AND number=${number} LIMIT 1`;

export const issueForUpdate=`SELECT i.id AS internalId,i.ref,${issueColumns} ${issueJoins}
  WHERE i.workspace=?1 AND i.id=(${issueTarget('?1','?2')})`;

// Separate rows keep large histories within D1's per-row size limit. Ordering matches the API.
// Read workflow and issues in the same snapshot, even when settings changed since login.
export const workflowPayload=`json_object('revision',revision,'projectType',project_type,
  'statuses',json(statuses),'resolutionLabel',resolution_label,'handoff_rule',handoff_rule)`;
const detailQuery=includeWorkflow=>`, target AS (${issueTarget(scope,'?6')}), parts(kind,ordinal,sequence,payload) AS (
    SELECT 'issue',0,0,json_object(${Object.entries(issueFields).map(([k,v])=>"'"+k+"',"+v).join(',')},'links',json(${linksPayload('i.id')}))
      ${issueJoins} WHERE i.id=(SELECT id FROM target)
    UNION ALL
    ${includeWorkflow?`SELECT 'workflow',0,0,${workflowPayload} FROM workspace_work_areas WHERE workspace=${scope}
    UNION ALL`:''}
    SELECT 'contact',0,0,i.feedback_contact FROM issues i
      WHERE i.id=(SELECT id FROM target) AND i.workspace=?2 AND i.feedback_contact IS NOT NULL
        AND (SELECT role FROM actor) IN ('admin','project-admin','sub-admin')
    UNION ALL
    SELECT 'file',f.event_version,f.rowid,json_object('id',f.id,'issue_id',?6,'name',f.name,'type',f.type,
      'size',f.size,'event_version',f.event_version) FROM files f WHERE f.issue_id=(SELECT id FROM target)
    UNION ALL
    SELECT 'event',0,-e.id,json_object('issue_id',?6,'actor_id',e.actor_id,'status',
      CASE e.status WHEN 'New' THEN 'Open' ELSE e.status END,'kind',e.kind,'comment_version',e.comment_version,'comment',e.comment,'fixed_in_build_version',e.fixed_in_build_version,
      'created',e.created,'version',e.version,'actor',u.name)
      FROM events e JOIN users u ON u.id=e.actor_id WHERE e.issue_id=(SELECT id FROM target)
  ) SELECT accessStatus,namedToken,workspace,useDue,activityDue,kind,payload FROM access LEFT JOIN parts ON true ORDER BY kind,ordinal,sequence`;

export async function readIssues({db,headers,requested,defaultWorkspace,now,digest,params,numberText,fail,accountId}) {
  const credentials=await credentialKeys(headers,digest,requested,accountId);
  if(!credentials)fail(401,'Sign in to access the testing workspace.');
  const number=numberText===undefined?null:Number(numberText);
  const query=number===null?listQuery(params)
    :Number.isSafeInteger(number)&&number>0?{sql:detailQuery(params.get('workflow')==='1'),args:[number]}:{error:'Issue not found.'};
  const {key,cookies,bearer}=credentials;
  // Invalid inputs still go through the same access decision before returning a validation error.
  const sql=accessQuery(bearer,accountId)+(query.sql??' SELECT accessStatus,namedToken,workspace,useDue FROM access');
  const {results}=await db.prepare(sql).bind(requested,defaultWorkspace,key,cookies,now,...(query.args??[])).all();
  const {accessStatus}=results[0];
  if(accessStatus===403)fail(403,'This session belongs to a different workspace.');
  if(accessStatus!==200)fail(401,'Sign in to access the testing workspace.');
  if(results[0].useDue){
    const {workspace,namedToken}=results[0];
    const cookieName=workspace===defaultWorkspace?'it_session':'it_session_'+workspace;
    await recordCredentialUse(db,key??JSON.parse(cookies)[cookieName],now,namedToken);
  }
  if(query.error)fail(number===null?400:404,query.error);
  if(results[0].activityDue)await recordProjectActivity(db,results[0].activityDue,now);
  if(number===null){
    if(params.get('status'))await checkStatusFilters(db,results[0].workspace,[canonicalStatus(params.get('status'))],fail);
    const items=results[0].id===null?[]:results.slice(0,query.limit).map(row=>{
      const item={...row};
      delete item.accessStatus;
      delete item.useDue;
      delete item.namedToken;
      delete item.workspace;
      delete item.activityDue;
      return item;
    });
    return {items,nextBefore:results.length>query.limit?items.at(-1).id:null};
  }
  const issue=results.find(row=>row.kind==='issue');
  if(!issue)fail(404,'Issue not found.');
  const children=kind=>results.filter(row=>row.kind===kind).map(row=>JSON.parse(row.payload));
  const contact=results.find(row=>row.kind==='contact');
  const workflow=children('workflow')[0];
  const summary=JSON.parse(issue.payload);
  return {...summary,links:readLinks(summary.links),...(workflow?{workflow:readWorkflow(workflow)}:{}),...(contact?{feedback_contact:contact.payload}:{}),files:children('file'),history:commentHistory(children('event').map(event=>{
    if(event.comment_version===null)delete event.comment_version;
    return event;
  }))};
}
