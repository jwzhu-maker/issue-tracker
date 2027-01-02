import {statuses} from '../issue-reads.mjs';
import {evaluateAll,fingerprint,moveAllowed} from './evaluate.mjs';
import {callbackOrigin,randomSecret,seal} from './security.mjs';
import {canRead,databaseTime} from './workflow-access.mjs';

const maxRules=8;
const invalid='Check the workflow settings.';
const changed='Repository or workflow settings changed. Refresh and try again.';
const denied='Select active repositories you can read with owner approval.';
const validId=n=>Number.isSafeInteger(n)&&n>0;
const text=(s,max)=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=max&&!/[\x00-\x1f]/.test(s);
const list=(a,limit,match)=>Array.isArray(a)&&a.length<=limit&&new Set(a).size===a.length&&a.every(match);
const workflow=ctx=>ctx.sql(`SELECT revision,statuses,resolution_label AS label,project_type AS type
  FROM workspace_work_areas WHERE workspace=?`,ctx.workspace).first();

async function settings(ctx){
  const {sql,db,access,args,workspace,lifecycle,user}=ctx;
  const [project,connections,rules,log,members]=await db.batch([
    sql(`SELECT revision,writes FROM scm_projects WHERE workspace=? AND ${access}`,workspace,...args),
    sql(`SELECT c.id,c.path,c.provider,c.revision,c.state,c.reviews,c.checks,c.verified,b.staging,b.production,b.disclose,
      b.connection IS NOT NULL AS approved,b.secret IS NOT NULL AS signed,
      ? IN (SELECT value FROM json_each(c.readers)) AS reader FROM scm_connections c
      LEFT JOIN scm_policies b ON b.connection=c.id WHERE c.workspace=? AND c.lifecycle=? AND ${access}
      ORDER BY c.path`,user.id,workspace,lifecycle,...args),
    sql(`SELECT id,revision,mode,config FROM scm_rules WHERE workspace=? AND ${access} ORDER BY id DESC`,workspace,...args),
    sql(`SELECT a.id,a.rule,a.revision,a.scope,a.action,a.reason,a.created,a.version,a.previous,a.target,
      coalesce(i.number,i.id) AS number,u.name AS actor FROM scm_actions a
      LEFT JOIN issues i ON i.id=a.issue AND i.workspace=a.workspace
      LEFT JOIN users u ON a.actor=u.id AND u.workspace=a.workspace
      WHERE a.workspace=? AND ${access} ORDER BY a.id DESC LIMIT 60`,workspace,...args),
    sql(`SELECT id,name FROM users WHERE workspace=? AND blocked=0 AND pending=0 AND ${access}
      ORDER BY name COLLATE NOCASE`,workspace,...args),
  ]);
  const readable=new Set(connections.results.filter(c=>c.reader&&c.verified>Date.now()-86400000&&
    c.state==='active'&&ctx.providers.includes(c.provider)).map(c=>c.id));
  const allowed=ids=>ids.every(id=>readable.has(id));
  const w=await workflow(ctx);
  return {members:members.results,active:ctx.active,writesAllowed:ctx.writesAllowed,pilot:ctx.pilot,capabilities:ctx.signals,
    revision:project.results[0]?.revision||0,writes:!!project.results[0]?.writes,
    statuses:w?.statuses?JSON.parse(w.statuses):statuses,projectType:w?.type,resolutionLabel:w?.label,
    connections:connections.results.map(c=>({...c,readable:readable.has(c.id),
      available:ctx.active&&ctx.providers.includes(c.provider)&&c.state==='active'})),
    rules:rules.results.map(({config,...r})=>{
      const parsed=JSON.parse(config);
      return allowed(parsed.repositories)?{...r,config:parsed}:r;
    }),
    log:log.results.filter(e=>allowed(JSON.parse(e.scope))).slice(0,20).map(e=>({...e,scope:undefined}))};
}

function logSettings(ctx,action,scope,revision,rule=null){
  return ctx.sql(`INSERT INTO scm_actions(workspace,actor,scope,action,revision,rule,created)
    SELECT ?,?,?,?,?,${rule===0?'last_insert_rowid()':'?'},${databaseTime} WHERE changes()=1`,
    ctx.workspace,ctx.user.id,JSON.stringify(scope),action,revision,...(rule===0?[]:[rule]));
}
async function save(ctx,statements){
  const [result,log]=await ctx.db.batch(statements);
  if(!result.meta.changes||!log.meta.changes)ctx.fail(409,changed);
  return result.results[0];
}

async function policy(ctx,b){
  const {sql,workspace,lifecycle,user,fail,access,args}=ctx;
  const {connection,revision,enable,disclose=false,staging='',production='',signed=false}=b;
  if(!text(connection,36)||!validId(revision)||typeof enable!=='boolean'||typeof disclose!=='boolean'||typeof signed!=='boolean'||
    [staging,production].some(s=>s!==''&&!text(s,80))||(staging&&staging===production))fail(400,invalid);
  const c=await sql(`SELECT id,workspace,lifecycle,provider,state FROM scm_connections WHERE
    id=? AND workspace=? AND lifecycle=? AND revision=? AND ${access}`,connection,workspace,lifecycle,revision,...args).first();
  if(!c)fail(409,changed);
  if(enable&&(!ctx.active||!ctx.providers.includes(c.provider)||c.state!=='active'||b.approved!==true||
    (disclose&&b.confirmDisclosure!==true)))fail(400,denied);
  const origin=callbackOrigin(ctx.env);
  if(enable&&signed&&(!origin||(!staging&&!production)))fail(400,invalid);
  const key=enable&&signed?randomSecret():null;
  const encrypted=key?await seal(ctx.env,c,{signingKey:key}):null;
  const statements=[
    sql(`UPDATE scm_connections SET revision=revision+1 WHERE id=? AND workspace=? AND lifecycle=?
      AND revision=? AND ${access}`,connection,workspace,lifecycle,revision,...args),
    logSettings(ctx,enable?(disclose?'disclose':'private'):'revoke',[connection],revision+1),
    enable?sql(`INSERT OR REPLACE INTO scm_policies(connection,consent,created,actor,disclose,staging,production,secret)
      SELECT ?,?,${databaseTime},?,?,?,?,? WHERE changes()=1`,
      connection,crypto.randomUUID(),user.id,Number(disclose),staging||null,production||null,encrypted):
      sql('DELETE FROM scm_policies WHERE connection=? AND changes()=1',connection),
  ];
  await save(ctx,statements);
  return {revision:revision+1,...(key?{url:origin+'/api/scm/hooks/release/'+connection,signingKey:key}:{})};
}

async function project(ctx,b){
  const {sql,workspace,access,args,fail}=ctx;
  if(typeof b.writes!=='boolean'||!Number.isSafeInteger(b.revision)||b.revision<0||
    (b.writes&&(!ctx.writesAllowed||b.confirmWrites!==true)))fail(400,invalid);
  const revision=b.revision+1;
  await save(ctx,[
    sql(`INSERT INTO scm_projects(workspace,writes,revision,changed)
      SELECT ?,?,?,${databaseTime} WHERE ${access} AND coalesce((SELECT revision FROM scm_projects WHERE workspace=?),0)=?
      ON CONFLICT(workspace) DO UPDATE SET writes=excluded.writes,revision=excluded.revision,changed=excluded.changed`,
      workspace,Number(b.writes),revision,...args,workspace,b.revision),
    logSettings(ctx,b.writes?'enable':'stop',[],revision),
    sql('DELETE FROM scm_queue WHERE workspace=? AND changes()=1',workspace),
  ]);
  return {revision};
}

// Only GitHub and GitLab provide unique account logins in the stored snapshots.
// Never infer a tracker identity from a display name or an email prefix.
async function assignmentSettings(ctx,{targetAssignee='keep',authors=[]},rows){
  const {sql,workspace,fail}=ctx;
  if(!['keep','reporter','author'].includes(targetAssignee)||!Array.isArray(authors))fail(400,invalid);
  if(targetAssignee!=='author'){
    if(authors.length)fail(400,invalid);
    return {targetAssignee};
  }
  const providers=new Set(rows.map(row=>row.provider));
  const seen=new Set(),matches=[];
  if(!authors.length||authors.length>100)fail(400,invalid);
  for(const entry of authors){
    const {provider,login,member}=entry||{};
    if(!['github','gitlab'].includes(provider)||!providers.has(provider)||!validId(member)||
      !text(login,255)||!/^[-a-z0-9_.]+(?:\[bot\])?$/i.test(login))fail(400,invalid);
    const key=provider+'/'+login.toLowerCase();
    if(seen.has(key))fail(400,invalid);
    seen.add(key);
    matches.push({provider,login:login.toLowerCase(),member});
  }
  if(rows.some(row=>!matches.some(m=>m.provider===row.provider)))fail(400,invalid);
  const ids=[...new Set(matches.map(m=>m.member))];
  const {total}=await sql(`SELECT count(*) AS total FROM users WHERE workspace=? AND blocked=0 AND pending=0
    AND id IN (SELECT value FROM json_each(?))`,workspace,JSON.stringify(ids)).first();
  if(total!==ids.length)fail(400,'Choose an active workspace member.');
  return {targetAssignee,authors:matches};
}

async function draft(ctx,b){
  const {sql,fail,workspace}=ctx;
  const {name,repositories,branches,trigger,target,checks,approvals,from=[],exclude=[],areas=[],note=''}=b.config||{};
  const {mode,id,revision}=b;
  const w=await workflow(ctx),choices=w?.statuses?JSON.parse(w.statuses):statuses;
  if(Array.isArray(repositories)&&!repositories.length)fail(400,'Select at least one repository.');
  if(!ctx.active||!['suggest','automatic'].includes(mode)||!text(name,70)||
    !list(repositories,12,s=>text(s,36))||!list(branches,16,s=>text(s,255))||!branches.length||
    !['merged','staging','production'].includes(trigger)||typeof checks!=='boolean'||!Number.isInteger(approvals)||
    approvals<0||approvals>20||!list(from,50,s=>choices.includes(s))||!list(exclude,100,validId)||
    !list(areas,50,s=>text(s,60))||!choices.some(status=>moveAllowed({status,statuses:choices},target,ctx.user))||
    (note!==''&&!text(note,500))||(id!=null&&(!validId(id)||!validId(revision))))fail(400,invalid);
  const granted=canRead(ctx,repositories);
  const rows=(await sql(`SELECT c.id,c.provider,c.checks,c.reviews,p.consent,p.disclose,p.production,p.staging
    FROM scm_connections c JOIN scm_policies p ON p.connection=c.id
    WHERE c.id IN (SELECT value FROM json_each(?)) AND ${ctx.access} AND ${granted.sql} ORDER BY c.id`,
    JSON.stringify(repositories),...ctx.args,...granted.args).all()).results;
  if(rows.length!==repositories.length)fail(403,denied);
  const anyAssignee=b.config.anyAssignee===true;
  if(anyAssignee&&(!id||mode!=='automatic'||target!=='Fixed'||trigger!=='merged'||workspace!=='issue-tracker'||ctx.user.role!=='admin'))
    fail(403,denied);
  if(id){
    const original=await sql('SELECT actor,config FROM scm_rules WHERE id=? AND workspace=? AND revision=?',id,workspace,revision).first();
    if(!original)fail(409,changed);
    const previous=JSON.parse(original.config);
    // Only the original owner can retain this specific grant. Never extend
    // it to another rule, repository, branch or replacement approval.
    if(anyAssignee&&(!previous.anyAssignee||original.actor!==ctx.user.id||
      repositories.length!==1||repositories[0]!==previous.repositories[0]||
      branches.length!==1||branches[0]!=='main'||previous.consents[repositories[0]]!==rows[0].consent))fail(403,denied);
    const prior=canRead(ctx,previous.repositories);
    if(!await sql('SELECT 1 WHERE '+prior.sql,...prior.args).first())fail(403,denied);
  }
  const assignment=await assignmentSettings(ctx,b.config,rows);
  const config={...assignment,name,repositories:[...repositories].sort(),branches,trigger,target,checks,approvals,from,exclude,areas,note,
    ...(anyAssignee?{anyAssignee:true}:{}),consents:Object.fromEntries(rows.map(r=>[r.id,r.consent]))};
  const record={id:id||0,revision:id?revision+1:1,mode,config};
  const token=await fingerprint([record,w?.revision||0,ctx.user.id]);
  return {record,token,granted,rows,workflowRevision:w?.revision||0};
}

async function preview(ctx,b){
  const {record,token,granted}=await draft(ctx,b);
  const {sql,workspace}=ctx;
  const issues=(await sql(`SELECT coalesce(i.number,i.id) AS number FROM issues i
    JOIN scm_links x ON x.issue=i.id JOIN scm_pulls p ON p.id=x.pull AND p.workspace=i.workspace
    WHERE i.workspace=? AND p.binding IN (SELECT value FROM json_each(?)) AND ${ctx.access} AND ${granted.sql}
    GROUP BY i.id ORDER BY max(p.verified) DESC,i.id DESC LIMIT 10`,
    workspace,JSON.stringify(record.config.repositories),...ctx.args,...granted.args).all()).results;
  const results=await evaluateAll(issues.map(({number})=>({ctx,rule:record,number})),true);
  return {token,results:results.filter(Boolean)};
}

async function saveRule(ctx,b){
  const {fail,sql,workspace,user}=ctx;
  const {record,token,granted,rows,workflowRevision}=await draft(ctx,b);
  if(token!==b.token)fail(409,'Preview the current rule before saving.');
  const {mode,config,id,revision}=record;
  const automatic=mode==='automatic';
  if(automatic&&(!ctx.pilot||b.confirmAutomatic!==true||(config.target==='Fixed'&&!config.note)||
    rows.some(r=>!r.disclose||(config.checks&&(!r.checks||!ctx.signals.includes('checks')))||
      (config.approvals&&(!r.reviews||!ctx.signals.includes('reviews')))||(config.trigger!=='merged'&&!r[config.trigger]))))
    fail(400,'Automatic rules require project approval, disclosure, access to required signals and a note for resolutions.');
  const guard=`${ctx.access} AND ${granted.sql} AND coalesce((SELECT revision FROM workspace_work_areas WHERE workspace=?),0)=?
    AND NOT EXISTS (SELECT 1 FROM json_each(?) m WHERE NOT EXISTS
      (SELECT 1 FROM scm_policies WHERE connection=m.key AND consent=m.value))
    ${automatic?'AND EXISTS (SELECT 1 FROM scm_projects WHERE workspace=? AND writes=1)':''}`;
  const guardArgs=[...ctx.args,...granted.args,workspace,workflowRevision,JSON.stringify(config.consents),...(automatic?[workspace]:[])];
  const values=[mode,JSON.stringify(config),user.id,revision];
  const statement=id?sql(`UPDATE scm_rules SET mode=?,config=?,actor=?,revision=?,changed=${databaseTime}
    WHERE workspace=? AND id=? AND revision=? AND ${guard} RETURNING id`,...values,workspace,id,revision-1,...guardArgs):
    sql(`INSERT INTO scm_rules(mode,config,actor,revision,workspace,changed)
      SELECT ?,?,?,?,?,${databaseTime} WHERE (SELECT count(*) FROM scm_rules WHERE workspace=?)<? AND ${guard} RETURNING id`,
      ...values,workspace,workspace,maxRules,...guardArgs);
  const result=await save(ctx,[statement,logSettings(ctx,mode,config.repositories,revision,id)]);
  return {id:result.id,revision};
}

export async function ruleSettings(ctx,b){
  const {sql,workspace,access,args,fail}=ctx;
  if(!b)return settings(ctx);
  switch(b.operation){
    case 'policy':return policy(ctx,b);
    case 'project':return project(ctx,b);
    case 'preview':return preview(ctx,b);
    case 'save':return saveRule(ctx,b);
    case 'pause':{
      if(!validId(b.id)||!validId(b.revision))fail(400,invalid);
      await save(ctx,[sql(`UPDATE scm_rules SET mode='paused',revision=revision+1,changed=${databaseTime}
        WHERE workspace=? AND id=? AND revision=? AND mode<>'paused' AND ${access}`,
        workspace,b.id,b.revision,...args),logSettings(ctx,'pause',[],b.revision+1,b.id)]);
      return {id:b.id,revision:b.revision+1};
    }
    default:fail(400,invalid);
  }
}
