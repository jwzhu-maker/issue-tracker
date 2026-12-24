import {enabledSignals,sourceHash} from './signal-policy.mjs';
import {denied} from './http.mjs';
import {activeProject} from './providers.mjs';

// Called in the same transaction as the PR snapshot and its links, before
// releasing the PR lease. Keep only summaries for the current revision.
export function queueSignals(db,env,repo,id,lease,revision,now){
  if(!repo.id)return [];
  const kinds=enabledSignals(env,repo),source=sourceHash(revision);
  const guard='EXISTS (SELECT 1 FROM scm_pulls WHERE id=? AND lease=?)';
  const statements=[];
  if(!kinds.length&&!repo.reviews&&!repo.checks)return statements;
  statements.push(db.prepare(`DELETE FROM scm_signals WHERE pull=? AND ${guard}
    AND kind NOT IN (SELECT value FROM json_each(?))`).bind(id,id,lease,JSON.stringify(kinds)));
  // Keep a provider's Retry-After even across a push, but never its old
  // verdict. Do not move an existing due job to the back of the queue.
  const backoff=`scm_signals.attempts>0 AND scm_signals.lease IS NULL AND excluded.source IS NOT NULL
    AND (scm_signals.source=excluded.source OR scm_signals.error='throttled')`;
  for(const kind of kinds){
    statements.push(db.prepare(`INSERT INTO scm_signals(pull,kind,source,due,error)
      SELECT ?,?,?,?,? FROM scm_connections WHERE id=? AND epoch=? AND ${kind}=1 AND ${guard}
      ON CONFLICT(pull,kind) DO UPDATE SET lease=NULL,source=excluded.source,
        summary=CASE WHEN scm_signals.source=excluded.source THEN scm_signals.summary END,
        verified=CASE WHEN scm_signals.source=excluded.source THEN scm_signals.verified END,
        error=CASE WHEN ${backoff} THEN scm_signals.error
          WHEN scm_signals.source=excluded.source THEN scm_signals.error ELSE excluded.error END,
        attempts=CASE WHEN ${backoff} THEN scm_signals.attempts ELSE 0 END,
        due=CASE WHEN ${backoff} THEN scm_signals.due
          WHEN scm_signals.source=excluded.source AND scm_signals.due<excluded.due THEN scm_signals.due
          ELSE excluded.due END`)
      .bind(id,kind,source,source?now:null,source?null:'unsupported',repo.id,repo.epoch,id,lease));
  }
  return statements;
}

// Match status events to already linked PRs of this exact binding. Delivery
// bodies only schedule work. They never supply an approval or a passing result.
export async function signalDelivery(env,ctx,{repo,kind,source,external},receipt,defer){
  if(repo.state!=='active'||!enabledSignals(env,repo).includes(kind)||(!source&&!external))return;
  const now=Date.now(),db=env.DB;
  const match=`kind=? AND source IS NOT NULL AND ${source?'source=? AND ':''}
    pull IN (SELECT id FROM scm_pulls WHERE lifecycle=? AND binding=? ${external?'AND external=?':''})`;
  const params=[kind,...(source?[source]:[]),repo.lifecycle,repo.id,...(external?[external]:[])];
  const [,jobs]=await db.batch([
    db.prepare(`INSERT INTO scm_receipts(connection,delivery,expires)
      SELECT id,?,? FROM scm_connections WHERE id=? AND epoch=? AND state='active' AND ${kind}=1
        AND ${activeProject} AND EXISTS (SELECT 1 FROM scm_signals WHERE ${match})
      ON CONFLICT(connection,delivery) DO UPDATE SET expires=excluded.expires WHERE scm_receipts.expires<=?`)
      .bind(repo.epoch+':'+receipt.key,now+receipt.ttl,repo.id,repo.epoch,...params,now),
    // Check-run bursts often arrive while a provider read is in flight. Keep
    // that lease and request a single follow-up, even for many delivery IDs.
    db.prepare(`UPDATE scm_signals SET due=CASE WHEN lease IS NOT NULL OR attempts>0 THEN due ELSE ? END,
      error=CASE WHEN lease IS NOT NULL THEN 'queued' ELSE coalesce(error,'refreshing') END
      WHERE changes()=1 AND ${match} RETURNING pull`).bind(now,...params),
  ]);
  // A single source commit can be shared by many PRs. Bound the synchronous
  // work for each webhook and leave the rest in the durable queue.
  if(jobs.results.length)defer(ctx,refreshSignal(env,repo,jobs.results[0].pull,kind));
}

export async function refreshSignal(env,repo,pull,kind,waiting,followUp=true){
  if(!enabledSignals(env,repo).includes(kind)||!repo.adapter.signal)return;
  const now=Date.now(),db=env.DB,lease=crypto.randomUUID();
  const job=await db.prepare(`UPDATE scm_signals SET lease=?,due=?,
    error=CASE WHEN error='queued' THEN 'refreshing' ELSE error END
    WHERE pull=? AND kind=? AND due<=? AND source IS NOT NULL
    AND EXISTS (SELECT 1 FROM scm_connections WHERE id=? AND epoch=? AND state='active' AND ${kind}=1
      AND ${activeProject} AND EXISTS (SELECT 1 FROM scm_pulls p WHERE p.id=? AND p.verified IS NOT NULL
        AND p.lease IS NULL AND p.due>? AND p.attempts=0
        AND p.binding=scm_connections.id AND p.lifecycle=scm_connections.lifecycle))
    RETURNING source,attempts,(SELECT external FROM scm_pulls WHERE id=?) AS external`)
    .bind(lease,now+300000,pull,kind,now,repo.id,repo.epoch,pull,now,pull).first();
  if(!job)return;
  const owns='pull=? AND kind=? AND source=? AND lease=?',args=[pull,kind,job.source,lease];
  const metrics=env.SCM_SIGNAL_METRICS==='true'?{provider:repo.provider,kind,requests:0,lagMs:waiting?Math.max(now-waiting,0):0}:null;
  const record=outcome=>{
    if(metrics)console.info('SCM signal metrics',{...metrics,outcome,durationMs:Date.now()-now});
  };
  let summary;
  try{
    summary=await repo.adapter.signal(env,repo,kind,job.external,job.source,metrics);
  }catch(error){
    const reason=['revision','incomplete','unsupported'].includes(error.reason)?error.reason:
      error.status===429?'throttled':denied(error)?'access':'unavailable';
    const statements=[];
    if(reason==='revision'){
      // The provider moved to a new head between the PR and signal reads.
      // Re-read the PR before attempting to report any results for it.
      statements.push(db.prepare(`UPDATE scm_pulls SET due=? WHERE id=? AND lease IS NULL AND attempts=0
        AND EXISTS (SELECT 1 FROM scm_signals WHERE ${owns})`).bind(now,pull,...args));
    }
    const erase=['access','incomplete','unsupported','revision'].includes(reason);
    const retry=Date.now()+Math.max(error.retry||0,Math.min(3600000,30000*2**Math.min(job.attempts,7))*(1+Math.random()*0.2));
    statements.push(db.prepare(`UPDATE scm_signals SET error=?,attempts=attempts+1,due=?,lease=NULL,
      summary=CASE WHEN ? THEN NULL ELSE summary END WHERE ${owns}`)
      .bind(reason,Math.ceil(retry),Number(erase),...args));
    const results=await db.batch(statements);
    if(!results.at(-1).meta.changes)return record('superseded');
    record(reason);
    console.warn('SCM signal deferred',repo.provider,kind,repo.id,reason,job.attempts+1);
    if(job.attempts===7)console.error('SCM signal needs attention',repo.provider,kind,repo.id);
    return;
  }
  // Never publish a result superseded by a delivery. If a second burst
  // arrives during the follow-up, leave it queued for the scheduler.
  const finished=Date.now();
  const result=await db.prepare(`UPDATE scm_signals SET
    summary=CASE WHEN error='queued' THEN summary ELSE ? END,
    verified=CASE WHEN error='queued' THEN verified ELSE ? END,
    due=CASE WHEN error='queued' THEN ? END,
    error=CASE WHEN error='queued' THEN 'refreshing' END,attempts=0,lease=NULL
    WHERE ${owns} RETURNING due`).bind(JSON.stringify(summary),finished,finished,...args).first();
  record(result&&result.due===null?'verified':'superseded');
  if(result?.due&&followUp)await refreshSignal(env,repo,pull,kind,result.due,false);
}
