import {issueTarget,reporterMatch} from '../issue-reads.mjs';
import {activeProject,enabledProviders,operatorRepositories,projects,providers,repository} from './providers.mjs';
import {denied} from './http.mjs';
import {defer,hour,live,refresh,retryAt,scan} from './jobs.mjs';
import {matches} from './links.mjs';
import {callbackOrigin,seal} from './security.mjs';
import {enabledSignals,kinds,siteSignals} from './signal-policy.mjs';

const changed='Repository settings changed. Refresh and try again.';
const duplicate='This repository is already connected to this workspace.';
const pendingGitHub='This repository is already listed. Choose Restart authorization on its connection to get a new code.';
const retry='The provider could not verify this repository. Check its path, access and permissions.';
const approval='Confirm that the repository owner approves sharing with the selected members.';
const signalApproval='Confirm owner approval for sharing reviews and build results with these readers.';

function hookUrl(env,provider,id){
  const origin=callbackOrigin(env);
  if(!origin||provider==='github')return null;
  return origin+'/api/scm/hooks/'+provider+'/'+id;
}

function readers(input,fail){
  if(!Array.isArray(input)||!input.every(Number.isSafeInteger))fail(400,'Choose active workspace members.');
  return JSON.stringify([...new Set(input)].sort((a,b)=>a-b));
}

class SetupError extends Error {
  constructor(status,message){super(message);this.status=status;}
}
async function checkProvider(run,fail){
  try{return await run((status,message)=>{throw new SetupError(status,message);});}
  catch(error){
    if(error instanceof SetupError)fail(error.status,error.message);
    if(error.status===429)fail(429,'Provider rate limit reached. Try again later.');
    fail(422,retry);
  }
}

// Keep authorization and version checks in the actual writes, including after a
// remote API request. A session may be revoked or an admin demoted mid-setup.
export async function connections({env,user,key,method,id,action,body,fail,limit,ctx}){
  const db=env.DB,workspace=user.workspace,now=Date.now();
  const lifecycle=workspace==='issue-tracker'?0:user.lifecycleId;
  if(!Number.isSafeInteger(lifecycle))fail(403,'Active workspace required.');
  const sql=(query,...values)=>db.prepare(query).bind(...values);
  const admin=`EXISTS (SELECT 1 FROM sessions s JOIN users u ON u.id=s.user_id
    JOIN ${projects} l ON l.workspace=u.workspace WHERE s.token=? AND s.kind='browser'
    AND s.expires>unixepoch('subsec')*1000 AND u.id=? AND u.role=? AND u.pending=0 AND u.blocked=0
    AND u.workspace=? AND l.id=? AND l.delete_at IS NULL)`;
  const actor=[key,user.id,user.role,workspace,lifecycle];
  const available=enabledProviders(env,workspace);
  if(!id&&method==='GET'){
    const [list,members,audit,health]=await db.batch([
      sql(`SELECT id,provider,path,readers,reviews,checks,state,revision,expires,hook_at AS hookAt,synced,verified,error,attempts,
        cursor IS NOT NULL AS scanning,creator,EXISTS(SELECT 1 FROM scm_policies WHERE connection=scm_connections.id) AS workflow,
        CASE WHEN provider='codecommit' THEN repository END AS relayRepository FROM scm_connections
        WHERE workspace=? AND lifecycle=? AND ${admin} ORDER BY created DESC,id`,workspace,lifecycle,...actor),
      sql(`SELECT id,name FROM users WHERE workspace=? AND blocked=0 AND pending=0 AND ${admin}
        ORDER BY name COLLATE NOCASE,id`,workspace,...actor),
      sql(`SELECT a.connection,a.created,a.action,u.name AS actor,a.readers,a.signals FROM scm_audit a
        LEFT JOIN users u ON u.id=a.actor AND u.workspace=a.workspace WHERE a.workspace=? AND ${admin}
        ORDER BY a.id DESC LIMIT 20`,workspace,...actor),
      sql(`SELECT c.id,s.kind,max(s.attempts) AS attempts,max(s.verified) AS verified,
        max(s.error='access') AS access,max(s.error='unsupported') AS unsupported,
        max(s.error='incomplete') AS incomplete,max(s.error='throttled') AS throttled,
        max(s.error IS NOT NULL) AS delayed FROM scm_connections c
        JOIN scm_pulls p ON p.lifecycle=c.lifecycle AND p.binding=c.id JOIN scm_signals s ON s.pull=p.id
        WHERE c.workspace=? AND c.lifecycle=? AND c.state='active' AND ${admin} GROUP BY c.id,s.kind`,
        workspace,lifecycle,...actor),
    ]);
    return {providers:available,capabilities:siteSignals(env),bitbucketPipelines:env.SCM_BITBUCKET_PIPELINES==='true',members:members.results,
      audit:audit.results.map(entry=>({...entry,readers:entry.readers?JSON.parse(entry.readers):null,
        signals:entry.signals?JSON.parse(entry.signals):null})),
      githubInstall:available.includes('github')&&/^[\w-]+$/.test(env.GITHUB_APP_SLUG||'')?
        'https://github.com/apps/'+env.GITHUB_APP_SLUG+'/installations/new':null,
      connections:list.results.map(({reviews,checks,...row})=>({...row,readers:JSON.parse(row.readers),
        signals:{reviews:!!reviews,checks:!!checks},
        health:Object.fromEntries(health.results.filter(h=>h.id===row.id).map(h=>[h.kind,{
          attempts:h.attempts,verified:h.verified,error:['access','unsupported','incomplete','throttled','delayed'].find(k=>h[k])||null,
        }])),
        hook:hookUrl(env,row.provider,row.id),canVerify:row.creator===user.id}))};
  }
  if(method==='GET'||(!id&&method!=='POST'))fail(404,'Unknown repository operation.');
  await limit('scm-change:'+lifecycle,100,600000);
  const row=id?await sql(`SELECT * FROM scm_connections WHERE id=? AND workspace=? AND lifecycle=? AND ${admin}`,
    id,workspace,lifecycle,...actor).first():null;
  if(id&&!row)fail(404,'Repository connection not found.');
  if(row&&row.revision!==body.revision)fail(409,changed);
  const provider=row?.provider??body.provider;
  const adapter=providers.get(provider);
  const connection=id||crypto.randomUUID();
  const where=`id=? AND workspace=? AND lifecycle=? AND revision=? AND ${admin}`;
  const args=[id,workspace,lifecycle,row?.revision,...actor];
  const requestedPath=(body.path??row?.path)?.trim?.();
  const otherPath='workspace=? AND provider=? AND lower(path)=lower(?) AND id<>?';
  const rejectExistingGitHub=async()=>{
    if(provider!=='github'||typeof requestedPath!=='string')return;
    const existing=await sql(`SELECT state FROM scm_connections WHERE ${otherPath}
      AND lifecycle=? AND ${admin}`,workspace,provider,requestedPath,connection,lifecycle,...actor).first();
    if(existing)fail(409,['pending','expired'].includes(existing.state)?pendingGitHub:duplicate);
  };
  const write=async(statement,operation,grants=null,signals=null)=>{
    try{
      const [,entry]=await db.batch([statement,sql(`INSERT INTO scm_audit(workspace,connection,actor,action,created,readers,signals)
        SELECT ?,?,?,?,?,?,? WHERE changes()=1`,workspace,connection,user.id,operation,Date.now(),grants,signals)]);
      if(!entry.meta.changes){
        // Another admin may have started setup while we were contacting GitHub.
        if(operation==='connect'||operation==='rotate')await rejectExistingGitHub();
        fail(409,changed);
      }
    }catch(error){
      if(String(error.message).includes('UNIQUE constraint failed: scm_connections'))fail(409,duplicate);
      throw error;
    }
    return {id:connection,revision:(row?.revision||0)+1};
  };
  // Removal and pause remain available even if the site has disabled a provider.
  if(row&&method==='DELETE'&&!action){
    await write(sql('DELETE FROM scm_connections WHERE '+where,...args),'disconnect');
    return {ok:true};
  }
  if(row&&method==='PATCH'&&!action){
    if(body.paused===true&&row.state==='active'){
      return write(sql(`UPDATE scm_connections SET state='paused',epoch=epoch+1,revision=revision+1,
        due=NULL,lease=NULL,cursor=NULL,verified=NULL WHERE ${where}`,...args),'pause');
    }
    if(body.signals!==undefined){
      const flags=body.signals;
      if(!flags||Object.keys(flags).length!==kinds.length||kinds.some(k=>typeof flags[k]!=='boolean')||body.readers!==undefined)
        fail(400,'Choose the review and build permissions separately.');
      const enabling=kinds.filter(k=>flags[k]&&!row[k]);
      if(enabling.length){
        if(body.signalApproval!==true)fail(400,signalApproval);
        if(row.state!=='active'||!available.includes(provider)||enabling.some(k=>!siteSignals(env).includes(k)))
          fail(400,'This repository capability is not enabled.');
      }
      const result=await write(sql(`UPDATE scm_connections SET reviews=?,checks=?,revision=revision+1 WHERE ${where}`,
        Number(flags.reviews),Number(flags.checks),...args),'signals',null,JSON.stringify(flags));
      if(enabling.length&&adapter.list){
        // Start with one linked request. The trigger queued the rest for the
        // scheduled worker, including the next customer-side AWS sweep.
        defer(ctx,(async()=>{
          const current=await sql(`SELECT * FROM scm_connections WHERE id=? AND revision=? AND state='active'
            AND ${activeProject}`,id,result.revision).first();
          if(!current)return;
          const job=await sql(`SELECT id FROM scm_pulls WHERE lifecycle=? AND binding=? AND due=0
            ORDER BY id DESC LIMIT 1`,lifecycle,id).first();
          if(job)await refresh(env,await repository(env,current),job.id,true);
        })());
      }
      return result;
    }
    if(Array.isArray(body.readers)){
      if(body.approved!==true)fail(400,approval);
      const grants=readers(body.readers,fail);
      const previous=new Set(JSON.parse(row.readers));
      if((row.reviews||row.checks)&&body.signalApproval!==true&&body.readers.some(id=>!previous.has(id)))
        fail(400,signalApproval);
      if(body.workflowApproval!==true&&body.readers.some(id=>!previous.has(id))&&
        await sql('SELECT 1 FROM scm_policies WHERE connection=?',id).first())
        fail(400,'Confirm owner approval for workflow and deployment details.');
      return write(sql(`UPDATE scm_connections SET readers=?,revision=revision+1 WHERE ${where}
        AND NOT EXISTS (SELECT 1 FROM json_each(?) r WHERE NOT EXISTS (SELECT 1 FROM users u
          WHERE u.id=r.value AND u.workspace=? AND u.blocked=0 AND u.pending=0))`,grants,...args,grants,workspace),'share',grants);
    }
  }
  if(!adapter||!available.includes(provider))fail(400,'This repository provider is not enabled for this workspace.');
  if(method!=='POST')fail(400,'Unknown repository operation.');
  await limit('scm-provider:'+lifecycle,30,600000);
  const start=async()=>{
    const current=await sql(`SELECT * FROM scm_connections WHERE id=? AND state='active' AND ${activeProject}`,id).first();
    if(!current)return;
    const repo=await repository(env,current);
    if(repo?.adapter.list)await scan(env,repo,true);
  };
  if(!row||action==='rotate'){
    if(body.approved!==true)fail(400,approval);
    // Keep the existing code valid. Only an explicit restart may replace it.
    await rejectExistingGitHub();
    const input={...body,path:requestedPath};
    const pending=await checkProvider(reject=>adapter.begin(env,input,reject),fail);
    if(row?.repository&&pending.repository&&row.repository!==String(pending.repository))
      fail(409,'The replacement credential must belong to the same repository.');
    const target={id:connection,workspace,lifecycle,provider};
    const secret=await seal(env,target,pending.credentials);
    const expires=pending.expires??now+hour;
    const remote=pending.repository==null?null:String(pending.repository);
    const uniquePath=`NOT EXISTS (SELECT 1 FROM scm_connections WHERE ${otherPath})`;
    const pathArgs=[workspace,provider,pending.path,connection];
    const statement=row?
      sql(`UPDATE scm_connections SET credentials=?,path=?,state='pending',creator=?,expires=?,revision=revision+1,
        epoch=epoch+1,hook_at=NULL,verified=NULL,synced=NULL,cursor=NULL,lease=NULL,due=NULL,attempts=0,
        error=NULL,sequence=0 WHERE ${where} AND ${uniquePath}`,secret,pending.path,user.id,expires,...args,...pathArgs):
      sql(`INSERT INTO scm_connections(id,workspace,lifecycle,provider,path,repository,credentials,state,creator,created,expires)
        SELECT ?,?,?,?,?,?,?,'pending',?,?,? WHERE ${admin}
        AND (SELECT count(*) FROM scm_connections WHERE workspace=?)<50
        AND ${uniquePath}`,
        connection,workspace,lifecycle,provider,pending.path,remote,secret,user.id,now,expires,
        ...actor,workspace,...pathArgs);
    const result=await write(statement,row?'rotate':'connect');
    return {...result,expires,hook:hookUrl(env,provider,connection),...pending.setup};
  }
  if(action==='verify'&&row.state==='pending'&&adapter.verify){
    if(row.creator!==user.id)fail(403,'Restart setup from your own administrator account.');
    if(row.expires<=now)fail(409,'This GitHub code expired. Choose Restart authorization to get a new code.');
    await limit('scm-verify:'+id,1,5000,1,'Wait a few seconds before checking authorization again.');
    const repo=await repository(env,row);
    const verified=await checkProvider(reject=>adapter.verify(env,repo,reject),fail);
    if(row.repository&&row.repository!==String(verified.repository))fail(409,'The repository identity changed. Restart setup.');
    if(operatorRepositories(env).some(r=>r.lifecycle===lifecycle&&r.provider===provider&&r.repository===verified.repository))
      fail(409,duplicate);
    const result=await write(sql(`UPDATE scm_connections SET path=?,repository=?,installation=?,state='active',
      credentials=NULL,verified=?,due=?,expires=NULL,revision=revision+1 WHERE ${where}
      AND expires>unixepoch('subsec')*1000`,verified.path,String(verified.repository),verified.installation,
      now,now,...args),'verify');
    defer(ctx,start());
    return result;
  }
  if((action==='sync'||action==='sync-issue')&&row.state==='active'){
    const issueOnly=action==='sync-issue';
    if(issueOnly){
      if(!Number.isSafeInteger(body.issue)||body.issue<=0)fail(400,'Issue not found.');
      if(!adapter.load)fail(400,'This repository capability is not enabled.');
      if(!JSON.parse(row.readers).includes(user.id))fail(403,'Check repository access.');
      if(row.error==='throttled'&&row.due>now)fail(429,'Provider rate limit reached. Sync will retry.');
    }
    await limit('scm-sync:'+id,1,60000,1,'Wait one minute before requesting another sync.');
    if(issueOnly){
      // Use the same public issue number, live aliases and visibility window as
      // Development. Never accept provider PR numbers from the browser.
      const cutoff=now-24*hour;
      const authorized=`EXISTS (SELECT 1 FROM scm_connections WHERE ${where} AND state='active' AND verified>?
        AND ? IN (SELECT value FROM json_each(readers)) AND (error IS NOT 'throttled' OR due<=?))`;
      const access=[...args,cutoff,user.id,now];
      const linked=`workspace=? AND lifecycle=? AND binding=? AND verified>? AND id IN (
        SELECT x.pull FROM scm_links x JOIN issues i ON i.id=x.issue
        JOIN users reporter ON ${reporterMatch('reporter')}
        JOIN workspace_codes w ON w.code=x.code AND w.workspace=i.workspace
        WHERE x.issue=(${issueTarget('?','?')}))`;
      const issueArgs=[body.issue,workspace,workspace,body.issue];
      const scope=[workspace,lifecycle,id,cutoff,...issueArgs];
      const immediate=enabledSignals(env,row).length?1:4;
      const run=async(jobs,repo)=>{
        if(!jobs.length)return;
        repo??=await repository(env,row);
        if(repo)for(const job of jobs.slice(0,immediate))await refresh(env,repo,job.id,true);
      };
      // Queue all matching pages in one transaction without disturbing the
      // repository scan, in-flight reads or provider retry deadlines.
      const [queued,,jobs]=await db.batch([
        sql(`UPDATE scm_pulls SET due=min(due,?) WHERE ${linked}
          AND (due<=? OR (lease IS NULL AND attempts=0))
          AND ${authorized}`,now,...scope,now,...access),
        sql(`INSERT INTO scm_audit(workspace,connection,actor,action,created)
          SELECT ?,?,?,'sync',? WHERE changes()>0`,workspace,id,user.id,now),
        sql(`SELECT id FROM scm_pulls WHERE changes()=1 AND ${linked} AND due<=?
          ORDER BY json_extract(snapshot,'$.state') IN ('Open','Draft') DESC, due,verified,id LIMIT ?`,
          ...scope,now,immediate),
      ]);
      if(!queued.meta.changes){
        // An in-flight read or retry is still a link. Only a genuinely empty
        // issue should check the latest page independently of the import cursor.
        const empty=`SELECT i.id FROM issues i JOIN users reporter ON ${reporterMatch('reporter')}
          WHERE i.id=(${issueTarget('?','?')}) AND ${authorized}
          AND NOT EXISTS (SELECT 1 FROM scm_pulls WHERE ${linked})`;
        const params=[...issueArgs,...access,...scope];
        const issue=await sql(empty,...params).first('id');
        if(!issue)fail(409,'Could not refresh pull requests.');
        const repo=await repository(env,row);
        let page;
        try{page=await adapter.list(env,repo,{mode:'recent',number:1});}
        catch(error){
          // A list denial applies to all cached PRs, but only for the
          // credentials used by this read. Advancing the epoch fences old jobs.
          if(denied(error)){
            await sql(`UPDATE scm_connections SET state='denied',error='access',verified=NULL,
              epoch=epoch+1,revision=revision+1,attempts=attempts+1,lease=NULL,due=NULL
              WHERE ${live}`,id,row.epoch).run();
          }
          if(error.status!==429)fail(422,retry);
          // Keep the cursor but retire a concurrent scan's lease so its
          // completion cannot overwrite the provider's retry deadline.
          await sql(`UPDATE scm_connections SET error='throttled',attempts=attempts+1,lease=NULL,
            due=max(CASE WHEN error='throttled' THEN coalesce(due,0) ELSE 0 END,?)
            WHERE ${where} AND state='active' AND epoch=? AND ? IN (SELECT value FROM json_each(readers))`,
            retryAt(error,row.attempts),...args,row.epoch,user.id).run();
          fail(429,'Provider rate limit reached. Sync will retry.');
        }
        const entries=[];
        for(const pr of page.items){
          try{
            const codes=matches(pr).filter(k=>k.number===body.issue).map(k=>k.code);
            if(codes.length)entries.push({number:pr.number,codes});
          }catch{ /* Skip invalid provider entries just as in the scheduled scan. */ }
        }
        // Recheck the session, issue identity and reader grant after the network
        // call. Only enqueue matches for a current workspace code or alias.
        const [audit,found]=await db.batch([
          sql(`INSERT INTO scm_audit(workspace,connection,actor,action,created)
            SELECT ?,?,?,'sync',? WHERE ?=(${empty})`,workspace,id,user.id,now,issue,...params),
          sql(`INSERT INTO scm_pulls(workspace,lifecycle,binding,external,due)
            SELECT ?,?,?,json_extract(pr.value,'$.number'),? FROM json_each(?) pr
            WHERE changes()=1 AND EXISTS (SELECT 1 FROM workspace_codes w
              JOIN json_each(pr.value,'$.codes') k ON k.value=w.code WHERE w.workspace=?)
            ON CONFLICT(lifecycle,binding,external) DO UPDATE SET due=min(scm_pulls.due,excluded.due)
              WHERE scm_pulls.lease IS NULL AND scm_pulls.attempts=0 RETURNING id`,
            workspace,lifecycle,id,now,JSON.stringify(entries),workspace),
        ]);
        if(!audit.meta.changes)fail(409,changed);
        defer(ctx,run(found.results,repo));
        return {queued:found.results.length};
      }
      defer(ctx,run(jobs.results));
      return {queued:queued.meta.changes};
    }
    if(adapter.relay){
      return write(sql(`UPDATE scm_connections SET cursor=?,revision=revision+1 WHERE ${where}`,
        crypto.randomUUID(),...args),'sync');
    }
    const cursor=JSON.stringify({mode:'open',number:1,start:now,since:row.synced?row.synced-300000:row.created});
    // A second click should advance a paged import, never discard the next
    // page or invalidate an active worker's lease. scan() reclaims stale leases.
    const result=await write(sql(`UPDATE scm_connections SET
      due=CASE WHEN lease IS NULL THEN ? ELSE due END,
      cursor=CASE WHEN lease IS NULL THEN coalesce(cursor,?) ELSE cursor END,revision=revision+1
      WHERE ${where} AND (error IS NOT 'throttled' OR due<=?)`,now,cursor,...args,now),'sync');
    defer(ctx,start());
    return result;
  }
  if(action==='resume'&&['paused','denied'].includes(row.state)){
    const result=await write(sql(`UPDATE scm_connections SET state='active',epoch=epoch+1,revision=revision+1,
      verified=NULL,due=?,lease=NULL,cursor=NULL,synced=NULL,error=NULL,attempts=0 WHERE ${where}`,
      adapter.list?now:null,...args),'resume');
    if(adapter.list)defer(ctx,start());
    return result;
  }
  fail(400,'Unknown repository operation.');
}
