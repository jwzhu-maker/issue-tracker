import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {maintainProjects,threeMonthsAfter} from '../server/project-lifecycle.mjs';

export function readTar(buffer){
  const files=new Map();
  let paxName=null;
  for(let offset=0;buffer[offset];){
    const name=buffer.toString('utf8',offset,offset+100).split('\0')[0];
    const size=parseInt(buffer.toString('ascii',offset+124,offset+136),8);
    const data=buffer.subarray(offset+512,offset+512+size);
    // A PAX extended header (type x) carries the UTF-8 name of the entry that follows it.
    if(buffer[offset+156]===120)paxName=/ path=([^\n]+)\n/.exec(data.toString('utf8'))[1];
    else{files.set(paxName??name,data);paxName=null;}
    offset+=512+Math.ceil(size/512)*512;
  }
  return files;
}

export async function verifyProjectLifecycle({db,bucket,call,json,owner,password,outbox}){
  const project='archive-test', path='workspaces/'+project, day=86400000;
  const lead={email:'lifecycle-admin@example.invalid',name:'Lifecycle admin',password};
  const member={email:'lifecycle-member@example.invalid',name:'Lifecycle member',password};
  await json('POST','workspaces',{code:project,name:'Retention test',admin:lead},owner,201);
  const second={email:'second-admin@example.invalid',name:'Second',password};
  await json('POST',path+'/admins',second,owner,201);
  await json('PATCH',path+'/settings',{minLength:10,requireUpper:false,requireLower:false,requireNumber:false,requireSymbol:false,
    storageMiB:null,videoMiB:20,requireReporterVerification:false},owner);
  await json('POST',path+'/members',member,owner,201);
  const login=async(account,status=200)=>{
    const response=await call('login?workspace='+project,{method:'POST',headers:{'cf-connecting-ip':'192.0.2.190'},
      body:JSON.stringify({identity:account.email,password,api:true})});
    const body=await response.json();
    assert.equal(response.status,status,body.error);
    return body.access_token;
  };
  async function browserLogin(pw){
    const response=await call('login?workspace='+project,{method:'POST',headers:{'cf-connecting-ip':'192.0.2.191'},
      body:JSON.stringify({identity:second.email,password:pw,admin:true})});
    assert.equal(response.status,200);
    return response.headers.get('set-cookie').split(';')[0];
  }
  const browserRequest=(cookie,method,route,body)=>call(route+'?workspace='+project,{method,
    headers:{cookie,'sec-fetch-site':'same-origin'},body:body&&JSON.stringify(body)});
  const secondCookie=await browserLogin(password);
  const tokenResponse=await browserRequest(secondCookie,'POST','tokens',{name:'Archived export',validity_days:1});
  assert.equal(tokenResponse.status,201);
  const exportToken=await tokenResponse.json();
  const admin=await login(lead), reporter=await login(member);
  // Each change names the workspace incarnation it was read from.
  const mode=async(status,actor,expected=200)=>json('PATCH',path+'/lifecycle',{status,lifecycleId:(await row())?.id},actor,expected);
  const row=()=>db.prepare('SELECT * FROM workspace_lifecycle WHERE workspace=?').bind(project).first();
  const exported=actor=>call(path+'/export',{headers:{Authorization:'Bearer '+actor}});
  assert.equal((await exported(reporter)).status,403);
  await mode('Archive',reporter,403);
  await json('PATCH','workspaces/web/lifecycle',{status:'Archive'},admin,403);
  await json('PATCH','workspaces/uat/lifecycle',{status:'Archive'},owner,403);
  const description='多语言'.repeat(4000);
  const issue=await json('POST','issues',{title:'Backup ticket',description},reporter,201);
  assert.equal((await json('GET','issues/'+issue.id,undefined,reporter)).description,description);
  const page=await json('POST','knowledge',{title:'Backups',kind:'decision',body:'First draft'},reporter,201);
  const pagePath='knowledge/'+page.id;
  const pageRef='a'.repeat(32), pageKey=crypto.randomUUID();
  await json('PATCH',pagePath,{version:1,body:'See [the report](?issue='+issue.id+') and [notes](?attachment='+pageRef+')'},admin);
  await json('PATCH',pagePath+'/readership',{version:2,read:true},reporter);
  await json('PATCH',pagePath+'/labels',{version:2,label:'Operations',active:true},admin);
  await json('PATCH',pagePath+'/reactions',{version:2,reaction:'like',active:true},reporter);
  const {comment}=await json('POST',pagePath+'/comments',{version:2,comment:'Checked',anchor:{start:4,quote:'the report'}},reporter,201);
  const published=await json('PATCH',pagePath+'/share',{version:2,token:null,audience:'anyone'},reporter);
  assert.equal((await json('POST','shared-knowledge',{token:published.token})).title,'Backups');
  const liveBackup=await exported(admin);
  assert.equal(liveBackup.status,200);
  const liveTar=Buffer.from(await liveBackup.arrayBuffer());
  assert.ok(liveTar.includes('Backups'));
  assert.ok(!liveTar.includes(published.token));
  // Keep the legacy export free of attachments, introduced in format 20.
  await bucket.put(pageKey,'page bytes');
  await db.prepare("INSERT INTO knowledge_files(id,page_id,ref,version,name,type,size) VALUES(?,?,?,2,'page.txt','application/octet-stream',10)")
    .bind(pageKey,page.id,pageRef).run();
  const {comment:reply}=await json('POST',pagePath+'/comments',{version:2,comment:'Confirmed',parentId:comment.id},admin,201);
  const {comment:deleted}=await json('POST',pagePath+'/comments',{version:2,comment:'Remove this'},reporter,201);
  const {comment:surviving}=await json('POST',pagePath+'/comments',{version:2,comment:'Keep this',parentId:deleted.id},admin,201);
  await json('DELETE',pagePath+'/comments/'+deleted.id,{version:2},reporter);
  assert.equal((await json('GET',pagePath+'/share',undefined,reporter)).token,published.token);
  assert.equal((await json('GET','knowledge?issue='+issue.id,undefined,reporter)).items[0].id,page.id);
  assert.equal((await json('GET',pagePath+'/issues',undefined,reporter)).items[0].id,issue.id);
  const internal=await json('POST','knowledge',{title:'Handover plan',body:'Keep internal',visibility:'admins'},admin,201);
  await json('PATCH','knowledge/'+internal.id,{version:1,body:'Shared summary',visibility:'members'},admin);
  await json('PATCH','knowledge/'+internal.id,{version:2,body:'Internal again',visibility:'admins'},admin);
  const file=crypto.randomUUID(), bytes='attachment bytes';
  await bucket.put(file,bytes);
  await db.prepare("INSERT INTO files(id,issue_id,name,type,size) SELECT ?,id,'notes.txt','text/plain',? FROM issues WHERE workspace=? AND number=?")
    .bind(file,bytes.length,project,issue.id).run();

  const tick=async now=>{
    const result=await call('test-maintenance',{method:'POST',headers:{'x-test-time':String(now)}});
    assert.equal(result.status,200);
  };
  const now=Date.now();
  const dueNotice=()=>db.prepare('UPDATE workspace_lifecycle SET activity_at=?,check_at=?,warned_at=NULL WHERE workspace=?')
    .bind(now-100*day,now,project).run();
  const notices=()=>outbox.filter(m=>m.subject==='Your project will be archived in two weeks');
  await dueNotice();await tick(now);await tick(now);
  assert.deepEqual(notices().map(mail=>mail.to),[[lead.email],[second.email]]);
  assert.ok(notices().every(mail=>!mail.cc && !mail.bcc));
  assert.equal((await row()).check_at,now+14*day);
  assert.equal((await row()).delete_at,null);
  await login(member);
  assert.equal((await row()).warned_at,null);
  assert.ok((await row()).check_at>now+60*day);

  for(const route of ['issues','issues/'+issue.id,'assignees']){
    await dueNotice();
    await json('GET','issues?workspace=uat',undefined,exportToken.access_token,403);
    await json('GET','session?workspace='+project);
    assert.equal((await row()).activity_at,now-100*day);
    await json('GET',route,undefined,exportToken.access_token);
    const touched=await row();
    assert.ok(touched.activity_at>=now);assert.ok(touched.check_at>now+60*day);
    await json('GET',route,undefined,exportToken.access_token);
    assert.equal((await row()).activity_at,touched.activity_at);
  }
  // An address the provider refuses must neither hold back archiving nor repeat the notice
  // to the other administrators. If every address is refused, the site owner is told instead.
  const ownerEmail=await db.prepare("SELECT email FROM users WHERE workspace='issue-tracker' AND role='admin' AND blocked=0 ORDER BY id LIMIT 1").first('email');
  const readdress=(from,to)=>db.prepare('UPDATE users SET email=? WHERE workspace=? AND email=?').bind(to,project,from).run();
  let noticesBefore=notices().length;
  await readdress(second.email,'rejected-second@example.invalid');
  await dueNotice();await tick(now);await tick(now);
  assert.deepEqual(notices().slice(noticesBefore).map(mail=>mail.to),[[lead.email]]);
  assert.equal((await row()).check_at,now+14*day);
  noticesBefore=notices().length;
  await readdress(lead.email,'rejected-lead@example.invalid');
  await dueNotice();await tick(now);await tick(now);
  assert.deepEqual(notices().slice(noticesBefore).map(mail=>mail.to),[[ownerEmail]]);
  assert.equal((await row()).check_at,now+14*day);
  await readdress('rejected-lead@example.invalid',lead.email);await readdress('rejected-second@example.invalid',second.email);
  // A disabled or inactive administrator must not receive an archive notice.
  await db.prepare("UPDATE users SET blocked=CASE WHEN email=? THEN 1 ELSE 2 END WHERE workspace=? AND role='admin'").bind(lead.email,project).run();
  noticesBefore=notices().length;
  await dueNotice();await tick(now);
  assert.deepEqual(notices().slice(noticesBefore).map(mail=>mail.to),[[ownerEmail]]);
  await db.prepare("UPDATE users SET blocked=0 WHERE workspace=? AND role='admin'").bind(project).run();
  await tick(now+14*day-1);assert.equal((await row()).delete_at,null);
  await tick(now+14*day);
  assert.equal((await row()).delete_at,threeMonthsAfter(now+14*day));
  await login(member,403);
  assert.equal((await call('issues',{headers:{Authorization:'Bearer '+reporter}})).status,401);
  const archivedAdmin=await login(lead);
  await json('PATCH',pagePath,{version:2,title:'Archived edit'},archivedAdmin,403);
  assert.equal((await browserRequest(secondCookie,'POST','tokens',{name:'New archived token',validity_days:1})).status,403);
  assert.equal((await browserRequest(secondCookie,'DELETE','tokens/'+exportToken.id)).status,200);
  await json('GET','issues',undefined,exportToken.access_token,401);
  const newPassword='rotated-'+password;
  assert.equal((await browserRequest(secondCookie,'POST','account/password',{currentPassword:password,password:newPassword})).status,200);
  assert.equal((await browserRequest(secondCookie,'GET','issues')).status,401);
  const reauthenticated=await browserLogin(newPassword);
  assert.equal((await browserRequest(reauthenticated,'POST','account/logout-all',{})).status,200);
  assert.equal((await browserRequest(reauthenticated,'GET','issues')).status,401);
  assert.equal((await json('GET','session',undefined,archivedAdmin)).user.email,lead.email);
  assert.equal((await row()).delete_at,threeMonthsAfter(now+14*day));
  assert.equal((await json('GET','issues/'+issue.id,undefined,archivedAdmin)).title,'Backup ticket');
  // Two reports with a link between them, as the API would have left them.
  await db.batch([
    db.prepare(`INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,created,updated,version)
      SELECT workspace,90,'linked-backup','Linked ticket','Blocked by the first','Low','General','Open',reporter_id,created,updated,1 FROM issues WHERE workspace=? AND number=?`).bind(project,issue.id),
    db.prepare("INSERT INTO events(issue_id,actor_id,status,created,version) SELECT id,reporter_id,'Open',created,1 FROM issues WHERE ref='linked-backup'"),
    db.prepare(`INSERT INTO issue_links(source,target,kind) SELECT a.id,b.id,'blocks' FROM issues a,issues b
      WHERE a.workspace=? AND a.number=? AND b.ref='linked-backup'`).bind(project,issue.id),
  ]);
  const savedLinks=async()=>(await db.prepare(`SELECT l.source,l.target,l.kind FROM issue_links l JOIN issues i ON i.id=l.source
    WHERE i.workspace=?`).bind(project).all()).results;
  const linksBefore=await savedLinks();
  assert.equal(linksBefore.length,1);
  // A review still being generated has no report yet; its archive must still restore.
  await db.prepare(`INSERT INTO project_reviews(workspace,fingerprint,created,author,context,snapshot) VALUES(?,?,?,?,?,?)`)
    .bind(project,'pending-claim',now,'Lifecycle lead','','{"total":1}').run();
  // A fix count still pending delivery when the project is archived.
  await db.prepare(`INSERT INTO reporter_fix_days(reporter_id,day,fixed_count,retry_at) SELECT id,'2020-01-01',1,1 FROM users WHERE workspace=? LIMIT 1`).bind(project).run();
  const exportResponse=await exported(archivedAdmin);
  assert.equal(exportResponse.status,200);
  const savedTar=Buffer.from(await exportResponse.arrayBuffer());
  const files=readTar(savedTar);
  const restore=(body,actor=owner)=>call('workspaces/restore',{method:'POST',headers:{Authorization:'Bearer '+actor},body});
  assert.equal((await restore(savedTar,archivedAdmin)).status,403);
  for(const [path,bytes] of files){
    if(path.endsWith('.json')){
      const content=bytes.toString('utf8');
      assert.equal(content,JSON.stringify(JSON.parse(content),null,2)+'\n',path);
    }
  }
  assert.equal(files.get('attachments/notes.txt').toString(),bytes);
  assert.equal(files.get('attachments/page.txt').toString(),'page bytes');
  assert.equal(JSON.parse(files.get('pageFiles/pageFiles-1.json'))[0].ref,pageRef);
  assert.equal(JSON.parse(files.get('issues/issues-1.json'))[0].title,'Backup ticket');
  assert.equal(JSON.parse(files.get('members/members-1.json')).length,3);
  assert.doesNotMatch(files.get('members/members-1.json').toString(),/password|verification_hash|salt/);
  await mode('Active',archivedAdmin);
  assert.equal((await row()).delete_at,null);
  await login(member);
  await mode('Archive',admin);
  assert.ok(Math.abs((await row()).delete_at-threeMonthsAfter(Date.now()))<5000);
  // Archiving the same workspace again succeeds and keeps its deadline and reminder schedule.
  const archivedRow=await row();
  await mode('Archive',admin);
  assert.deepEqual(await row(),archivedRow);
  assert.equal((await json('PATCH',path+'/lifecycle',{status:'Active'},admin,400)).error,
    'Provide the lifecycleId from the project settings or workspace list.');
  assert.equal((await row()).delete_at,archivedRow.delete_at);
  // An unanswered handover request goes with the project.
  await db.prepare('INSERT INTO admin_handovers(workspace,from_user,to_user,created) SELECT workspace,min(id),max(id),? FROM users WHERE workspace=? GROUP BY workspace').bind(now,project).run();
  await db.prepare('UPDATE workspace_lifecycle SET check_at=?,delete_at=? WHERE workspace=?').bind(now,now,project).run();
  await json('GET','issues/'+issue.id,undefined,archivedAdmin,401);
  await mode('Active',admin,401);
  // An R2 outage cannot discard the only copy of the object key.
  await maintainProjects({DB:db,BUCKET:{list:options=>bucket.list(options),delete:async()=>{throw Error('simulated R2 outage');}}},now);
  assert.ok(await db.prepare('SELECT id FROM pending_uploads WHERE id=? AND expires=0').bind(file).first());
  assert.ok(await bucket.head(file));
  await tick(now+3600000);await tick(now+3600000);
  assert.equal(await row(),null);
  assert.equal(await bucket.head(file),null);
  assert.equal(await bucket.head(pageKey),null);
  for(const name of ['issues','users','project_reviews','workspace_codes','workspace_limits','workspace_work_areas','admin_handovers','knowledge_pages','knowledge_shares']){
    assert.equal(await db.prepare('SELECT 1 FROM '+name+' WHERE workspace=?').bind(project).first(),null);
  }
  for(const name of ['knowledge_comments','knowledge_notifications','knowledge_reactions','knowledge_readers','knowledge_labels']){
    assert.equal(await db.prepare('SELECT 1 FROM '+name+' WHERE page_id=?').bind(page.id).first(),null);
  }
  assert.equal((await json('GET','session?workspace='+project)).workspace,null);
  assert.equal((await json('GET','issues/17?workspace=uat',undefined,owner)).title,'Existing UAT ticket');
  assert.equal(await db.prepare("SELECT 1 FROM workspace_lifecycle WHERE workspace='issue-tracker'").first(),null);
  const damaged=Buffer.from(savedTar);
  damaged[damaged.indexOf(bytes)]^=1;
  assert.equal((await restore(damaged)).status,400);
  assert.equal(await row(),null);
  // The checksum is self-attested, so an edited archive can pass it. Restore still refuses values
  // the write paths would reject, and IDs beyond what this site has issued.
  const resign=(tar,from,to)=>{
    const copy=Buffer.from(tar), at=copy.indexOf(from);
    assert.ok(at>=0);assert.equal(from.length,to.length);
    copy.write(to,at);
    const integrity=JSON.parse(readTar(copy).get('integrity.json'));
    copy.write(createHash('sha256').update(copy.subarray(0,integrity.length)).digest('hex'),copy.indexOf(integrity.sha256));
    return copy;
  };
  assert.equal((await restore(resign(savedTar,'"digest_zone": "UTC"','"digest_zone": "Mar"'))).status,400);
  // Assignment roles must be a JSON list, as the write path requires.
  assert.equal((await restore(resign(savedTar,'"assignment_roles": "[]"','"assignment_roles": "{}"'))).status,400);
  assert.equal((await restore(resign(savedTar,'"first_admin": 1','"first_admin": 2'))).status,400);
  // Settings and issues follow the ranges their forms enforce.
  for(const [from,to] of [['"video_mib": 20','"video_mib": 99'],['"unresolved_days": 30','"unresolved_days": -3'],
    ['"reporter_digest_hour": -1','"reporter_digest_hour": 24'],['"password_min_length": 10','"password_min_length": -1'],
    ['"password_require_upper": 0','"password_require_upper": 2'],['"priority": "Medium"','"priority": "Urgent"'],
    ['"status": "Open"','"status": "    "']])
    assert.equal((await restore(resign(savedTar,from,to))).status,400,to);
  // A link needs a known kind, one direction and two issues of this archive.
  assert.equal((await restore(resign(savedTar,'"kind": "blocks"','"kind": "blockz"'))).status,400);
  assert.equal((await restore(resign(savedTar,'"kind": "decision"','"kind": "unknown!"'))).status,400);
  assert.equal((await restore(resign(savedTar,'"reaction": "like"','"reaction": "oops"'))).status,400);
  assert.equal((await restore(resign(savedTar,'"read_version": 2','"read_version": 9'))).status,400);
  const parent=id=>'"parent_id": "'+id+'"';
  for(const invalid of ['0'.repeat(32),reply.id,deleted.id])
    assert.equal((await restore(resign(savedTar,parent(comment.id),parent(invalid)))).status,400);
  // An unknown visibility must not restore an internal page as an open one.
  assert.equal((await restore(resign(savedTar,'"visibility": "admins"','"visibility": "owners"'))).status,400);
  assert.equal((await restore(resign(savedTar,'"page_id": "'+page.id+'"','"page_id": "'+'0'.repeat(32)+'"'))).status,400);
  const [{source,target}]=linksBefore, pair=(a,b)=>`"source": ${a},\n    "target": ${b}`;
  assert.equal((await restore(resign(savedTar,pair(source,target),pair(target,source)))).status,400);
  assert.equal(String(source).length,String(source-1).length);
  assert.equal((await restore(resign(savedTar,pair(source,target),pair(source-1,target)))).status,400);
  assert.equal(await row(),null);
  const eventSequence=await db.prepare("SELECT seq FROM sqlite_sequence WHERE name='events'").first('seq');
  await db.prepare("UPDATE sqlite_sequence SET seq=1 WHERE name='events'").run();
  assert.equal((await restore(savedTar)).status,400);
  await db.prepare("UPDATE sqlite_sequence SET seq=? WHERE name='events'").bind(eventSequence).run();
  assert.equal(await row(),null);
  const recovered=await restore(savedTar);
  assert.equal(recovered.status,201,await recovered.text());
  assert.deepEqual((await db.prepare('SELECT id FROM users WHERE workspace=? AND first_admin=1').bind(project).all()).results,
    [{id:JSON.parse(files.get('members/members-1.json')).find(member=>member.first_admin===1).id}]);
  assert.equal(await db.prepare("SELECT report FROM project_reviews WHERE workspace=? AND fingerprint='pending-claim'").bind(project).first('report'),null);
  // Restored fix counts keep their numbers but are not mailed long after the fact.
  assert.deepEqual(await db.prepare(`SELECT fixed_count,retry_at FROM reporter_fix_days WHERE day='2020-01-01'
    AND reporter_id IN (SELECT id FROM users WHERE workspace=?)`).bind(project).first(),{fixed_count:1,retry_at:null});
  assert.equal((await row()).delete_at,null);
  assert.equal((await restore(savedTar)).status,409);
  assert.deepEqual((await json('GET',path+'/issues',undefined,owner)).items.map(item=>item.title),['Linked ticket','Backup ticket']);
  assert.deepEqual(await savedLinks(),linksBefore);
  assert.equal(await db.prepare('SELECT body FROM knowledge_history WHERE page_id=?').bind(page.id).first('body'),'First draft');
  assert.deepEqual((await db.prepare(`SELECT version,visibility FROM knowledge_history WHERE page_id=?1
    UNION ALL SELECT version,visibility FROM knowledge_pages WHERE id=?1 ORDER BY version`).bind(internal.id).all()).results,
    [{version:1,visibility:'admins'},{version:2,visibility:'members'},{version:3,visibility:'admins'}]);
  assert.ok(!savedTar.includes(published.token));
  await json('POST','shared-knowledge',{token:published.token},undefined,404);
  assert.equal(await db.prepare('SELECT token FROM knowledge_shares WHERE workspace=?').bind(project).first(),null);
  assert.equal(await db.prepare('SELECT source FROM knowledge_links WHERE page_id=?').bind(page.id).first('source'),-1);
  assert.equal(await db.prepare('SELECT read_version FROM knowledge_readers WHERE page_id=?').bind(page.id).first('read_version'),2);
  assert.equal(await db.prepare('SELECT label FROM knowledge_labels WHERE page_id=?').bind(page.id).first('label'),'Operations');
  assert.equal(await db.prepare('SELECT reaction FROM knowledge_reactions WHERE page_id=?').bind(page.id).first('reaction'),'like');
  const storedMessage=id=>db.prepare('SELECT * FROM knowledge_comments WHERE page_id=? AND id=?').bind(page.id,id).first();
  const restoredComment=await storedMessage(comment.id);
  assert.equal(await db.prepare('SELECT 1 FROM knowledge_notifications WHERE page_id=?').bind(page.id).first(),null);
  assert.equal(restoredComment.author_id,comment.author_id);
  assert.equal(restoredComment.created,comment.created);
  assert.deepEqual(JSON.parse(restoredComment.anchor),comment.anchor);
  const restoredReply=await storedMessage(reply.id);
  assert.equal(restoredReply.parent_id,comment.id);
  assert.equal(restoredReply.author_id,reply.author_id);
  assert.equal(restoredReply.created,reply.created);
  assert.equal(restoredReply.comment,'Confirmed');
  assert.equal((await storedMessage(deleted.id)).comment,null);
  assert.equal((await storedMessage(surviving.id)).parent_id,deleted.id);
  const restoredPageKey=await db.prepare('SELECT id FROM knowledge_files WHERE page_id=? AND ref=?').bind(page.id,pageRef).first('id');
  assert.notEqual(restoredPageKey,pageKey);
  assert.equal(await (await bucket.get(restoredPageKey)).text(),'page bytes');
  const cleanup=path+'/attachments';
  const listed=(await json('GET',cleanup,undefined,owner)).items.find(file=>file.id===restoredPageKey);
  assert.equal(listed.number,null);
  assert.equal(listed.name,'page.txt');
  await json('DELETE',cleanup+'/'+restoredPageKey,undefined,owner);
  assert.equal(await bucket.head(restoredPageKey),null);
  const restoredFile=await db.prepare('SELECT f.id FROM files f JOIN issues i ON i.id=f.issue_id WHERE i.workspace=?').bind(project).first('id');
  assert.equal(await (await bucket.get(restoredFile)).text(),bytes);
  await login(lead,401);
  async function expireRestoredProject(){
    await db.prepare('UPDATE workspace_lifecycle SET check_at=?,delete_at=? WHERE workspace=?').bind(now,now,project).run();
    await tick(now+3600000);await tick(now+3600000);
    assert.equal(await row(),null);
  }
  await expireRestoredProject();
  // Replay an archive made before threads. The original message and quote
  // survive as a top-level comment, ready to receive new replies.
  let legacy=resign(liveTar,'"formatVersion": 20','"formatVersion": 17');
  for(const field of ['"parent_id": null,','"knowledge_mail": null,']){
    while(legacy.includes(field))legacy=resign(legacy,field,' '.repeat(field.length));
  }
  const previous=await restore(legacy);
  assert.equal(previous.status,201,await previous.text());
  assert.deepEqual(await storedMessage(comment.id),restoredComment);

  // Previous versions are full copies. A busy library exceeds the 12 MiB limit for other records.
  const versions=21, busyPages=34, longBody='# 多语言\n'.padEnd(20000,'Long page. ');
  const busy=n=>'b'.repeat(30)+String(n).padStart(2,'0');
  await db.prepare(`INSERT INTO knowledge_pages(id,workspace,author_id,created,version,title,folder,kind,body,archived,editor_id,updated,visibility)
    SELECT p.value,?1,u.id,?2,?3,'Busy page','','note',?4,0,u.id,?2,'members'
    FROM json_each(?5) p JOIN (SELECT min(id) AS id FROM users WHERE workspace=?1) u`)
    .bind(project,now,versions,versions+longBody,JSON.stringify(Array.from({length:busyPages},(_,i)=>busy(i)))).run();
  await db.prepare(`INSERT INTO knowledge_history(page_id,version,title,folder,kind,body,archived,editor_id,updated,visibility)
    SELECT p.id,v.value,p.title,p.folder,p.kind,v.value||?,0,p.editor_id,p.updated,p.visibility
    FROM knowledge_pages p, json_each(?) v WHERE p.title='Busy page'`)
    .bind(longBody,JSON.stringify(Array.from({length:versions-1},(_,i)=>i+1))).run();
  const largeExport=await exported(owner);
  assert.equal(largeExport.status,200);
  const largeTar=Buffer.from(await largeExport.arrayBuffer());
  assert.ok([...readTar(largeTar)].reduce((sum,[name,data])=>sum+(name.startsWith('pageHistory/')?data.length:0),0)>12*1024**2);
  await expireRestoredProject();
  const stagedText=()=>db.prepare(`SELECT (SELECT count(*) FROM project_export_runs WHERE workspace LIKE ':restore:%')
    +(SELECT count(*) FROM project_export_rows WHERE section IN ('knowledge','pageHistory')) AS n`).first('n');
  // A refusal after the text was staged leaves neither pages nor staged text behind.
  const damagedLarge=Buffer.from(largeTar);
  damagedLarge[damagedLarge.lastIndexOf('Long page.')]^=1;
  assert.equal((await restore(damagedLarge)).status,400);
  assert.equal(await row(),null);
  assert.equal(await stagedText(),0);
  const large=await restore(largeTar);
  assert.equal(large.status,201,await large.text());
  assert.equal(await stagedText(),0);
  const copies=busyPages*(versions-1);
  assert.deepEqual(await db.prepare(`SELECT count(*) AS n,count(DISTINCT page_id) AS pages,sum(body=version||?) AS exact
    FROM knowledge_history WHERE title='Busy page'`).bind(longBody).first(),{n:copies,pages:busyPages,exact:copies});
  assert.equal(await db.prepare('SELECT body FROM knowledge_pages WHERE id=?').bind(busy(7)).first('body'),versions+longBody);
  await expireRestoredProject();
  const createAgain=()=>json('POST','workspaces',{code:project,name:'Reuse test',admin:lead},owner,201);
  await createAgain();
  const newId=(await row()).id;
  const backup=actor=>call(path+'/export?housekeeping='+newId,{headers:{Authorization:'Bearer '+actor}});
  const erase=(receipt,actor,status)=>json('POST',path+'/housekeeping',{receipt},actor,status);
  const getReceipt=async()=>{
    const response=await backup(owner);
    assert.equal(response.status,200);
    const archive=Buffer.from(await response.arrayBuffer());
    const integrity=JSON.parse(readTar(archive).get('integrity.json'));
    assert.equal(integrity.length,archive.length-2048);
    return integrity.housekeepingReceipt;
  };
  const newAdmin=await login(lead);
  assert.equal((await backup(newAdmin)).status,403);
  await erase(crypto.randomUUID(),owner,409);
  await json('POST','workspaces/uat/housekeeping',{receipt:crypto.randomUUID()},owner,403);
  const stale=await getReceipt();
  await erase(stale,newAdmin,403);
  await json('POST',path+'/members',member,owner,201);
  await erase(stale,owner,409);
  // Removing a comment changes the recovery copy without changing the article.
  const article=await json('POST','knowledge',{title:'Guide',body:'Instructions'},newAdmin,201);
  const discussion='knowledge/'+article.id+'/comments';
  const note=await json('POST',discussion,{version:1,comment:'Remove me'},newAdmin,201);
  const withNote=await getReceipt();
  await json('DELETE',discussion+'/'+note.comment.id,{version:1},newAdmin);
  await erase(withNote,owner,409);
  await mode('Archive',owner);
  // A milestone email that is being sent leaves its lease out of the download.
  const milestone=days=>db.prepare(`INSERT INTO deadline_emails(user_id,deadline,days,retry_at)
    SELECT id,'2030-02-01',?,? FROM users WHERE workspace=? ORDER BY id LIMIT 1`).bind(days,Date.now()+600000,project).run();
  await milestone(7);
  const receipt=await getReceipt();
  await db.prepare('UPDATE deadline_emails SET retry_at=NULL WHERE user_id IN (SELECT id FROM users WHERE workspace=?)').bind(project).run();
  await milestone(1);
  // A scheduled digest run updating its delivery records doesn't invalidate the download.
  await db.prepare("UPDATE users SET digest_day='2030-01-01',digest_retry=1 WHERE workspace=?").bind(project).run();
  await erase(receipt,owner,200);
  assert.equal(await row(),null);
  await createAgain();
  await erase(stale,owner,409);
  const replacement=(await row()).id;
  assert.notEqual(replacement,newId);
  const archiveSelection=lifecycleId=>json('PATCH',path+'/lifecycle',{status:'Archive',lifecycleId},owner,409);
  await archiveSelection(newId);
  assert.equal((await row()).delete_at,null);
  // An earlier code can still resolve to the same project after a rename.
  await db.prepare("UPDATE workspaces SET current_code='archive-renamed' WHERE code=?").bind(project).run();
  await archiveSelection(replacement);
  assert.equal((await row()).delete_at,null);
  assert.equal(new Date(threeMonthsAfter(Date.UTC(2023,10,30))).toISOString(),'2024-02-29T00:00:00.000Z');
}
