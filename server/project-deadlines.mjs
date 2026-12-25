import {deliverTrackerEmail} from './email.mjs';

const day=86400000;
const milestones=[30,20,10,5,3,1];
const utcDate=time=>new Date(time).toISOString().slice(0,10);

export function deadlineNotice(deadline,now){
  if(!deadline)return null;
  const days=Math.floor(Date.parse(deadline)/day)-Math.floor(now/day);
  return milestones.includes(days)?{deadline,days}:null;
}

const activeAdmin="u.blocked=0 AND u.pending=0 AND u.role IN ('admin','project-admin','sub-admin')";
const eligibleRecipient=`FROM deadline_emails e JOIN users u ON u.id=e.user_id
  JOIN workspace_limits s ON s.workspace=u.workspace AND s.deadline=e.deadline
  JOIN workspaces w ON w.code=u.workspace LEFT JOIN workspace_lifecycle l ON l.workspace=u.workspace
  WHERE ${activeAdmin} AND l.delete_at IS NULL AND e.deadline>=?1`;

export async function sendDeadlineReminders(env,now=Date.now()){
  const db=env.DB, today=utcDate(now);
  // Queue every eligible recipient on the milestone date. A later tick can finish the batch.
  await db.prepare(`INSERT INTO deadline_emails(user_id,deadline,days,retry_at)
    SELECT u.id,s.deadline,m.value,0 FROM json_each(?1) m
    JOIN workspace_limits s ON s.deadline=date(?2,'+' || m.value || ' days')
    JOIN users u ON u.workspace=s.workspace LEFT JOIN workspace_lifecycle l ON l.workspace=s.workspace
    WHERE ${activeAdmin} AND l.delete_at IS NULL
    ON CONFLICT(user_id,deadline,days) DO NOTHING`).bind(JSON.stringify(milestones),today).run();

  // Lease a bounded batch atomically across overlapping ticks. NULL marks a finished one.
  const leaseUntil=now+10*60000;
  const {results}=await db.prepare(`UPDATE deadline_emails SET retry_at=?3 WHERE rowid IN (
    SELECT e.rowid ${eligibleRecipient} AND e.retry_at<=?2 ORDER BY e.retry_at,e.rowid LIMIT 8
  ) RETURNING user_id,deadline,days`).bind(today,now,leaseUntil).all();
  for(const {user_id,deadline,days} of results){
    const recipient=await db.prepare(`SELECT u.email,w.name,COALESCE(w.current_code,w.code) AS code
      ${eligibleRecipient} AND e.user_id=?2 AND e.deadline=?3 AND e.days=?4 AND e.retry_at=?5`)
      .bind(today,user_id,deadline,days,leaseUntil).first();
    if(!recipient)continue;
    const outcome=env.RESEND_API_KEY && env.WORKSPACE_EMAIL_FROM && await deliverTrackerEmail(env,{
      to:[recipient.email],subject:`Project deadline reminder · ${recipient.name}`,
      text:`This is the ${days}-day reminder for “${recipient.name}” (${recipient.code}). The project deadline is ${deadline} (UTC). Open Project health to review outstanding issues.`,
    },`project-deadline/${user_id}/${deadline}/${days}`);
    if(outcome==='rejected')console.error('Project deadline email was refused',user_id,deadline,days);
    // An address the provider refuses stays refused, so asking again every ten minutes cannot help.
    if(outcome==='sent' || outcome==='rejected'){
      await db.prepare('UPDATE deadline_emails SET retry_at=NULL WHERE user_id=? AND deadline=? AND days=? AND retry_at=?')
        .bind(user_id,deadline,days,leaseUntil).run();
    }else{
      console.error('Project deadline email will retry',user_id,deadline,days);
    }
  }
}
