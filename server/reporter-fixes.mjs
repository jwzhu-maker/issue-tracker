import {sendTrackerEmail} from './email.mjs';

const eligible=`FROM reporter_fix_days d JOIN users u ON u.id=d.reporter_id
  JOIN workspaces w ON w.code=u.workspace LEFT JOIN workspace_limits s ON s.workspace=w.code
  LEFT JOIN workspace_lifecycle l ON l.workspace=w.code
  WHERE u.blocked=0 AND u.pending=0 AND l.delete_at IS NULL AND coalesce(s.reporter_digest_hour,0)>=0
    AND unixepoch(d.day,'+1 day')*1000+coalesce(s.reporter_digest_hour,0)*3600000<=?1`;

export async function sendReporterFixEmails(env,now=Date.now()){
  const db=env.DB, leaseUntil=now+10*60000;
  const {results}=await db.prepare(`UPDATE reporter_fix_days SET retry_at=?2 WHERE rowid IN (
    SELECT d.rowid ${eligible} AND d.retry_at<=?1 ORDER BY d.retry_at,d.rowid LIMIT 8
  ) RETURNING reporter_id,day`).bind(now,leaseUntil).all();
  for(const {reporter_id,day} of results){
    const row=await db.prepare(`SELECT u.email,w.name,d.fixed_count ${eligible}
      AND d.reporter_id=?2 AND d.day=?3 AND d.retry_at=?4`).bind(now,reporter_id,day,leaseUntil).first();
    if(!row)continue;
    const count=row.fixed_count;
    const summary=count===1?'1 issue you reported was fixed':`${count} issues you reported were fixed`;
    const sent=env.RESEND_API_KEY && env.WORKSPACE_EMAIL_FROM && await sendTrackerEmail(env,{
      to:[row.email],subject:`Fixed issues · ${row.name} · ${day}`,
      text:`${summary} in “${row.name}” on ${day} (UTC). Open My reports to verify the fixes and close the issues when ready.`,
    },`reporter-fixes/${reporter_id}/${day}`);
    if(sent){
      await db.prepare('UPDATE reporter_fix_days SET retry_at=NULL WHERE reporter_id=? AND day=? AND retry_at=?')
        .bind(reporter_id,day,leaseUntil).run();
    }else console.error('Reporter fix email will retry',reporter_id,day);
  }
}
