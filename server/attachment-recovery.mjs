import {thumbnailKey} from './attachment-thumbnails.mjs';
// Flat attachment IDs and thumbnails/ sort after !traffic/. Avoid walking
// 31 days of log batches in the attachment scans.
const attachmentPage = cursor => cursor ? {cursor} : {startAfter:'!traffic0'};
const day = 86400000;
export const uploadLeaseMs = 3600000;
export const uploadMetadata = {trackerUpload:'v1'};

const scopedIds = 'SELECT value FROM json_each(?)';
const retainedByExport = key => `EXISTS (SELECT 1 FROM project_export_rows er
  JOIN project_export_runs run ON run.id=er.run_id WHERE er.object_key=${key}
    AND run.expires>unixepoch('subsec')*1000)`;

async function unmatchedKeys(db, keys) {
  if (!keys.length) return [];
  const {results} = await db.prepare(`SELECT value AS id FROM json_each(?) object
    WHERE NOT EXISTS (SELECT 1 FROM files WHERE id=object.value)
      AND NOT EXISTS (SELECT 1 FROM knowledge_files WHERE id=object.value)
      AND NOT EXISTS (SELECT 1 FROM pending_uploads WHERE id=object.value)
      AND NOT ${retainedByExport('object.value')}`).bind(JSON.stringify(keys)).all();
  return results.map(row=>row.id);
}

// Old uploads used flat UUIDv4 keys, without tracker metadata. Other objects
// can share that shape, so expose candidates only to the owner for inspection.
const legacyKey=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export async function legacyAttachmentInventory(env, now, cursor) {
  const page=await env.BUCKET.list({limit:100,...attachmentPage(cursor),include:['customMetadata']});
  const old=page.objects.filter(object=>legacyKey.test(object.key) && !Object.keys(object.customMetadata??{}).length &&
    object.uploaded.getTime()<=now-7*day);
  const keys=new Set(await unmatchedKeys(env.DB,old.map(object=>object.key)));
  const items=old.filter(object=>keys.has(object.key)).map(({key,size,uploaded})=>({key,size,uploaded}));
  return {items,nextCursor:page.truncated?page.cursor:null};
}

export async function reclaimPendingUploads(env, now, ids) {
  // Fence the writer before touching R2. A completed write removes its lease in
  // the manifest transaction. A failed R2 deletion keeps its row for retry.
  const restrict = ids ? ' AND p.id IN ('+scopedIds+')' : '';
  const args = ids ? [now,JSON.stringify(ids)] : [now];
  const {results} = await env.DB.prepare(`UPDATE pending_uploads SET expires=0 WHERE id IN (
    SELECT p.id FROM pending_uploads p WHERE p.expires<=?${restrict}
      AND NOT ${retainedByExport('p.id')} ORDER BY p.expires LIMIT 250
  ) RETURNING id`).bind(...args).all();
  if (!results.length) return;
  const keys = results.map(row=>row.id);
  await env.BUCKET.delete(keys.flatMap(id=>[id,thumbnailKey(id)]));
  await env.DB.prepare('DELETE FROM pending_uploads WHERE expires=0 AND id IN ('+scopedIds+')')
    .bind(JSON.stringify(keys)).run();
}

export async function cancelPendingUploads(env, ids) {
  // Only an uncommitted lease can be cancelled, even if the response to a
  // successful D1 batch was lost and the caller received an exception.
  await env.DB.prepare('UPDATE pending_uploads SET expires=0 WHERE id IN ('+scopedIds+')')
    .bind(JSON.stringify(ids)).run();
  await reclaimPendingUploads(env, Date.now(), ids);
}

export async function reconcileLateUploads(env, now) {
  const scan = await env.DB.prepare('SELECT cursor FROM attachment_scan WHERE id=1 AND next_at<=?').bind(now).first();
  if (!scan) return;
  // A very slow PUT could finish after its lease was reclaimed. Only our tagged
  // objects are eligible. A live lease or manifest always takes precedence.
  const page = await env.BUCKET.list({limit:100, ...attachmentPage(scan.cursor), include:['customMetadata']});
  const candidates = page.objects.filter(object=>object.customMetadata?.trackerUpload===uploadMetadata.trackerUpload
    && object.uploaded.getTime()<=now-day).map(object=>object.key);
  const keys=await unmatchedKeys(env.DB,candidates);
  // A thumbnail PUT may finish after deletion, and its Worker may stop before
  // clearing the orphan. Only sweep tagged objects in our thumbnail namespace.
  const previews=page.objects.filter(object=>object.customMetadata?.trackerThumbnailOf &&
    object.key===thumbnailKey(object.customMetadata.trackerThumbnailOf) && object.uploaded.getTime()<=now-day);
  const orphanIds=await unmatchedKeys(env.DB,previews.map(object=>object.customMetadata.trackerThumbnailOf));
  keys.push(...orphanIds.map(thumbnailKey));
  if (keys.length) await env.BUCKET.delete(keys);
  await env.DB.prepare('UPDATE attachment_scan SET cursor=?,next_at=? WHERE id=1 AND cursor=? AND next_at<=?')
    .bind(page.truncated?page.cursor:'',page.truncated?now:now+day,scan.cursor,now).run();
}
