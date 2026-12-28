import {publicNumber,reporterMatch} from '../issue-reads.mjs';
import {fingerprint} from './evaluate.mjs';
import {activeAdmin} from './workflow-access.mjs';

const defaults={reviews:false,checks:false,deployments:false,mine:true,start:0,end:0,zone:'UTC'};
const hour=value=>Number.isInteger(value)&&value>=0&&value<24;

export function quiet(settings,now){
  const {start,end,zone}=settings;
  const local=Number(new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',hourCycle:'h23'}).format(now));
  return start<=end?local>=start&&local<end:local>=start||local<end;
}

async function subscribe(ctx,body){
  const {sql,access,args,user,fail}=ctx;
  const {reviews,checks,deployments,mine,start,end,zone}=body;
  const settings={reviews,checks,deployments,mine,start,end,zone};
  let valid=hour(start)&&hour(end)&&typeof zone==='string'&&zone.length<=80&&
    [reviews,checks,deployments,mine].every(v=>typeof v==='boolean');
  try{if(valid)quiet(settings,Date.now());}catch{valid=false;}
  if(!valid)fail(400,'Check your development update settings.');
  if(reviews||checks||deployments){
    if(!ctx.active)fail(403,'Development updates are disabled.');
    const updated=await sql(`INSERT INTO scm_subscriptions(user,settings)
      SELECT ?,? WHERE ${access} ON CONFLICT(user) DO UPDATE SET settings=excluded.settings`,
      user.id,JSON.stringify(settings),...args).run();
    if(!updated.meta.changes)fail(403,'Active workspace browser session required.');
  }else await sql(`DELETE FROM scm_subscriptions WHERE user=? AND ${access}`,user.id,...args).run();
}

// Deliver inside the signed-in tracker. Build the summary from live, readable
// facts at display time so revocation or a new push removes outstanding items.
// Store only read receipts, never copies of titles or provider identities.
async function current(ctx,settings,raw,now){
  const {workspace,lifecycle,sql,providers,signals,user,access,args}=ctx;
  const {results}=await sql(`WITH visible AS MATERIALIZED (
    SELECT p.id,p.head,p.requested,p.verified,c.reviews,c.checks,min(${publicNumber}) AS number,
      CASE WHEN json_extract(p.snapshot,'$.state') IN ('Open','Draft') THEN ? ELSE ? END AS oldest
    FROM scm_connections c JOIN scm_policies b ON b.connection=c.id
    JOIN scm_pulls p ON p.binding=c.id AND p.lifecycle=c.lifecycle AND p.workspace=c.workspace
    JOIN scm_links x ON x.pull=p.id JOIN workspace_codes a ON a.code=x.code AND a.workspace=p.workspace
    JOIN issues i ON i.id=x.issue AND i.workspace=p.workspace JOIN users reporter ON ${reporterMatch('reporter')}
    WHERE c.workspace=? AND c.lifecycle=? AND c.state='active' AND c.verified>? AND c.error IS NULL
      AND c.provider IN (SELECT value FROM json_each(?)) AND ? IN (SELECT value FROM json_each(c.readers))
      AND p.head IS NOT NULL AND p.lease IS NULL AND p.attempts=0 AND p.due>? AND ${activeAdmin('b.actor')}
      AND (?=0 OR i.reporter_id=? OR i.assignee_id=?) AND ${access}
      AND EXISTS (SELECT 1 FROM scm_subscriptions WHERE user=? AND settings=?)
    GROUP BY p.id
  ), candidates AS (
    SELECT p.id,p.number,s.kind AS topic,s.verified AS at,
      p.head||':'||coalesce(json_extract(s.summary,'$.updated'),0) AS stamp,'failed' AS outcome
    FROM visible p JOIN scm_signals s ON p.id=s.pull AND s.kind='checks'
    WHERE ? AND p.checks AND p.verified>p.oldest AND s.source=p.head AND s.error IS NULL
      AND s.due IS NULL AND s.verified>p.oldest AND json_extract(s.summary,'$.state')='failed'
    UNION ALL SELECT p.id,p.number,v.kind,v.verified,p.head,'requested'
    FROM visible p JOIN scm_signals v ON p.id=v.pull AND v.kind='reviews'
    WHERE ? AND p.reviews AND p.requested=1 AND p.verified>p.oldest AND v.source=p.head AND v.error IS NULL
      AND v.due IS NULL AND v.verified>p.oldest AND json_extract(v.summary,'$.state') IN ('pending','outdated')
    UNION ALL SELECT p.id,p.number,r.stage,r.occurred,r.source||':'||r.occurred||':'||r.outcome,r.outcome
    FROM visible p JOIN scm_releases r ON r.pull=p.id
    WHERE ? AND p.verified>p.oldest AND r.outcome IN ('deployed','failed','rolled_back')
  ) SELECT * FROM candidates n WHERE NOT EXISTS (SELECT 1 FROM scm_seen seen
    WHERE seen.user=? AND seen.pull=n.id AND seen.topic=n.topic AND seen.stamp=n.stamp)
    ORDER BY at DESC,id DESC,topic LIMIT 20`,
    now-3600000,now-86400000,workspace,lifecycle,now-3600000,JSON.stringify(providers),user.id,now,
    Number(settings.mine),user.id,user.id,...args,user.id,raw,
    Number(settings.checks&&signals.includes('checks')),Number(settings.reviews&&signals.includes('reviews')),
    Number(settings.deployments),user.id).all();
  return Promise.all(results.map(async row=>({...row,key:await fingerprint([user.id,row.id,row.topic,row.stamp])})));
}

export async function updates(ctx,body){
  const {sql,user,access,args,fail}=ctx;
  if(body?.operation==='subscribe')await subscribe(ctx,body);
  else if(body&&(body.operation!=='seen'||!Array.isArray(body.keys)||body.keys.length>20))
    fail(400,'Invalid development update request.');
  const raw=await sql(`SELECT settings FROM scm_subscriptions WHERE user=? AND ${access}`,user.id,...args).first('settings');
  const settings=raw?JSON.parse(raw):defaults;
  const now=Date.now(),silent=!!raw&&quiet(settings,now);
  const response={settings,subscribed:!!raw,quiet:silent,items:[]};
  if(!ctx.active||!raw||silent)return response;
  const rows=await current(ctx,settings,raw,now);
  const seen=body?.operation==='seen'?rows.filter(row=>body.keys.includes(row.key)):[];
  if(seen.length){
    // Never apply a delayed receipt to a different user's updates or to a
    // replacement result that arrived while the user was reading.
    await sql(`INSERT INTO scm_seen(user,pull,topic,stamp)
      SELECT ?,p.id,json_extract(j.value,'$.topic'),json_extract(j.value,'$.stamp') FROM json_each(?) j
      JOIN scm_pulls p ON p.id=json_extract(j.value,'$.id') JOIN scm_connections c ON c.id=p.binding
      WHERE c.workspace=? AND c.state='active' AND ? IN (SELECT value FROM json_each(c.readers))
        AND EXISTS (SELECT 1 FROM scm_subscriptions WHERE user=? AND settings=?) AND ${access}
      ON CONFLICT(user,pull,topic) DO UPDATE SET stamp=excluded.stamp`,
      user.id,JSON.stringify(seen),ctx.workspace,user.id,user.id,raw,...args).run();
  }
  response.items=rows.filter(r=>!seen.includes(r)).map(({number,key,topic,outcome,at})=>({number,key,topic,outcome,at}));
  return response;
}
