export const thumbnailKey=id=>'thumbnails/'+id+'.jpg';
// Renders that fail for a reason other than an unsupported image get this many tries.
export const thumbnailAttempts=3;
const retryDelayMs=failures=>900_000*4**failures; // 15 minutes, then an hour.

export async function thumbnail(env,id,render) {
  const db=env.DB, bucket=env.BUCKET, key=thumbnailKey(id);
  const row=await db.prepare('SELECT preview,size_bytes,retry_at,failures FROM file_thumbnails WHERE file_id=?').bind(id).first();
  if(!row) return null;
  if(row.preview===null && row.size_bytes!==null){
    if(!row.size_bytes) return null; // The original could not be decoded.
    const saved=await bucket.get(key);
    if(saved) return saved.body;
    // A restore may have recovered only originals. Requeue the missing preview.
    await db.prepare('UPDATE file_thumbnails SET size_bytes=NULL WHERE file_id=? AND size_bytes=?').bind(id,row.size_bytes).run();
  }

  // A stale renderer must never record a failure over another request's result.
  const pending='WHERE file_id=? AND size_bytes IS NULL AND preview IS NULL AND failures=? AND retry_at=?';
  let attempt=[id,row.failures,row.retry_at];
  let bytes;
  if(row.preview!==null){
    // Migrate existing JPEGs without reading or decoding their originals.
    bytes=new Uint8Array(row.preview);
    if(!bytes.length){
      // Older decoders stored a failed render as an empty BLOB. Migrate
      // only that marker so it stops taking up a backfill slot.
      await db.prepare(`UPDATE file_thumbnails SET preview=NULL,size_bytes=COALESCE(size_bytes,0),retry_at=0,failures=0
        WHERE file_id=? AND length(preview)=0`).bind(id).run();
      return null;
    }
  }else{
    if(row.retry_at>Date.now()) return null;
    // Treating a missing renderer as a decode failure would hide every preview for good.
    if(typeof render!=='function') throw new Error('Thumbnail renderer unavailable.');
    const original=await bucket.get(id);
    if(!original){
      await db.prepare('UPDATE file_thumbnails SET retry_at=? '+pending).bind(Date.now()+3_600_000,...attempt).run();
      return null;
    }
    // Decoding can end the whole Worker, which records nothing afterwards. Count the attempt first, so
    // such a file waits behind the others and is given up after the same number of tries.
    if(row.failures>=thumbnailAttempts)bytes=new Uint8Array(0);
    else{
      const source=new Uint8Array(await new Response(original.body).arrayBuffer());
      const failures=row.failures+1, retryAt=Date.now()+retryDelayMs(row.failures);
      const started=await db.prepare('UPDATE file_thumbnails SET failures=?,retry_at=? '+pending).bind(failures,retryAt,...attempt).run();
      if(!started.meta.changes) return null; // Another request is rendering this preview.
      attempt=[id,failures,retryAt];
      try {
        bytes=render(source);
      }catch(error){
        // A codec trap can come from memory pressure as well as a damaged file.
        // Retry those later, and record the image as undecodable only when it is
        // unsupported or keeps failing.
        if(!error?.unsupportedImage && failures<thumbnailAttempts) return null;
        bytes=new Uint8Array(0);
      }
    }
  }

  if(!bytes.length){
    await db.prepare('UPDATE file_thumbnails SET size_bytes=0,retry_at=0,failures=0 '+pending).bind(...attempt).run();
    return null;
  }
  try {
    await bucket.put(key,bytes.buffer,{httpMetadata:{contentType:'image/jpeg'},customMetadata:{trackerThumbnailOf:id}});
  }catch(error){
    // The image decoded, so an unavailable bucket does not count as one of its attempts.
    await db.prepare('UPDATE file_thumbnails SET failures=?,retry_at=? '+pending).bind(row.failures,row.retry_at,...attempt).run();
    throw error;
  }
  // Publish after the PUT. A failed write leaves any legacy JPEG intact.
  const published=await db.prepare('UPDATE file_thumbnails SET size_bytes=?,preview=NULL,retry_at=0,failures=0 WHERE file_id=?')
    .bind(bytes.length,id).run();
  if(!published.meta.changes){
    // The attachment was deleted while generation was running.
    await bucket.delete(key);
    return null;
  }
  return bytes;
}

export async function backfillThumbnails(env,render) {
  const {results}=await env.DB.prepare(`SELECT file_id FROM file_thumbnails
    WHERE (size_bytes IS NULL OR preview IS NOT NULL) AND retry_at<=? ORDER BY retry_at LIMIT 4`)
    .bind(Date.now()).all();
  for(const {file_id} of results){
    try {
      await thumbnail(env,file_id,render);
    }catch{
      await env.DB.prepare('UPDATE file_thumbnails SET retry_at=? WHERE file_id=? AND (size_bytes IS NULL OR preview IS NOT NULL) AND retry_at<=?')
        .bind(Date.now()+300_000,file_id,Date.now()).run();
      console.error('Thumbnail storage unavailable, queued for retry');
    }
  }
}
