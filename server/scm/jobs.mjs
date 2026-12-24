import {activeProject,enabledProviders,operatorRepositories,projects,repository} from './providers.mjs';
import {denied,positive} from './http.mjs';

export const hour=3600000;
const leaseMs=5*60000;

export function references(...fields){
  const keys=new Map();
  for(const field of fields){
    for(const [,code,digits] of field.matchAll(/(?:^|[^a-z0-9_-])([a-z][a-z0-9]*(?:-[a-z0-9]+)*)-(\d+)(?![a-z0-9_])/gi)){
      const number=Number(digits);
      if(number>0&&Number.isSafeInteger(number)&&code.length<=32)
        keys.set(code.toLowerCase()+'-'+number,{code:code.toLowerCase(),number});
      if(keys.size>64)throw Error('Too many issue references');
    }
  }
  return [...keys.values()];
}

export function matches(snapshot){
  if(!positive(Number(snapshot.number))||typeof snapshot.title!=='string'||snapshot.title.length>4096||
    typeof snapshot.branch!=='string'||snapshot.branch.length>2048||typeof snapshot.author!=='string'||
    snapshot.author.length>512||!['Draft','Open','Merged','Closed'].includes(snapshot.state))
    throw Error('Invalid pull request');
  return references(snapshot.title,snapshot.branch);
}

// A managed connection epoch changes on pause, rotation, archive and access loss.
// Its trigger invalidates existing leases. Each delivery also invalidates any
// previous lease for this particular PR, including older API reads still in flight.
export const live=`id=? AND epoch=? AND state='active' AND ${activeProject}`;

export function linkStatements(db,snapshot,where,args){
  const keys=matches(snapshot);
  return [
    db.prepare(`DELETE FROM scm_links WHERE pull IN (SELECT id FROM scm_pulls WHERE ${where})`).bind(...args),
    db.prepare(`INSERT OR IGNORE INTO scm_links(issue,pull,code)
      SELECT i.id,p.id,c.code FROM (SELECT * FROM scm_pulls WHERE ${where}) p
      JOIN ${projects} l ON p.lifecycle=l.id AND p.workspace=l.workspace
      JOIN workspace_codes c ON c.workspace=l.workspace JOIN json_each(?) k ON c.code=json_extract(k.value,'$.code')
      JOIN issues i ON i.workspace=l.workspace AND coalesce(i.number,i.id)=json_extract(k.value,'$.number')
      WHERE l.delete_at IS NULL`).bind(...args,JSON.stringify(keys)),
  ];
}

function retryAt(error,attempts){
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

export async function refresh(env,repo,id){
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
    if(repo.id){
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
    console.warn('SCM refresh deferred',repo.provider,safeError(error),job.attempts+1);
    return;
  }
  const display={...snapshot};
  delete display.branch;
  const verified=Date.now();
  await db.batch([
    ...links,
    db.prepare(`DELETE FROM scm_pulls WHERE ${where} AND NOT EXISTS
      (SELECT 1 FROM scm_links WHERE pull=scm_pulls.id)`).bind(...args),
    db.prepare('UPDATE scm_pulls SET snapshot=?,verified=?,due=?,lease=NULL,attempts=0 WHERE '+where)
      .bind(JSON.stringify(display),verified,verified+12*hour,...args),
  ]);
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
  let entries,next;
  try{
    const result=await repo.adapter.list(env,repo,cursor);
    const recent=result.items.filter(pr=>cursor.mode==='open'||!pr.updated||pr.updated>=cursor.since);
    entries=recent.filter(pr=>pr.number!==alreadyQueued)
      .map(pr=>({number:pr.number,keys:matches(pr),updated:pr.updated}));
    if(result.more&&recent.length===result.items.length&&recent.length)
      next={...cursor,number:cursor.number+1};
    else if(cursor.mode==='open')next={...cursor,mode:'recent',number:1};
  }catch(error){
    const disable=denied(error)?"state='denied',epoch=epoch+1,revision=revision+1,verified=NULL,":'';
    await db.prepare(`UPDATE scm_connections SET ${disable}error=?,attempts=attempts+1,lease=NULL,due=? WHERE ${owned}`)
      .bind(safeError(error),denied(error)?null:retryAt(error,row.attempts),...args).run();
    console.warn('SCM repository scan deferred',repo.provider,safeError(error),row.attempts+1);
    return;
  }
  const verified=Date.now();
  // Keep unmatched metadata out of storage. Existing PRs still need a read if
  // the last reference was edited out. An in-flight webhook read takes priority.
  await db.batch([
    db.prepare(`INSERT INTO scm_pulls(workspace,lifecycle,binding,external,due)
      SELECT c.workspace,c.lifecycle,c.id,json_extract(pr.value,'$.number'),?
      FROM (SELECT * FROM scm_connections WHERE ${owned}) c JOIN json_each(?) pr
      LEFT JOIN scm_pulls p ON p.lifecycle=c.lifecycle AND p.binding=c.id AND p.external=json_extract(pr.value,'$.number')
      WHERE (p.id IS NOT NULL AND (p.verified IS NULL OR p.verified<=json_extract(pr.value,'$.updated')+1000))
        OR (p.id IS NULL AND EXISTS (
          SELECT 1 FROM json_each(pr.value,'$.keys') k
          JOIN workspace_codes w ON w.code=json_extract(k.value,'$.code') AND w.workspace=c.workspace
          JOIN issues i ON i.workspace=w.workspace AND coalesce(i.number,i.id)=json_extract(k.value,'$.number')))
      ON CONFLICT(lifecycle,binding,external) DO UPDATE SET due=min(scm_pulls.due,excluded.due)
      WHERE scm_pulls.lease IS NULL AND scm_pulls.attempts=0`)
      .bind(verified,...args,JSON.stringify(entries)),
    db.prepare(`UPDATE scm_connections SET verified=?,synced=coalesce(?,synced),cursor=?,due=?,
      lease=NULL,error=NULL,attempts=0 WHERE ${owned}`)
      .bind(verified,next?null:cursor.start,next?JSON.stringify(next):null,next?verified:verified+15*60000,...args),
  ]);
  if(immediate){
    const {results}=await db.prepare('SELECT id FROM scm_pulls WHERE lifecycle=? AND binding=? AND due<=? ORDER BY due,id LIMIT 4')
      .bind(repo.lifecycle,repo.id,Date.now()).all();
    for(const job of results)await refresh(env,repo,job.id);
  }
}

export async function refreshDue(env){
  const db=env.DB,now=Date.now();
  const operators=operatorRepositories(env);
  if(!operators.length&&!env.SCM_CONNECTION_KEY)return;
  if(env.SCM_CONNECTION_KEY){
    await db.batch([
      db.prepare('DELETE FROM scm_receipts WHERE rowid IN (SELECT rowid FROM scm_receipts WHERE expires<=? LIMIT 500)').bind(now),
      db.prepare('DELETE FROM scm_connections WHERE expires<=?').bind(now),
    ]);
    const {results}=await db.prepare(`SELECT * FROM scm_connections WHERE state='active' AND due<=?
      AND ${activeProject} ORDER BY due LIMIT 2`).bind(now).all();
    for(const row of results){
      try{
        const repo=await repository(env,row);
        if(repo?.adapter.list)await scan(env,repo);
      }catch{console.warn('Repository scan unavailable',row.id);}
    }
  }
  const {results}=await db.prepare(`SELECT p.id AS job,p.lifecycle AS incarnation,p.binding,c.*
    FROM scm_pulls p JOIN ${projects} l ON l.id=p.lifecycle
    LEFT JOIN scm_connections c ON c.id=p.binding AND c.lifecycle=p.lifecycle
    WHERE l.delete_at IS NULL AND p.due<=? AND (c.id IS NULL OR (c.state='active' AND c.provider<>'codecommit'))
    ORDER BY p.due,p.id LIMIT 6`).bind(Date.now()).all();
  for(const row of results){
    try{
      if(row.id&&!enabledProviders(env,row.workspace).includes(row.provider))continue;
      const repo=row.id?await repository(env,row):operators.find(r=>r.lifecycle===row.incarnation&&r.binding===row.binding);
      if(repo)await refresh(env,repo,row.job);
      else await db.prepare('DELETE FROM scm_pulls WHERE id=?').bind(row.job).run();
    }catch{console.warn('Repository job unavailable',row.job);}
  }
}
