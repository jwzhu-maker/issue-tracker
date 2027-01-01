// Keep only a small block of decoded records in the JS heap. Blobs belong to
// this viewer, with no persistent database or shared cache of visitor data.
function block(records) {
  return {count:records.length, blob:new Blob(records.map(record=>JSON.stringify(record)+'\n'))};
}

export async function readRange({from,to,hour}, read, progress) {
  const blocks = [];
  let count = 0;
  for (let stamp=Date.parse(to); stamp>=Date.parse(from); stamp-=86400000) {
    const date = new Date(stamp).toISOString().slice(0,10);
    const scope = hour ? {date,hour} : {date};
    progress(date,0,0,count);

    // R2 lists oldest first. Finish listing the day before fetching its
    // batches, so reads of today's logs don't keep extending the scan.
    const files = [];
    let cursor;
    do {
      const page = await read({...scope,manifest:'1',...(cursor?{cursor}:{})});
      files.push(...page.files);
      cursor = page.nextCursor;
    } while (cursor);
    files.reverse();

    let pending = [];
    for (let i=0; i<files.length; i+=32) {
      const batches = files.slice(i,i+32);
      const {records} = await read({...scope,batches:batches.join(',')});
      pending.push(...records);
      count += records.length;
      if (pending.length && (pending.length>=2048 || i+batches.length===files.length)) {
        blocks.push(block(pending.sort((a,b)=>b.time.localeCompare(a.time))));
        pending = [];
      }
      progress(date,i+batches.length,files.length,count);
    }
  }
  return {blocks,count};
}

export async function filterRange(range, {query,method,layer,status}, current) {
  if (!query && !method && !layer && !status) return range;
  const blocks = [];
  let count = 0;
  for (const part of range.blocks) {
    const text = await part.blob.text();
    if (!current()) return;
    const matches = [];
    for (const line of text.trimEnd().split('\n')) {
      const r = JSON.parse(line);
      if ((!method || method===r.method) && (!layer || layer===r.layer) &&
          (!status || String(r.status).startsWith(status)) &&
          (!query || Object.values(r).join(' ').toLowerCase().includes(query))) matches.push(r);
    }
    if (matches.length) {
      blocks.push(matches.length===part.count ? part : block(matches));
      count += matches.length;
    }
  }
  return {blocks,count};
}

export async function rangePage({blocks}, offset, size) {
  const records = [];
  for (const part of blocks) {
    if (offset>=part.count) {
      offset -= part.count;
      continue;
    }
    const lines = (await part.blob.text()).trimEnd().split('\n');
    records.push(...lines.slice(offset,offset+size-records.length).map(line=>JSON.parse(line)));
    if (records.length===size) break;
    offset = 0;
  }
  return records;
}
