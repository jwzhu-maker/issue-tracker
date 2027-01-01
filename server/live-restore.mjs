import {flagFirstAdmin} from './admin-handover.mjs';
import {previousVersions} from '../public/knowledge-model.js';
import {labelLimit} from '../public/knowledge-activity.js';
import {readArchive,tables} from './project-archive.mjs';
import {projectArchiveFields} from './project-export.mjs';
import {threeMonthsAfter} from './project-lifecycle.mjs';
import {uploadLeaseMs,uploadMetadata} from './attachment-recovery.mjs';
import {maxVideoMiB,MiB} from '../public/upload-limits.js';
import {priorities} from '../public/issue-options.js';
import {mailModes,supportedZone,validDigestHour} from './issue-mail.mjs';

function check(condition){
  if(!condition)throw Error('Invalid archive');
}

// Versions 2+ can be read sequentially. Keep only the current attachment in memory.
function archiveStream(request,size){
  const reader=request.body.getReader();
  let chunk=new Uint8Array(),cursor=0;
  return {
    stat:()=>({size}),
    async read(target,start,length,position){
      check(position===cursor && position+length<=size);
      if(!chunk.length)chunk=(await reader.read()).value;
      check(chunk?.length);
      const bytesRead=Math.min(length,chunk.length);
      target.set(chunk.subarray(0,bytesRead),start);
      chunk=chunk.subarray(bytesRead);
      cursor+=bytesRead;
      return {bytesRead};
    },
    async end(){check(!chunk.length && (await reader.read()).done);},
  };
}

function parsed(text,valid){
  if(typeof text!=='string')return false;
  try { return valid(JSON.parse(text)); } catch { return false; }
}
const stringList=value=>Array.isArray(value) && value.every(item=>typeof item==='string');
const object=value=>value!==null && typeof value==='object';
const label=value=>typeof value==='string' && value.trim()!=='' && value.length<=60;
const whole=(value,least,most=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(value) && value>=least && value<=most;
const calendarDate=value=>typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value+'T00:00:00Z')) && new Date(value+'T00:00:00Z').toISOString().startsWith(value);

// Restored rows go straight into the shared database, so hold them to the rules the
// write paths apply. One bad time zone, for example, used to stop every digest on the site.
function validRecord(section,row){
  if(section==='members')return parsed(row.assignment_roles,stringList) &&
    (row.issue_mail===null || mailModes.includes(row.issue_mail)) && validDigestHour(row.digest_hour) &&
    supportedZone(row.digest_zone) && (row.digest_day===null || /^\d{4}-\d{2}-\d{2}$/.test(row.digest_day)) &&
    Number.isSafeInteger(row.digest_retry);
  if(section==='workAreas')return label(row.project_type) && (!row.work_areas || parsed(row.work_areas,stringList));
  // A status that the project has since retired stays valid for the issues and history that use it.
  if(section==='issues')return priorities.includes(row.priority) && label(row.status);
  if(section==='events')return label(row.status);
  if(section==='settings')return whole(row.unresolved_days,1,36500) && whole(row.reporter_digest_hour,-1,23) &&
    whole(row.video_mib,1,maxVideoMiB) && whole(row.password_min_length,1,128) &&
    (row.storage_mib===null || whole(row.storage_mib,1,Number.MAX_SAFE_INTEGER/MiB)) &&
    (row.issue_limit===null || whole(row.issue_limit,1)) && (row.deadline===null || calendarDate(row.deadline)) &&
    ['password_require_upper','password_require_lower','password_require_number','password_require_symbol',
      'require_reporter_verification'].every(name=>whole(row[name],0,1));
  // A review being generated when the archive was made has no report yet.
  if(section==='reviews')return parsed(row.snapshot,object) && (row.report===null || parsed(row.report,object));
  return true;
}

function validCode(code){
  return typeof code==='string' && code!=='uat' && code!=='issue-tracker' && code.length<=32 && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(code);
}

function validateLinks(rows,project){
  const members=new Set(),issues=new Map();
  const validId=id=>Number.isSafeInteger(id)&&id>0;
  check(rows.lifecycle.length===1 && rows.members.some(member=>member.role==='admin'));
  for(const row of rows.members){
    check(validId(row.id) && ['admin','project-admin','sub-admin','reporter'].includes(row.role));
    members.add(row.id);
  }
  for(const row of rows.issues){
    check(validId(row.id) && members.has(row.reporter_id) && (row.assignee_id===null || members.has(row.assignee_id)));
    issues.set(row.id,new Set());
  }
  for(const row of rows.events){
    check(validId(row.id) && members.has(row.actor_id) && issues.has(row.issue_id) && validId(row.version));
    issues.get(row.issue_id).add(row.version);
  }
  for(const row of rows.issues){
    const versions=issues.get(row.id);
    check(validId(row.version) && versions.has(row.version) && !Array.from(versions).some(v=>v>row.version));
  }
  for(const row of rows.links)check(issues.has(row.source) && issues.has(row.target));
  const pages=new Map();
  for(const page of rows.knowledge){
    check(members.has(page.author_id)&&members.has(page.editor_id)&&!pages.has(page.id));
    pages.set(page.id,page.version);
  }
  for(const row of rows.pageHistory){
    const version=pages.get(row.page_id);
    check(members.has(row.editor_id)&&row.version<version&&row.version>=version-previousVersions);
  }
  for(const row of rows.pageLinks){
    check(pages.has(row.page_id)&&issues.has(row.issue_id)&&(row.source<=0||issues.get(row.issue_id).has(row.source)));
  }
  for(const row of rows.pageFiles)check(row.version<=pages.get(row.page_id));
  const labels=new Map();
  for(const row of rows.pageLabels){
    const key=row.page_id+row.visibility, count=(labels.get(key)??0)+1;
    check(pages.has(row.page_id)&&count<=labelLimit);
    labels.set(key,count);
  }
  for(const row of rows.pageReaders)check(members.has(row.user_id)&&row.read_version<=pages.get(row.page_id));
  for(const row of rows.pageReactions)check(members.has(row.user_id)&&pages.has(row.page_id));
  for(const row of rows.pageComments)check(members.has(row.author_id)&&row.version<=pages.get(row.page_id));
  for(const row of rows.files)check(issues.get(row.issue_id)?.has(row.event_version));
  for(const row of rows.fixDays)check(members.has(row.reporter_id));
  for(const row of rows.deadlineEmails)check(members.has(row.user_id));
  for(const row of rows.reviews)check(validId(row.id));
  const codes=new Set(rows.aliases.map(row=>row.code));
  check(codes.size===rows.aliases.length && codes.has(project.workspace) && codes.has(project.code));
  rows.aliases=rows.aliases.filter(row=>row.code!==project.workspace && row.code!==project.code);
}

// Archive IDs are kept, and an explicit ID moves an AUTOINCREMENT sequence forward for the
// whole site. Accept only IDs this site has already issued, so an edited archive cannot push
// every later account, issue or event past JavaScript's exact integer range.
async function checkIssuedIds(db,rows){
  const {results}=await db.prepare(`SELECT name,seq FROM sqlite_sequence WHERE name IN ('users','issues','events','project_reviews')`).all();
  const issued=Object.fromEntries(results.map(({name,seq})=>[name,seq]));
  for(const [section,table] of [['members','users'],['issues','issues'],['events','events'],['reviews','project_reviews']])
    check(rows[section].every(row=>row.id<=(issued[table]??0)));
}

// Keep bind values small even for large review snapshots.
function* jsonPages(rows){
  let page=[],length=0;
  for(const row of rows){
    const json=JSON.stringify(row);
    if(page.length && (page.length===50 || length+json.length>262144)){
      yield page;
      page=[];length=0;
    }
    page.push(json);length+=json.length;
  }
  if(page.length)yield page;
}

// With up to 20 previous versions of every page, Knowledge text can outgrow the Worker's memory.
// Hold it in a private export run until the restore is published. Maintenance removes expired runs.
const stagedSections=new Set(['knowledge','pageHistory']);
function stagingArea(db){
  const id=crypto.randomUUID();
  let sequence=0,queue=[],length=0,open=false;
  const sql=(query,...args)=>db.prepare(query).bind(...args);
  const renew=()=>sql('UPDATE project_export_runs SET expires=? WHERE id=?',Date.now()+uploadLeaseMs,id);
  async function flush(){
    if(!queue.length)return;
    const commands=[open?renew():sql('INSERT INTO project_export_runs(id,workspace,expires) VALUES(?,?,?)',
      id,':restore:'+id,Date.now()+uploadLeaseMs),...queue];
    queue=[];length=0;open=true;
    await db.batch(commands);
  }
  return {
    id,
    async add(section,rows){
      for(const page of jsonPages(rows)){
        const json='['+page.join(',')+']';
        queue.push(sql(`INSERT INTO project_export_rows(run_id,section,sequence,payload)
          SELECT ?,?,?+key,value FROM json_each(?)`,id,section,sequence,json));
        sequence+=page.length;length+=json.length;
        if(length>=MiB)await flush();
      }
    },
    // A slow upload can outlast its run. Publishing then would silently leave pages out.
    async complete(){
      await flush();
      return !open || (await renew().run()).meta.changes===1;
    },
    async release(){
      if(!open)return;
      try{await sql('DELETE FROM project_export_runs WHERE id=?',id).run();}
      catch{console.error('Restore staging rows will expire');}
    },
  };
}

function publish(db,project,rows,staging,currentCredential,actorArgs){
  const {workspace,code,name,created}=project,now=Date.now();
  const sql=(query,...args)=>db.prepare(query).bind(...args);
  // A revoked credential must abort the entire batch, including inserts without
  // workspace foreign keys. The workspace name has a NOT NULL constraint.
  const commands=[
    sql(`INSERT INTO workspaces(code,name,created) VALUES(?,CASE WHEN ${currentCredential} THEN ? END,?)`,
      workspace,...actorArgs,name,created),
    sql('UPDATE workspaces SET current_code=? WHERE code=?',code,workspace),
    sql('UPDATE workspace_lifecycle SET activity_at=?,check_at=? WHERE workspace=?',
      now,threeMonthsAfter(now)-14*86400000,workspace),
  ];
  // Apply quotas last, since historical usage can exceed today's limits.
  for(const section of ['aliases','members','workAreas','reviews','issues','events','links','knowledge','pageHistory','pageLinks','pageFiles',
    'pageReaders','pageLabels','pageReactions','pageComments','files','fixDays','deadlineEmails','settings']){
    if(section==='fixDays'){
      // Event triggers reconstructed counts. Replace them with the saved acknowledgements.
      commands.push(sql('DELETE FROM reporter_fix_days WHERE reporter_id IN (SELECT id FROM users WHERE workspace=?)',workspace));
    }
    const fields=[...projectArchiveFields[section]];
    // Fix counts are kept for sign-in summaries, but delivery is not resumed: a count that was
    // pending when the project was archived would otherwise be mailed long after the fact.
    // A deadline reminder likewise drops the lease it held during the export.
    const values=fields.map(field=>field==='retry_at'?'NULL':"json_extract(value,'$."+field+"')");
    if(section==='members'){
      fields.push('password','salt');
      values.push("'!unusable'","'v2:'||hex(randomblob(16))");
    }
    const insert=`INSERT INTO ${tables[section]}(${fields.join(',')}) SELECT ${values.join(',')} FROM `;
    if(stagedSections.has(section)){
      if(rows[section].length)commands.push(sql(insert+`(SELECT payload AS value FROM project_export_rows
        WHERE run_id=? AND section=? ORDER BY sequence)`,staging.id,section));
    }else for(const page of jsonPages(rows[section]))commands.push(sql(insert+'json_each(?)','['+page.join(',')+']'));
  }
  commands.push(sql(flagFirstAdmin,workspace));
  return db.batch(commands);
}

// R2 deletes at most 1000 keys per call. A failed cleanup must not hide the original error:
// the orphan sweeper reclaims anything left behind.
export async function removeStaged(bucket,keys){
  for(let start=0;start<keys.length;start+=1000){
    try { await bucket.delete(keys.slice(start,start+1000)); }
    catch { console.error('Restore cleanup will be finished by the orphan sweeper'); return; }
  }
}

export async function liveRestore(request,env,currentCredential,actorArgs,fail){
  const size=Number(request.headers.get('content-length'));
  if(!request.body || !Number.isSafeInteger(size) || size<2048)fail(400,'Select a complete project TAR file.');
  if(size>100*MiB)fail(413,'The project archive exceeds 100 MiB.');
  const stream=archiveStream(request,size);
  const hash=new crypto.DigestStream('SHA-256'),writer=hash.getWriter();
  const rows=Object.fromEntries(Object.keys(tables).map(key=>[key,[]]));
  const pending=new Map(),fileIds=new Set(),uploaded=[],staging=stagingArea(env.DB);
  let recordBytes=0, publishing=false;
  try{
    return await readArchive(stream,{
      digest:{
        async write(...parts){for(const part of parts)await writer.write(part);},
        async hex(){
          await writer.close();
          return Array.from(new Uint8Array(await hash.digest),b=>b.toString(16).padStart(2,'0')).join('');
        },
      },
      async start(project){
        check(validCode(project.workspace) && validCode(project.code) && typeof project.name==='string' &&
          project.name.trim() && project.name.length<=80);
        if(await env.DB.prepare('SELECT 1 FROM workspace_codes WHERE code IN (?,?)').bind(project.workspace,project.code).first())
          fail(409,'A workspace code is in use. If deletion is still running, wait for cleanup and try again.');
      },
      async records(section,page,bytes){
        const staged=stagedSections.has(section);
        // Only the text of a staged page leaves memory. Its other fields still count.
        const kept=staged?page.map(row=>({...row,body:''})):page;
        recordBytes+=staged?JSON.stringify(kept).length:bytes;
        if(recordBytes>12*MiB)fail(413,'The archive exceeds the 12 MiB limit for project records.');
        for(const row of page){
          check(Object.values(row).every(value=>value===null || typeof value==='string' || Number.isSafeInteger(value)));
          check(validRecord(section,row));
          if(section==='aliases')check(validCode(row.code));
          if(section==='files'||section==='pageFiles'){
            check(typeof row.id==='string' && !fileIds.has(row.id) && typeof row.type==='string' &&
              /^[\w.+-]+\/[\w.+-]+$/.test(row.type));
            fileIds.add(row.id);
            pending.set(row.id,row);
          }
        }
        rows[section].push(...kept);
        if(staged)await staging.add(section,page);
      },
      async attachment(id,data){
        const file=pending.get(id);
        check(file && file.size===data.length);
        pending.delete(id);
        // Never write an archive-supplied key into the shared bucket. The orphan
        // sweeper can reclaim staged objects even if the Worker is interrupted.
        file.id=crypto.randomUUID();
        await env.BUCKET.put(file.id,data,{customMetadata:uploadMetadata});
        uploaded.push(file.id);
      },
      async finish(project,records){
        await stream.end();
        check(!pending.size);
        validateLinks(rows,project);
        await checkIssuedIds(env.DB,rows);
        if(!await staging.complete())fail(409,'Upload interrupted. Check your connection and try again.');
        publishing=true;
        await publish(env.DB,project,rows,staging,currentCredential,actorArgs);
        return {code:project.code,name:project.name,records};
      },
    });
  }catch(error){
    // A lost D1 response may mean the commit succeeded. Leave uncertain objects
    // to the existing manifest-aware orphan sweeper.
    if(!publishing)await removeStaged(env.BUCKET,uploaded);
    if(error.status)throw error;
    if(/unique constraint/i.test(error.message))fail(409,'A workspace code or record is already in use.');
    if(/NOT NULL constraint failed: workspaces.name/i.test(error.message))fail(409,'Your access changed. Sign in again.');
    if(/constraint failed/i.test(error.message))fail(400,'The project archive is invalid, incomplete or unsupported.');
    if(publishing || /D1_ERROR|R2_/.test(error.message))throw error;
    fail(400,'The project archive is invalid, incomplete or unsupported.');
  }finally{await staging.release();}
}
