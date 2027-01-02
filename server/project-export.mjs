const encoder=new TextEncoder();
const padding=new Uint8Array(1024);

// ustar stores the project metadata in JSON pages and attachments under their original filenames.
function header(path,size,time,type='0'){
  const bytes=new Uint8Array(512);
  const write=(offset,text)=>bytes.set(encoder.encode(text),offset);
  const octal=(offset,width,value)=>write(offset,value.toString(8).padStart(width-1,'0')+'\0');
  write(0,path);octal(100,8,0o644);octal(108,8,0);octal(116,8,0);
  octal(124,12,size);octal(136,12,Math.floor(time/1000));
  write(148,'        ');write(156,type);write(257,'ustar\0');write(263,'00');
  write(148,bytes.reduce((sum,b)=>sum+b,0).toString(8).padStart(6,'0')+'\0 ');
  return bytes;
}

// A PAX record is "<length> path=<UTF-8 name>\n", where the length counts its own digits.
function paxPath(path){
  const body=' path='+path+'\n', size=encoder.encode(body).length;
  let length=size+String(size).length;
  if(String(length).length!==String(size).length)length=size+String(length).length;
  return encoder.encode(length+body);
}

// Names that are not short printable ASCII travel in a PAX extended header, which
// archive tools read as UTF-8. Tools without PAX support see the ASCII fallback name.
function* fileHeader(path,fallback,size,time){
  if(/^[\x20-\x7e]{1,100}$/.test(path)){yield header(path,size,time);return;}
  const record=paxPath(path);
  yield header('PaxHeader/'+fallback.slice(fallback.indexOf('/')+1),record.length,time,'x');
  yield record;
  if(record.length%512)yield padding.subarray(0,512-record.length%512);
  yield header(fallback,size,time);
}

function* jsonEntry(path,value,now){
  const data=encoder.encode(JSON.stringify(value,null,2)+'\n');
  yield header(path,data.length,now);yield data;
  if(data.length%512)yield padding.subarray(0,512-data.length%512);
}

// Copy only exportable fields. Never place credentials or invitation proofs in a snapshot.
const projectScope='(SELECT workspace FROM project_export_runs WHERE id=?1)';
const issueScope='i.workspace='+projectScope;
const memberScope=user=>`(${user}.workspace=${projectScope} OR (${projectScope}='issue-tracker' AND ${user}.workspace=':feedback' AND ${user}.email='' AND ${user}.blocked=3
  AND EXISTS (SELECT 1 FROM issues i WHERE ${issueScope} AND i.reporter_id=${user}.id)))`;
const sources=[
  ['members','users r','id workspace name email role blocked pending assignment_roles locale issue_mail knowledge_mail digest_zone digest_hour digest_day digest_retry created first_admin',memberScope('r')],
  ['aliases','workspace_codes r','code workspace','r.workspace='+projectScope],
  ['workAreas','workspace_work_areas r','workspace project_type work_areas revision handoff_rule statuses resolution_label','r.workspace='+projectScope],
  ['reviews','project_reviews r','id workspace fingerprint created author context snapshot report','r.workspace='+projectScope],
  ['issues','issues r','id workspace number ref request_hash title description priority area status reporter_id assignee_id assigned_at due_date due_time web_commit api_commit build_version fixed_in_build_version created updated version','r.workspace='+projectScope],
  ['events','events r JOIN issues i ON i.id=r.issue_id','id issue_id actor_id status created version comment kind fixed_in_build_version comment_version',issueScope],
  ['links','issue_links r JOIN issues i ON i.id=r.source','source target kind',issueScope],
  ['knowledge','knowledge_pages r','id workspace author_id created version title folder kind body archived editor_id updated visibility','r.workspace='+projectScope],
  ['pageHistory','knowledge_history r JOIN knowledge_pages p ON p.id=r.page_id','page_id version title folder kind body archived editor_id updated visibility','p.workspace='+projectScope],
  ['pageLinks','knowledge_links r JOIN knowledge_pages p ON p.id=r.page_id JOIN issues i ON i.id=r.issue_id AND i.workspace=p.workspace','page_id issue_id source',issueScope],
  ['pageFiles','knowledge_files r JOIN knowledge_pages p ON p.id=r.page_id','id page_id ref version name type size','p.workspace='+projectScope],
  ['pageReaders','knowledge_readers r JOIN knowledge_pages p ON p.id=r.page_id','page_id visibility user_id read_version','p.workspace='+projectScope],
  ['pageLabels','knowledge_labels r JOIN knowledge_pages p ON p.id=r.page_id','page_id visibility key label','p.workspace='+projectScope],
  ['pageReactions','knowledge_reactions r JOIN knowledge_pages p ON p.id=r.page_id','page_id visibility reaction user_id','p.workspace='+projectScope],
  ['pageComments','knowledge_comments r JOIN knowledge_pages p ON p.id=r.page_id','page_id visibility id parent_id author_id created version comment anchor','p.workspace='+projectScope],
  ['files','files r JOIN issues i ON i.id=r.issue_id','id issue_id name type size event_version bmp_source_id',issueScope],
  ['settings','workspace_limits r','workspace storage_mib video_mib password_min_length password_require_upper password_require_lower password_require_number password_require_symbol issue_limit deadline unresolved_days reporter_digest_hour require_reporter_verification','r.workspace='+projectScope],
  ['fixDays','reporter_fix_days r JOIN users u ON u.id=r.reporter_id','reporter_id day fixed_count seen_count retry_at',memberScope('u')],
  ['deadlineEmails','deadline_emails r JOIN users u ON u.id=r.user_id','user_id deadline days retry_at','u.workspace='+projectScope],
  ['lifecycle','workspace_lifecycle r','id workspace activity_at check_at warned_at delete_at','r.workspace='+projectScope],
];
// Attachments keep their original filenames so they open in ordinary programs once extracted.
// Each name is made safe for Windows, macOS and Linux and given the extension of its
// signature-checked upload type. Older records of other types keep their own extension.
const typeExtensions={'image/png':['png'],'image/jpeg':['jpg','jpeg'],'image/webp':['webp'],
  'video/mp4':['mp4','m4v'],'video/webm':['webm']};
const reservedName=/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const maxStemBytes=120; // Leaves room for an ID suffix and extension within common 255-byte name limits.

function fitBytes(text,limit){
  let out='',bytes=0;
  for(const char of text){
    bytes+=encoder.encode(char).length;
    if(bytes>limit)break;
    out+=char;
  }
  return out;
}

function safeName({name,type}){
  const text=String(name??'').toWellFormed().normalize('NFC')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g,'_').replace(/^[\s.]+|[\s.]+$/g,'');
  const dot=text.lastIndexOf('.');
  let stem=text,extension='';
  if(dot>0 && /^[\p{L}\p{N}]{1,10}$/u.test(text.slice(dot+1))){stem=text.slice(0,dot);extension=text.slice(dot+1);}
  const allowed=typeExtensions[type];
  if(allowed && !allowed.includes(extension.toLowerCase())){
    if(extension)stem+='.'+extension;
    extension=allowed[0];
  }
  stem=fitBytes(stem,maxStemBytes).replace(/[\s.]+$/,'');
  if(!stem)stem='attachment';
  if(reservedName.test(stem.split('.')[0]))stem='_'+stem;
  return {stem,extension};
}

// Map each file ID to its archive path. Names that collide, ignoring case as Windows and
// macOS do, all take the first 8 characters of their ID, so no copy looks like the original.
export function attachmentPaths(files){
  const names=files.map(file=>({id:String(file.id),...safeName(file)}));
  const join=(stem,extension)=>extension?stem+'.'+extension:stem;
  const key=(stem,extension)=>join(stem,extension).toLowerCase();
  const counts=new Map();
  for(const {stem,extension} of names)counts.set(key(stem,extension),(counts.get(key(stem,extension))??0)+1);
  const used=new Set(names.filter(n=>counts.get(key(n.stem,n.extension))===1).map(n=>key(n.stem,n.extension)));
  const paths=new Map();
  for(const {id,stem:original,extension} of names){
    let stem=original;
    if(counts.get(key(original,extension))>1){
      stem=original+'-'+id.slice(0,8);
      if(used.has(key(stem,extension)))stem=original+'-'+id;
      while(used.has(key(stem,extension)))stem+='_';
      used.add(key(stem,extension));
    }
    paths.set(id,'attachments/'+join(stem,extension));
  }
  return paths;
}
export const attachmentFallback=(id,path)=>{
  const extension=/\.([a-z0-9]{1,10})$/i.exec(path)?.[1];
  return 'attachments/'+id+(extension?'.'+extension.toLowerCase():'');
};
// Version 3 names record pages after their section (issues/issues-1.json), stores attachments under
// their original filenames and records each one's archive path in its file record.
// Version 4 adds each issue's web_commit and api_commit.
// Version 5 adds each project's issue workflow rule (workAreas handoff_rule).
// Version 6 preserves old attachment links after a BMP conversion.
// Version 7 adds the build version entered by the reporter.
// Version 8 adds fix builds to issues and their history.
// Version 9 preserves personal email choices, delivery history and assignment dates.
// Version 10 preserves project issue status choices.
// Version 11 preserves comment revisions.
// Version 12 preserves the optional resolution label override.
// Version 13 records which administrator is the first administrator.
// Version 14 adds links between issues.
// Version 15 preserves Knowledge, previous page versions and issue references.
// Version 16 preserves which Knowledge pages and versions only administrators can see.
// Version 17 keeps Knowledge readership, labels, reactions and discussion with their audience.
// Version 18 preserves direct replies and deleted parents with surviving replies.
// Version 19 keeps the Knowledge email preference. Inboxes are personal and
// restoring a project must not trigger any notifications.
// Version 20 includes Knowledge attachment manifests and their original bytes.
const projectArchiveVersion=20;
const hasObjects=section=>section==='files'||section==='pageFiles';
export const projectArchiveFields=Object.fromEntries(sources.map(([section,,fields])=>[section,fields.split(' ')]));
const leaseMs=15*60000;

async function snapshot(db,project,id,now,credential){
  const table=credential.table==='api_tokens'?'api_tokens':'sessions';
  const statements=[
    db.prepare(`DELETE FROM project_export_runs WHERE workspace=? AND (expires<=? OR (? AND EXISTS (
      SELECT 1 FROM project_export_rows WHERE run_id=project_export_runs.id AND section='housekeeping-ready')))`)
      .bind(project.workspace,now,credential.housekeeping?1:0),
    db.prepare(`INSERT INTO project_export_runs(id,workspace,expires)
      SELECT ?,w.code,? FROM workspaces w LEFT JOIN workspace_lifecycle l ON l.workspace=w.code
      WHERE w.code=? AND w.created=? AND l.id IS ? AND (l.delete_at IS NULL OR l.delete_at>unixepoch('subsec')*1000)
        AND EXISTS (SELECT 1 FROM ${table} s JOIN users u ON u.id=s.user_id
          WHERE s.token=? AND s.expires>unixepoch('subsec')*1000 AND u.id=? AND u.blocked=0 AND u.pending=0
            ${credential.browserOnly?"AND s.kind='browser'":''}
            AND ((u.workspace=w.code AND u.role IN ('admin','project-admin','sub-admin')) OR (u.workspace='issue-tracker' AND u.role='admin')))
      ON CONFLICT(workspace) DO NOTHING`).bind(id,now+leaseMs,project.workspace,project.created,project.lifecycleId??null,credential.key,credential.userId),
    db.prepare(`SELECT w.code AS workspace,COALESCE(w.current_code,w.code) AS code,w.name,w.created,l.delete_at AS deleteAt
      FROM workspaces w LEFT JOIN workspace_lifecycle l ON l.workspace=w.code
      WHERE w.code=${projectScope}`).bind(id),
  ];
  for(const [section,from,fields,where] of sources){
    // The site owner is the built-in workspace's role 'admin' account. Its email is left blank when
    // someone other than the site owner exports that workspace.
    const value=name=>section==='members' && name==='email' && credential.withholdOwnerEmail
      ? `CASE WHEN r.workspace='issue-tracker' AND r.role='admin' THEN '' ELSE r.email END` : 'r.'+name;
    const columns=fields.split(' ').map(name=>`'${name}',${value(name)}`).join(',');
    statements.push(db.prepare(`INSERT INTO project_export_rows(run_id,section,sequence,payload,object_key)
      SELECT ?1,?2,r.rowid,json_object(${columns}),${hasObjects(section)?'r.id':'NULL'}
      FROM ${from} WHERE ${where}`).bind(id,section));
  }
  if(credential.housekeeping)statements.push(db.prepare(`INSERT INTO project_export_rows(run_id,section,sequence,payload)
    SELECT ?1,'housekeeping',0,json_array(COALESCE(current_code,code),name) FROM workspaces WHERE code=${projectScope}`).bind(id));
  // All tables, including the object IDs to retain, enter one D1 transaction.
  const results=await db.batch(statements);
  return results[2].results[0];
}

// Run these predicates inside the deletion update so a change after the download
// cannot remove data missing from the owner's copy. ?1 identifies the snapshot.
// Scheduled mail jobs update these delivery records on their own. They are exported, but a
// change to them alone does not mean the workspace changed after its archive was downloaded.
const deliveryFields={members:['digest_day','digest_retry'],fixDays:['retry_at']};
export function housekeepingSnapshotMatches(){
  // The deadline job also adds and leases its own rows. They follow from the deadline and the
  // administrators, which the lifecycle, settings and member checks still compare.
  const checks=sources.filter(([section])=>section!=='deadlineEmails').map(([section,from,fields,where])=>{
    const ignored=deliveryFields[section]??[];
    const columns=fields.split(' ').filter(name=>!ignored.includes(name)).map(name=>`'${name}',r.${name}`).join(',');
    const saved=ignored.length?`json_remove(saved.payload,${ignored.map(name=>`'$.${name}'`).join(',')})`:'saved.payload';
    const unchanged=`NOT EXISTS (SELECT 1 FROM ${from} WHERE ${where} AND NOT EXISTS (
      SELECT 1 FROM project_export_rows saved WHERE saved.run_id=?1 AND saved.section='${section}'
        AND saved.sequence=r.rowid AND ${saved}=json_object(${columns})))`;
    // Removing a comment, label or reaction does not update the page version.
    // A receipt from before that removal would restore the deleted activity.
    if(!['pageComments','pageLabels','pageReactions'].includes(section))return unchanged;
    return `${unchanged} AND (SELECT count(*) FROM ${from} WHERE ${where})=
      (SELECT count(*) FROM project_export_rows WHERE run_id=?1 AND section='${section}')`;
  });
  return checks.join(' AND ');
}

async function* archive(env,id,metadata,now,housekeeping){
  const db=env.DB;
  let renewed=now;
  async function keepAlive(){
    const time=Date.now();
    if(time-renewed<leaseMs/3)return;
    const result=await db.prepare('UPDATE project_export_runs SET expires=? WHERE id=? AND expires>?')
      .bind(time+leaseMs,id,time).run();
    if(!result.meta.changes)throw Error('Export expired during download');
    renewed=time;
  }
  // Collisions span the whole project, so name every attachment before streaming any.
  async function attachmentNames(){
    const files=[];
    for(const section of ['files','pageFiles']){
      for(let cursor=0;;){
        await keepAlive();
        const {results}=await db.prepare(`SELECT sequence,json_extract(payload,'$.id') AS id,
          json_extract(payload,'$.name') AS name,json_extract(payload,'$.type') AS type FROM project_export_rows
          WHERE run_id=? AND section=? AND sequence>? ORDER BY sequence LIMIT 500`).bind(id,section,cursor).all();
        if(!results.length)break;
        files.push(...results);
        cursor=results.at(-1).sequence;
      }
    }
    return attachmentPaths(files);
  }
  let paths;
  async function* contents(){
    paths=await attachmentNames();
    yield* jsonEntry('project.json',{...metadata,exportedAt:now,formatVersion:projectArchiveVersion},now);
    for(const [section] of sources){
      let cursor=0,page=0;
      while(true){
        await keepAlive();
        // Cap serialized bytes as well as row count, including for large historical review text.
        // Always advance by at least one record; D1 already limits one row to 2 MiB.
        const {results}=await db.prepare(`WITH candidates AS (
          SELECT sequence,length(CAST(payload AS BLOB)) AS bytes FROM project_export_rows
          WHERE run_id=?1 AND section=?2 AND sequence>?3 ORDER BY sequence LIMIT 50
        ), budgets AS (
          SELECT sequence,sum(bytes) OVER (ORDER BY sequence) AS bytes FROM candidates
        ) SELECT sequence,payload FROM project_export_rows WHERE run_id=?1 AND section=?2
          AND sequence IN (SELECT sequence FROM budgets WHERE bytes<=262144 OR sequence=(SELECT min(sequence) FROM candidates))
          ORDER BY sequence`).bind(id,section,cursor).all();
        if(!results.length)break;
        cursor=results.at(-1).sequence;
        let rows=results.map(r=>JSON.parse(r.payload));
        if(hasObjects(section))rows=rows.map(file=>({...file,path:paths.get(file.id)}));
        yield* jsonEntry(section+'/'+section+'-'+ ++page+'.json',rows,now);
        if(hasObjects(section)){
          for(const file of rows){
            await keepAlive();
            const object=await env.BUCKET.get(file.id);
            if(!object || object.size!==file.size)throw Error('Attachment unavailable during export');
            yield* fileHeader(file.path,attachmentFallback(file.id,file.path),file.size,now);
            let size=0;
            for await(const bytes of object.body){
              await keepAlive();
              size+=bytes.byteLength;
              yield bytes;
            }
            if(size!==file.size)throw Error('Incomplete attachment during export');
            if(size%512)yield padding.subarray(0,512-size%512);
          }
        }
      }
    }
  }
  // The final record binds the length and digest of all preceding TAR entries
  // against accidental corruption/truncation. Both are checked by the restore utility.
  const hash=new crypto.DigestStream('SHA-256'), writer=hash.getWriter();
  let length=0;
  try{
    for await(const bytes of contents()){
      await writer.write(bytes);
      length+=bytes.byteLength;
      yield bytes;
    }
    await keepAlive();
    await writer.close();
    const sha256=Array.from(new Uint8Array(await hash.digest),n=>n.toString(16).padStart(2,'0')).join('');
    if(housekeeping)await db.prepare("UPDATE project_export_rows SET section='housekeeping-ready' WHERE run_id=? AND section='housekeeping'").bind(id).run();
    yield* jsonEntry('integrity.json',{length,sha256,...(housekeeping?{housekeepingReceipt:id}:{})},now);
    yield padding;
  }finally{
    writer.releaseLock();
  }
}

export async function projectExport(env,project,now,credential){
  const id=crypto.randomUUID();
  const metadata=await snapshot(env.DB,project,id,now,credential);
  if(!metadata)return Response.json({error:'An export is already running or project access changed. Refresh and retry.'},
    {status:409,headers:{'Cache-Control':'no-store','Retry-After':'5'}});
  const entries=archive(env,id,metadata,now,credential.housekeeping);
  async function release(){
    try{await env.DB.prepare('DELETE FROM project_export_runs WHERE id=?').bind(id).run();}
    catch{console.error('Project export snapshot will expire');}
  }
  const stream=new ReadableStream({
    async pull(controller){
      try{
        const {done,value}=await entries.next();
        if(done){if(!credential.housekeeping)await release();controller.close();}else controller.enqueue(value);
      }catch(error){await release();controller.error(error);}
    },
    async cancel(){try{await entries.return();}finally{await release();}}
  });
  return new Response(stream,{headers:{'Content-Type':'application/x-tar','Cache-Control':'private, no-store',
    'Content-Disposition':'attachment; filename="'+metadata.code+'-project.tar"','X-Content-Type-Options':'nosniff'}});
}
