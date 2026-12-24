import {resolutionLabel} from '../public/issue-workflow.js';
import {issueMessage} from './issue-email-template.mjs';
import {deliverTrackerEmail} from './email.mjs';
import {reporterMatch} from './issue-reads.mjs';

const day=86400000;
const active=`FROM users u JOIN workspaces w ON w.code=u.workspace
  JOIN workspace_limits s ON s.workspace=u.workspace AND s.reporter_digest_hour>=0
  LEFT JOIN workspace_lifecycle l ON l.workspace=w.code
  WHERE u.blocked=0 AND u.pending=0 AND l.delete_at IS NULL`;
const recipient=`SELECT u.id,u.email,u.workspace,w.name AS project,coalesce(w.current_code,w.code) AS code ${active}`;
const daily="coalesce(u.issue_mail,'hybrid') IN ('hybrid','daily')";
const fields='(SELECT project_type FROM workspace_work_areas WHERE workspace=i.workspace) AS projectType,(SELECT resolution_label FROM workspace_work_areas WHERE workspace=i.workspace) AS resolutionLabel,coalesce(i.number,i.id) AS number,i.title,i.priority,i.due_date,i.due_time,i.status,r.name AS reporter';
const reporterJoin='LEFT JOIN users r ON '+reporterMatch('r');

export const mailModes=['hybrid','daily','instant','off'];
export const validDigestHour=hour=>Number.isInteger(hour)&&hour>=0&&hour<=23;
export function supportedZone(zone){
  if(typeof zone!=='string'||zone.length>64||!/^[a-z][a-z0-9_+/-]*$/i.test(zone))return false;
  try { new Intl.DateTimeFormat('en',{timeZone:zone}); return true; }
  catch { return false; }
}

export function mailSettings(input,fail){
  const {mode,hour,zone}=input??{};
  if(!mailModes.includes(mode)||!validDigestHour(hour))
    fail(400,'Choose a notification option and a delivery hour.');
  if(!supportedZone(zone))fail(400,'Choose a supported time zone.');
  return {issue_mail:mode,digest_hour:hour,digest_zone:zone};
}

export async function alertAssignee(env,ref,version,assignee,reopened,origin){
  if(!assignee||!env.RESEND_API_KEY||!env.WORKSPACE_EMAIL_FROM)return;
  const row=await env.DB.prepare(`SELECT u.id,u.email,w.name AS project,coalesce(w.current_code,w.code) AS code,${fields}
    FROM issues i ${reporterJoin} JOIN users u ON u.id=i.assignee_id AND u.workspace=i.workspace
    JOIN workspaces w ON w.code=u.workspace LEFT JOIN workspace_lifecycle l ON l.workspace=u.workspace
    WHERE i.ref=? AND u.id=? AND u.blocked=0 AND u.pending=0 AND l.delete_at IS NULL
    AND (u.issue_mail='instant' OR (coalesce(u.issue_mail,'hybrid')='hybrid' AND (i.priority='High' OR ?=1)))`)
    .bind(ref,assignee,Number(reopened)).first();
  if(!row)return;
  const action=reopened?'Issue reopened':'Assigned to you';
  const result=await deliverTrackerEmail(env,{to:[row.email],subject:`${action} · ${row.project} #${row.number}`,
    ...issueMessage(env.TRUSTED_FRONTEND_ORIGIN||origin,row,action,[['',[row]]])},
    `issue-alert/${ref}/${version}`);
  if(result!=='sent')console.error('Issue alert failed',ref,version,result);
}

function clock(zone,now){
  const format=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'});
  const local=time=>Object.fromEntries(format.formatToParts(time).map(p=>[p.type,p.value]));
  const dayOf=time=>{
    const {year,month,day}=local(time);
    return [year,month,day].join('-');
  };
  const today=dayOf(now);
  const date=offset=>new Date(Date.parse(today)+offset*day).toISOString().slice(0,10);
  return {zone,today,hour:Number(local(now).hour),yesterday:date(-1),tomorrow:date(1),
    dayOf};
}

async function summary(env,u,c,now){
  // Restrict history to a wide UTC window, then use local dates across DST changes.
  const {results}=await env.DB.prepare(`WITH fixes AS (
    SELECT issue_id,created FROM events WHERE actor_id=?1 AND kind='status' AND status='Fixed' AND created>=?2
  )
  SELECT ${fields},i.reporter_id,i.assignee_id,i.assigned_at,i.created,
    (SELECT json_group_array(f.created) FROM fixes f WHERE f.issue_id=i.id) AS fixes
  FROM issues i ${reporterJoin} WHERE i.workspace=?3 AND (
    (i.assignee_id=?1 AND (i.status NOT IN ('Fixed','Closed') OR i.assigned_at>=?2))
    OR (i.reporter_id=?1 AND (i.status='Fixed' OR i.created>=?2))
    OR i.id IN (SELECT issue_id FROM fixes))
    AND NOT EXISTS (SELECT 1 FROM events e WHERE e.issue_id=i.id AND e.kind='deletion'
      AND NOT EXISTS (SELECT 1 FROM events s WHERE s.issue_id=i.id AND s.kind='status' AND s.version>e.version))
  ORDER BY i.due_date IS NULL,i.due_date,i.number`).bind(u.id,now-3*day,u.workspace).all();
  const groups=new Map();
  const yesterday=time=>time!=null&&c.dayOf(time)===c.yesterday;
  for(const i of results){
    const add=key=>{
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(i);
    };
    if(i.assignee_id===u.id){
      if(yesterday(i.assigned_at))add('Assigned yesterday');
      if(!['Fixed','Closed'].includes(i.status)){
        add('Outstanding assignments');
        if(i.due_date && i.due_date<c.today)add('Overdue');
        if(i.due_date===c.today)add('Due today');
        if(i.due_date===c.tomorrow)add('Due tomorrow');
      }
    }
    if(i.reporter_id===u.id){
      if(yesterday(i.created))add('Reported yesterday');
      if(i.status==='Fixed')add('Awaiting your verification');
    }
    if(JSON.parse(i.fixes).some(yesterday))add(resolutionLabel(i)+' by you yesterday');
  }
  return groups.size?issueMessage(env.TRUSTED_FRONTEND_ORIGIN,u,'Daily issue summary',groups,c):null;
}

export async function sendIssueDigests(env,now=Date.now()){
  const missing=['RESEND_API_KEY','WORKSPACE_EMAIL_FROM','TRUSTED_FRONTEND_ORIGIN'].filter(key=>!env[key]);
  if(missing.length){
    console.warn('Issue digest skipped',{missing});
    return;
  }
  const db=env.DB,lease=now+600000;
  const {results:zones}=await db.prepare(`SELECT DISTINCT u.digest_zone ${active} AND ${daily}`).all();
  // A zone the runtime rejects (for example from an edited archive) only skips its own accounts.
  const clocks=new Map();
  for(const {digest_zone:z} of zones){
    try { clocks.set(z,clock(z,now)); }
    catch { console.error('Skipping issue digests for an unsupported time zone',String(z).slice(0,64)); }
  }
  if(!clocks.size)return;
  // Lease each account before sending, including across repeated local hours at DST changes.
  // Accounts that have waited longest go first, so a busy hour cannot starve the same accounts every day.
  // Retries go last, so accounts the provider keeps refusing cannot hold up the others.
  const {results}=await db.prepare(`UPDATE users SET digest_retry=?1 WHERE id IN (
    SELECT u.id ${active} AND ${daily} AND u.digest_retry<=?2
      AND (EXISTS (SELECT 1 FROM issues WHERE assignee_id=u.id AND (status NOT IN ('Fixed','Closed') OR assigned_at>=?4))
        OR EXISTS (SELECT 1 FROM issues WHERE reporter_id=u.id AND (status='Fixed' OR created>=?4))
        OR EXISTS (SELECT 1 FROM events WHERE actor_id=u.id AND status='Fixed' AND kind='status' AND created>=?4))
      AND EXISTS (
      SELECT 1 FROM json_each(?3) c WHERE c.value->>'zone'=u.digest_zone
      AND u.digest_hour<=c.value->>'hour' AND coalesce(u.digest_day,'')<c.value->>'today')
    ORDER BY u.digest_retry>0,coalesce(u.digest_day,''),u.digest_retry,u.id LIMIT 8) RETURNING id,digest_zone,digest_hour`)
    .bind(lease,now,JSON.stringify([...clocks.values()]),now-3*day).all();
  console.info('Issue digest batch',{claimed:results.length});
  // HTTP waitUntil has 30s. Overlap slow deliveries (two 5s attempts each)
  // while spacing the eight starts over 7s to avoid a burst at the provider.
  const outcomes=await Promise.allSettled(results.map(async ({id,digest_zone,digest_hour},index)=>{
    if(index)await new Promise(resolve=>setTimeout(resolve,index*1000));
    const c=clocks.get(digest_zone);
    const u=await db.prepare(`${recipient} AND ${daily} AND u.id=? AND u.digest_retry=? AND u.digest_zone=? AND u.digest_hour=?`)
      .bind(id,lease,digest_zone,digest_hour).first();
    if(!u)return;
    const body=await summary(env,u,c,now);
    const context={workspace:u.code,day:c.today};
    if(body){
      let status;
      const result=await deliverTrackerEmail(env,{to:[u.email],subject:`Daily issue summary · ${u.project} · ${c.today}`,
        ...body},`issue-digest/${id}/${c.today}`,{refused:code=>{status=code;}});
      if(result==='sent')console.info('Issue digest accepted',context);
      else console.error('Issue digest delivery problem',{...context,result,status});
      // Retry an uncertain delivery, and a refusal that a repaired key or sender address can clear.
      // A rejected message, or a body that changed under the same idempotency key (409), stays refused all day.
      if(result==='unknown'||(result==='failed'&&status!==409))return;
    } else console.info('Issue digest empty',context);
    await db.prepare('UPDATE users SET digest_day=?,digest_retry=0 WHERE id=? AND digest_retry=?').bind(c.today,id,lease).run();
  }));
  const errors=outcomes.filter(item=>item.status==='rejected').map(item=>item.reason);
  if(errors.length)throw new AggregateError(errors,'Digest processing failed');
}

// Only deployment configuration can request a preview. Never accept a recipient
// from HTTP or change the member's regular delivery day, lease or preferences.
export async function sendConfiguredPreview(env,now=Date.now()){
  const config=env.DIGEST_PREVIEW_ONCE;
  if(!config||!env.RESEND_API_KEY||!env.WORKSPACE_EMAIL_FROM||!env.TRUSTED_FRONTEND_ORIGIN)return;
  const [workspace,id,stamp,...extra]=config.split(':');
  const issued=Number(stamp);
  if(extra.length||!workspace||!/^\d+$/.test(id)||!Number.isSafeInteger(issued)||
    issued>now||now-issued>3600000)return;
  const claim=await env.DB.prepare(`INSERT INTO digest_schedule(job,slot,source)
    VALUES('preview',?,'config') ON CONFLICT(job) DO UPDATE SET
    slot=excluded.slot,source=excluded.source,finished_at=NULL
    WHERE digest_schedule.slot<excluded.slot RETURNING slot`).bind(issued).first();
  if(!claim)return;
  const u=await env.DB.prepare(`SELECT u.id,u.email,u.workspace,u.digest_zone,w.name AS project,
    coalesce(w.current_code,w.code) AS code ${active} AND ${daily} AND u.id=? AND u.workspace=?`)
    .bind(Number(id),workspace).first();
  let result='ineligible';
  if(u){
    const c=clock(u.digest_zone,now);
    const body=await summary(env,u,c,now);
    result=body?await deliverTrackerEmail(env,{to:[u.email],
      subject:`[Test] Daily issue summary · ${u.project} · ${c.today}`,...body},
      `issue-preview/${u.id}/${issued}`):'empty';
  }
  console.info('Issue digest preview',{workspace,result});
  await env.DB.prepare("UPDATE digest_schedule SET source=?,finished_at=? WHERE job='preview' AND slot=?")
    .bind(result,Date.now(),issued).run();
}
