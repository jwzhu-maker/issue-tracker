import {github} from './github.mjs';

// Adapters authenticate and route deliveries, then load authoritative snapshots.
// Delivery data never chooses a tracker workspace or supplies a display URL.
const providers=new Map([['github',github]]);
const hour=3600000;
// Only the permanent built-in workspace lacks a lifecycle row.
const projects="(SELECT id,workspace,delete_at FROM workspace_lifecycle UNION ALL SELECT 0,'uat',NULL)";
function repositories(env){
  if(!env.SCM_REPOSITORIES)return [];
  const config=JSON.parse(env.SCM_REPOSITORIES);
  if(!Array.isArray(config))throw new Error('Invalid SCM configuration');
  return config.map(r=>{
    const adapter=providers.get(r.provider);
    if(!adapter?.valid(r)||!Number.isSafeInteger(r.lifecycle)||!Array.isArray(r.readers)||
      !r.readers.every(Number.isSafeInteger))throw new Error('Invalid SCM repository');
    return {...r,adapter,binding:adapter.identity(r)};
  });
}

export function references(...fields){
  const keys=new Map();
  for(const field of fields){
    for(const [,code,digits] of field.matchAll(/(?:^|[^a-z0-9_-])([a-z][a-z0-9]*(?:-[a-z0-9]+)*)-(\d+)(?![a-z0-9_])/gi)){
      const number=Number(digits);
      if(number>0&&Number.isSafeInteger(number)&&code.length<=32)
        keys.set(code.toLowerCase()+'-'+number,{code:code.toLowerCase(),number});
    }
  }
  return [...keys.values()];
}

async function readBody(req){
  const reader=req.body?.getReader();
  if(!reader)return new Uint8Array();
  const chunks=[];
  let size=0;
  while(true){
    const {done,value}=await reader.read();
    if(done)break;
    size+=value.length;
    if(size>1024*1024){await reader.cancel();return null;}
    chunks.push(value);
  }
  const bytes=new Uint8Array(size);
  let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  return bytes;
}

export async function webhook(req,env,ctx,provider){
  const adapter=providers.get(provider);
  const repos=repositories(env).filter(r=>r.adapter===adapter);
  const reply=status=>new Response(null,{status});
  if(!adapter||!repos.length)return reply(404);
  const bytes=await readBody(req);
  if(!bytes)return reply(413);
  let events;
  try{events=await adapter.receive(req,bytes,env,repos);}
  catch(error){if(error instanceof SyntaxError)return reply(400);throw error;}
  if(!events)return reply(401);
  const db=env.DB;
  for(const {repo,external,revoke} of events){
    if(revoke){
      await db.prepare('DELETE FROM scm_pulls WHERE lifecycle=? AND binding=?').bind(repo.lifecycle,repo.binding).run();
      continue;
    }
    // Invalidate a racing lease. Even a replay can only schedule a fresh provider read.
    const job=await db.prepare(`INSERT INTO scm_pulls(workspace,lifecycle,binding,external,due)
      SELECT workspace,id,?,?,? FROM ${projects} WHERE id=? AND delete_at IS NULL
      ON CONFLICT(lifecycle,binding,external) DO UPDATE SET due=excluded.due,lease=NULL RETURNING id`)
      .bind(repo.binding,external,Date.now(),repo.lifecycle).first();
    if(job)ctx.waitUntil(refresh(env,repo,job.id));
  }
  return reply(202);
}

async function refresh(env,repo,id){
  const db=env.DB,lease=crypto.randomUUID(),now=Date.now();
  const job=await db.prepare(`UPDATE scm_pulls SET lease=?,due=? WHERE id=? AND due<=?
    AND lifecycle IN (SELECT id FROM ${projects} WHERE delete_at IS NULL) RETURNING external`)
    .bind(lease,now+300000,id,now).first();
  if(!job)return;
  const guard='SELECT id FROM scm_pulls WHERE id=? AND lease=?';
  let snapshot;
  try{snapshot=await repo.adapter.load(env,repo,job.external);}
  catch(error){
    // Fail closed on lost access. Transient outages retain only recently verified data.
    if([401,403,404,422].includes(error.status)){
      await db.prepare(`UPDATE scm_pulls SET verified=NULL WHERE lifecycle=? AND binding=?
        AND EXISTS (${guard})`).bind(repo.lifecycle,repo.binding,id,lease).run();
    }
    console.warn('SCM refresh deferred',repo.provider,error.status||'unavailable');
    return;
  }
  const {branch,...display}=snapshot;
  const keys=references(display.title,branch);
  const verified=Date.now();
  await db.batch([
    db.prepare('DELETE FROM scm_links WHERE pull IN ('+guard+')').bind(id,lease),
    db.prepare(`INSERT OR IGNORE INTO scm_links(issue,pull,code)
      SELECT i.id,p.id,c.code FROM scm_pulls p JOIN ${projects} l ON p.lifecycle=l.id
      JOIN workspace_codes c ON c.workspace=l.workspace JOIN json_each(?) k ON c.code=json_extract(k.value,'$.code')
      JOIN issues i ON i.workspace=l.workspace AND coalesce(i.number,i.id)=json_extract(k.value,'$.number')
      WHERE p.id=? AND p.lease=? AND l.delete_at IS NULL`).bind(JSON.stringify(keys),id,lease),
    db.prepare(`DELETE FROM scm_pulls WHERE id=? AND lease=? AND NOT EXISTS
      (SELECT 1 FROM scm_links WHERE pull=scm_pulls.id)`).bind(id,lease),
    db.prepare('UPDATE scm_pulls SET snapshot=?,verified=?,due=?,lease=NULL WHERE id=? AND lease=?')
      .bind(JSON.stringify(display),verified,verified+12*hour,id,lease),
  ]);
}

export async function refreshDue(env){
  const repos=repositories(env);
  if(!repos.length)return;
  const {results}=await env.DB.prepare(`SELECT p.id,p.lifecycle,p.binding FROM scm_pulls p
    JOIN ${projects} l ON l.id=p.lifecycle WHERE l.delete_at IS NULL AND p.due<=?
    ORDER BY p.due LIMIT 8`).bind(Date.now()).all();
  for(const row of results){
    const repo=repos.find(r=>r.lifecycle===row.lifecycle&&r.binding===row.binding);
    if(repo)await refresh(env,repo,row.id);
    else await env.DB.prepare('DELETE FROM scm_pulls WHERE id=?').bind(row.id).run();
  }
}

export async function development(env,user,number,key){
  const lifecycle=user.workspace==='uat'?0:user.lifecycleId;
  const bindings=repositories(env).filter(r=>r.lifecycle===lifecycle&&r.readers.includes(user.id)).map(r=>r.binding);
  if(!bindings.length)return {enabled:false};
  const {results}=await env.DB.prepare(`SELECT DISTINCT p.id,p.snapshot,p.verified FROM issues i
    JOIN ${projects} l ON l.workspace=i.workspace AND l.delete_at IS NULL
    JOIN scm_links x ON x.issue=i.id JOIN workspace_codes c ON c.code=x.code AND c.workspace=l.workspace
    JOIN scm_pulls p ON p.id=x.pull AND p.lifecycle=l.id
    JOIN users u ON u.workspace=l.workspace AND u.id=? AND u.blocked=0 AND u.pending=0
    JOIN sessions s ON s.user_id=u.id AND s.token=? AND s.kind='browser' AND s.expires>?
    WHERE l.id=? AND coalesce(i.number,i.id)=? AND p.binding IN (SELECT value FROM json_each(?))
    AND p.verified>? ORDER BY p.verified DESC,p.id DESC LIMIT 51`)
    .bind(user.id,key,Date.now(),lifecycle,number,JSON.stringify(bindings),Date.now()-24*hour).all();
  return {enabled:true,more:results.length>50,pulls:results.slice(0,50).map(row=>({...JSON.parse(row.snapshot),verified:row.verified}))};
}
