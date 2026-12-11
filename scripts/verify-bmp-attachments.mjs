import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {imageSize} from 'image-size';
import {reclaimPendingUploads} from '../server/attachment-recovery.mjs';

// 24-bit Windows BMP, with a row width already aligned to a four-byte boundary.
function bitmap() {
  const width=640,height=40,bytes=Buffer.alloc(54+width*height*3);
  bytes.write('BM');
  bytes.writeUInt32LE(bytes.length,2);
  bytes.writeUInt32LE(54,10);
  bytes.writeUInt32LE(40,14);
  bytes.writeInt32LE(width,18);
  bytes.writeInt32LE(height,22);
  bytes.writeUInt16LE(1,26);
  bytes.writeUInt16LE(24,28);
  bytes.fill(180,54);
  return bytes;
}

export async function verifyBmpAttachments({db,bucket,call,token}) {
  const bmp=bitmap(), form=new FormData(), headers={authorization:'Bearer '+token};
  form.set('title','Bitmap attachments');form.set('description','Verify conversion.');
  form.append('files',new Blob([bmp],{type:'image/bmp'}),'map.BMP');
  const request=new Request('http://localhost/',{method:'POST',body:form});
  const created=await call('issues',{method:'POST',headers:{...headers,'content-type':request.headers.get('content-type')},body:await request.arrayBuffer()});
  assert.equal(created.status,201);
  const {id}=await created.json();
  const detail=async()=>await (await call('issues/'+id,{headers})).json();
  const [fresh]=(await detail()).files;
  assert.equal(fresh.name,'map.jpg');
  assert.equal(fresh.type,'image/jpeg');
  assert.ok(fresh.size<bmp.length);
  const stored=Buffer.from(await (await bucket.get(fresh.id)).arrayBuffer());
  assert.equal(fresh.size,stored.length);
  assert.deepEqual(imageSize(stored),{type:'jpg',width:640,height:40});

  // Before this feature, file type and extension could both be missing.
  const old=randomUUID(), issue=await db.prepare('SELECT issue_id FROM files WHERE id=?').bind(fresh.id).first('issue_id');
  await bucket.put(old,bmp);
  await db.prepare("INSERT INTO files(id,issue_id,name,type,size,event_version,bmp_scan_at) VALUES(?,?,'evidence','application/octet-stream',?,1,-1)")
    .bind(old,issue,bmp.length).run();
  const run=randomUUID();
  await db.prepare("INSERT INTO project_export_runs(id,workspace,expires) VALUES(?,'bitmap-export',?)")
    .bind(run,Date.now()+60000).run();
  await db.prepare("INSERT INTO project_export_rows(run_id,section,sequence,payload,object_key) VALUES(?,'files',1,'{}',?)")
    .bind(run,old).run();
  const backfill=()=>call('test-maintenance',{headers:{'x-test-job':'bmps'}});
  await Promise.all([backfill(),backfill()]);
  const files=(await detail()).files;
  assert.equal(files.length,2);
  const converted=files.find(f=>f.name==='evidence.jpg');
  assert.equal(converted.size,stored.length);
  assert.equal(converted.type,'image/jpeg');
  const preview=await call('files/'+converted.id+'/thumbnail',{headers});
  assert.deepEqual(imageSize(new Uint8Array(await preview.arrayBuffer())),{type:'jpg',width:512,height:32});

  await reclaimPendingUploads({DB:db,BUCKET:bucket},Date.now(),[old]);
  assert.deepEqual(Buffer.from(await (await bucket.get(old)).arrayBuffer()),bmp);
  await db.prepare('DELETE FROM project_export_runs WHERE id=?').bind(run).run();
  await reclaimPendingUploads({DB:db,BUCKET:bucket},Date.now(),[old]);
  assert.equal(await bucket.get(old),null);
  assert.deepEqual(Buffer.from(await (await call('files/'+old,{headers})).arrayBuffer()),stored);
}
