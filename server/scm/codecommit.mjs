import {authentic,callbackOrigin,randomSecret} from './security.mjs';
import {linkStatements,projects} from './links.mjs';
import {positive} from './http.mjs';
import {enabledSignals,sourceHash} from './signal-policy.mjs';
import {checks,count,reviews} from './signal-summary.mjs';
import {evidenceFields,evidenceValues} from './evidence.mjs';

const encode=new TextEncoder();
const reply=(status,body={})=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const uuid=/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
// Commercial CodeCommit endpoints from the AWS service model. Other
// partitions require different console URLs and a separately tested relay.
const regions=new Set([
  'af-south-1','ap-east-1','ap-northeast-1','ap-northeast-2','ap-northeast-3','ap-south-1','ap-south-2',
  'ap-southeast-1','ap-southeast-2','ap-southeast-3','ca-central-1','eu-central-1','eu-north-1','eu-south-1',
  'eu-west-1','eu-west-2','eu-west-3','il-central-1','me-central-1','me-south-1','sa-east-1',
  'us-east-1','us-east-2','us-west-1','us-west-2',
]);
const project=`EXISTS (SELECT 1 FROM ${projects} l WHERE l.id=scm_connections.lifecycle
  AND l.workspace=scm_connections.workspace AND l.delete_at IS NULL)`;

function snapshot(body){
  const pr=body.pull;
  if(!pr||typeof pr.number!=='string'||!positive(Number(pr.number))||String(Number(pr.number))!==pr.number||
    !['OPEN','CLOSED'].includes(pr.status)||typeof pr.merged!=='boolean'||(pr.merged&&pr.status==='OPEN')||
    typeof pr.author!=='string'||pr.author.startsWith('arn:')||!positive(pr.updated))throw Error('Invalid CodeCommit PR');
  const {region,name}=body;
  return {provider:'AWS CodeCommit',repository:name,number:pr.number,title:pr.title,branch:pr.branch,
    author:pr.author,updated:pr.updated,state:pr.merged?'Merged':pr.status==='OPEN'?'Open':'Closed',
    url:`https://${region}.console.aws.amazon.com/codesuite/codecommit/repositories/${name}/pull-requests/${pr.number}/details?region=${region}`};
}

const builds=new Map([['SUCCEEDED','passed'],['IN_PROGRESS','pending'],['STOPPED','cancelled'],
  ['FAILED','failed'],['TIMED_OUT','failed'],['FAULT','failed']]);

// Reconstruct the public result with a strict allowlist, even for a signed
// relay. A build link must be local to the bound AWS account and region.
function relayResult(kind,source,body,url,revision){
  const item=body.signals?.[kind];
  if(!source||!item||body.settingsRevision!==revision)return {error:'unsupported'};
  if(['access','throttled','unavailable','unsupported'].includes(item.error))return {error:item.error};
  if(sourceHash(item.source)!==source||!positive(item.updated)||item.updated>8640000000000000)
    return {error:'incomplete'};
  if(kind==='reviews'){
    if(!count(item.approvals)||typeof item.satisfied!=='boolean')return {error:'incomplete'};
    return {summary:reviews({approvals:item.approvals,satisfied:item.satisfied,updated:item.updated},url)};
  }
  const parts=typeof item.buildId==='string'?item.buildId.split(':'):[];
  if(!builds.has(item.status)||parts.length!==2||!/^[a-zA-Z0-9][a-zA-Z0-9_-]{1,149}$/.test(parts[0])||!uuid.test(parts[1]))
    return {error:'incomplete'};
  const root=`https://${body.region}.console.aws.amazon.com/codesuite/codebuild/${body.account}/projects/${parts[0]}`;
  const link=`${root}/build/${encodeURIComponent(item.buildId)}/?region=${body.region}`;
  return {summary:checks([{state:builds.get(item.status),updated:item.updated}],link)};
}
function relayWrites(env,repo,body,data,lease,now){
  const allowed=enabledSignals(env,repo);
  if(!repo.reviews&&!repo.checks)return [];
  const db=env.DB,source=body.version===2?sourceHash(body.pull.source):null;
  const match='binding=? AND external=? AND lease=?';
  const args=[repo.id,data.number,lease];
  return [
    db.prepare(`DELETE FROM scm_signals WHERE pull IN (SELECT id FROM scm_pulls WHERE ${match})
      AND (source IS NOT ? OR kind NOT IN (SELECT value FROM json_each(?)))`).bind(...args,source,JSON.stringify(allowed)),
    ...allowed.map(kind=>{
      const {summary,error}=relayResult(kind,source,body,data.url,repo.revision);
      return db.prepare(`INSERT INTO scm_signals(pull,kind,source,summary,verified,error,attempts)
        SELECT id,?,?,?,?,?,? FROM scm_pulls WHERE ${match}
          AND EXISTS (SELECT 1 FROM scm_connections WHERE id=? AND ${kind}=1 AND revision=?)
        ON CONFLICT(pull,kind) DO UPDATE SET source=excluded.source,summary=excluded.summary,
          verified=excluded.verified,error=excluded.error,
          attempts=CASE WHEN excluded.error IS NULL THEN 0 ELSE scm_signals.attempts+1 END`)
        .bind(kind,source,summary?JSON.stringify(summary):null,summary?now:null,error||null,error?1:0,...args,repo.id,repo.revision);
    }),
  ];
}

// One serialized sender per connection reserves a durable counter before each
// read. The high-water mark survives unmatched snapshots and link removal.
async function relay(req,bytes,env,repo){
  const time=req.headers.get('x-scm-time'),counter=req.headers.get('x-scm-sequence');
  const now=Date.now(),sequence=Number(counter);
  if(!/^\d{10}$/.test(time)||Math.abs(now-Number(time)*1000)>300000||
    !positive(sequence)||String(sequence)!==counter)return reply(401);
  const prefix=encode.encode(repo.id+'\n'+time+'\n'+counter+'\n');
  const input=new Uint8Array(prefix.length+bytes.length);
  input.set(prefix);input.set(bytes,prefix.length);
  if(!await authentic(input,req.headers.get('x-scm-signature'),repo.secret))return reply(401);
  const body=JSON.parse(new TextDecoder().decode(bytes));
  if(![1,2].includes(body?.version)||!['heartbeat','pull','complete','denied'].includes(body.kind))return reply(400);
  const [account,region,repository]=repo.repository.split(':');
  if(body.account!==account||body.region!==region||body.repository!==repository||
    repo.path!==account+'/'+region+'/'+body.name||typeof body.name!=='string')return reply(403);
  if(repo.sequence>=sequence||!['active','pending'].includes(repo.state))return reply(202,{accepted:false});
  if(repo.state==='pending'&&(repo.expires<=now||body.kind!=='heartbeat'))return reply(409);

  const db=env.DB;
  const guard=`id=? AND epoch=? AND sequence<? AND ${project}`;
  const scope=[repo.id,repo.epoch,sequence];
  if(body.kind==='denied'){
    await db.prepare(`UPDATE scm_connections SET sequence=?,state='denied',error='access',revision=revision+1,
      epoch=epoch+1,verified=NULL WHERE ${guard} AND state='active'`).bind(sequence,...scope).run();
    return reply(202);
  }
  if(body.kind==='heartbeat'){
    const accepted=await db.prepare(`UPDATE scm_connections SET sequence=?,verified=?,hook_at=?,error=NULL,
      revision=revision+(state='pending'),state='active',expires=NULL
      WHERE ${guard} AND (state='active' OR (state='pending' AND expires>?)) RETURNING id,cursor,revision,reviews,checks,
      EXISTS(SELECT 1 FROM scm_policies WHERE connection=scm_connections.id) AS workflow`)
      .bind(sequence,now,now,...scope,now).first();
    if(!accepted)return reply(202,{accepted:false});
    const {results}=await db.prepare(`SELECT external FROM scm_pulls WHERE lifecycle=? AND binding=?
      AND due<=? ORDER BY due,id LIMIT 20`).bind(repo.lifecycle,repo.id,now).all();
    return reply(200,{accepted:true,recheck:results.map(r=>r.external),restart:accepted.cursor,since:repo.created,
      workflow:!!accepted.workflow&&env.SCM_WORKFLOWS!=='false',signals:enabledSignals(env,accepted),settingsRevision:accepted.revision});
  }
  if(body.kind==='complete'){
    await db.prepare(`UPDATE scm_connections SET sequence=?,verified=?,synced=?,hook_at=?,
      cursor=CASE WHEN cursor=? THEN NULL ELSE cursor END WHERE ${guard} AND state='active'`)
      .bind(sequence,now,now,now,typeof body.restart==='string'?body.restart:null,...scope).run();
    return reply(202);
  }

  const lease=crypto.randomUUID();
  const where='binding=? AND external=? AND lease=?';
  let data,args,links;
  try{
    data=snapshot(body);
    args=[repo.id,data.number,lease];
    links=linkStatements(db,data,where,args);
  }catch{return reply(400);}
  delete data.branch;
  const proof=body.version===2&&body.settingsRevision===repo.revision?
    {...data,source:body.pull.source,workflow:{destination:body.pull.destination,mergedCommit:body.pull.mergedCommit}}:data;
  // Never overwrite a newer snapshot. changes() and the fresh per-delivery
  // lease also guard the DELETE when the last issue reference disappears.
  await db.batch([
    db.prepare(`UPDATE scm_connections SET sequence=?,verified=?,hook_at=? WHERE ${guard} AND state='active'`)
      .bind(sequence,now,now,...scope),
    db.prepare(`INSERT INTO scm_pulls(workspace,lifecycle,binding,external,sequence,lease,due)
      SELECT ?,?,?,?,?,?,? WHERE changes()=1
      ON CONFLICT(lifecycle,binding,external) DO UPDATE SET sequence=excluded.sequence,lease=excluded.lease,due=excluded.due`)
      .bind(repo.workspace,repo.lifecycle,repo.id,data.number,sequence,lease,now+(data.state==='Open'?900000:43200000)),
    ...links,
    db.prepare(`DELETE FROM scm_pulls WHERE ${where} AND NOT EXISTS
      (SELECT 1 FROM scm_links WHERE pull=scm_pulls.id)`).bind(...args),
    ...relayWrites(env,repo,body,data,lease,now),
    db.prepare(`UPDATE scm_pulls SET ${evidenceFields},snapshot=?,verified=?,lease=NULL WHERE ${where}`)
      .bind(...evidenceValues(env,proof,now),JSON.stringify(data),now,...args),
  ]);
  return reply(202);
}

export const codecommit={
  configured:env=>Boolean(callbackOrigin(env)),
  begin(env,input,fail){
    const {account,region,path,repository}=input;
    if(typeof account!=='string'||!/^\d{12}$/.test(account)||!regions.has(region)||
      !path||!/^[\w.-]{1,100}$/.test(path)||path==='.'||path==='..'||typeof repository!=='string'||!uuid.test(repository))
      fail(400,'Check the AWS account, region, repository name and ID.');
    const secret=randomSecret();
    return {path:account+'/'+region+'/'+path,repository:account+':'+region+':'+repository.toLowerCase(),
      credentials:{secret},setup:{secret}};
  },
  relay,
};
