import {cancelPendingUploads,uploadLeaseMs,uploadMetadata} from './attachment-recovery.mjs';

export function jpegName(name) {
  return (name.replace(/\.[^.]*$/u,'').slice(0,176)||'image')+'.jpg';
}

export function bmpSignature(bytes) {
  return bytes[0]===0x42 && bytes[1]===0x4d;
}

// Keep object keys immutable for downloads and active export snapshots. Stage
// the JPEG under a fresh lease, then publish all metadata in one transaction.
async function replaceBmp(env,file,jpeg) {
  const db=env.DB, id=crypto.randomUUID();
  const lease=await db.prepare(`INSERT INTO pending_uploads(id,workspace,expires)
    SELECT ?,i.workspace,? FROM files f JOIN issues i ON i.id=f.issue_id WHERE f.id=?`)
    .bind(id,Date.now()+uploadLeaseMs,file.id).run();
  if(!lease.meta.changes) return;
  try {
    await env.BUCKET.put(id,jpeg.buffer,{customMetadata:uploadMetadata});
    const published=await db.batch([
      db.prepare(`UPDATE files SET id=?,bmp_source_id=id,name=?,type='image/jpeg',size=?,bmp_scan_at=NULL
        WHERE id=? AND EXISTS (SELECT 1 FROM pending_uploads WHERE id=? AND expires>unixepoch('subsec')*1000)
        AND (?<=size OR NOT EXISTS (SELECT 1 FROM issues i JOIN workspace_limits l ON l.workspace=i.workspace
          WHERE i.id=files.issue_id AND l.storage_mib IS NOT NULL AND
          (SELECT SUM(f.size) FROM files f JOIN issues j ON j.id=f.issue_id WHERE j.workspace=i.workspace)
            +?-files.size>l.storage_mib*1048576))`)
        .bind(id,jpegName(file.name),jpeg.length,file.id,id,jpeg.length,jpeg.length),
      db.prepare('INSERT INTO file_thumbnails(file_id) SELECT id FROM files WHERE id=?').bind(id),
      db.prepare(`INSERT INTO pending_uploads(id,workspace,expires)
        SELECT f.bmp_source_id,i.workspace,0 FROM files f JOIN issues i ON i.id=f.issue_id WHERE f.id=?`).bind(id),
      db.prepare('DELETE FROM pending_uploads WHERE id=? AND EXISTS (SELECT 1 FROM files WHERE id=?)').bind(id,id),
    ]);
    if(!published[0].meta.changes) await cancelPendingUploads(env,[id]);
  } catch(error) {
    await cancelPendingUploads(env,[id]);
    throw error;
  }
}

// Returns true once the BMP is replaced. False means the file is not an
// eligible BMP, or its stored object is gone or no longer matches its size.
async function convertBmp(env,file,convert) {
  const prefix=await env.BUCKET.get(file.id,{range:{offset:0,length:2}});
  if(!prefix) return false;
  if(!bmpSignature(new Uint8Array(await new Response(prefix.body).arrayBuffer())) || file.size>5*1024*1024) return false;
  const original=await env.BUCKET.get(file.id);
  if(!original) return false;
  const bytes=new Uint8Array(await new Response(original.body).arrayBuffer());
  if(bytes.length!==file.size) return false;
  const jpeg=convert(bytes);
  if(!jpeg) return false;
  await replaceBmp(env,file,jpeg);
  return true;
}

export async function backfillBmps(env,convert) {
  const db=env.DB, now=Date.now();
  // Older uploaders stored arbitrary file types as octet-stream. A two-byte
  // range identifies candidates without downloading every document in full.
  const {results}=await db.prepare(`UPDATE files SET bmp_scan_at=? WHERE id IN
    (SELECT id FROM files WHERE bmp_scan_at<=? AND type NOT IN ('image/jpeg','image/png','image/webp','video/mp4','video/webm')
     ORDER BY bmp_scan_at LIMIT 4) RETURNING id,name,size`).bind(now+uploadLeaseMs,now).all();
  for(const file of results){
    try {
      if(await convertBmp(env,file,convert)) continue;
      // Finish the scan. A missing object would otherwise be rechecked every hour.
      await db.prepare('UPDATE files SET bmp_scan_at=NULL WHERE id=?').bind(file.id).run();
    } catch {
      // The claim above holds this file until the lease ends. Carry on with the rest.
      console.error('BMP conversion unavailable, queued for retry');
    }
  }
}
