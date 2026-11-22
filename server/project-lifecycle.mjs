import {sendTrackerEmail} from './email.mjs';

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

async function purge(env,row,now){
  const db=env.DB;
  // Fence every deletion to this incarnation. A delayed retry cannot touch a reused code.
  const workspace='(SELECT workspace FROM workspace_lifecycle WHERE id=?1 AND delete_at<=?2)';
  const scoped=(query)=>db.prepare(query).bind(row.id,now);
  const issues='SELECT id FROM issues WHERE workspace='+workspace;
  const users='SELECT id FROM users WHERE workspace='+workspace;
  const {results:files}=await scoped('SELECT id FROM files WHERE issue_id IN ('+issues+') LIMIT 250').all();
  if(files.length){
    const ids=files.map(f=>f.id);
    await env.BUCKET.delete(ids);
    await db.prepare('DELETE FROM files WHERE id IN (SELECT value FROM json_each(?3)) AND issue_id IN ('+issues+')')
      .bind(row.id,now,JSON.stringify(ids)).run();
    // Keep the manifest until R2 acknowledges deletion. Resume large projects on the next tick.
    return;
  }
  await db.batch([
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
  if(row.delete_at!==null)return purge(env,row,now);
  const db=env.DB;
  if(row.warned_at!==null){
    const deletion=threeMonthsAfter(now);
    await db.prepare('UPDATE workspace_lifecycle SET delete_at=?1,check_at=?1 WHERE id=?2 AND warned_at=?3 AND delete_at IS NULL AND check_at<=?4')
      .bind(deletion,row.id,row.warned_at,now).run();
    return;
  }
  const {results:admins}=await db.prepare(`SELECT email FROM users WHERE workspace=? AND role IN ('admin','project-admin','sub-admin')
    AND blocked!=3 AND pending=0 ORDER BY id`).bind(row.workspace).all();
  if(!admins.length || !env.RESEND_API_KEY || !env.WORKSPACE_EMAIL_FROM)throw Error('Project archive notice has no delivery route');
  const sent=await sendTrackerEmail(env,{to:admins.map(a=>a.email),subject:'Your project will be archived in two weeks',
    text:`No member has signed in to “${row.name}” (${row.code}) recently. Your project will be archived in two weeks unless a member signs in. After archiving, only project administrators can sign in. Reactivate the project within three months to retain its issues and files.`},
    'archive-notice/'+row.id+'/'+row.activity_at);
  if(!sent)throw Error('Project archive notice delivery failed');
  await db.prepare('UPDATE workspace_lifecycle SET warned_at=?,check_at=? WHERE id=? AND activity_at=? AND warned_at IS NULL AND delete_at IS NULL')
    .bind(now,Math.max(now+notice,threeMonthsAfter(row.activity_at)),row.id,row.activity_at).run();
}

export async function maintainProjects(env,now=Date.now()){
  const {results}=await env.DB.prepare(`SELECT l.*,w.name,coalesce(w.current_code,w.code) AS code
    FROM workspace_lifecycle l JOIN workspaces w ON w.code=l.workspace
    WHERE l.check_at<=? ORDER BY l.check_at,l.id LIMIT 16`).bind(now).all();
  for(const row of results){
    try {await processProject(env,row,now);}
    catch(error){
      console.error('Project maintenance will retry',row.id,error.message);
      await env.DB.prepare('UPDATE workspace_lifecycle SET check_at=? WHERE id=? AND check_at=?')
        .bind(now+3600000,row.id,row.check_at).run();
    }
  }
}
