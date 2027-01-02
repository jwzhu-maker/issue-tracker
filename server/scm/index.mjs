import {issueTarget,reporterMatch} from '../issue-reads.mjs';
import {activeProject,enabledProviders,operatorRepositories,projects,providers,repository} from './providers.mjs';
import {configuredWorkspace,digest,readBody} from './security.mjs';
import {defer,hour,refresh,refreshDue,scan} from './jobs.mjs';
import {publicSignals} from './signal-policy.mjs';
import {signalDelivery} from './signals.mjs';
import {recordRelease,releaseDetails,signedRelease} from './releases.mjs';
import {activeAdmin,workflowContext,workflowRoles} from './workflow-access.mjs';
import {runWorkflows,suggestions} from './transitions.mjs';

export {references} from './links.mjs';
export {refreshDue} from './jobs.mjs';
export {connections} from './connections.mjs';

const reply=status=>new Response(null,{status});
const deliveryHeaders={
  github:['x-github-delivery'],
  gitlab:['idempotency-key','x-gitlab-webhook-uuid'],
  bitbucket:['x-request-uuid'],
};

// Delivery IDs distinguish separate events with identical payloads. Hash the
// identifier to bound storage, and give a payload-only fallback a shorter life.
async function receiptFor(req,provider,bytes){
  const id=deliveryHeaders[provider].map(name=>req.headers.get(name)).find(value=>value&&value.length<=256);
  if(id)return {key:'id:'+await digest(new TextEncoder().encode(id)),ttl:7*24*hour};
  return {key:'body:'+await digest(bytes),ttl:300000};
}
const enqueue=`INSERT INTO scm_pulls(workspace,lifecycle,binding,external,due)
  SELECT workspace,id,?,?,? FROM ${projects} WHERE id=? AND delete_at IS NULL`;
// A newer delivery supersedes a running read. If the previous read was already
// throttled, reuse its scheduled retry without shortening the provider's delay.
const replace=` ON CONFLICT(lifecycle,binding,external) DO UPDATE SET
  due=CASE WHEN scm_pulls.lease IS NULL AND scm_pulls.attempts>0 THEN scm_pulls.due ELSE excluded.due END,
  lease=NULL RETURNING id`;

async function deliver(env,ctx,event,receipt){
  const {repo,external,revoke}=event;
  const db=env.DB,now=Date.now();
  if(repo.id&&!enabledProviders(env,repo.workspace).includes(repo.provider))return;
  if(event.release)return recordRelease(env,repo,event.release,receipt);
  if(event.kind)return signalDelivery(env,ctx,event,receipt,defer);
  if(revoke){
    if(repo.id){
      await db.prepare(`UPDATE scm_connections SET state='denied',error='access',verified=NULL,
        revision=revision+1,epoch=epoch+1,due=NULL,lease=NULL WHERE id=? AND epoch=? AND state='active'`)
        .bind(repo.id,repo.epoch).run();
    }else await db.prepare('DELETE FROM scm_pulls WHERE lifecycle=? AND binding=?').bind(repo.lifecycle,repo.binding).run();
    return;
  }
  if(!repo.id){
    const job=await db.prepare(enqueue+replace).bind(repo.binding,external,now,repo.lifecycle).first();
    if(job)defer(ctx,refresh(env,repo,job.id));
    return;
  }
  // Only the first authenticated delivery can enqueue the job or complete setup.
  // All three statements run in one D1 transaction, including the receipt.
  const [accepted,,jobs]=await db.batch([
    db.prepare(`INSERT INTO scm_receipts(connection,delivery,expires)
      SELECT id,?,? FROM scm_connections WHERE id=? AND epoch=? AND ${activeProject}
      AND (state='active' OR (state='pending' AND expires>?))
      ON CONFLICT(connection,delivery) DO UPDATE SET expires=excluded.expires WHERE scm_receipts.expires<=?`)
      .bind(repo.epoch+':'+receipt.key,now+receipt.ttl,repo.id,repo.epoch,now,now),
    db.prepare(`UPDATE scm_connections SET hook_at=?,expires=NULL,state='active',
      verified=CASE WHEN state='pending' THEN ? ELSE verified END,
      due=CASE WHEN state='pending' THEN ? ELSE due END,
      revision=revision+(state='pending') WHERE changes()=1 AND id=?`).bind(now,now,now,repo.id),
    db.prepare(enqueue+' AND changes()=1'+replace).bind(repo.id,external,now,repo.lifecycle),
    // Invalidate earlier optional reads at receipt time, even if the new
    // detail fetch is delayed or fails. Duplicates cannot invalidate a job.
    ...((repo.reviews||repo.checks)?[db.prepare(`UPDATE scm_signals SET lease=NULL,error=coalesce(error,'refreshing')
      WHERE changes()=1 AND pull=(SELECT id FROM scm_pulls WHERE lifecycle=? AND binding=? AND external=?)`)
      .bind(repo.lifecycle,repo.id,external)]:[]),
  ]);
  console.info('SCM delivery',repo.provider,accepted.meta.changes?'accepted':'duplicate or inactive');
  if(jobs.results[0])defer(ctx,refreshDelivery(env,repo,jobs.results[0].id,external));
  if(accepted.meta.changes&&repo.state==='pending')defer(ctx,scan(env,repo,true,external));
}

// The hosted Worker may receive webhooks while cron is delayed. Use only
// accepted deliveries and authoritative provider reads, never the event body,
// to wake the same fenced queue as the scheduled handler.
async function refreshDelivery(env,repo,id,external){
  await refresh(env,repo,id,true);
  if(repo.provider!=='github'||repo.state!=='active'||repo.workspace!==configuredWorkspace(env.SCM_AUTOMATION_WORKSPACE)||
    env.SCM_WORKFLOWS==='false'||env.SCM_WORKFLOW_WRITES==='false')return;
  if(repo.due!=null&&repo.due<=Date.now())await scan(env,repo,false,external);
  await runWorkflows(env);
}

// Share a single fallback slot across isolates. Requests cannot choose the
// repository, actor, rule, issue or time. A lightweight pass also finishes
// imports and retries when no further delivery arrives for a merged PR.
export async function wakeWorkflows(env,now=Date.now()){
  if(!env.SCM_AUTOMATION_WORKSPACE||!env.SCM_CONNECTION_KEY||
    env.SCM_WORKFLOWS==='false'||env.SCM_WORKFLOW_WRITES==='false')return;
  const slot=Math.floor(now/300000)*300000;
  const won=await env.DB.prepare(`INSERT INTO digest_schedule(job,slot,source) VALUES('scm',?,'api')
    ON CONFLICT(job) DO UPDATE SET slot=excluded.slot WHERE digest_schedule.slot<excluded.slot RETURNING slot`)
    .bind(slot).first();
  if(!won)return;
  await refreshDue(env,configuredWorkspace(env.SCM_AUTOMATION_WORKSPACE));
  await runWorkflows(env);
}

export async function webhook(req,env,ctx,provider,id){
  const adapter=providers.get(provider);
  if((!adapter&&provider!=='release')||Boolean(id)!==(provider!=='github'))return reply(404);
  try{
    if(env.SCM_HOOK_LIMITER){
      const key=provider+':'+(req.headers.get('cf-connecting-ip')||'unknown');
      const {success}=await env.SCM_HOOK_LIMITER.limit({key});
      if(!success)return new Response(null,{status:429,headers:{'Retry-After':'60'}});
    }
    if(Number(req.headers.get('content-length'))>1024*1024)return reply(413);
    const bytes=await readBody(req);
    if(!bytes)return reply(413);
    if(provider==='release')return await signedRelease(req,env,id,bytes);
    let repos;
    if(id){
      const row=await env.DB.prepare('SELECT * FROM scm_connections WHERE id=? AND provider=?').bind(id,provider).first();
      if(!row||!enabledProviders(env,row.workspace).includes(provider))return reply(404);
      const repo=await repository(env,row);
      if(adapter.relay)return await adapter.relay(req,bytes,env,repo);
      repos=[repo];
    }else{
      repos=operatorRepositories(env).filter(r=>r.adapter===adapter);
      if(!repos.length&&!env.SCM_CONNECTION_KEY)return reply(404);
    }
    const events=await adapter.receive(req,bytes,env,repos);
    if(!events){
      console.warn('SCM delivery rejected',provider);
      return reply(401);
    }
    if(events.length){
      const receipt=await receiptFor(req,provider,bytes);
      for(const event of events)await deliver(env,ctx,event,receipt);
    }
    return reply(202);
  }catch(error){
    if(error instanceof SyntaxError)return reply(400);
    console.warn('SCM webhook could not be stored',provider);
    return reply(503);
  }
}

export async function development(env,user,number,key,cursor,fail){
  if(!Number.isSafeInteger(number)||number<=0)fail(404,'Issue not found.');
  const lifecycle=user.workspace==='issue-tracker'?0:user.lifecycleId;
  const bindings=operatorRepositories(env).filter(r=>r.lifecycle===lifecycle&&r.readers.includes(user.id)).map(r=>r.binding);
  const enabled=enabledProviders(env,user.workspace);
  if(!bindings.length&&!enabled.length)return {enabled:false};
  let offset=0;
  if(cursor){
    try{offset=Number(atob(cursor));}catch{offset=-1;}
    if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)fail(400,'Invalid page.');
  }
  const now=Date.now(),cutoff=now-24*hour;
  // Check grants, workspace, aliases, session and snapshots in the same read.
  // Start with the single authorized issue, then its indexed links. CROSS JOIN
  // prevents SQLite from starting with a site-wide scan of cached requests.
  // Only the final page needs full snapshots.
  const {results}=await env.DB.prepare(`WITH target AS MATERIALIZED (
      SELECT i.id,i.workspace,l.id AS lifecycle,u.role FROM issues i
      JOIN users reporter ON ${reporterMatch('reporter')}
      JOIN ${projects} l ON l.workspace=i.workspace AND l.delete_at IS NULL
      JOIN users u ON u.workspace=l.workspace AND u.id=? AND u.blocked=0 AND u.pending=0
      JOIN sessions s ON s.user_id=u.id AND s.token=? AND s.kind='browser' AND s.expires>?
      WHERE l.id=? AND i.id=(${issueTarget('l.workspace','?')})
    ), visible AS (
      SELECT value AS binding,0 AS delayed,NULL AS sync FROM json_each(?)
      UNION ALL SELECT c.id,(c.error IS NOT NULL OR c.verified<?),
        CASE WHEN t.role IN ${workflowRoles} AND c.provider<>'codecommit' THEN
          json_object('id',c.id,'provider',c.provider,'path',c.path,'revision',c.revision) END
      FROM target t
      CROSS JOIN scm_connections c ON c.lifecycle=t.lifecycle AND c.workspace=t.workspace
      WHERE c.state='active' AND c.verified>? AND c.provider IN (SELECT value FROM json_each(?))
        AND ? IN (SELECT value FROM json_each(c.readers))
    ), page AS (
      SELECT DISTINCT p.id,json_extract(p.snapshot,'$.state') IN ('Open','Draft') AS active,
        coalesce(nullif(json_extract(p.snapshot,'$.updated'),0),p.verified) AS updated
        FROM target t CROSS JOIN scm_links x ON x.issue=t.id
        CROSS JOIN scm_pulls p ON p.id=x.pull AND p.lifecycle=t.lifecycle AND p.workspace=t.workspace
        JOIN workspace_codes c ON c.code=x.code AND c.workspace=t.workspace
        WHERE p.binding IN (SELECT binding FROM visible) AND p.verified>?
        ORDER BY active DESC,updated DESC,p.id DESC LIMIT 51 OFFSET ?
    )
    SELECT p.snapshot,p.verified,EXISTS (SELECT 1 FROM visible) AS enabled,EXISTS (SELECT 1 FROM visible WHERE delayed) AS delayed,
      (SELECT json_group_array(json(sync)) FROM visible
        WHERE sync IS NOT NULL AND (binding=p.binding OR (page.id IS NULL AND ?=0))) AS syncTargets,
      page.active,cfg.reviews,cfg.checks,EXISTS (SELECT 1 FROM scm_rules r WHERE r.workspace=target.workspace) AS rules,
      CASE WHEN p.head IS NOT NULL AND EXISTS (SELECT 1 FROM scm_policies b JOIN scm_connections c
        ON b.connection=c.id WHERE c.id=cfg.id AND ${activeAdmin('b.actor')})
        THEN (SELECT json_group_array(json_object('stage',stage,'source',source,'outcome',outcome,'occurred',occurred))
          FROM scm_releases WHERE pull=p.id AND (source=p.head OR source=p.merged_commit)) END AS deployments,
      CASE WHEN cfg.reviews=1 THEN (SELECT json_object('source',source,'verified',verified,'summary',summary,'error',error)
        FROM scm_signals WHERE pull=p.id AND kind='reviews') END AS reviewsData,
      CASE WHEN cfg.checks=1 THEN (SELECT json_object('source',source,'verified',verified,'summary',summary,'error',error)
        FROM scm_signals WHERE pull=p.id AND kind='checks') END AS checksData
      FROM target LEFT JOIN page ON 1=1 LEFT JOIN scm_pulls p ON p.id=page.id
      LEFT JOIN scm_connections cfg ON cfg.id=p.binding AND cfg.lifecycle=target.lifecycle
      ORDER BY page.active DESC,page.updated DESC,page.id DESC`)
    .bind(user.id,key,now,lifecycle,number,number,JSON.stringify(bindings),now-hour,cutoff,JSON.stringify(enabled),user.id,cutoff,offset,offset).all();
  if(env.SCM_SIGNAL_METRICS==='true')console.info('SCM development read',{durationMs:Date.now()-now});
  if(!results.length)fail(404,'Issue not found.');
  if(!results[0].enabled)return {enabled:false};
  // Offer discovery only on an empty first page. A linked page stays
  // restricted to its own hosted, managed repositories.
  const page=results.slice(0,50);
  const targets=new Map();
  for(const row of page)for(const target of JSON.parse(row.syncTargets||'[]'))targets.set(target.id,target);
  const workflows=results[0].rules?await suggestions(workflowContext(env,user,key,fail),number):[];
  return {enabled:true,delayed:Boolean(results[0].delayed),more:results.length>50,nextCursor:results.length>50?btoa(String(offset+50)):null,
    ...(workflows.length?{workflows}:{}),
    ...(targets.size?{syncTargets:[...targets.values()]}:{}),
    pulls:page.filter(row=>row.snapshot)
      .map(row=>({...JSON.parse(row.snapshot),verified:row.verified,...publicSignals(env,row,now),...releaseDetails(env,row)}))};
}
