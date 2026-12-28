import {activeProject,enabledProviders} from './providers.mjs';
import {sourceHash} from './signal-policy.mjs';
import {authentic,digest,seal,unseal} from './security.mjs';
import {activeAdmin} from './workflow-access.mjs';

const outcomes=['pending','deployed','inactive','failed','rolled_back'];
const encode=text=>new TextEncoder().encode(text);

// Native events have already been authenticated by the matching provider.
// External deployment jobs use a dedicated key, separate from the PR hook.
export async function recordRelease(env,repo,proposal,receipt,consent=null){
  if(!repo.id||repo.state!=='active'||env.SCM_WORKFLOWS==='false')return;
  const db=env.DB,now=Date.now();
  const mapping=await db.prepare(`SELECT b.consent,b.staging,b.production,b.created FROM scm_policies b
    JOIN scm_connections c ON c.id=b.connection WHERE c.id=? AND ${activeAdmin('b.actor')}`)
    .bind(repo.id).first();
  if(!mapping||(consent&&mapping.consent!==consent)||(!mapping.staging&&!mapping.production))return;
  // GitLab hooks may contain only a shortened SHA. Fetch the destination
  // project's deployment by ID rather than accepting a prefix or a payload URL.
  const event=typeof proposal==='function'?await proposal():proposal;
  if(!event?.environment)return;
  const stage=['staging','production'].find(k=>mapping[k]===event.environment);
  const source=sourceHash(event.source);
  const {outcome,occurred}=event;
  if(!source||!stage||!outcomes.includes(outcome)||!Number.isSafeInteger(occurred)||
    occurred<mapping.created||occurred>now+60000)return;
  // A success never beats a failure or rollback with the same timestamp.
  // One delivery may cover several linked PRs with the same exact commit.
  const match=`p.binding=? AND p.lifecycle=? AND p.workspace=? AND p.verified IS NOT NULL AND
    (p.head=? OR p.merged_commit=?) AND EXISTS (SELECT 1 FROM scm_links WHERE pull=p.id)`;
  const args=[repo.id,repo.lifecycle,repo.workspace,source,source];
  await db.batch([
    db.prepare(`INSERT INTO scm_receipts(connection,delivery,expires)
      SELECT id,?,? FROM scm_connections WHERE id=? AND epoch=? AND state='active' AND ${activeProject}
        AND EXISTS (SELECT 1 FROM scm_policies b JOIN scm_connections c ON b.connection=c.id
          WHERE b.connection=scm_connections.id AND b.consent=? AND ${activeAdmin('b.actor')})
        AND EXISTS (SELECT 1 FROM scm_pulls p WHERE ${match})
      ON CONFLICT(connection,delivery) DO NOTHING`)
      .bind('release:'+mapping.consent+':'+receipt.key,now+receipt.ttl,repo.id,repo.epoch,mapping.consent,...args),
    db.prepare(`INSERT INTO scm_releases(pull,stage,source,outcome,occurred,verified)
      SELECT p.id,?,?,?,?,? FROM scm_pulls p WHERE changes()=1 AND ${match}
      ON CONFLICT(pull,stage) DO UPDATE SET source=excluded.source,outcome=excluded.outcome,
        occurred=excluded.occurred,verified=excluded.verified
      WHERE excluded.occurred>scm_releases.occurred OR
        (excluded.occurred=scm_releases.occurred AND ?>CASE scm_releases.outcome
          WHEN 'pending' THEN 0 WHEN 'deployed' THEN 1 WHEN 'inactive' THEN 2 WHEN 'failed' THEN 3 ELSE 4 END)`)
      .bind(stage,source,outcome,occurred,now,...args,outcomes.indexOf(outcome)),
  ]);
}

export async function signedRelease(req,env,id,bytes){
  const reject=()=>new Response(null,{status:401});
  const time=req.headers.get('x-scm-time');
  if(!/^\d{10}$/.test(time)||Math.abs(Date.now()-Number(time)*1000)>300000||env.SCM_WORKFLOWS==='false')return reject();
  const repo=await env.DB.prepare(`SELECT c.id,c.workspace,c.lifecycle,c.provider,c.state,c.epoch,b.secret AS credentials,b.consent
    FROM scm_connections c JOIN scm_policies b ON c.id=b.connection WHERE c.id=? AND c.state='active'`).bind(id).first();
  if(!repo?.credentials||!enabledProviders(env,repo.workspace).includes(repo.provider))return reject();
  const {value,previous}=await unseal(env,repo);
  const prefix=encode(id+'\n'+time+'\n');
  const content=new Uint8Array(prefix.length+bytes.length);
  content.set(prefix);content.set(bytes,prefix.length);
  if(!await authentic(content,req.headers.get('x-scm-signature'),value.signingKey))return reject();
  const body=JSON.parse(new TextDecoder().decode(bytes));
  if(body?.version!==1||typeof body.id!=='string'||!body.id||body.id.length>200||
    !outcomes.includes(body.outcome)||!sourceHash(body.source)||!Number.isSafeInteger(body.occurred)||
    !body.environment||typeof body.environment!=='string')return new Response(null,{status:400});
  if(previous){
    // Rotate the envelope only after authenticating a real deployment job.
    // A concurrent approval change must never restore the old secret.
    await env.DB.prepare('UPDATE scm_policies SET secret=? WHERE connection=? AND consent=? AND secret=?')
      .bind(await seal(env,repo,value),repo.id,repo.consent,repo.credentials).run();
  }
  await recordRelease(env,repo,body,{key:'job:'+await digest(encode(body.id)),ttl:7*86400000},repo.consent);
  return new Response(null,{status:202});
}

export function releaseDetails(env,row){
  if(env.SCM_WORKFLOWS==='false'||!row.deployments)return {};
  const deployments=JSON.parse(row.deployments);
  return deployments.length?{deployments}:{};
}
