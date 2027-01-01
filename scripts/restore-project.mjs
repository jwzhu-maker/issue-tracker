// Restore only into newly created local bindings. No remote credentials are consumed.
import {createHash,randomUUID} from 'node:crypto';
import {open,mkdir,readFile,readdir,rename,rm,rmdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {flagFirstAdmin} from '../server/admin-handover.mjs';
import {readArchive,tables} from '../server/project-archive.mjs';
import {threeMonthsAfter} from '../server/project-lifecycle.mjs';
import {projectArchiveFields} from '../server/project-export.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));

// Validate legacy archive metadata as written. Normalize only when restoring rows.
const canonical=row=>row.workspace==='uat'?{...row,workspace:'issue-tracker'}:row;
async function makeWorkspace(db,archived){
  const project=canonical(archived);
  await db.batch([
    db.prepare("DELETE FROM workspaces WHERE code='issue-tracker'"),
    db.prepare('INSERT INTO workspaces(code,current_code,name,created) VALUES(?,?,?,?)')
      .bind(project.workspace,project.code,project.name,project.created),
    db.prepare('UPDATE workspaces SET current_code=? WHERE code=?').bind(project.code,project.workspace),
    // Older owner exports can predate or have released the new permanent alias.
    // Verify only archived aliases before reserving both permanent codes below.
    ...(archived.workspace==='uat' && project.code!=='issue-tracker'
      ?[db.prepare("DELETE FROM workspace_codes WHERE code='issue-tracker' AND workspace='issue-tracker'")]:[]),
    project.formatVersion>=2
      ?db.prepare('DELETE FROM workspace_lifecycle WHERE workspace=?').bind(project.workspace)
      :db.prepare('UPDATE workspace_lifecycle SET delete_at=?,check_at=COALESCE(?,check_at) WHERE workspace=?')
        .bind(project.deleteAt??null,project.deleteAt??null,project.workspace),
    db.prepare('CREATE TABLE recovery_verified_files(id TEXT PRIMARY KEY NOT NULL)'),
  ]);
}

function recordStatement(db,section,row){
  const fields=projectArchiveFields[section], names=[...fields];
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
  const missing=await db.prepare('SELECT count(*) AS n FROM workspace_attachments f LEFT JOIN recovery_verified_files v ON f.id=v.id WHERE v.id IS NULL').first('n');
  const unmatched=await db.prepare(`SELECT 1 FROM files f WHERE NOT EXISTS
    (SELECT 1 FROM events e WHERE e.issue_id=f.issue_id AND e.version=f.event_version)
    UNION ALL SELECT 1 FROM issues i WHERE i.version<>(SELECT COALESCE(MAX(version),0) FROM events e WHERE e.issue_id=i.id) LIMIT 1`).first();
  if(missing || unmatched || (await db.prepare('PRAGMA foreign_key_check').all()).results.length)throw Error('Incomplete D1 or R2 references');
  for(const [section,expected] of Object.entries(counters)){
    const actual=await db.prepare('SELECT count(*) FROM '+tables[section]).first('count(*)');
    if(actual!==expected)throw Error('Restored row count mismatch in '+section);
  }
  await db.prepare('DROP TABLE recovery_verified_files').run();
  await db.prepare(flagFirstAdmin).bind(project.workspace).run();
  if(project.workspace!=='issue-tracker'){
    // Recreate the empty owner workspace so a trusted operator can bootstrap access.
    await db.prepare("INSERT INTO workspaces(code,name,created) VALUES('issue-tracker','Issue tracker',0)").run();
  }
  await db.prepare("INSERT OR IGNORE INTO workspace_codes(code,workspace) VALUES('uat','issue-tracker'),('issue-tracker','issue-tracker')").run();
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

async function restoreArchive(file,db,bucket){
  const hash=createHash('sha256');
  return readArchive(file,{
    allowLegacy:true,
    digest:{
      write(...parts){for(const part of parts)hash.update(part);},
      hex:()=>hash.digest('hex'),
    },
    start:project=>makeWorkspace(db,project),
    records:(section,rows)=>db.batch(rows.map(row=>recordStatement(db,section,canonical(row)))),
    async attachment(id,data){
      const length=data.length;
      const size=await db.prepare('SELECT size FROM workspace_attachments WHERE id=?').bind(id).first('size');
      if(size!==length)throw Error('Attachment manifest mismatch');
      const checksum=createHash('sha256').update(data).digest('hex');
      await bucket.put(id,data);
      const saved=await bucket.get(id);
      if(!saved || saved.size!==length)throw Error('Restored R2 object is missing or truncated');
      const actual=createHash('sha256');
      for await(const chunk of saved.body)actual.update(chunk);
      if(actual.digest('hex')!==checksum)throw Error('Restored R2 object checksum mismatch');
      await db.prepare('INSERT INTO recovery_verified_files VALUES(?)').bind(id).run();
    },
    finish:(project,...args)=>finishRestore(db,canonical(project),...args),
  });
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
    const summary=await restoreArchive(file,db,bucket);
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
