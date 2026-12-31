// Keep the archive before the attachment namespace in R2's lexicographic order.
// Only the UTC flush time and a random ID are visible in an object name.
const prefix = '!traffic/v1/';
const filePattern = /^\d{4}-\d{2}-\d{2}\/\d{9}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.ndjson\.gz$/;
const retention = 31 * 86400000;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function writeBatch(bucket, lines, sleep) {
  const time = new Date().toISOString();
  const key = prefix + time.slice(0,10) + '/' + time.slice(11,23).replace(/[:.]/g,'') + '-' + crypto.randomUUID() + '.ndjson.gz';
  const stream = new Blob([lines.join('\n') + '\n']).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = await new Response(stream).arrayBuffer();
  const put = () => bucket.put(key, bytes, {httpMetadata:{contentType:'application/gzip',cacheControl:'private, no-store'}});
  try { await put(); }
  catch {
    // Reuse the key even if the first write succeeded but its reply was lost.
    await sleep(1100);
    await put();
  }
}

// A timer belongs to the first request's waitUntil. Never share a pending I/O
// promise, stream or ExecutionContext between requests. Only sanitized strings
// accumulate in a batch. Full batches detach before starting any asynchronous I/O.
export function createTrafficArchive(sleep = delay) {
  const batches = new WeakMap();
  return function archive(bucket, ctx, record) {
    if (!bucket || !record) return;
    try {
      const line = JSON.stringify(record);
      let batch = batches.get(bucket);
      if (!batch) {
        batch = {lines:[], started:Date.now()};
        batches.set(bucket,batch);
      }
      batch.lines.push(line);
      const full = batch.lines.length >= 256 || Date.now() - batch.started >= 10000;
      if (!full && batch.lines.length > 1) return;
      const flush = async () => {
        if (batches.get(bucket) !== batch) return;
        batches.delete(bucket);
        const lines = batch.lines;
        batch.lines = []; // A full batch's original timer may still be waiting.
        try { await writeBatch(bucket, lines, sleep); }
        catch { console.error('Traffic archive write failed', lines.length); }
      };
      ctx.waitUntil(full ? flush() : sleep(10000).then(flush));
    } catch {
      console.error('Traffic archive scheduling failed');
    }
  };
}

export const archiveTraffic = createTrafficArchive();

// Oldest keys come first. Limit work per cron and resume from the oldest
// remaining object next time, including any deletes that failed.
export async function expireTraffic(bucket, now = Date.now(), pageLimit = 4) {
  const cutoff = now - retention;
  const lastDay = new Date(cutoff).toISOString().slice(0,10);
  let cursor;
  for (let page = 0; page < pageLimit; page++) {
    const result = await bucket.list({prefix, cursor, limit:1000});
    const expired = [];
    let reachedNewerDay = false;
    for (const object of result.objects) {
      const file = object.key.slice(prefix.length);
      if (!filePattern.test(file)) continue;
      if (file.slice(0,10) > lastDay) { reachedNewerDay = true; break; }
      if (object.uploaded.getTime() <= cutoff) expired.push(object.key);
    }
    if (expired.length) await bucket.delete(expired);
    if (!result.truncated || reachedNewerDay) break;
    cursor = result.cursor;
  }
}

// On hosts without native cron, lightweight requests can wake cleanup.
// One atomic claim per five minutes across instances, no visitor data in D1.
// Restrict fallback work to one page to leave room for existing mail jobs.
const checked = new WeakMap();
export async function checkTrafficExpiry(env, now = Date.now()) {
  if (!env.DB || !env.BUCKET) return;
  const slot = Math.floor(now / 300000) * 300000;
  if (checked.get(env.DB) >= slot) return;
  checked.set(env.DB,slot);
  const claim = await env.DB.prepare(`INSERT INTO digest_schedule(job,slot,source)
    VALUES('traffic-expiry',?,'api') ON CONFLICT(job) DO UPDATE SET slot=excluded.slot
    WHERE digest_schedule.slot<excluded.slot RETURNING slot`).bind(slot).first();
  if (claim) await expireTraffic(env.BUCKET,now,1);
}

// Authentication and the browser-only site owner check happen in api.mjs.
export async function readTraffic(bucket, params, now, fail, json) {
  const file = params.get('file');
  const cutoff = now - retention;
  if (file !== null) {
    if (!filePattern.test(file)) fail(400,'Invalid archive filename.');
    const object = await bucket.get(prefix + file);
    if (!object || object.uploaded.getTime() <= cutoff) fail(404,'Archive unavailable.');
    return new Response(object.body,{headers:{
      'Content-Type':'application/gzip', 'Content-Disposition':'attachment; filename="traffic-'+file.replace('/','-')+'"',
      'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
    }});
  }
  const day = params.get('date') ?? new Date(now).toISOString().slice(0,10);
  const cursor = params.get('cursor');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0,10) !== day) fail(400,'Invalid UTC archive date.');
  if (cursor !== null && (!cursor || cursor.length>4096)) fail(400,'Invalid archive cursor.');
  const hour = params.get('hour');
  if (hour !== null && !/^(?:[01]\d|2[0-3])$/.test(hour)) fail(400,'Invalid UTC archive hour.');
  const path = prefix + day + '/' + (hour ?? '');
  // The range viewer lists keys once, then reads bounded sets of immutable
  // batches. Validate every name before any get, including the day and hour.
  const selection = params.get('batches');
  if (selection !== null) {
    const files = selection.split(',');
    if (files.length > 32 || new Set(files).size !== files.length ||
        files.some(name=>!filePattern.test(day+'/'+name) || !name.startsWith(hour ?? ''))) {
      fail(400,'Invalid archive batches.');
    }
    const records = await readBatches(bucket,files.map(name=>day+'/'+name),cutoff);
    return json({date:day,records});
  }
  const manifest = params.get('manifest') === '1';
  const view = params.get('records') === '1';
  const page = await bucket.list({prefix:path,limit:manifest ? 1000 : view ? 12 : 100,cursor:cursor??undefined});
  const items = page.objects.filter(o=>o.key.startsWith(path) && filePattern.test(o.key.slice(prefix.length)) &&
    o.uploaded.getTime()>cutoff).map(o=>({file:o.key.slice(prefix.length),size:o.size,uploaded:o.uploaded}));
  const nextCursor = page.truncated ? page.cursor : null;
  if (manifest) return json({date:day,files:items.map(item=>item.file.slice(11)),nextCursor});
  if (!view) return json({date:day,items,nextCursor});
  const records = await readBatches(bucket,items.map(item=>item.file),cutoff);
  return json({date:day,records,nextCursor});
}

async function readBatches(bucket, files, cutoff) {
  const records = [];
  for (let i = 0; i < files.length; i += 4) {
    const batches = await Promise.all(files.slice(i,i+4).map(async file => {
      const object = await bucket.get(prefix + file);
      if (!object || object.uploaded.getTime() <= cutoff) return [];
      const stream = object.body.pipeThrough(new DecompressionStream('gzip'));
      const lines = await new Response(stream).text();
      return lines.trimEnd().split('\n').map(line => JSON.parse(line));
    }));
    for (const batch of batches) records.push(...batch);
  }
  return records;
}
