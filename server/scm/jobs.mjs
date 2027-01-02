import {allowedWorkspaces,managedEnabled} from './security.mjs';
import {issueTarget} from '../issue-reads.mjs';
import {activeProject,enabledProviders,operatorRepositories,projects,repository} from './providers.mjs';
import {denied} from './http.mjs';
import {linkStatements,matches} from './links.mjs';
import {enabledSignals,siteSignals} from './signal-policy.mjs';
import {queueSignals,refreshSignal} from './signals.mjs';
import {evidenceFields,evidenceValues} from './evidence.mjs';

export const hour=3600000;
const leaseMs=5*60000;

// A managed connection epoch changes on pause, rotation, archive and access loss.
// Its trigger invalidates existing leases. Each delivery also invalidates any
// previous lease for this particular PR, including older API reads still in flight.
export const live=`id=? AND epoch=? AND state='active' AND ${activeProject}`;

export function retryAt(error,attempts){
  const base=Math.min(hour,30000*2**Math.min(attempts,7));
  return Date.now()+Math.max(error.retry||0,Math.round(base*(1+Math.random()*0.2)));
}

function safeError(error){
  if(denied(error))return 'access';
  return error.status===429?'throttled':'unavailable';
}

export function defer(ctx,task){
  ctx.waitUntil(task.catch(()=>console.warn('Repository sync will retry')));
}

export async function refresh(env,repo,id,immediate=false){
  const db=env.DB,lease=crypto.randomUUID(),now=Date.now();
  const managed=repo.id?` AND EXISTS (SELECT 1 FROM scm_connections WHERE ${live})`:'';
  const job=await db.prepare(`UPDATE scm_pulls SET lease=?,due=? WHERE id=? AND due<=?
    AND lifecycle IN (SELECT id FROM ${projects} WHERE delete_at IS NULL)${managed} RETURNING external,attempts`)
    .bind(lease,now+leaseMs,id,now,...(repo.id?[repo.id,repo.epoch]:[])).first();
  if(!job)return;
  const where='id=? AND lease=?', guard='EXISTS (SELECT id FROM scm_pulls WHERE '+where+')';
  const args=[id,lease];
  let snapshot,links;
  try{
    snapshot=await repo.adapter.load(env,repo,job.external);
    links=linkStatements(db,snapshot,where,args);
  }catch(error){
    const statements=[];
    if(repo.id&&[404,410].includes(error.status)){
      // A missing item is not proof of a revoked installation. Hide data until
      // the list endpoint confirms repository access, then retry only the lost PR.
      statements.push(db.prepare(`UPDATE scm_connections SET verified=NULL,error='unavailable',
        due=CASE WHEN lease IS NULL THEN ? ELSE due END WHERE ${live} AND ${guard}`)
        .bind(now,repo.id,repo.epoch,...args));
      statements.push(db.prepare('UPDATE scm_pulls SET verified=NULL WHERE '+where).bind(...args));
    }else if(repo.id){
      const disable=denied(error)?"state='denied',epoch=epoch+1,revision=revision+1,due=NULL,lease=NULL,verified=NULL,":'';
      statements.push(db.prepare(`UPDATE scm_connections SET ${disable}error=? WHERE ${live} AND ${guard}`)
        .bind(safeError(error),repo.id,repo.epoch,...args));
    }else if(denied(error)){
      statements.push(db.prepare(`UPDATE scm_pulls SET verified=NULL WHERE lifecycle=? AND binding=? AND ${guard}`)
        .bind(repo.lifecycle,repo.binding,...args));
    }
    statements.push(db.prepare(`UPDATE scm_pulls SET attempts=attempts+1,due=?,lease=NULL WHERE ${where}`)
      .bind(retryAt(error,job.attempts),...args));
    await db.batch(statements);
    console.warn('SCM refresh deferred',repo.provider,repo.id||'operator',safeError(error),job.attempts+1);
    if(job.attempts===7)console.error('Repository refresh needs attention',repo.provider,repo.id||'operator');
    return;
  }
  const display={...snapshot};
  delete display.branch;
  delete display.source;
  delete display.workflow;
  const verified=Date.now();
  const result=await db.batch([
    ...links,
    db.prepare(`DELETE FROM scm_pulls WHERE ${where} AND NOT EXISTS
      (SELECT 1 FROM scm_links WHERE pull=scm_pulls.id)`).bind(...args),
    ...queueSignals(db,env,repo,id,lease,snapshot.source,verified),
    db.prepare(`UPDATE scm_pulls SET ${evidenceFields},snapshot=?,verified=?,due=?,lease=NULL,attempts=0 WHERE ${where}`)
      .bind(...evidenceValues(env,snapshot,verified),JSON.stringify(display),verified,
        verified+(['Open','Draft'].includes(display.state)?hour/4:12*hour),...args),
  ]);
  if(repo.id&&result[2].meta.changes)console.info('SCM refresh unmatched',repo.provider);
  if(immediate&&result.at(-1).meta.changes){
    await Promise.all(enabledSignals(env,repo).map(kind=>refreshSignal(env,repo,id,kind)));
  }
}

// Select only work that can claim a lease. refreshSignal rechecks these
// conditions when claiming it, including any intervening push or revocation.
async function dueSignals(db,kinds,scope,params,limit=2){
  if(!kinds.length)return [];
  const {results}=await db.prepare(`SELECT s.pull,s.kind,s.due AS waiting,c.*
    FROM scm_signals s JOIN scm_pulls p ON p.id=s.pull
    JOIN scm_connections c ON c.lifecycle=p.lifecycle AND c.id=p.binding
    WHERE s.due<=?1 AND p.verified IS NOT NULL AND p.lease IS NULL AND p.due>?1 AND p.attempts=0
      AND c.state='active' AND c.provider<>'codecommit'
      AND s.kind IN (SELECT value FROM json_each(?)) AND ${scope}
    ORDER BY s.due,s.pull,s.kind LIMIT ?`).bind(Date.now(),JSON.stringify(kinds),...params,limit).all();
  return results;
}

// Start with open changes. Then scan the most recently updated pages with an
// overlap so that missed edits, reopens and merges can be repaired. Never use a
// page as the authoritative detail of a PR that may since have changed.
export async function scan(env,repo,immediate=false,alreadyQueued=null){
  const db=env.DB,lease=crypto.randomUUID(),now=Date.now();
  const row=await db.prepare(`UPDATE scm_connections SET lease=?,due=? WHERE ${live} AND due<=?
    RETURNING cursor,synced,created,attempts`).bind(lease,now+leaseMs,repo.id,repo.epoch,now).first();
  if(!row)return;
  const cursor=row.cursor?JSON.parse(row.cursor):{
    mode:row.synced?'recent':'open',number:1,start:now,since:row.synced?row.synced-5*60000:row.created,
  };
  const owned=live+' AND lease=?';
  const args=[repo.id,repo.epoch,lease];
  let invalid=0,next;
  const entries=[];
  try{
    const result=await repo.adapter.list(env,repo,cursor);
    const recent=result.items.filter(pr=>cursor.mode==='open'||!pr.updated||pr.updated>=cursor.since);
    invalid=result.invalid||0;
    for(const pr of recent){
      if(pr.number===alreadyQueued)continue;
      try{entries.push({number:pr.number,keys:matches(pr),updated:pr.updated});}
      catch{invalid++;}
    }
    if(result.more&&recent.length===result.items.length&&(recent.length||invalid))
      next={...cursor,number:cursor.number+1};
    else if(cursor.mode==='open')next={...cursor,mode:'recent',number:1};
  }catch(error){
    const disable=denied(error)?"state='denied',epoch=epoch+1,revision=revision+1,verified=NULL,":'';
    await db.prepare(`UPDATE scm_connections SET ${disable}error=?,attempts=attempts+1,lease=NULL,due=? WHERE ${owned}`)
      .bind(safeError(error),denied(error)?null:retryAt(error,row.attempts),...args).run();
    console.warn('SCM repository scan deferred',repo.provider,repo.id,safeError(error),row.attempts+1);
    if(row.attempts===7)console.error('Repository scan needs attention',repo.id);
    return;
  }
  const verified=Date.now();
  // Keep unmatched metadata out of storage. Existing PRs still need a read if
  // the last reference was edited out. An in-flight webhook read takes priority.
  const [queued]=await db.batch([
    db.prepare(`INSERT INTO scm_pulls(workspace,lifecycle,binding,external,due)
      SELECT c.workspace,c.lifecycle,c.id,json_extract(pr.value,'$.number'),?
      FROM (SELECT * FROM scm_connections WHERE ${owned}) c JOIN json_each(?) pr
      LEFT JOIN scm_pulls p ON p.lifecycle=c.lifecycle AND p.binding=c.id AND p.external=json_extract(pr.value,'$.number')
      WHERE (p.id IS NOT NULL AND (p.verified IS NULL OR p.verified<=json_extract(pr.value,'$.updated')+1000))
        OR (p.id IS NULL AND EXISTS (
          SELECT 1 FROM json_each(pr.value,'$.keys') k
          JOIN workspace_codes w ON w.code=json_extract(k.value,'$.code') AND w.workspace=c.workspace
          JOIN issues i ON i.workspace=w.workspace AND i.id=(${issueTarget('w.workspace',"json_extract(k.value,'$.number')")})))
      ON CONFLICT(lifecycle,binding,external) DO UPDATE SET due=min(scm_pulls.due,excluded.due)
      WHERE scm_pulls.lease IS NULL AND scm_pulls.attempts=0`)
      .bind(verified,...args,JSON.stringify(entries)),
    db.prepare(`UPDATE scm_connections SET verified=?,synced=coalesce(?,synced),cursor=?,due=?,
      lease=NULL,error=?,attempts=0 WHERE ${owned}`)
      .bind(verified,next?null:cursor.start,next?JSON.stringify(next):null,next?verified:verified+15*60000,
        invalid?'invalid':null,...args),
  ]);
  if(invalid)console.warn('SCM scan skipped invalid requests',repo.provider,repo.id,invalid);
  if(queued.meta.changes)console.info('SCM reconciliation queued',repo.provider,queued.meta.changes);
  if(immediate){
    // Finish a small GitHub import with one recent page. Never chain pages.
    if(repo.provider==='github'&&queued.meta.changes<=1&&!invalid&&cursor.mode==='open'&&next?.mode==='recent')
      await scan(env,repo);
    // Reserve room for up to two optional reads on administrator requests.
    // A setup webhook already refreshes its own PR and signals separately.
    const kinds=alreadyQueued?[]:enabledSignals(env,repo);
    const {results}=await db.prepare('SELECT id FROM scm_pulls WHERE lifecycle=? AND binding=? AND due<=? ORDER BY due,id LIMIT ?')
      .bind(repo.lifecycle,repo.id,Date.now(),kinds.length?2:4).all();
    for(const job of results)await refresh(env,repo,job.id);
    // A previous scan may have queued a review or build even when this
    // page contains no changed PRs. Only drain this connection's queue.
    const pending=await dueSignals(db,kinds,'c.id=? AND c.epoch=?',[repo.id,repo.epoch]);
    await Promise.all(pending.map(job=>refreshSignal(env,repo,job.pull,job.kind,job.waiting)));
  }
}

export async function refreshDue(env,fallbackWorkspace=null){
  const db=env.DB,now=Date.now();
  if(fallbackWorkspace&&!managedEnabled(env,fallbackWorkspace))return;
  const operators=fallbackWorkspace?[]:operatorRepositories(env);
  if(!operators.length&&!env.SCM_CONNECTION_KEY)return;
  // Filter before LIMIT so disabled tenants and providers cannot starve active ones.
  const enabled=JSON.stringify(enabledProviders(env));
  const workspaces=fallbackWorkspace?JSON.stringify([fallbackWorkspace]):JSON.stringify(allowedWorkspaces(env))??null;
  const allowed=`c.provider IN (SELECT value FROM json_each(?)) AND
    (? IS NULL OR c.workspace IN (SELECT value FROM json_each(?)))`;
  const filters=[enabled,workspaces,workspaces];
  if(env.SCM_CONNECTION_KEY){
    await db.batch([
      db.prepare('DELETE FROM scm_receipts WHERE rowid IN (SELECT rowid FROM scm_receipts WHERE expires<=? LIMIT 500)').bind(now),
      // An abandoned rotation should erase the pending secret without silently
      // deleting the administrator's existing binding or approved readers.
      db.prepare(`UPDATE scm_connections SET credentials=NULL,state='expired',expires=NULL,
        revision=revision+1,epoch=epoch+1 WHERE state='pending' AND epoch>1 AND expires<=?`).bind(now),
      db.prepare("DELETE FROM scm_connections WHERE state='pending' AND epoch=1 AND expires<=?").bind(now),
    ]);
    const {results}=await db.prepare(`SELECT c.* FROM scm_connections c JOIN ${projects} l
      ON l.id=c.lifecycle AND l.workspace=c.workspace WHERE l.delete_at IS NULL AND c.state='active'
      AND c.due<=? AND ${allowed} ORDER BY c.due,c.id LIMIT ${fallbackWorkspace?1:2}`).bind(now,...filters).all();
    for(const row of results){
      try{
        const repo=await repository(env,row);
        if(repo?.adapter.list)await scan(env,repo);
      }catch{
        console.warn('Repository scan unavailable',row.id);
        await db.prepare(`UPDATE scm_connections SET due=?,error='unavailable' WHERE ${live} AND due<=?`)
          .bind(now+leaseMs,row.id,row.epoch,now).run();
      }
    }
  }
  // Bound provider calls per invocation. Reserve two base PR slots per optional
  // read (a GitHub check may need a token, check runs, suites and statuses).
  const capabilities=siteSignals(env);
  const signalLimit=fallbackWorkspace?1:2;
  const pending=env.SCM_CONNECTION_KEY?await dueSignals(db,capabilities,allowed,filters,signalLimit):[];
  // With a pilot, reserve one PR slot for the batched rule evaluations
  // sharing this scheduled invocation. Always leave room for at least one PR.
  const slots=fallbackWorkspace?3:env.SCM_AUTOMATION_WORKSPACE&&env.SCM_WORKFLOWS!=='false'&&env.SCM_WORKFLOW_WRITES!=='false'?5:6;
  const {results}=await db.prepare(`SELECT p.id AS job,p.due AS pending_since,p.lifecycle AS incarnation,p.binding,c.*
    FROM scm_pulls p JOIN ${projects} l ON l.id=p.lifecycle
    LEFT JOIN scm_connections c ON c.id=p.binding AND c.lifecycle=p.lifecycle
    WHERE l.delete_at IS NULL AND p.due<=? AND (${fallbackWorkspace?'':'c.id IS NULL OR'}
      (c.state='active' AND c.provider<>'codecommit' AND ${allowed}))
    ORDER BY p.due,p.id LIMIT ?`).bind(Date.now(),...filters,slots-pending.length*2).all();
  const oldest=results[0];
  if(oldest?.pending_since&&now-oldest.pending_since>600000)
    console.warn('SCM backlog exceeds ten minutes',oldest.provider||'github',now-oldest.pending_since);
  for(const row of results){
    try{
      const repo=row.id?await repository(env,row):operators.find(r=>r.lifecycle===row.incarnation&&r.binding===row.binding);
      if(repo)await refresh(env,repo,row.job);
      else await db.prepare('DELETE FROM scm_pulls WHERE id=?').bind(row.job).run();
    }catch{
      console.warn('Repository job unavailable',row.job);
      await db.prepare('UPDATE scm_pulls SET due=? WHERE id=? AND due<=? AND lease IS NULL')
        .bind(now+leaseMs,row.job,now).run();
    }
  }
  // A new head has no verified results yet. Use spare capacity now rather
  // than making it wait a full scheduler interval. Keep older jobs first.
  const signalSlots=Math.min(signalLimit,Math.floor((slots-results.length)/2));
  const spare=signalSlots-pending.length;
  if(spare>0&&results.some(row=>row.id&&(row.reviews||row.checks))){
    pending.push(...await dueSignals(db,capabilities,
      allowed+' AND s.verified IS NULL AND s.pull IN (SELECT value FROM json_each(?))',
      [...filters,JSON.stringify(results.map(row=>row.job))],spare));
  }
  for(const row of pending){
    if(row.waiting&&now-row.waiting>600000)console.warn('SCM signal backlog exceeds ten minutes',row.provider,row.kind,now-row.waiting);
    try{
      const repo=await repository(env,row);
      if(repo)await refreshSignal(env,repo,row.pull,row.kind,row.waiting);
    }catch{
      console.warn('SCM signal job unavailable',row.id,row.kind);
      await db.prepare('UPDATE scm_signals SET due=? WHERE pull=? AND kind=? AND due<=? AND lease IS NULL')
        .bind(now+leaseMs,row.pull,row.kind,now).run();
    }
  }
}
