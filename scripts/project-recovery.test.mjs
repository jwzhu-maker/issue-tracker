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
import {attachmentPaths} from '../server/project-export.mjs';
import {unzipSync,strFromU8} from 'fflate';
// The CSV download is a ZIP of CSV tables. Map each file name to its text without the BOM.
const csvZip=async response=>Object.fromEntries(Object.entries(unzipSync(new Uint8Array(await response.arrayBuffer())))
  .map(([name,bytes])=>[name,strFromU8(bytes).replace(/^\uFEFF/,'')]));

import {statisticsDownload} from '../server/statistics-export.mjs';

function legacyArchive(entries,{keepBuilds=false}={}){
  // Recreate the fields and TAR footer emitted before the snapshot/integrity migration.
  // Version 1 named pages by number alone and attachments by ID alone, with no paths in file records.
  const ids=new Map([...entries].filter(([name])=>name.startsWith('files/'))
    .flatMap(([,data])=>JSON.parse(data).map(file=>[file.path,file.id])));
  const chunks=[];
  for(const [current,original] of entries){
    if(!/^(project\.json|(?:members|workAreas|issues|events|files|attachments)\/)/.test(current))continue;
    const name=current.startsWith('attachments/')?'attachments/'+ids.get(current)
      :current.replace(/^(\w+)\/\1-(\d+)\.json$/,'$1/$2.json');
    let data=original;
    if(name.endsWith('.json')){
      const value=JSON.parse(original);
      if(name==='project.json'){delete value.workspace;value.formatVersion=1;value.deleteAt=1;}
      if(name.startsWith('members/'))for(const row of value){delete row.workspace;delete row.locale;
        for(const key of ['issue_mail','knowledge_mail','digest_zone','digest_hour','digest_day','digest_retry','first_admin'])delete row[key];
      }
      if(/^(issues|events)\//.test(name))for(const row of value)delete row.fixed_in_build_version;
      if(name.startsWith('events/')){
        // Recreate the snapshot from before the edit, without revision links.
        value.splice(value.findIndex(row=>row.kind==='comment-edit'),1);
        for(const row of value)delete row.comment_version;
      }
      if(name.startsWith('issues/'))for(const row of value){row.version=Math.min(row.version,2);delete row.assigned_at;delete row.request_hash;delete row.build_version;if(!keepBuilds){delete row.web_commit;delete row.api_commit;}}
      if(name.startsWith('files/'))for(const row of value){delete row.path;delete row.bmp_source_id;}
      // The issue workflow rule was added after version 1.
      if(name.startsWith('workAreas/'))for(const row of value){delete row.handoff_rule;delete row.statuses;delete row.resolution_label;}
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
  const webCommit='1'.repeat(40),apiCommit='2'.repeat(40);
  const issueInsert=i=>`INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,assignee_id,created,updated,version,web_commit,api_commit,build_version)
    VALUES ('fixture',${i},'ref-${i}','Issue ${i}','Description','Low','Area','Open',1,1,1,1,1,'${webCommit}','${apiCommit}','v2.1')`;
  const eventInsert=i=>`INSERT INTO events(issue_id,actor_id,status,created,version) VALUES (${i},1,'Open',1,1)`;
  const bindings={modules:true,compatibilityDate:'2026-05-15',
    d1Databases:{DB:'00000000-0000-4000-8000-000000000000'},r2Buckets:{BUCKET:'site-creator-r2'}};
  const source=new Miniflare(convertV4MiniflareOptions({...bindings,script:exporter+`
    export default {async fetch(req,env){
      const project={workspace:'fixture',created:1,lifecycleId:await env.DB.prepare("SELECT id FROM workspace_lifecycle WHERE workspace='fixture'").first('id')};
      const response=await projectExport(env,project,Date.now(),{table:'sessions',key:'source-session',userId:1,browserOnly:false});
      if(response.status!==200)return response;
      await env.DB.batch([env.DB.prepare(${JSON.stringify(issueInsert(3))}),env.DB.prepare(${JSON.stringify(eventInsert(3))})]);
      return response;
    }}`}));
  t.after(()=>source.dispose());
  const db=await source.getD1Database('DB'),bucket=await source.getR2Bucket('BUCKET');
  for(const name of (await readdir('drizzle')).filter(n=>n.endsWith('.sql')).sort()){
    const text=await readFile(join('drizzle',name),'utf8');
    await db.batch(text.split('--> statement-breakpoint').filter(s=>s.trim()).map(s=>db.prepare(s)));
  }
  const originalBmp=crypto.randomUUID();
  const pageId='a'.repeat(32);
  const key='00000000-0000-4000-8000-000000000001';
  const bytes=Uint8Array.from([0,255,4,88,0]);
  // A second name differing only in case and a non-ASCII name exercise suffixes and PAX headers.
  const extra=[['11111111-0000-4000-8000-000000000002','BYTES.BIN','application/octet-stream',Uint8Array.from([7])],
    ['22222222-0000-4000-8000-000000000003','登录错误','image/png',Uint8Array.from([8,9])]];
  await bucket.put(key,bytes);
  for(const [id,,,data] of extra)await bucket.put(id,data);
  await db.batch([
    db.prepare("INSERT INTO workspaces(code,name,created) VALUES ('fixture','Fixture',1)"),
    db.prepare("UPDATE workspaces SET current_code='recovery-demo' WHERE code='fixture'"),
    db.prepare("INSERT INTO users(id,workspace,name,email,password,salt,role,created) VALUES(1,'fixture','Lead','lead@example.invalid','private-password-hash','salt','admin',1)"),
    db.prepare("INSERT INTO sessions(token,user_id,expires,kind) VALUES('source-session',1,?,'api')").bind(Date.now()+60000),
    db.prepare("INSERT INTO workspace_work_areas(workspace,project_type,work_areas,revision,handoff_rule,statuses,resolution_label) VALUES('fixture','Construction','[\"General\",\"Boring\"]',3,3,?,'Fixed')").bind('["Open","Review","Fixed","Closed"]'),
    db.prepare(issueInsert(1)),db.prepare(eventInsert(1)),
    db.prepare("UPDATE users SET issue_mail='off',knowledge_mail=1,digest_zone='Asia/Tokyo',digest_hour=7,digest_day='2026-06-18',digest_retry=123 WHERE id=1"),
    db.prepare("UPDATE issues SET assigned_at=42,version=3 WHERE id=1"),
    db.prepare(`INSERT INTO events(issue_id,actor_id,status,created,version,kind,comment,comment_version)
      VALUES (1,1,'Open',2,2,'comment','Original',NULL),(1,1,'Open',3,3,'comment-edit','Correction',2)`),
    db.prepare("INSERT INTO files(id,issue_id,name,type,size) VALUES(?,1,'bytes.bin','application/octet-stream',?)").bind(key,bytes.length),
    db.prepare(issueInsert(2)),db.prepare(eventInsert(2)),
    db.prepare("INSERT INTO issue_links(source,target,kind) VALUES(1,2,'blocks')"),
    db.prepare(`INSERT INTO knowledge_pages(id,workspace,author_id,created,version,title,folder,kind,body,archived,editor_id,updated)
      VALUES(?,'fixture',1,1,1,'Design','Checkout','module','Original',0,1,1)`).bind(pageId),
    db.prepare("UPDATE knowledge_pages SET body='[Issue 1](?issue=1)',version=2,updated=2,visibility='admins' WHERE id=?").bind(pageId),
    db.prepare('INSERT INTO knowledge_links(page_id,issue_id,source) VALUES(?,1,-1)').bind(pageId),
    ...extra.map(([id,name,type,data])=>db.prepare('INSERT INTO files(id,issue_id,name,type,size) VALUES(?,1,?,?,?)').bind(id,name,type,data.length)),
    db.prepare('UPDATE files SET bmp_source_id=? WHERE id=?').bind(originalBmp,extra[1][0]),
  ]);
  const response=await source.dispatchFetch('http://local.test/');
  assert.equal(response.status,200);
  const payload=Buffer.from(await response.arrayBuffer());
  const entries=readTar(payload),records=name=>JSON.parse(entries.get(name+'/'+name+'-1.json'));
  assert.deepEqual(entries.get('attachments/bytes-00000000.bin'),Buffer.from(bytes));
  assert.deepEqual(entries.get('attachments/BYTES-11111111.BIN'),Buffer.from([7]));
  assert.deepEqual(entries.get('attachments/登录错误.png'),Buffer.from([8,9]));
  assert.deepEqual(records('files').map(file=>file.path),
    ['attachments/bytes-00000000.bin','attachments/BYTES-11111111.BIN','attachments/登录错误.png']);
  // Archive tools without PAX support still see an ASCII name with the extension.
  assert.ok(payload.includes('attachments/22222222-0000-4000-8000-000000000003.png\0'));
  assert.deepEqual(records('workAreas'),[{workspace:'fixture',project_type:'Construction',work_areas:'["General","Boring"]',revision:3,handoff_rule:3,resolution_label:'Fixed',statuses:'["Open","Review","Fixed","Closed"]'}]);
  assert.deepEqual(records('issues').map(r=>[r.id,r.web_commit,r.api_commit]),[[1,webCommit,apiCommit],[2,webCommit,apiCommit]]);
  assert.equal(JSON.parse(entries.get('project.json')).formatVersion,20);
  assert.deepEqual(records('links'),[{source:1,target:2,kind:'blocks'}]);
  assert.equal(records('knowledge')[0].id,pageId);
  assert.equal(records('pageHistory')[0].body,'Original');
  assert.equal(records('knowledge')[0].visibility,'admins');
  assert.equal(records('pageHistory')[0].visibility,'members');
  assert.deepEqual(records('pageLinks'),[{page_id:pageId,issue_id:1,source:-1}]);
  assert.equal(records('files')[2].bmp_source_id,originalBmp);
  assert.deepEqual(records('events').map(r=>[r.issue_id,r.comment_version]),[[1,null],[1,null],[1,2],[2,null]]);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM issues').first('n')),3);
  await db.prepare("DELETE FROM sessions WHERE token='source-session'").run();
  assert.equal((await source.dispatchFetch('http://local.test/')).status,409);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM project_export_runs').first('n'),0);
  const archive=join(temp,'project.tar'),dest=join(temp,'restored');
  await writeFile(archive,payload);
  const result=await restoreProject(archive,dest);
  assert.equal(result.workspace,'recovery-demo');
  assert.equal(result.attachments,3);assert.equal(result.attachmentBytes,bytes.length+3);
  const bundle=await build({stdin:{contents:"import {api} from './server/api.mjs'; export default {fetch:api}",resolveDir:process.cwd()},
    bundle:true,write:false,platform:'browser',format:'esm',target:'es2022'});
  const setupKey=randomBytes(32).toString('hex'),password=randomBytes(32).toString('hex');
  async function verifyRecoveredApi(path,archived,builds,handoffRule){
    const restored=new Miniflare(convertV4MiniflareOptions({...bindings,script:bundle.outputFiles[0].text,
      bindings:{ADMIN_SETUP_HASH:createHash('sha256').update(setupKey).digest('hex')},resourcePersistencePath:join(path,'state/v3')}));
    try{
      const restoredDb=await restored.getD1Database('DB'),restoredBucket=await restored.getR2Bucket('BUCKET');
      const copy=await restoredDb.prepare('SELECT title,description,status,assignee_id,version,web_commit,api_commit,build_version FROM issues').first();
      assert.deepEqual(copy,{title:'Issue 1',description:'Description',status:'Open',assignee_id:1,version:archived?2:3,...builds});
      const mail=await restoredDb.prepare('SELECT issue_mail,knowledge_mail,digest_zone,digest_hour,digest_day,digest_retry FROM users WHERE id=1').first();
      assert.deepEqual(mail,path===dest?
        {issue_mail:'off',knowledge_mail:1,digest_zone:'Asia/Tokyo',digest_hour:7,digest_day:'2026-06-18',digest_retry:123}:
        {issue_mail:null,knowledge_mail:null,digest_zone:'UTC',digest_hour:9,digest_day:null,digest_retry:0});
      assert.equal(await restoredDb.prepare('SELECT assigned_at FROM issues WHERE id=1').first('assigned_at'),path===dest?42:null);
      assert.equal(await restoredDb.prepare('SELECT password FROM users WHERE id=1').first('password'),'!unusable');
      assert.deepEqual(new Uint8Array(await (await restoredBucket.get(key)).arrayBuffer()),bytes);
      const call=(path,method='GET',body,headers={})=>restored.dispatchFetch('http://local.test/api/'+path,
        {method,headers:{...headers,'Content-Type':'application/json',Origin:'http://local.test'},body:body&&JSON.stringify(body)});
      const owner=await call('admin/setup','POST',{name:'Recovery owner',email:'owner@example.invalid',password,setupKey});
      assert.equal(owner.status,200);
      const cookie=owner.headers.get('Set-Cookie').split(';')[0];
      if(archived){
        const lifecycleId=await restoredDb.prepare(`SELECT l.id FROM workspace_lifecycle l JOIN workspaces w ON w.code=l.workspace
          WHERE COALESCE(w.current_code,w.code)='recovery-demo'`).first('id');
        const reactivate=await call('workspaces/recovery-demo/lifecycle','PATCH',{status:'Active',lifecycleId},{Cookie:cookie});
        assert.equal(reactivate.status,200);
      }
      const reset=await call('workspaces/recovery-demo/admins/1','PATCH',{password},{Cookie:cookie});
      assert.equal(reset.status,200);
      const login=await call('login?workspace=recovery-demo','POST',{identity:'lead@example.invalid',password,admin:true,api:true});
      assert.equal(login.status,200);
      const headers={Authorization:'Bearer '+(await login.json()).access_token};
      const areas=await (await call('work-areas','GET',undefined,headers)).json();
      assert.deepEqual(areas,{projectType:'Construction',workAreas:['General','Boring'],revision:3,handoffRule,assigneeRule:false,reporterRule:handoffRule,...(archived?{}:{resolutionLabel:'Fixed',statuses:['Open','Review','Fixed','Closed']})});
      const issue=await call('issues/1','GET',undefined,headers);
      assert.equal(issue.status,200);
      const detail=await issue.json();
      assert.equal(detail.title,'Issue 1');
      assert.equal(detail.history.length,2);
      assert.equal(detail.history[0].comment,archived?'Original':'Correction');
      if(!archived)assert.deepEqual(detail.history[0].revisions,[{comment:'Original',created:2}]);
      assert.ok(detail.files.some(file=>file.id===key));
      // Links were added in version 14. Older archives restore without them.
      assert.deepEqual(detail.links,archived?[]:[{id:2,title:'Issue 2',status:'Open',relation:'blocks'}]);
      const pages=await (await call('knowledge?issue=1','GET',undefined,headers)).json();
      assert.deepEqual(pages.items.map(page=>page.id),archived?[]:[pageId]);
      if(!archived){
        const previous=await (await call('knowledge/'+pageId+'/versions/1','GET',undefined,headers)).json();
        assert.equal(previous.body,'Original');
        assert.equal(previous.visibility,'members');
        assert.equal(pages.items[0].visibility,'admins');
      }
      const download=await call('files/'+key,'GET',undefined,headers);
      assert.equal(download.status,200);
      assert.deepEqual(new Uint8Array(await download.arrayBuffer()),bytes);
      const oldLink=await call('files/'+originalBmp,'GET',undefined,headers);
      assert.equal(oldLink.status,archived?404:200);
      if(!archived)assert.deepEqual(new Uint8Array(await oldLink.arrayBuffer()),extra[1][3]);
    }finally{await restored.dispose();}
  }
  assert.equal(result.sourceDigestVerified,true);
  await verifyRecoveredApi(dest,false,{web_commit:webCommit,api_commit:apiCommit,build_version:'v2.1'},true);
  const olderArchive=join(temp,'legacy.tar'),olderDestination=join(temp,'legacy');
  await writeFile(olderArchive,legacyArchive(entries));
  const legacy=await restoreProject(olderArchive,olderDestination);
  assert.equal(legacy.sourceDigestVerified,false);
  assert.match(legacy.legacyLimitations,/no producer checksum/);
  assert.equal(legacy.recoveryGrace.originalDeleteAt,1);
  assert.ok(legacy.recoveryGrace.deleteAt>Date.now());
  // Archives from before version 4 have no recorded builds, and from before version 5 no workflow rule.
  await verifyRecoveredApi(olderDestination,true,{web_commit:null,api_commit:null,build_version:null},false);
  // A v1 export could lose the issue or the attachment after exporting its related rows.
  for(const [missing,expected] of [['attachments/bytes-00000000.bin',/Incomplete D1 or R2 references/],['issues/issues-1.json',/FOREIGN KEY/i]]){
    const partial=new Map(entries);
    partial.delete(missing);
    const failed=join(temp,'incomplete');
    await writeFile(olderArchive,legacyArchive(partial));
    await assert.rejects(restoreProject(olderArchive,failed),expected);
    await assert.rejects(access(failed),{code:'ENOENT'});
  }
  // Only version 4 carries builds, so an older archive that has them is not what it claims.
  await writeFile(olderArchive,legacyArchive(entries,{keepBuilds:true}));
  await assert.rejects(restoreProject(olderArchive,join(temp,'mislabelled')),/Unexpected record fields in issues/);
  await assert.rejects(restoreProject(archive,dest),{code:'EEXIST'});
  // Version 15 archives predate the visibility setting. Their pages were open to every member.
  const relabel=change=>{
    const copy=Buffer.from(change(payload.toString('latin1').replace('"formatVersion": 20','"formatVersion": 15')
      .replace(/,\s+"knowledge_mail": (?:null|0|1)/g,field=>' '.repeat(field.length))),'latin1');
    assert.equal(copy.length,payload.length);
    const {length,sha256}=JSON.parse(readTar(copy).get('integrity.json'));
    copy.write(createHash('sha256').update(copy.subarray(0,length)).digest('hex'),copy.indexOf(sha256));
    return copy;
  };
  const priorArchive=join(temp,'version-15.tar'),priorDestination=join(temp,'version-15');
  await writeFile(priorArchive,relabel(text=>text.replace(/,\s+"visibility": "\w+"/g,field=>' '.repeat(field.length))));
  assert.equal((await restoreProject(priorArchive,priorDestination)).formatVersion,15);
  const prior=new Miniflare(convertV4MiniflareOptions({...bindings,script:'export default {fetch(){return new Response()}}',
    resourcePersistencePath:join(priorDestination,'state/v3')}));
  try{
    const {results}=await (await prior.getD1Database('DB')).prepare(`SELECT version,visibility FROM knowledge_pages
      UNION ALL SELECT version,visibility FROM knowledge_history ORDER BY version`).all();
    assert.deepEqual(results,[{version:1,visibility:'members'},{version:2,visibility:'members'}]);
  }finally{await prior.dispose();}
  await writeFile(priorArchive,relabel(text=>text));
  await assert.rejects(restoreProject(priorArchive,join(temp,'mislabelled-15')),/Unexpected record fields in knowledge/);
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
  assert.equal((await csvZip(csv))['issues.csv'].trimEnd().split('\r\n').length,2101);
  const workbook=await make('xlsx');
  assert.equal(workbook.status,413);assert.match((await workbook.json()).error,/Choose CSV/);
});

test('statistics CSV download is a ZIP of single-table CSV files listing each value once',async()=>{
  const project={code:'web',name:'Web'},date=new Date('2026-12-06T02:58:29.943Z');
  const counts={Open:{High:1,Low:2},Fixed:{High:0,Low:1}};
  const metrics={'Outstanding issues':3,'Deadline assessment':'At risk.'};
  async function* issues(){yield {number:'001',title:'Login fails',status:'Open',priority:'High',area:'Backend',description:'Steps:\n1. Sign in'};}
  const review={created:Date.parse('2026-12-05T00:00:00Z'),author:'Ann',context:'UAT',snapshot:{total:4},
    report:{health:'Fair',progress:'Steady',recommendations:'Fix login'}};
  async function* reviews(){yield review;}
  const response=await statisticsDownload('csv',project,date,counts,['High','Low'],{metrics,records:{issues:issues(),reviews:reviews()}});
  assert.equal(response.headers.get('Content-Type'),'application/zip');
  assert.match(response.headers.get('Content-Disposition'),/filename="web-statistics-2026-12-06\.zip"/);
  const lines=text=>text.split('\r\n').slice(0,-1);
  const files=await csvZip(response);
  assert.deepEqual(Object.fromEntries(Object.entries(files).map(([name,text])=>[name,lines(text)])),{
    'statistics.csv':['"Status","High","Low","Total issues"','"Open",1,2,3','"Fixed",0,1,1','"All issues",1,3,4'],
    'outlook.csv':['"Measure","Value"','"Project","Web"','"Project code","web"','"Snapshot (UTC)","2026-12-06T02:58:29.943Z"',
      '"Outstanding issues",3','"Deadline assessment","At risk."'],
    'issues.csv':['"Issue number","Title","Status","Priority","Module","Description"',
      '"001","Login fails","Open","High","Backend","Steps:\n1. Sign in"'],
    'reviews.csv':['"Reviewed (UTC)","Requested by","Project context","Issues at review","Project health","Progress","Recommended actions"',
      '"2026-12-05T00:00:00.000Z","Ann","UAT",4,"Fair","Steady","Fix login"'],
  });
});

test('project archive attachments keep safe original filenames and mark duplicates with their ID',()=>{
  const paths=[...attachmentPaths([
    {id:'c2956206-25a3-4dd6-a7e0-8e8f937c48ae',name:'Screen Shot.png',type:'image/png'},
    {id:'5c48e45c-b81b-4d37-ada2-873abb1c2121',name:'screen shot.PNG',type:'image/png'},
    {id:'41acc741-d851-4c57-85d7-c7d4a7bdfe8f',name:'Login error',type:'image/png'},
    {id:'c4b97c3c-bc56-465d-891b-84fec9298fdd',name:'photo.jpeg',type:'image/jpeg'},
    {id:'d7b88828-a23f-4184-8a21-d9e218b4b4d7',name:'report.final',type:'image/webp'},
    {id:'d11d07cd-5cab-4ce0-ba9c-ea12c98bfe9f',name:'../a/b:c?.txt',type:'text/plain'},
    {id:'dcfad717-19bc-49b5-b182-c6d33252300c',name:'CON.txt',type:'text/plain'},
    {id:'f6722cb0-effe-4cae-8b1a-cfca3e3e1e0d',name:' ... ',type:'video/mp4'},
    {id:'fbe8c17b-02a2-40f0-8bb5-e98cc49507a4',name:'界'.repeat(180),type:'image/png'},
  ]).values()];
  assert.deepEqual(paths.slice(0,8),['attachments/Screen Shot-c2956206.png','attachments/screen shot-5c48e45c.PNG',
    'attachments/Login error.png','attachments/photo.jpeg','attachments/report.final.webp','attachments/_a_b_c_.txt',
    'attachments/_CON.txt','attachments/attachment.mp4']);
  assert.equal(paths[8],'attachments/'+'界'.repeat(40)+'.png');
});

test('statistics workbook aligns every cell to the top and dates to the left',async()=>{
  async function* issues(){yield {number:'001',title:'Login fails',status:'Open',priority:'High',area:'Backend',description:'Line 1\nLine 2'};}
  async function* reviews(){yield {created:Date.parse('2026-12-05T00:00:00Z'),author:'Ann',context:'UAT',snapshot:{total:1},
    report:{health:'Fair',progress:'Steady',recommendations:'Fix login'}};}
  const response=await statisticsDownload('xlsx',{code:'web',name:'Web'},new Date('2026-12-06T00:00:00Z'),{Open:{High:1}},['High'],
    {metrics:{'Counting method':'A long explanation. '.repeat(10),'Issues raised':1},records:{issues:issues(),reviews:reviews()}});
  const files=unzipSync(new Uint8Array(await response.arrayBuffer()));
  const styles=[...strFromU8(files['xl/styles.xml']).match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)[1]
    .matchAll(/<xf [^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g)].map(match=>match[0]);
  assert.deepEqual([...strFromU8(files['xl/workbook.xml']).matchAll(/<sheet [^>]*name="([^"]+)"/g)].map(m=>m[1]),
    ['Summary','Issues','AI project reviews']);
  assert.match(strFromU8(files['xl/worksheets/sheet2.xml']),/<autoFilter ref="A1:F2"\/>/);
  for(const sheet of [1,2,3]){
    const xml=strFromU8(files[`xl/worksheets/sheet${sheet}.xml`]);
    assert.doesNotMatch(xml,/<c (?![^>]*s=)[^>]*>/,'every cell carries a style');
    for(const [,index] of xml.matchAll(/<c [^>]*s="(\d+)"/g))assert.match(styles[index],/vertical="top"/);
  }
  const reviewTime=strFromU8(files['xl/worksheets/sheet3.xml']).match(/<c r="A2" s="(\d+)"/)[1];
  assert.match(styles[reviewTime],/horizontal="left" vertical="top"/);
});

test('custom project exports its default or chosen resolution label in totals and issue rows',async()=>{
  const project={name:'Museum',code:'museum',projectType:'Exhibition'};
  const issue={number:1,title:'Display',status:'Fixed',priority:'Low',area:'Exhibit'};
  const files=await csvZip(await statisticsDownload('csv',project,new Date(),{Fixed:{Low:1}},['Low'],
    {records:{issues:[issue],reviews:[]}}));
  for(const name of ['statistics.csv','issues.csv'])assert.match(files[name],/"Completed"/);
  const overridden=await csvZip(await statisticsDownload('csv',{...project,resolutionLabel:'Fixed'},new Date(),{Fixed:{Low:1}},['Low'],
    {records:{issues:[issue],reviews:[]}}));
  for(const name of ['statistics.csv','issues.csv'])assert.match(overridden[name],/"Fixed"/);
  assert.equal(issue.status,'Fixed');
});

test('a renamed legacy owner archive can restore after releasing the issue-tracker alias',async t=>{
  const temp=await mkdtemp(join(tmpdir(),'owner-recovery-'));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const exporter=await readFile(new URL('../server/project-export.mjs',import.meta.url),'utf8');
  const bindings={modules:true,compatibilityDate:'2026-05-15',
    d1Databases:{DB:'00000000-0000-4000-8000-000000000000'},r2Buckets:{BUCKET:'site-creator-r2'}};
  const source=new Miniflare(convertV4MiniflareOptions({...bindings,script:exporter+`
    export default {fetch(req,env){
      return projectExport(env,{workspace:'uat',created:0},Date.now(),
        {table:'sessions',key:'source-session',userId:1,browserOnly:false});
    }}`}));
  t.after(()=>source.dispose());
  const db=await source.getD1Database('DB');
  for(const name of (await readdir('drizzle')).filter(n=>n.endsWith('.sql') && n<'0063').sort()){
    const sql=await readFile(join('drizzle',name),'utf8');
    await db.batch(sql.split('--> statement-breakpoint').filter(s=>s.trim()).map(s=>db.prepare(s)));
  }
  await db.batch([
    db.prepare("UPDATE workspaces SET current_code='operations' WHERE code='uat'"),
    db.prepare("DELETE FROM workspace_codes WHERE code='issue-tracker'"),
    db.prepare("INSERT INTO users(id,workspace,name,email,password,salt,role,created) VALUES(1,'uat','Lead','lead@example.invalid','','','admin',1)"),
    db.prepare("INSERT INTO sessions(token,user_id,expires,kind) VALUES('source-session',1,?,'api')").bind(Date.now()+60000),
  ]);
  const response=await source.dispatchFetch('http://local.test/');
  assert.equal(response.status,200);
  const archive=join(temp,'owner.tar'),dest=join(temp,'restored');
  await writeFile(archive,Buffer.from(await response.arrayBuffer()));
  const result=await restoreProject(archive,dest);
  assert.equal(result.workspace,'operations');
  assert.equal(result.records.aliases,2);
  const restored=new Miniflare(convertV4MiniflareOptions({...bindings,
    script:'export default {fetch(){return new Response()}}',resourcePersistencePath:join(dest,'state/v3')}));
  t.after(()=>restored.dispose());
  const copy=await restored.getD1Database('DB');
  assert.deepEqual((await copy.prepare("SELECT code FROM workspace_codes WHERE workspace='issue-tracker' ORDER BY code").all()).results,
    [{code:'issue-tracker'},{code:'operations'},{code:'uat'}]);
});
