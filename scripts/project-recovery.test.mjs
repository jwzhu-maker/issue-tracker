import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm,writeFile,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {createHash,randomBytes} from 'node:crypto';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {restoreProject} from './restore-project.mjs';
import {readTar} from './verify-project-lifecycle.mjs';
import {attachmentEntry} from '../server/project-export.mjs';
import {statisticsDownload} from '../server/statistics-export.mjs';

function legacyArchive(entries){
  // Recreate the fields and TAR footer emitted before the snapshot/integrity migration.
  const chunks=[];
  for(const [current,original] of entries){
    if(!/^(project\.json|(?:members|issues|events|files|attachments)\/)/.test(current))continue;
    // Version 1 named pages by number alone and attachments by ID alone.
    const name=current.replace(/^(\w+)\/\1-(\d+)\.json$/,'$1/$2.json').replace(/^(attachments\/[^.]+)\..*$/,'$1');
    let data=original;
    if(name.endsWith('.json')){
      const value=JSON.parse(original);
      if(name==='project.json'){delete value.workspace;value.formatVersion=1;value.deleteAt=1;}
      if(name.startsWith('members/'))for(const row of value){delete row.workspace;delete row.locale;}
      if(name.startsWith('issues/'))for(const row of value)delete row.request_hash;
      data=Buffer.from(JSON.stringify(value));
    }
    const header=Buffer.alloc(512);
    header.write(name);header.write(data.length.toString(8).padStart(11,'0')+'\0',124);
    header.fill(32,148,156);header.write('0',156);header.write('ustar\0',257);header.write('00',263);
    header.write(header.reduce((n,b)=>n+b,0).toString(8).padStart(6,'0')+'\0 ',148);
    chunks.push(header,data,Buffer.alloc((512-data.length%512)%512));
  }
  return Buffer.concat([...chunks,Buffer.alloc(1024)]);
}

test('a live project export restores one consistent D1 snapshot and its exact R2 bytes in separate bindings',async t=>{
  const temp=await mkdtemp(join(tmpdir(),'project-recovery-'));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const exporter=await readFile(new URL('../server/project-export.mjs',import.meta.url),'utf8');
  const issueInsert=i=>`INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,assignee_id,created,updated,version)
    VALUES ('fixture',${i},'ref-${i}','Issue ${i}','Description','Low','Area','Open',1,1,1,1,1)`;
  const eventInsert=i=>`INSERT INTO events(issue_id,actor_id,status,created,version) VALUES (${i},1,'Open',1,1)`;
  const bindings={modules:true,compatibilityDate:'2026-05-15',
    d1Databases:{DB:'00000000-0000-4000-8000-000000000000'},r2Buckets:{BUCKET:'site-creator-r2'}};
  const source=new Miniflare(convertV4MiniflareOptions({...bindings,script:exporter+`
    export default {async fetch(req,env){
      const project={workspace:'fixture',created:1,lifecycleId:await env.DB.prepare("SELECT id FROM workspace_lifecycle WHERE workspace='fixture'").first('id')};
      const response=await projectExport(env,project,Date.now(),{table:'sessions',key:'source-session',userId:1,browserOnly:false});
      if(response.status!==200)return response;
      await env.DB.batch([env.DB.prepare(${JSON.stringify(issueInsert(2))}),env.DB.prepare(${JSON.stringify(eventInsert(2))})]);
      return response;
    }}`}));
  t.after(()=>source.dispose());
  const db=await source.getD1Database('DB'),bucket=await source.getR2Bucket('BUCKET');
  for(const name of (await readdir('drizzle')).filter(n=>n.endsWith('.sql')).sort()){
    const text=await readFile(join('drizzle',name),'utf8');
    await db.batch(text.split('--> statement-breakpoint').filter(s=>s.trim()).map(s=>db.prepare(s)));
  }
  const key='00000000-0000-4000-8000-000000000001';
  const bytes=Uint8Array.from([0,255,4,88,0]);
  await bucket.put(key,bytes);
  await db.batch([
    db.prepare("INSERT INTO workspaces(code,name,created) VALUES ('fixture','Fixture',1)"),
    db.prepare("UPDATE workspaces SET current_code='recovery-demo' WHERE code='fixture'"),
    db.prepare("INSERT INTO users(id,workspace,name,email,password,salt,role,created) VALUES(1,'fixture','Lead','lead@example.invalid','private-password-hash','salt','admin',1)"),
    db.prepare("INSERT INTO sessions(token,user_id,expires,kind) VALUES('source-session',1,?,'api')").bind(Date.now()+60000),
    db.prepare(issueInsert(1)),db.prepare(eventInsert(1)),
    db.prepare("INSERT INTO files(id,issue_id,name,type,size) VALUES(?,1,'bytes.bin','application/octet-stream',?)").bind(key,bytes.length),
  ]);
  const response=await source.dispatchFetch('http://local.test/');
  assert.equal(response.status,200);
  const payload=Buffer.from(await response.arrayBuffer());
  const entries=readTar(payload),records=name=>JSON.parse(entries.get(name+'/'+name+'-1.json'));
  assert.deepEqual(entries.get('attachments/'+key+'.bin'),Buffer.from(bytes));
  assert.deepEqual(records('issues').map(r=>r.id),[1]);
  assert.deepEqual(records('events').map(r=>r.issue_id),[1]);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM issues').first('n')),2);
  await db.prepare("DELETE FROM sessions WHERE token='source-session'").run();
  assert.equal((await source.dispatchFetch('http://local.test/')).status,409);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM project_export_runs').first('n'),0);
  const archive=join(temp,'project.tar'),dest=join(temp,'restored');
  await writeFile(archive,payload);
  const result=await restoreProject(archive,dest);
  assert.equal(result.workspace,'recovery-demo');
  assert.equal(result.attachments,1);assert.equal(result.attachmentBytes,bytes.length);
  const bundle=await build({stdin:{contents:"import {api} from './server/api.mjs'; export default {fetch:api}",resolveDir:process.cwd()},
    bundle:true,write:false,platform:'browser',format:'esm',target:'es2022'});
  const setupKey=randomBytes(32).toString('hex'),password=randomBytes(32).toString('hex');
  async function verifyRecoveredApi(path,archived){
    const restored=new Miniflare(convertV4MiniflareOptions({...bindings,script:bundle.outputFiles[0].text,
      bindings:{ADMIN_SETUP_HASH:createHash('sha256').update(setupKey).digest('hex')},resourcePersistencePath:join(path,'state/v3')}));
    try{
      const restoredDb=await restored.getD1Database('DB'),restoredBucket=await restored.getR2Bucket('BUCKET');
      const copy=await restoredDb.prepare('SELECT title,description,status,assignee_id,version FROM issues').first();
      assert.deepEqual(copy,{title:'Issue 1',description:'Description',status:'Open',assignee_id:1,version:1});
      assert.equal(await restoredDb.prepare('SELECT password FROM users WHERE id=1').first('password'),'!unusable');
      assert.deepEqual(new Uint8Array(await (await restoredBucket.get(key)).arrayBuffer()),bytes);
      const call=(path,method='GET',body,headers={})=>restored.dispatchFetch('http://local.test/api/'+path,
        {method,headers:{...headers,'Content-Type':'application/json',Origin:'http://local.test'},body:body&&JSON.stringify(body)});
      const owner=await call('admin/setup','POST',{name:'Recovery owner',email:'owner@example.invalid',password,setupKey});
      assert.equal(owner.status,200);
      const cookie=owner.headers.get('Set-Cookie').split(';')[0];
      if(archived){
        const reactivate=await call('workspaces/recovery-demo/lifecycle','PATCH',{status:'Active'},{Cookie:cookie});
        assert.equal(reactivate.status,200);
      }
      const reset=await call('workspaces/recovery-demo/admins/1','PATCH',{password},{Cookie:cookie});
      assert.equal(reset.status,200);
      const login=await call('login?workspace=recovery-demo','POST',{identity:'lead@example.invalid',password,admin:true,api:true});
      assert.equal(login.status,200);
      const headers={Authorization:'Bearer '+(await login.json()).access_token};
      const issue=await call('issues/1','GET',undefined,headers);
      assert.equal(issue.status,200);
      const detail=await issue.json();
      assert.equal(detail.title,'Issue 1');
      assert.equal(detail.history.length,1);
      assert.equal(detail.files[0].id,key);
      const download=await call('files/'+detail.files[0].id,'GET',undefined,headers);
      assert.equal(download.status,200);
      assert.deepEqual(new Uint8Array(await download.arrayBuffer()),bytes);
    }finally{await restored.dispose();}
  }
  assert.equal(result.sourceDigestVerified,true);
  await verifyRecoveredApi(dest,false);
  const olderArchive=join(temp,'legacy.tar'),olderDestination=join(temp,'legacy');
  await writeFile(olderArchive,legacyArchive(entries));
  const legacy=await restoreProject(olderArchive,olderDestination);
  assert.equal(legacy.sourceDigestVerified,false);
  assert.match(legacy.legacyLimitations,/no producer checksum/);
  assert.equal(legacy.recoveryGrace.originalDeleteAt,1);
  assert.ok(legacy.recoveryGrace.deleteAt>Date.now());
  await verifyRecoveredApi(olderDestination,true);
  // A v1 export could lose the issue or the attachment after exporting its related rows.
  for(const [missing,expected] of [['attachments/'+key+'.bin',/Incomplete D1 or R2 references/],['issues/issues-1.json',/FOREIGN KEY/i]]){
    const partial=new Map(entries);
    partial.delete(missing);
    const failed=join(temp,'incomplete');
    await writeFile(olderArchive,legacyArchive(partial));
    await assert.rejects(restoreProject(olderArchive,failed),expected);
    await assert.rejects(access(failed),{code:'ENOENT'});
  }
  await assert.rejects(restoreProject(archive,dest),{code:'EEXIST'});
  const modified=Buffer.from(payload);
  modified[modified.indexOf(bytes)]^=1;
  await writeFile(archive,modified);
  const rejected=join(temp,'corrupt');
  await assert.rejects(restoreProject(archive,rejected),/integrity check failed/);
  await assert.rejects(access(rejected),{code:'ENOENT'});
});

test('large statistics retain every CSV record and bound workbook generation',async()=>{
  const project={code:'large',name:'Large'},date=new Date(),counts={Open:{Low:2100}};
  async function* issues(){
    for(let i=1;i<=2100;i++)yield {number:i,title:'Issue '+i,status:'Open',priority:'Low',area:'Area'};
  }
  const make=format=>statisticsDownload(format,project,date,counts,['Low'],{records:{issues:issues(),reviews:[]}});
  const csv=await make('csv');
  assert.equal(csv.status,200);
  assert.equal((await csv.text()).split('\r\n').filter(row=>/^\d+,"Issue \d+"/.test(row)).length,2100);
  const workbook=await make('xlsx');
  assert.equal(workbook.status,413);assert.match((await workbook.json()).error,/Choose CSV/);
});

test('statistics CSV lists each value once in titled sections with issue descriptions',async()=>{
  const project={code:'web',name:'Web'},date=new Date('2026-12-06T02:58:29.943Z');
  const counts={Open:{High:1,Low:2},Fixed:{High:0,Low:1}};
  const metrics={'Outstanding issues':3,'Deadline assessment':'At risk.'};
  async function* issues(){yield {number:'001',title:'Login fails',status:'Open',priority:'High',area:'Backend',description:'Steps:\n1. Sign in'};}
  const review={created:Date.parse('2026-12-05T00:00:00Z'),author:'Ann',context:'UAT',snapshot:{total:4},
    report:{health:'Fair',progress:'Steady',recommendations:'Fix login'}};
  async function* reviews(){yield review;}
  const response=await statisticsDownload('csv',project,date,counts,['High','Low'],{metrics,records:{issues:issues(),reviews:reviews()}});
  assert.equal(await response.text(),[
    '"Project statistics"','"Project","Web"','"Project code","web"','"Snapshot (UTC)","2026-12-06T02:58:29.943Z"','',
    '"Issue counts"','"Status","High","Low","Total issues"','"Open",1,2,3','"Fixed",0,1,1','"All issues",1,3,4','',
    '"Project outlook"','"Measure","Value"','"Outstanding issues",3','"Deadline assessment","At risk."','',
    '"Issues"','"Issue number","Title","Status","Priority","Module","Description"',
    '"001","Login fails","Open","High","Backend","Steps:\n1. Sign in"','',
    '"AI project reviews"','"Reviewed (UTC)","Requested by","Project context","Issues at review","Project health","Progress","Recommended actions"',
    '"2026-12-05T00:00:00.000Z","Ann","UAT",4,"Fair","Steady","Fix login"',
  ].join('\r\n')+'\r\n');
});

test('project archive attachment entries carry a file extension users can open',()=>{
  const id='00000000-0000-4000-8000-000000000002';
  assert.equal(attachmentEntry({id,name:'Screen Shot',type:'image/png'}),'attachments/'+id+'.png');
  assert.equal(attachmentEntry({id,name:'photo.JPEG',type:'image/jpeg'}),'attachments/'+id+'.jpg');
  assert.equal(attachmentEntry({id,name:'clip.webm',type:'video/webm'}),'attachments/'+id+'.webm');
  assert.equal(attachmentEntry({id,name:'Notes.TXT',type:'text/plain'}),'attachments/'+id+'.txt');
  assert.equal(attachmentEntry({id,name:'../evil.p n g',type:'application/octet-stream'}),'attachments/'+id);
  assert.equal(attachmentEntry({id,name:'no-extension',type:''}),'attachments/'+id);
});
