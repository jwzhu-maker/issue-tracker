import {issueStatus, publicNumber} from './issue-reads.mjs';
import writeExcelFile from 'write-excel-file/universal';
import {Zip,ZipDeflate} from 'fflate';
import {getCellAddress, getOrderOfSiblings, insertElementMarkupAccordingToOrderOfSiblings} from 'write-excel-file/utility';

const header = value => ({value, fontWeight: 'bold', textColor: '#FFFFFF', backgroundColor: '#4F377A', height: 24});
const integer = '#,##0';
const excelTime = 'yyyy-mm-dd hh:mm:ss';
const widths = (...values) => values.map(width => ({width}));

// Use the writer's extension API to keep these elements in Excel's required XML order.
// The Issues sheet gets filter buttons on its header row.
function workbookFeatures(issueCount) {
  const sheetFile = 'xl/worksheets/sheet{id}.xml';
  const stylesFile = 'xl/styles.xml';
  const insertStyle = (xml, markup) => insertElementMarkupAccordingToOrderOfSiblings(
    xml, markup, getOrderOfSiblings(stylesFile, 'styleSheet'), 'styleSheet');
  return [{files: {transform: {
    [sheetFile]: {transform(xml, sheet) {
      if (sheet.sheet !== 'Issues') return xml;
      const last = getCellAddress(issueCount, issueHeaders.length - 1);
      return insertElementMarkupAccordingToOrderOfSiblings(xml, `<autoFilter ref="A1:${last}"/>`,
        getOrderOfSiblings(sheetFile, 'worksheet'), 'worksheet');
    }},
    [stylesFile]: {transform(xml) {
      // Supply Excel's named Normal style for spreadsheet readers that require it.
      xml = insertStyle(xml, '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>');
      return insertStyle(xml, '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>');
    }},
  }}}];
}

// One row per status with its priority counts, plus a total row. Both formats share it.
function countTable(counts, priorities) {
  const statuses = Object.entries(counts).map(([status, group]) => {
    const values = priorities.map(priority => group[priority]);
    return {status, values, subtotal: values.reduce((sum, value) => sum + value, 0)};
  });
  const totals = priorities.map((_, index) => statuses.reduce((sum, row) => sum + row.values[index], 0));
  return {statuses, totals, total: totals.reduce((sum, value) => sum + value, 0)};
}

// Excel aligns cells to the bottom by default, which separates a label from the first line of a
// wrapped value beside it. Align every cell to the top, and dates to the left like the text around them.
function topAligned(sheet) {
  return {...sheet, data: sheet.data.map(row => row.map(cell => {
    if (cell === null || cell === undefined) return cell;
    const style = typeof cell === 'object' && !(cell instanceof Date) ? cell : {value: cell};
    return {alignVertical: 'top', ...(style.value instanceof Date ? {align: 'left'} : {}), ...style};
  }))};
}

function excelWorkbook(project, snapshot, counts, priorities, metrics, details) {
  const {statuses, totals, total} = countTable(counts, priorities);
  const data = [
    [{value: 'Project statistics', columnSpan: 6, height: 32, fontSize: 18, fontWeight: 'bold', textColor: '#4F377A'}],
    ['Project', {value: project.name, columnSpan: 5, wrap: true, height: 30}],
    ['Project code', project.code],
    ['Snapshot (UTC)', {value: snapshot, format: excelTime, columnSpan: 3, align: 'left'}],
    ['Scope', {value: 'All issues in this project, grouped by current status and priority.', columnSpan: 5}],
    [],
    ['Status', ...priorities, 'Total issues', 'Share of all issues'].map(header),
  ];
  for (const {status, values, subtotal} of statuses) {
    data.push([status, ...[...values, subtotal].map(value => ({value, format: integer})),
      {value: total ? subtotal / total : 0, format: '0.0%'}]);
  }
  data.push(['All issues', ...totals, total, total ? 1 : 0].map((value, index) => ({
    value, fontWeight: 'bold', backgroundColor: '#EDE7F4', format: index === 5 ? '0.0%' : undefined,
  })));
  if (Object.keys(metrics).length) data.push([], [{...header('Project outlook'), columnSpan: 6}]);
  for (const [label, value] of Object.entries(metrics)) {
    const numeric = typeof value === 'number';
    const height = numeric ? 22 : Math.max(22, Math.ceil(value.length / 52) * 18 + 6);
    data.push([{value: label, columnSpan: 2, fontWeight: 'bold', wrap: true}, null,
      {value, columnSpan: 4, wrap: true, height, align: 'left',
        format: numeric && label.startsWith('Average') ? '0.00##' : undefined}]);
  }
  return writeExcelFile([
    {sheet: 'Summary', data, showGridLines: false, columns: widths(23, 16, 16, 16, 16, 21)},
    ...(details ? [
      {sheet:'Issues', stickyRowsCount:1, columns:widths(15,58,18,14,25,80),
        data:[issueHeaders.map(header), ...details.issues.map(row => row.map(value =>
          ({value, wrap: true, alignVertical: 'top'})))]},
      {sheet:'AI project reviews', stickyRowsCount:1, columns:widths(24,22,42,16,65,65,65),
        data:[reviewHeaders.map(header), ...details.reviews.map(([time,...values]) => [
          {value:time,format:excelTime},...values.map(value=>({value,wrap:true,alignVertical:'top'})),
        ])]},
    ] : []),
  ].map(topAligned), {features: workbookFeatures(details?.issues.length ?? 0)}).toBlob();
}

function csvCell(value) {
  if (typeof value === 'number') return String(value);
  let text = value instanceof Date ? value.toISOString() : value;
  text = Array.from(text, char => char < ' ' && !'\t\r\n'.includes(char) ? '' : char).join('');
  // Keep user-defined project names literal when opened by spreadsheet programs.
  if (/^[\s\uFEFF]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

const issueHeaders = ['Issue number','Title','Status','Priority','Module','Description'];
const reviewHeaders = ['Reviewed (UTC)','Requested by','Project context','Issues at review','Project health','Progress','Recommended actions'];

// Capture detail rows in the same D1 batch as the summary. A private run key
// keeps these short-lived snapshots independent of the project's TAR lease.
// Records are packed into JSON arrays of about 900 KB, below D1's 2 MB value
// limit, so a large project writes a few rows per export instead of one per issue.
const chunkBytes=900_000;
function packed(sql,id,section,records,order,...args){
  // Each record starts a new chunk once the bytes before it fill the current one.
  return sql(`INSERT INTO project_export_rows(run_id,section,sequence,payload)
    SELECT ?,'${section}',chunk+1,json_group_array(json(record)) FROM (
      SELECT record,(SUM(length(CAST(record AS BLOB))) OVER (ORDER BY ${order} ROWS UNBOUNDED PRECEDING)
        -length(CAST(record AS BLOB)))/${chunkBytes} AS chunk FROM (${records})
    ) GROUP BY chunk`,id,...args);
}
export function statisticsRecords(sql,workspace,now) {
  const id=crypto.randomUUID(), lease=15*60_000;
  const statements=[
    sql('INSERT INTO project_export_runs(id,workspace,expires) VALUES(?,?,?)',id,':statistics:'+id,now+lease),
    packed(sql,id,'issues',`SELECT i.id AS position,json_object('position',i.id,
      'number',${publicNumber},'title',i.title,'status',${issueStatus},'priority',i.priority,'area',i.area,'description',i.description) AS record
      FROM issues i WHERE i.workspace=?`,'position',workspace),
    packed(sql,id,'reviews',`SELECT -id AS position,json_object('position',-id,
      'created',created,'author',author,'context',context,'snapshot',json(snapshot),'report',json(report)) AS record
      FROM project_reviews WHERE workspace=? AND report IS NOT NULL`,'position',workspace),
  ];
  let renewed=now;
  async function* rows(section){
    let after=0;
    for(;;){
      const time=Date.now();
      if(time-renewed>=lease/3){
        const result=await sql('UPDATE project_export_runs SET expires=? WHERE id=? AND expires>?',time+lease,id,time).run();
        if(!result.meta.changes)throw Error('Statistics export expired during download');
        renewed=time;
      }
      const row=await sql(`SELECT sequence,payload FROM project_export_rows
        WHERE run_id=? AND section=? AND sequence>? ORDER BY sequence LIMIT 1`,id,section,after).first();
      if(!row)return;
      // json_group_array does not promise an order within a chunk.
      for(const record of JSON.parse(row.payload).sort((a,b)=>a.position-b.position)){
        delete record.position;
        yield record;
      }
      after=row.sequence;
    }
  }
  async function release(){
    try{await sql('DELETE FROM project_export_runs WHERE id=?',id).run();}
    catch{console.error('Statistics export snapshot will expire');}
  }
  return {statements,issues:rows('issues'),reviews:rows('reviews'),release};
}

const issueRow=i=>[i.number,i.title,i.status,i.priority,i.area,i.description??''];
const reviewRow=r=>[new Date(r.created),r.author,r.context,r.snapshot.total,r.report.health,r.report.progress,r.report.recommendations];

// The CSV download is a ZIP with one table per file, so each file has a single header row
// and can be filtered or imported directly. Every value appears once across the files.
function* countRows(counts,priorities){
  const {statuses,totals,total}=countTable(counts,priorities);
  yield ['Status',...priorities,'Total issues'];
  for(const {status,values,subtotal} of statuses)yield [status,...values,subtotal];
  yield ['All issues',...totals,total];
}
function* outlookRows(project,snapshot,metrics){
  yield ['Measure','Value'];
  yield ['Project',project.name];
  yield ['Project code',project.code];
  yield ['Snapshot (UTC)',snapshot];
  yield* Object.entries(metrics);
}
async function* recordRows(headers,records,convert){
  yield headers;
  for await(const record of records)yield convert(record);
}
function csvFiles(project,snapshot,counts,priorities,metrics,records){
  const files=[['statistics.csv',countRows(counts,priorities)],['outlook.csv',outlookRows(project,snapshot,metrics)]];
  if(records)files.push(['issues.csv',recordRows(issueHeaders,records.issues,issueRow)],
    ['reviews.csv',recordRows(reviewHeaders,records.reviews,reviewRow)]);
  return files;
}

function zipStream(files,time,release){
  const encoder=new TextEncoder();
  let controller, emitted=false, closed=false, failure=null, index=-1, entry=null;
  const zip=new Zip((error,chunk,final)=>{
    if(error){failure=error;return;}
    if(chunk.length){controller.enqueue(chunk);emitted=true;}
    if(final)closed=true;
  });
  // Feed up to about 32 KiB of CSV text into the current file, starting or ending files as needed.
  async function step(){
    if(!entry){
      if(++index>=files.length){zip.end();return;}
      entry=new ZipDeflate(files[index][0],{level:6,mtime:time});
      zip.add(entry);
      entry.push(encoder.encode('\uFEFF'));
    }
    let text='';
    while(text.length<32768){
      const {done,value}=await files[index][1].next();
      if(done){entry.push(encoder.encode(text),true);entry=null;return;}
      text+=value.map(csvCell).join(',')+'\r\n';
    }
    entry.push(encoder.encode(text));
  }
  return new ReadableStream({
    start(c){controller=c;},
    async pull(){
      // Deflate buffers small inputs. Keep feeding until output appears, so a read never waits on an idle pull.
      emitted=false;
      try{
        while(!emitted && !closed && !failure)await step();
        if(failure)throw failure;
        if(closed){await release?.();controller.close();}
      }catch(error){await release?.();controller.error(error);}
    },
    async cancel(){
      try{
        zip.terminate();
        await Promise.all(files.slice(Math.max(index,0)).map(([,rows])=>rows.return?.()));
      }finally{await release?.();}
    },
  });
}

export async function statisticsDownload(format, project, snapshot, counts, priorities, {metrics={}, records}={}) {
  let body, type;
  if(format==='csv'){
    type='application/zip';
    body=zipStream(csvFiles(project,snapshot,counts,priorities,metrics,records),snapshot,records?.release);
  }else{
    // The workbook library materializes XML and a ZIP. Bound both the number of cells
    // and their text before calling it. CSV uses the same source without these limits.
    let details;
    if(records){
      details={issues:[],reviews:[]};
      let count=0, bytes=0;
      const encoder=new TextEncoder();
      for(const [name,convert] of [['issues',issueRow],['reviews',reviewRow]]){
        for await(const record of records[name]){
          const row=convert(record);
          bytes+=encoder.encode(JSON.stringify(row)).length;
          if(++count>2000 || bytes>1024*1024)return Response.json({
            error:'This detailed workbook is too large. Choose CSV for all records, or export Excel with details unchecked.'
          },{status:413,headers:{'Cache-Control':'no-store'}});
          details[name].push(row);
        }
      }
    }
    body=await excelWorkbook(project,snapshot,counts,priorities,metrics,details);
    type=body.type;
  }
  return new Response(body, {headers: {
    'Content-Type':type,
    'Content-Disposition': `attachment; filename="${project.code}-statistics-${snapshot.toISOString().slice(0, 10)}.${format==='csv'?'zip':format}"`,
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  }});
}
