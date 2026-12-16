// Restore only into newly created local bindings. No remote credentials are consumed.
import {createHash,randomUUID} from 'node:crypto';
import {open,mkdir,readFile,readdir,rename,rm,rmdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {maxVideoMiB,MiB} from '../public/upload-limits.js';
import {threeMonthsAfter} from '../server/project-lifecycle.mjs';
import {attachmentFallback,projectArchiveFields} from '../server/project-export.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const tables={members:'users',aliases:'workspace_codes',workAreas:'workspace_work_areas',
  reviews:'project_reviews',issues:'issues',events:'events',files:'files',settings:'workspace_limits',
  fixDays:'reporter_fix_days',deadlineEmails:'deadline_emails',lifecycle:'workspace_lifecycle'};
const block=512;
const maxEntryBytes=maxVideoMiB*MiB;
// Preserve the identifier format accepted by the legacy and current file API.
const attachmentId=/^[0-9a-f-]{36}$/;

async function readAt(file,position,length){
  const bytes=Buffer.alloc(length);
  for(let n=0;n<length;){
    const {bytesRead}=await file.read(bytes,n,length-n,position+n);
    if(!bytesRead)throw Error('Truncated archive');
    n+=bytesRead;
  }
  return bytes;
}

function parseHeader(header){
  const name=header.toString('ascii',0,100).split('\0')[0];
  const size=header.toString('ascii',124,136).replace(/[ \0]+$/,'');
  const checksum=parseInt(header.toString('ascii',148,156),8);
  const sum=header.reduce((total,b,index)=>total+(index>=148&&index<156?32:b),0);
  // Type 0 is a regular file. Type x is a PAX extended header naming the next file.
  if(sum!==checksum || header.toString('ascii',257,262)!=='ustar' || ![48,120].includes(header[156]) || !/^[0-7]+$/.test(size))
    throw Error('Invalid project TAR header');
  const length=parseInt(size,8);
  if(length>maxEntryBytes)throw Error('Archive entry exceeds the supported size');
  return {name,length,pax:header[156]===120};
}

// Version 1 stored the permanent workspace key only inside project-owned rows.
async function legacyWorkspace(file,offset,total,publicCode){
  while(offset<total){
    const header=await readAt(file,offset,block);
    if(header.every(byte=>byte===0))break;
    const {name,length}=parseHeader(header);
    if(/^(issues|settings|workAreas|reviews)\/1\.json$/.test(name)){
      const rows=JSON.parse(await readAt(file,offset+block,length));
      if(typeof rows[0]?.workspace==='string')return rows[0].workspace;
    }
    offset+=block+Math.ceil(length/block)*block;
  }
  return publicCode;
}

// Accept exactly one record, "<length> path=<name>\n", as the exporter writes it.
function paxPath(data){
  const text=data.toString('utf8'), match=/^([1-9]\d*) path=([^\n]+)\n$/.exec(text);
  if(!match || Number(match[1])!==data.length || !text.isWellFormed())throw Error('Invalid PAX header');
  return match[2];
}

async function makeWorkspace(db,project){
  if(![1,2,3,4,5,6,7,8,9].includes(project?.formatVersion) || !/^[a-z][a-z0-9-]{0,31}$/.test(project.workspace) ||
    !/^[a-z][a-z0-9-]{0,31}$/.test(project.code) || !Number.isSafeInteger(project.created))
    throw Error('Invalid project export metadata');
  // The empty migrated bindings contain a placeholder UAT project and its alias.
  await db.batch([
    db.prepare("DELETE FROM workspaces WHERE code='uat'"),
    db.prepare('INSERT INTO workspaces(code,current_code,name,created) VALUES(?,?,?,?)')
      .bind(project.workspace,project.code,project.name,project.created),
    db.prepare('UPDATE workspaces SET current_code=? WHERE code=?').bind(project.code,project.workspace),
    project.formatVersion>=2
      ?db.prepare('DELETE FROM workspace_lifecycle WHERE workspace=?').bind(project.workspace)
      :db.prepare('UPDATE workspace_lifecycle SET delete_at=?,check_at=COALESCE(?,check_at) WHERE workspace=?')
        .bind(project.deleteAt??null,project.deleteAt??null,project.workspace),
    db.prepare('CREATE TABLE recovery_verified_files(id TEXT PRIMARY KEY NOT NULL)'),
  ]);
}

function recordStatement(db,section,row,project){
  if(project.formatVersion===1){
    if(section==='members'){
      const external=project.workspace==='uat' && row.name==='Issue-tracker feedback' && row.email==='' && row.blocked===3;
      row={...row,workspace:external?':feedback':project.workspace,locale:null};
    }
    if(section==='issues')row={request_hash:null,...row};
    if(section==='settings')row={reporter_digest_hour:-1,unresolved_days:30,...row};
  }
  if(project.formatVersion<9 && (section==='members'||section==='issues')){
    const defaults=section==='issues'?{assigned_at:null}:
      {issue_mail:null,digest_zone:'UTC',digest_hour:9,digest_day:null,digest_retry:0};
    if(Object.keys(defaults).some(key=>Object.hasOwn(row,key)))throw Error('Unexpected record fields in '+section);
    row={...row,...defaults};
  }
  // Issues exported before version 4 have no recorded build.
  if(project.formatVersion<4 && section==='issues'){
    if(['web_commit','api_commit'].some(key=>Object.hasOwn(row,key)))throw Error('Unexpected record fields in issues');
    row={...row,web_commit:null,api_commit:null};
  }
  if(project.formatVersion<8 && ['issues','events'].includes(section)){
    if(Object.hasOwn(row,'fixed_in_build_version'))throw Error('Unexpected record fields in '+section);
    row={...row,fixed_in_build_version:null};
  }
  if(project.formatVersion<7 && section==='issues'){
    if(Object.hasOwn(row,'build_version'))throw Error('Unexpected record fields in issues');
    row={...row,build_version:null};
  }
  // The issue workflow rule was added in version 5. Earlier archives restore with it off, as the project had it.
  if(project.formatVersion<5 && section==='workAreas'){
    if(Object.hasOwn(row,'handoff_rule'))throw Error('Unexpected record fields in workAreas');
    row={...row,handoff_rule:0};
  }
  if(project.formatVersion<6 && section==='files'){
    if(Object.hasOwn(row,'bmp_source_id'))throw Error('Unexpected record fields in files');
    row={...row,bmp_source_id:null};
  }
  const fields=projectArchiveFields[section], names=[...fields];
  if(!row || fields.some(key=>!Object.hasOwn(row,key)) || Object.keys(row).some(key=>!fields.includes(key)))
    throw Error('Unexpected record fields in '+section);
  if(fields.includes('workspace') && row.workspace!==project.workspace &&
    !(section==='members' && project.workspace==='uat' && row.workspace===':feedback' && row.blocked===3 && row.email===''))
    throw Error('Unexpected workspace in '+section);
  const values=fields.map(key=>row[key]);
  if(section==='members'){
    // Saved access metadata remains auditable. No password or verification token is recoverable from a project export.
    names.push('password','salt');values.push('!unusable','v2:'+randomUUID());
  }
  let insert='INSERT INTO '+tables[section]+'('+names.join(',')+') VALUES('+names.map(()=>'?').join(',')+')';
  if(section==='aliases')insert+=' ON CONFLICT(code) DO NOTHING'; // Workspace creation reserves its own aliases.
  return db.prepare(insert).bind(...values);
}

async function finishRestore(db,project,counters,attachments,attachmentBytes,sha256){
  const missing=await db.prepare('SELECT count(*) AS n FROM files f LEFT JOIN recovery_verified_files v ON f.id=v.id WHERE v.id IS NULL').first('n');
  const unmatched=await db.prepare(`SELECT 1 FROM files f WHERE NOT EXISTS
    (SELECT 1 FROM events e WHERE e.issue_id=f.issue_id AND e.version=f.event_version)
    UNION ALL SELECT 1 FROM issues i WHERE i.version<>(SELECT COALESCE(MAX(version),0) FROM events e WHERE e.issue_id=i.id) LIMIT 1`).first();
  if(missing || unmatched || (await db.prepare('PRAGMA foreign_key_check').all()).results.length)throw Error('Incomplete D1 or R2 references');
  for(const [section,expected] of Object.entries(counters)){
    const actual=await db.prepare('SELECT count(*) FROM '+tables[section]).first('count(*)');
    if(actual!==expected)throw Error('Restored row count mismatch in '+section);
  }
  await db.prepare('DROP TABLE recovery_verified_files').run();
  if(project.workspace!=='uat'){
    // Recreate the empty owner workspace so a trusted operator can bootstrap access.
    await db.batch([
      db.prepare("INSERT INTO workspaces(code,name,created) VALUES('uat','Issue tracker',0)"),
      db.prepare("UPDATE workspaces SET current_code='issue-tracker' WHERE code='uat' AND NOT EXISTS (SELECT 1 FROM workspace_codes WHERE code='issue-tracker')"),
    ]);
  }
  const summary={workspace:project.code,formatVersion:project.formatVersion,records:counters,attachments,attachmentBytes,
    sha256,sourceDigestVerified:project.formatVersion>=2};
  if(project.formatVersion===1){
    summary.legacyLimitations='Version 1 has no producer checksum or transactional snapshot. Historical aliases, language preferences, lifecycle activity and delivery records were not exported.';
  }
  const now=Date.now();
  if(project.deleteAt!=null && project.deleteAt<now+14*86400000){
    // Old retention dates must not let the first local cron purge recovered evidence.
    const extended=threeMonthsAfter(now);
    await db.prepare('UPDATE workspace_lifecycle SET check_at=?,delete_at=? WHERE workspace=?')
      .bind(extended,extended,project.workspace).run();
    summary.recoveryGrace={originalDeleteAt:project.deleteAt,deleteAt:extended};
  }
  return summary;
}

async function readArchive(file,db,bucket){
  let offset=0,project=null,attachments=0,attachmentBytes=0,paxName=null;
  // Version 3 file records name each attachment's path. Paths are unique ignoring case.
  const counters={},pages={},digest=createHash('sha256'),attachmentIds=new Map(),attachmentKeys=new Set();
  const total=(await file.stat()).size;
  while(offset<total){
    const header=await readAt(file,offset,block);
    if(project?.formatVersion===1 && header.every(byte=>byte===0)){
      if(total!==offset+2*block || (await readAt(file,offset+block,block)).some(byte=>byte))throw Error('Invalid archive terminator');
      return finishRestore(db,project,counters,attachments,attachmentBytes,digest.digest('hex'));
    }
    const {name:headerName,length,pax}=parseHeader(header);
    const data=await readAt(file,offset+block,length);
    const padLength=(block-length%block)%block;
    const pad=await readAt(file,offset+block+length,padLength);
    if(pad.some(byte=>byte))throw Error('Invalid TAR padding');
    if(headerName==='integrity.json'){
      const integrity=JSON.parse(data);
      if(!(project?.formatVersion>=2) || paxName!==null || integrity.length!==offset || integrity.sha256!==digest.digest('hex'))
        throw Error('Archive integrity check failed');
      const tail=offset+block+length+padLength;
      if(total!==tail+2*block || (await readAt(file,tail,2*block)).some(byte=>byte))throw Error('Invalid archive terminator');
      return finishRestore(db,project,counters,attachments,attachmentBytes,integrity.sha256);
    }
    digest.update(header).update(data).update(pad);
    const name=paxName??headerName, fallback=paxName===null?null:headerName;
    paxName=null;
    if(pax){
      if(!(project?.formatVersion>=3) || fallback!==null)throw Error('Unexpected PAX header');
      paxName=paxPath(data);
      if(!paxName.startsWith('attachments/'))throw Error('Unexpected PAX header');
    }else if(!project){
      if(name!=='project.json')throw Error('Missing project metadata');
      project=JSON.parse(data);
      if(project.formatVersion===1){
        if(Object.hasOwn(project,'workspace'))throw Error('Invalid version 1 metadata');
        project.workspace=await legacyWorkspace(file,offset+block+length+padLength,total,project.created===0?'uat':project.code);
      }
      await makeWorkspace(db,project);
    }else if(name.startsWith('attachments/')){
      // Versions 1 and 2 name attachments by ID. Version 3 uses the path in the file's record.
      const id=project.formatVersion>=3?attachmentIds.get(name):name.slice('attachments/'.length);
      if(!attachmentId.test(id??''))throw Error('Invalid attachment identifier');
      attachmentIds.delete(name);
      if(fallback!==null && fallback!==attachmentFallback(id,name))throw Error('Attachment manifest mismatch');
      const size=await db.prepare('SELECT size FROM files WHERE id=?').bind(id).first('size');
      if(size!==length)throw Error('Attachment manifest mismatch');
      const checksum=createHash('sha256').update(data).digest('hex');
      await bucket.put(id,data);
      const saved=await bucket.get(id);
      if(!saved || saved.size!==length)throw Error('Restored R2 object is missing or truncated');
      const actual=createHash('sha256');
      for await(const chunk of saved.body)actual.update(chunk);
      if(actual.digest('hex')!==checksum)throw Error('Restored R2 object checksum mismatch');
      await db.prepare('INSERT INTO recovery_verified_files VALUES(?)').bind(id).run();
      attachments++;attachmentBytes+=length;
    }else{
      const match=(project.formatVersion>=3?/^([A-Za-z]+)\/\1-([1-9]\d*)\.json$/:/^([A-Za-z]+)\/([1-9]\d*)\.json$/).exec(name);
      if(!match || !Object.hasOwn(tables,match[1]))throw Error('Unknown archive entry');
      const section=match[1],page=Number(match[2]);
      if(project.formatVersion===1 && !['members','settings','workAreas','reviews','issues','events','files'].includes(section))
        throw Error('Unexpected version 1 record section');
      if(page!==(pages[section]??0)+1)throw Error('Unexpected archive page sequence');
      pages[section]=page;
      let rows=JSON.parse(data);
      if(!Array.isArray(rows)||!rows.length||rows.length>50)throw Error('Invalid archive record page');
      if(section==='files' && project.formatVersion>=3)rows=rows.map(({path,...row})=>{
        const key=typeof path==='string' && path.toLowerCase();
        if(!/^attachments\/[^/]+$/.test(path) || /^attachments\/\.\.?$/.test(path) || attachmentKeys.has(key))
          throw Error('Invalid attachment path');
        attachmentKeys.add(key);attachmentIds.set(path,row.id);
        return row;
      });
      await db.batch(rows.map(row=>recordStatement(db,section,row,project)));
      counters[section]=(counters[section]??0)+rows.length;
    }
    offset+=block+length+padLength;
  }
  throw Error('Missing archive integrity record');
}

export async function restoreProject(archive,destination){
  const file=await open(archive,'r');
  let targetCreated=false, runtime;
  const staging=join(destination,'.restoring');
  try{
    await mkdir(destination,{mode:0o700});
    targetCreated=true;
    runtime=new Miniflare(convertV4MiniflareOptions({
      modules:true,script:'export default {fetch(){return new Response(null,{status:404})}}',compatibilityDate:'2026-05-15',
      d1Databases:{DB:'00000000-0000-4000-8000-000000000000'},r2Buckets:{BUCKET:'site-creator-r2'},
      resourcePersistencePath:join(staging,'v3'),
    }));
    const db=await runtime.getD1Database('DB'),bucket=await runtime.getR2Bucket('BUCKET');
    await db.prepare(`CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE,applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)`).run();
    for(const name of (await readdir(join(root,'drizzle'))).filter(name=>name.endsWith('.sql')).sort()){
      const sql=await readFile(join(root,'drizzle',name),'utf8');
      const statements=sql.split('--> statement-breakpoint').filter(s=>s.trim()).map(s=>db.prepare(s));
      await db.batch([...statements,db.prepare('INSERT INTO d1_migrations(name) VALUES(?)').bind(name)]);
    }
    // Archived daily counts are restored verbatim, including acknowledgements and pending digests.
    const triggerNames=['record_reporter_fix','enforce_workspace_issue_limit','enforce_attachment_limits'];
    const {results:triggers}=await db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='trigger' AND name IN (SELECT value FROM json_each(?))")
      .bind(JSON.stringify(triggerNames)).all();
    await db.batch(triggers.map(row=>db.prepare('DROP TRIGGER '+row.name)));
    const summary=await readArchive(file,db,bucket);
    await db.batch(triggers.map(row=>db.prepare(row.sql)));
    await runtime.dispose();runtime=null;
    await rename(staging,join(destination,'state'));
    return summary;
  }catch(error){
    await runtime?.dispose();runtime=null;
    if(targetCreated){await rm(staging,{recursive:true,force:true});await rmdir(destination).catch(()=>{});}
    throw error;
  }finally{
    await file.close();
  }
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const [, , archive,destination]=process.argv;
  if(!archive || !destination || process.argv.length!==4)throw Error('Usage: node scripts/restore-project.mjs PROJECT.tar NEW_DIRECTORY');
  console.log(JSON.stringify(await restoreProject(resolve(archive),resolve(destination)),null,2));
}
