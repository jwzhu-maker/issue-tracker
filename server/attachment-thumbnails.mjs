// Originals are immutable. Concurrent generators can only publish to a still-pending row.
// Deleting the file cascades to its preview, including during generation.
export async function thumbnail(env,id,render) {
  const row=await env.DB.prepare('SELECT preview,retry_at FROM file_thumbnails WHERE file_id=?').bind(id).first();
  if (!row) return null;
  if (row.preview!==null) return new Uint8Array(row.preview);
  if (row.retry_at>Date.now()) return null;

  const object=await env.BUCKET.get(id);
  if (!object) {
    await env.DB.prepare('UPDATE file_thumbnails SET retry_at=? WHERE file_id=? AND preview IS NULL')
      .bind(Date.now()+3_600_000,id).run();
    return null;
  }
  const source=new Uint8Array(await new Response(object.body).arrayBuffer());
  let preview;
  try {
    preview=render(source);
  } catch {
    // Malformed and oversized images retain a clickable filename and original.
    preview=new Uint8Array(0);
  }
  await env.DB.prepare('UPDATE file_thumbnails SET preview=? WHERE file_id=? AND preview IS NULL')
    .bind(preview.buffer,id).run();
  return preview;
}

export async function backfillThumbnails(env,render) {
  const {results}=await env.DB.prepare('SELECT file_id FROM file_thumbnails WHERE preview IS NULL AND retry_at<=? ORDER BY retry_at LIMIT 4')
    .bind(Date.now()).all();
  for (const {file_id} of results) await thumbnail(env,file_id,render);
}
