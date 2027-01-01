import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {api} from '../server/api.mjs';
import {createTrafficArchive,expireTraffic} from '../server/traffic-archive.mjs';
import {gunzipSync} from 'node:zlib';
import {legacyAttachmentInventory,reclaimPendingUploads,reconcileLateUploads,uploadMetadata} from '../server/attachment-recovery.mjs';

export async function verifyAttachmentRecovery({db,bucket,call}) {
  const workspace='upload-recovery', now=Date.now(), day=86400000;
  const sql=(q,...args)=>db.prepare(q).bind(...args);
  const env={DB:db,BUCKET:bucket};
  const request=call??((path,init)=>api(new Request('http://local/api/'+path,init),env));
  await sql("INSERT INTO workspaces(code,name,created) VALUES(?,'Upload verification',?)",workspace,now).run();
  async function principal(name) {
    const actor=await sql("INSERT INTO users(workspace,name,email,password,salt,role,created) VALUES(?,?,?,'','','admin',?) RETURNING id",
      workspace,name,name.toLowerCase()+'@example.org',now).first('id');
    const token=randomBytes(32).toString('hex');
    await sql("INSERT INTO sessions(token,user_id,expires,kind) VALUES(?,?,?,'api')",createHash('sha256').update(token).digest('hex'),actor,now+day).run();
    return {actor,token};
  }
  const first=await principal('Upload Tester'), second=await principal('Other Tester');
  async function post(report=first,contents='sample') {
    const body=new FormData();
    body.set('title','Attachment recovery'); body.set('description','Exercise staged attachments.');
    body.set('idempotency_key','client-retry');
    body.append('files',new Blob([contents],{type:'text/plain'}),'evidence.txt');
    const req=new Request('http://local/api/issues',{method:'POST',body,headers:{authorization:'Bearer '+report.token}});
    const bytes=await req.arrayBuffer();
    return request('issues',{method:'POST',body:bytes,headers:{
      authorization:'Bearer '+report.token,'content-type':req.headers.get('content-type'),'content-length':String(bytes.byteLength),
    }});
  }
  const responses=await Promise.all([post(),post()]);
  const documents=await Promise.all(responses.map(response=>response.json()));
  assert.deepEqual(responses.map(response=>response.status).sort(),[200,201],JSON.stringify(documents));
  assert.deepEqual(documents[0],documents[1]);
  assert.equal(documents[0].attachment_count,1);
  assert.equal((await post(first,'unsame')).status,409,'A different file with the same name and size conflicts');
  assert.equal((await post(second)).status,201,'Submission keys are scoped to the actor');
  const {fileId,id}=await sql('SELECT f.id AS fileId,i.id FROM files f JOIN issues i ON i.id=f.issue_id WHERE i.reporter_id=?',first.actor).first();
  assert.equal(await sql('SELECT COUNT(*) AS n FROM events WHERE issue_id=?',id).first('n'),1);
  assert.equal(await sql('SELECT COUNT(*) AS n FROM files WHERE issue_id=?',id).first('n'),1);
  assert.equal(await sql('SELECT COUNT(*) AS n FROM pending_uploads WHERE workspace=?',workspace).first('n'),0);
  assert.equal(await (await bucket.get(fileId)).text(),'sample');

  const legacy=await sql("INSERT INTO issues(workspace,ref,title,description,priority,area,status,reporter_id,created,updated,version) VALUES(?,?,'Legacy','Original issue','Low','General','Open',?,?,?,1) RETURNING id",
    workspace,crypto.randomUUID(),first.actor,now,now).first('id');
  const jsonReq=(path,method,body,key)=>request(path,{method,
    headers:{authorization:'Bearer '+first.token,'content-type':'application/json',...(key?{'Idempotency-Key':key}:{})},
    body:JSON.stringify(body)});
  assert.equal((await jsonReq('issues/'+legacy+'/comments','POST',{version:1,comment:'Legacy public number'})).status,200);
  const payload={title:'Next number',description:'Follow the legacy sequence'};
  const created=await jsonReq('issues','POST',payload,'next');
  const next=await created.json();
  assert.equal(created.status,201,JSON.stringify(next));
  assert.equal(next.id,legacy+1);
  assert.equal((await jsonReq('issues/'+next.id,'PATCH',{status:'In progress',version:1})).status,200);
  const replay=await jsonReq('issues','POST',payload,'next');
  assert.equal(replay.status,200);
  assert.deepEqual(await replay.json(),next,'An edit after creation does not change the replay result');

  // A cancelled worker leaves a lease. Maintenance first fences expired leases
  // and retains objects referenced by an ongoing export even after removal.
  const lease=async(key,expires)=>{
    await sql('INSERT INTO pending_uploads(id,workspace,expires) VALUES(?,?,?)',key,workspace,expires).run();
    await bucket.put(key,'staged',{customMetadata:uploadMetadata});
  };
  await lease('interrupted-upload',now-1); await lease('active-upload',now+day);
  await sql('INSERT INTO project_export_runs(id,workspace,expires) VALUES(?,?,?)','recovery-test-run',workspace,now+day).run();
  await sql("INSERT INTO project_export_rows(run_id,section,sequence,payload,object_key) VALUES(?,'files',1,'{}',?)",'recovery-test-run',fileId).run();
  const previewKey='thumbnails/'+fileId+'.jpg';
  await bucket.put(previewKey,'preview',{customMetadata:{trackerThumbnailOf:fileId}});
  await sql('DELETE FROM files WHERE id=?',fileId).run();
  await reclaimPendingUploads(env,now);
  assert.equal(await bucket.head('interrupted-upload'),null);
  assert.ok(await bucket.head('active-upload'));
  assert.ok(await bucket.head(fileId));
  await sql('DELETE FROM project_export_runs WHERE id=?','recovery-test-run').run();
  await reclaimPendingUploads(env,now,[fileId]);
  assert.equal(await bucket.head(fileId),null);
  assert.equal(await bucket.head(previewKey),null);

  // Simulate an R2 write finally arriving after the first expiry sweep.
  await bucket.put('interrupted-upload','late',{customMetadata:uploadMetadata});
  await bucket.put(previewKey,'late preview',{customMetadata:{trackerThumbnailOf:fileId}});
  await bucket.put('unmanaged-control','outside the attachment namespace');
  await sql("UPDATE attachment_scan SET cursor='', next_at=0 WHERE id=1").run();
  do {
    await reconcileLateUploads(env,now+2*day);
  } while(await sql("SELECT 1 FROM attachment_scan WHERE id=1 AND cursor<>''").first());
  assert.equal(await bucket.head('interrupted-upload'),null);
  assert.equal(await bucket.head(previewKey),null);
  assert.ok(await bucket.head('unmanaged-control'));
  assert.ok(await bucket.head('active-upload'));

  const candidate=crypto.randomUUID(),staged=crypto.randomUUID(),pinned=crypto.randomUUID(),tagged=crypto.randomUUID(),unrelated=crypto.randomUUID();
  const live=await sql('SELECT f.id FROM files f JOIN issues i ON i.id=f.issue_id WHERE i.reporter_id=?',second.actor).first('id');
  for(const key of [candidate,staged,pinned,live])await bucket.put(key,'legacy object');
  await bucket.put(tagged,'post-upgrade object',{customMetadata:uploadMetadata});
  await bucket.put(unrelated,'another application',{customMetadata:{source:'test'}});
  await sql('INSERT INTO pending_uploads(id,workspace,expires) VALUES(?,?,?)',staged,workspace,now+day).run();
  await sql('INSERT INTO project_export_runs(id,workspace,expires) VALUES(?,?,?)','legacy-inventory-run',workspace,now+day).run();
  await sql("INSERT INTO project_export_rows(run_id,section,sequence,payload,object_key) VALUES(?,'files',1,'{}',?)",'legacy-inventory-run',pinned).run();
  const readOnly={BUCKET:{list:options=>bucket.list(options)},DB:{prepare:query=>{
    assert.match(query,/^SELECT /);
    return db.prepare(query);
  }}};
  async function inventory(when){
    const found=[]; let cursor;
    do{
      const {items,nextCursor}=await legacyAttachmentInventory(readOnly,when,cursor);
      found.push(...items.map(i=>i.key)); cursor=nextCursor;
    }while(cursor);
    return found;
  }
  assert.ok(!(await inventory(now)).includes(candidate),'Skip newly uploaded objects');
  const aged=await inventory(now+8*day);
  assert.ok(aged.includes(candidate));
  for(const key of [staged,pinned,live,tagged,unrelated,'unmanaged-control'])assert.ok(!aged.includes(key));
  assert.ok(await bucket.head(candidate),'Inventory never deletes untagged objects');

  const owner=await sql("SELECT id FROM users WHERE workspace='issue-tracker' AND role='admin' AND blocked=0 AND pending=0 LIMIT 1").first('id')
    ?? await sql("INSERT INTO users(workspace,name,email,password,salt,role,created) VALUES('issue-tracker','Inventory Owner','inventory@example.org','','','admin',?) RETURNING id",now).first('id');
  async function session(actor){
    const token=randomBytes(32).toString('hex');
    await sql("INSERT INTO sessions(token,user_id,expires,kind) VALUES(?,?,?,'browser')",createHash('sha256').update(token).digest('hex'),actor,now+day).run();
    return token;
  }
  const ownerSession=await session(owner),projectSession=await session(first.actor);
  const inspection=(headers,query='')=>request('admin/storage/legacy-inventory'+query,{headers});
  assert.equal((await inspection({})).status,401);
  assert.equal((await inspection({cookie:'it_session_'+workspace+'='+projectSession},'?workspace='+workspace)).status,403);
  assert.equal((await inspection({authorization:'Bearer '+ownerSession})).status,403);
  assert.equal((await inspection({cookie:'it_session='+ownerSession})).status,200);
  assert.equal((await inspection({cookie:'it_session='+ownerSession},'?cursor=')).status,400);
  const tasks=[],queue=createTrafficArchive(async()=>{});
  const ctx={waitUntil:pending=>tasks.push(pending)};
  const records=[{event:'http.access',status:200},{event:'http.access',status:403}];
  for(const record of records)queue(bucket,ctx,record);
  await Promise.all(tasks);
  const [stored]=(await bucket.list({prefix:'!traffic/v1/'})).objects;
  const dayKey=stored.key.split('/')[2];
  const ownerHeaders={cookie:'it_session='+ownerSession};
  const logs=(query,headers=ownerHeaders)=>request('admin/traffic-logs?'+query,{headers});
  assert.equal((await logs('',{})).status,401);
  assert.equal((await logs('workspace='+workspace,{cookie:'it_session_'+workspace+'='+projectSession})).status,403);
  assert.equal((await logs('',{authorization:'Bearer '+ownerSession})).status,403);
  assert.equal((await logs('date=2026-02-31')).status,400);
  assert.equal((await logs('file=../'+candidate)).status,400);
  const list=await logs('date='+dayKey);
  assert.equal(list.status,200);
  const {items}=await list.json();
  assert.deepEqual(items.map(item=>item.file),[stored.key.slice('!traffic/v1/'.length)]);
  const hour=items[0].file.slice(11,13);
  const view='records=1&date='+dayKey+'&hour='+hour;
  assert.equal((await logs(view,{})).status,401);
  assert.equal((await logs(view+'&workspace='+workspace,{cookie:'it_session_'+workspace+'='+projectSession})).status,403);
  assert.equal((await logs(view,{authorization:'Bearer '+ownerSession})).status,403);
  assert.equal((await logs('records=1&hour=24')).status,400);
  const rows=await logs(view);
  assert.match(rows.headers.get('Cache-Control'),/no-store/);
  assert.deepEqual(await rows.json(),{date:dayKey,records,nextCursor:null});
  assert.deepEqual((await (await logs('records=1&date='+dayKey+'&hour='+(hour==='00'?'01':'00'))).json()).records,[]);
  const scope='date='+dayKey+'&hour='+hour;
  const manifest=await logs(scope+'&manifest=1');
  const names=[items[0].file.slice(11)];
  assert.deepEqual(await manifest.json(),{date:dayKey,files:names,nextCursor:null});
  const batches=scope+'&batches='+names[0];
  assert.equal((await logs(batches,{})).status,401);
  assert.equal((await logs(batches+'&workspace='+workspace,{cookie:'it_session_'+workspace+'='+projectSession})).status,403);
  assert.equal((await logs(batches,{authorization:'Bearer '+ownerSession})).status,403);
  assert.equal((await logs(scope+'&batches=../'+candidate)).status,400);
  const selection=await logs(batches);
  assert.match(selection.headers.get('Cache-Control'),/no-store/);
  assert.deepEqual(await selection.json(),{date:dayKey,records});
  const download='file='+encodeURIComponent(items[0].file);
  assert.equal((await logs(download,{})).status,401);
  const file=await logs(download);
  assert.equal(file.status,200);
  assert.match(file.headers.get('Cache-Control'),/no-store/);
  assert.deepEqual(gunzipSync(await file.arrayBuffer()).toString().trim().split('\n').map(line=>JSON.parse(line)),records);
  await expireTraffic(bucket,stored.uploaded.getTime()+31*day-1);
  assert.ok(await bucket.head(stored.key));
  await expireTraffic(bucket,stored.uploaded.getTime()+31*day);
  assert.equal(await bucket.head(stored.key),null);
  assert.equal((await logs(download)).status,404);
  assert.deepEqual((await (await logs(batches)).json()).records,[]);
  assert.ok(await bucket.head(candidate));
  console.log('Passed: batched traffic archive, owner-only download and isolated 31-day expiry.');
  console.log('Passed: concurrent issue retries, evidence deduplication, legacy numbering, upload lease expiry, late R2 writes and export retention.');
}
