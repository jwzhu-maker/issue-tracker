import {reclaimPendingUploads,reconcileLateUploads} from './attachment-recovery.mjs';
import {deliverTrackerEmail} from './email.mjs';

const day=86400000;
const notice=14*day;

// Clamp month ends to the last day of the target month, matching SQLite's 'floor'.
export function threeMonthsAfter(time){
  const result=new Date(time), original=result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth()+4,0);
  result.setUTCDate(Math.min(original,result.getUTCDate()));
  return result.getTime();
}

// Read paths carry the lifecycle ID only when the previous touch is at least a day old.
// Compare again inside the update so concurrent requests cannot move the clock backwards.
export async function recordProjectActivity(db,id,now){
  await db.prepare('UPDATE workspace_lifecycle SET activity_at=?,warned_at=NULL,check_at=? WHERE id=? AND delete_at IS NULL AND activity_at<=?')
    .bind(now,threeMonthsAfter(now)-notice,id,now-day).run();
}

export async function purgeProject(env,row,now){
  const db=env.DB;
  // Fence every deletion to this incarnation. A delayed retry cannot touch a reused code.
  const workspace='(SELECT workspace FROM workspace_lifecycle WHERE id=?1 AND delete_at<=?2)';
  const scoped=(query)=>db.prepare(query).bind(row.id,now);
  const issues='SELECT id FROM issues WHERE workspace='+workspace;
  const users='SELECT id FROM users WHERE workspace='+workspace;
  // Removing each visible manifest row enqueues its object in the same D1
  // transaction. Export leases keep the R2 bytes until readers finish.
  const {results:files}=await scoped('DELETE FROM files WHERE id IN (SELECT id FROM files WHERE issue_id IN ('+issues+') LIMIT 250) RETURNING id').all();
  if(files.length<250){
    const {results}=await scoped(`DELETE FROM knowledge_files WHERE id IN (
      SELECT f.id FROM knowledge_files f JOIN knowledge_pages p ON p.id=f.page_id
      WHERE p.workspace=${workspace} LIMIT ${250-files.length}) RETURNING id`).all();
    files.push(...results);
  }
  if(files.length){
    await reclaimPendingUploads(env,now,files.map(file=>file.id));
    return;
  }
  if(await scoped('SELECT 1 FROM pending_uploads WHERE workspace='+workspace+' LIMIT 1').first())return;
  await db.batch([
    scoped('DELETE FROM knowledge_pages WHERE workspace='+workspace),
    scoped('DELETE FROM events WHERE issue_id IN ('+issues+')'),
    scoped('DELETE FROM issues WHERE workspace='+workspace),
    scoped('DELETE FROM sessions WHERE user_id IN ('+users+')'),
    scoped('DELETE FROM api_tokens WHERE user_id IN ('+users+')'),
    scoped('DELETE FROM users WHERE workspace='+workspace),
    ...['workspace_work_areas','workspace_limits','project_reviews'].map(table=>scoped('DELETE FROM '+table+' WHERE workspace='+workspace)),
    scoped('DELETE FROM workspace_verifications WHERE workspace IN (SELECT code FROM workspace_codes WHERE workspace='+workspace+')'),
    scoped('DELETE FROM workspaces WHERE code='+workspace),
  ]);
}

async function processProject(env,row,now){
  if(row.delete_at!==null)return purgeProject(env,row,now);
  const db=env.DB;
  if(row.warned_at!==null){
    const deletion=threeMonthsAfter(now);
    await db.prepare('UPDATE workspace_lifecycle SET delete_at=?1,check_at=?1 WHERE id=?2 AND warned_at=?3 AND delete_at IS NULL AND check_at<=?4')
      .bind(deletion,row.id,row.warned_at,now).run();
    return;
  }
  const siteOwner=async()=>(await db.prepare("SELECT id,email FROM users WHERE workspace='issue-tracker' AND role='admin' AND blocked=0 AND pending=0 ORDER BY id LIMIT 1").all()).results;
  let {results:admins}=await db.prepare(`SELECT id,email FROM users WHERE workspace=? AND role IN ('admin','project-admin','sub-admin')
    AND blocked=0 AND pending=0 ORDER BY id`).bind(row.workspace).all();
  if(!admins.length)admins=await siteOwner();
  if(!admins.length || !env.RESEND_API_KEY || !env.WORKSPACE_EMAIL_FROM)throw Error('Project archive notice has no delivery route');
  // A transient failure retries the whole notice; each recipient's idempotency key keeps
  // earlier deliveries from repeating. An address the provider refuses is skipped, so it
  // can neither hold back archiving nor make the other administrators receive the notice again.
  const notify=async recipients=>{
    let delivered=0;
    for(const admin of recipients){
      const outcome=await deliverTrackerEmail(env,{to:[admin.email],subject:'Your project will be archived in two weeks',
        text:`No member has used “${row.name}” (${row.code}) recently. This project will be archived in two weeks unless a member signs in or uses the project through the API. After archiving, only project administrators can sign in. Reactivate the project within three months to retain its issues and files.`},
        'archive-notice/'+row.id+'/'+row.activity_at+'/'+admin.id);
      if(outcome==='failed'||outcome==='unknown')throw Error('Project archive notice delivery failed');
      if(outcome==='sent')delivered++;
      else console.error('Project archive notice was refused for administrator',row.id,admin.id);
    }
    return delivered;
  };
  if(!await notify(admins)){
    // Every address was refused. The site owner receives the notice instead.
    const owner=(await siteOwner()).filter(person=>!admins.some(admin=>admin.id===person.id));
    if(!owner.length || !await notify(owner))throw Error('Project archive notice has no deliverable recipient');
  }
  await db.prepare('UPDATE workspace_lifecycle SET warned_at=?,check_at=? WHERE id=? AND activity_at=? AND warned_at IS NULL AND delete_at IS NULL')
    .bind(now,Math.max(now+notice,threeMonthsAfter(row.activity_at)),row.id,row.activity_at).run();
}

export async function maintainProjects(env,now=Date.now()){
  await env.DB.prepare('DELETE FROM project_export_runs WHERE id IN (SELECT id FROM project_export_runs WHERE expires<=? ORDER BY expires LIMIT 32)').bind(now).run();
  try { await reclaimPendingUploads(env,now); }
  catch(error){ console.error('Attachment cleanup will retry',error.message); }
  try { await reconcileLateUploads(env,now); }
  catch(error){ console.error('Attachment inventory will retry',error.message); }
  // A deletion can take many ticks (large file sets, or files an export still holds) and keeps its
  // project due until it finishes. Notices and archiving are taken first, up to 12 a tick, and the
  // rest of the 16 slots, at least 4, go to deletions, so neither kind can hold up the other.
  const due=(purging,limit)=>env.DB.prepare(`SELECT l.*,w.name,coalesce(w.current_code,w.code) AS code
    FROM workspace_lifecycle l JOIN workspaces w ON w.code=l.workspace
    WHERE l.check_at<=?1 AND (l.delete_at IS NOT NULL AND l.delete_at<=?1)=?2 ORDER BY l.check_at,l.id LIMIT ?3`).bind(now,purging,limit).all();
  const {results:notices}=await due(0,12);
  const {results:deletions}=await due(1,16-notices.length);
  for(const row of [...notices,...deletions]){
    try {await processProject(env,row,now);}
    catch(error){
      console.error('Project maintenance will retry',row.id,error.message);
      await env.DB.prepare('UPDATE workspace_lifecycle SET check_at=? WHERE id=? AND check_at=?')
        .bind(now+3600000,row.id,row.check_at).run();
    }
  }
}
