export const thumbnailKey=id=>'thumbnails/'+id+'.jpg';

export async function thumbnail(env,id,render) {
  const db=env.DB, bucket=env.BUCKET, key=thumbnailKey(id);
  const row=await db.prepare('SELECT preview,size_bytes,retry_at FROM file_thumbnails WHERE file_id=?').bind(id).first();
  if(!row) return null;
  if(row.preview===null && row.size_bytes!==null){
    if(!row.size_bytes) return null; // The original could not be decoded.
    const saved=await bucket.get(key);
    if(saved) return saved.body;
    // A restore may have recovered only originals. Requeue the missing preview.
    await db.prepare('UPDATE file_thumbnails SET size_bytes=NULL WHERE file_id=? AND size_bytes=?').bind(id,row.size_bytes).run();
  }

  let bytes;
  if(row.preview!==null){
    // Migrate existing JPEGs without reading or decoding their originals.
    bytes=new Uint8Array(row.preview);
  }else{
    if(row.retry_at>Date.now()) return null;
    const original=await bucket.get(id);
    if(!original){
      await db.prepare('UPDATE file_thumbnails SET retry_at=? WHERE file_id=?').bind(Date.now()+3_600_000,id).run();
      return null;
    }
    const source=new Uint8Array(await new Response(original.body).arrayBuffer());
    try {
      bytes=render(source);
    }catch{
      bytes=new Uint8Array(0);
    }
  }

  if(bytes.length){
    await bucket.put(key,bytes.buffer,{httpMetadata:{contentType:'image/jpeg'},customMetadata:{trackerThumbnailOf:id}});
  }
  // Publish after the PUT. A failed write leaves any legacy JPEG intact.
  const published=await db.prepare('UPDATE file_thumbnails SET size_bytes=?,preview=NULL,retry_at=0 WHERE file_id=?')
    .bind(bytes.length,id).run();
  if(!published.meta.changes){
    // The attachment was deleted while generation was running.
    if(bytes.length) await bucket.delete(key);
    return null;
  }
  return bytes.length?bytes:null;
}

export async function backfillThumbnails(env,render) {
  const {results}=await env.DB.prepare(`SELECT file_id FROM file_thumbnails
    WHERE (size_bytes IS NULL OR preview IS NOT NULL) AND retry_at<=? ORDER BY retry_at LIMIT 4`)
    .bind(Date.now()).all();
  for(const {file_id} of results){
    try {
      await thumbnail(env,file_id,render);
    }catch{
      await env.DB.prepare('UPDATE file_thumbnails SET retry_at=? WHERE file_id=?').bind(Date.now()+300_000,file_id).run();
      console.error('Thumbnail storage unavailable, queued for retry');
    }
  }
}
