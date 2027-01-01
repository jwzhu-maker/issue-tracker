import {resolutionLabel} from '../public/issue-workflow.js';
import {deliverTrackerEmail,isMailbox} from './email.mjs';

const eligible=`FROM reporter_fix_days d JOIN users u ON u.id=d.reporter_id
  JOIN workspaces w ON w.code=u.workspace JOIN workspace_limits s ON s.workspace=w.code
  LEFT JOIN workspace_lifecycle l ON l.workspace=w.code
  WHERE u.issue_mail IS NULL AND u.blocked=0 AND u.pending=0 AND l.delete_at IS NULL AND s.reporter_digest_hour>=0
    AND unixepoch(d.day,'+1 day')*1000+s.reporter_digest_hour*3600000<=?1`;

export async function sendReporterFixEmails(env,now=Date.now()){
  const db=env.DB, leaseUntil=now+10*60000;
  const {results}=await db.prepare(`UPDATE reporter_fix_days SET retry_at=?2 WHERE rowid IN (
    SELECT d.rowid ${eligible} AND d.retry_at<=?1 ORDER BY d.retry_at,d.rowid LIMIT 8
  ) RETURNING reporter_id,day`).bind(now,leaseUntil).all();
  for(const {reporter_id,day} of results){
    const row=await db.prepare(`SELECT u.email,w.name,(SELECT project_type FROM workspace_work_areas WHERE workspace=w.code) AS projectType,(SELECT resolution_label FROM workspace_work_areas WHERE workspace=w.code) AS resolutionLabel,d.fixed_count ${eligible}
      AND d.reporter_id=?2 AND d.day=?3 AND d.retry_at=?4`).bind(now,reporter_id,day,leaseUntil).first();
    if(!row)continue;
    const count=row.fixed_count;
    const label=resolutionLabel(row);
    const summary=(count===1?'1 issue you reported was ':`${count} issues you reported were `)+label.toLowerCase();
    const outcome=env.RESEND_API_KEY && env.WORKSPACE_EMAIL_FROM && await deliverTrackerEmail(env,{
      to:[row.email],subject:`${label} issues · ${row.name} · ${day}`,
      text:`${summary} in “${row.name}” on ${day} (UTC). Open My work → My reports to verify the ${label==='Fixed'?'fixes':'work'} and close the issues when ready.`,
    },`reporter-fixes/${reporter_id}/${day}`);
    if(outcome==='rejected')console.error('Reporter fix email was refused',reporter_id,day);
    // An address the provider refuses stays refused. The count still appears at the next sign-in.
    if(outcome==='sent' || outcome==='rejected'){
      await db.prepare('UPDATE reporter_fix_days SET retry_at=NULL WHERE reporter_id=? AND day=? AND retry_at=?')
        .bind(reporter_id,day,leaseUntil).run();
    }else console.error('Reporter fix email will retry',reporter_id,day);
  }
}

// Feedback contacts can be unrelated to the workspace account. Never include
// user-authored content, internal notes or sign-in links in these messages.
// Four notices plus eight digests fit the 50-subrequest budget even with retries.
export async function sendFeedbackEmails(env,now=Date.now()){
  if(!env.RESEND_API_KEY || !env.WORKSPACE_EMAIL_FROM)return;
  const db=env.DB, leaseUntil=now+10*60000;
  const {results}=await db.prepare(`UPDATE issues SET feedback_retry_at=?2,
    feedback_started=coalesce(feedback_started,?1) WHERE id IN (
      SELECT id FROM issues WHERE feedback_retry_at>0 AND feedback_retry_at<=?1
        AND workspace='issue-tracker' AND status IN ('Fixed','Closed')
      ORDER BY feedback_retry_at,id LIMIT 4
    ) RETURNING id,ref`).bind(now,leaseUntil).all();
  for(const {id,ref} of results){
    // Preserve the earliest possibly accepted attempt across reopenings and crashes.
    const row=await db.prepare(`UPDATE issues SET feedback_uncertain=coalesce(feedback_uncertain,?)
      WHERE id=? AND ref=? AND feedback_retry_at=?
      RETURNING feedback_contact,feedback_started,feedback_uncertain,number,created`).bind(now,id,ref,leaseUntil).first();
    if(!row)continue;
    // Keep retries inside the provider's 24-hour idempotency window.
    let result='rejected';
    if(now-row.feedback_started<23*3600000 && isMailbox(row.feedback_contact)){
      const date=new Date(row.created).toISOString().slice(0,10);
      result=await deliverTrackerEmail(env,{
        to:[row.feedback_contact],subject:`Issue-tracker feedback #${row.number} is complete`,
        text:`The Issue-tracker team marked your feedback #${row.number}, submitted on ${date} (UTC), as fixed. Thank you for helping improve Issue-tracker!`,
      },`feedback-complete/${ref}`,{retry:false});
      if(result==='unknown' || result==='failed')console.error('Feedback email will retry',id);
    }
    if(result==='unknown')continue;
    // Only a definite refusal with no earlier uncertain delivery can start over.
    const unsent=result!=='sent' && row.feedback_uncertain===now;
    const next=result==='failed'?leaseUntil:unsent?null:0;
    await db.prepare(`UPDATE issues SET feedback_retry_at=?,feedback_uncertain=?
      WHERE id=? AND ref=? AND feedback_retry_at=?`)
      .bind(next,unsent?null:row.feedback_uncertain,id,ref,leaseUntil).run();
  }
}
