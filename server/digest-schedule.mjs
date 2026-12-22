import {sendIssueDigests} from './issue-mail.mjs';

const interval=300000;
let checkedSlot=-1;

// Requests can wake the scheduler but never choose the time, recipient or email.
// The isolate cache limits D1 traffic. Only the atomic database claim decides who runs.
export async function runDigestSchedule(env,source,now=Date.now()){
  const slot=Math.floor(now/interval)*interval;
  if(source==='api' && slot<=checkedSlot)return;
  const claim=await env.DB.prepare(`INSERT INTO digest_schedule(job,slot,source)
    VALUES('issue-mail',?,?) ON CONFLICT(job) DO UPDATE SET
    slot=excluded.slot,source=excluded.source,finished_at=NULL
    WHERE digest_schedule.slot<excluded.slot RETURNING slot`).bind(slot,source).first();
  checkedSlot=Math.max(checkedSlot,slot);
  if(!claim)return;
  console.info('Issue digest started',{source,slot});
  try {
    await sendIssueDigests(env,now);
    await env.DB.prepare("UPDATE digest_schedule SET finished_at=? WHERE job='issue-mail' AND slot=?")
      .bind(Date.now(),slot).run();
    console.info('Issue digest finished',{source,slot});
  } catch(error) {
    console.error('Issue digest failed',{source,slot});
    throw error;
  }
}
