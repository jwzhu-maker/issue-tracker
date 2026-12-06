import {readReviews} from './project-reviews.mjs';
import {issueStatus, publicNumber} from './issue-reads.mjs';
import writeExcelFile from 'write-excel-file/universal';
import {getCellAddress, getOrderOfSiblings, insertElementMarkupAccordingToOrderOfSiblings} from 'write-excel-file/utility';

const dataHeaders = ['Project code', 'Project name', 'Snapshot (UTC)', 'Status', 'Priority', 'Issue count'];
const header = value => ({value, fontWeight: 'bold', textColor: '#FFFFFF', backgroundColor: '#4F377A', height: 24});
const integer = '#,##0';
const excelTime = 'yyyy-mm-dd hh:mm:ss';
const widths = (...values) => values.map(width => ({width}));

// Use the writer's extension API to keep these elements in Excel's required XML order.
function workbookFeatures(rowCount) {
  const sheetFile = 'xl/worksheets/sheet{id}.xml';
  const stylesFile = 'xl/styles.xml';
  const insertStyle = (xml, markup) => insertElementMarkupAccordingToOrderOfSiblings(
    xml, markup, getOrderOfSiblings(stylesFile, 'styleSheet'), 'styleSheet');
  return [{files: {transform: {
    [sheetFile]: {transform(xml, sheet) {
      if (sheet.sheet !== 'Issue counts') return xml;
      const last = getCellAddress(rowCount, dataHeaders.length - 1);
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

function excelWorkbook(project, snapshot, counts, rows, priorities, metrics, details) {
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
    {sheet: 'Issue counts', stickyRowsCount: 1, columns: widths(24, 36, 24, 18, 15, 16),
      data: [dataHeaders.map(header), ...rows.map(([code, name, time, status, priority, count]) =>
        [code, name, {value: time, format: excelTime}, status, priority, {value: count, format: integer}])]},
    ...(details ? [
      {sheet:'Issues', stickyRowsCount:1, columns:widths(15,58,18,14,25,80),
        data:[issueHeaders.map(header), ...details.issues.map(row => row.map(value =>
          ({value, wrap: true, alignVertical: 'top'})))]},
      {sheet:'AI project reviews', stickyRowsCount:1, columns:widths(24,22,42,16,65,65,65),
        data:[reviewHeaders.map(header), ...details.reviews.map(([time,...values]) => [
          {value:time,format:excelTime},...values.map(value=>({value,wrap:true,alignVertical:'top'})),
        ])]},
    ] : []),
  ], {features: workbookFeatures(rows.length)}).toBlob();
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

export function statisticsRecords(sql, workspace, lastIssue, lastReview) {
  async function* issues() {
    let after=0;
    while(after<lastIssue){
      const {results}=await sql(`SELECT i.id AS cursor,${publicNumber} AS number,i.title,${issueStatus} AS status,i.priority,i.area,i.description
        FROM issues i WHERE i.workspace=? AND i.id>? AND i.id<=? ORDER BY i.id LIMIT 100`,workspace,after,lastIssue).all();
      if(!results.length)return;
      yield* results;
      after=results.at(-1).cursor;
    }
  }
  async function* reviews() {
    let before=lastReview+1;
    while(before>1){
      const page=await readReviews(sql,workspace,before,25);
      yield* page;
      if(page.length<25)return;
      before=page.at(-1).id;
    }
  }
  return {issues:issues(),reviews:reviews()};
}

const issueRow=i=>[i.number,i.title,i.status,i.priority,i.area,i.description??''];
const reviewRow=r=>[new Date(r.created),r.author,r.context,r.snapshot.total,r.report.health,r.report.progress,r.report.recommendations];

// CSV mirrors the workbook as titled sections separated by blank rows, so each value
// appears once: project details, a status-by-priority table, the outlook as label and
// value pairs, then the optional issue and review lists.
async function* csvRows(project,snapshot,counts,priorities,metrics,records) {
  yield ['Project statistics'];
  yield ['Project',project.name];
  yield ['Project code',project.code];
  yield ['Snapshot (UTC)',snapshot];
  yield [];
  const {statuses,totals,total}=countTable(counts,priorities);
  yield ['Issue counts'];
  yield ['Status',...priorities,'Total issues'];
  for(const {status,values,subtotal} of statuses)yield [status,...values,subtotal];
  yield ['All issues',...totals,total];
  if(Object.keys(metrics).length){
    yield [];
    yield ['Project outlook'];
    yield ['Measure','Value'];
    for(const entry of Object.entries(metrics))yield entry;
  }
  if(!records)return;
  yield [];
  yield ['Issues'];
  yield issueHeaders;
  for await(const issue of records.issues)yield issueRow(issue);
  yield [];
  yield ['AI project reviews'];
  yield reviewHeaders;
  for await(const review of records.reviews)yield reviewRow(review);
}

function csvStream(rows){
  const encoder=new TextEncoder();
  return new ReadableStream({
    start(controller){controller.enqueue(encoder.encode('\uFEFF'));},
    async pull(controller){
      // Amortize stream overhead and keep each output chunk independent of project size.
      let text='';
      for(let i=0;i<64;i++){
        const {done,value}=await rows.next();
        if(done){
          if(text)controller.enqueue(encoder.encode(text));
          controller.close();return;
        }
        text+=value.map(csvCell).join(',')+'\r\n';
        if(text.length>=32768)break;
      }
      controller.enqueue(encoder.encode(text));
    },
    async cancel(){await rows.return();}
  });
}

export async function statisticsDownload(format, project, snapshot, counts, priorities, {metrics={}, records}={}) {
  let body, type;
  if(format==='csv'){
    type='text/csv;charset=utf-8';
    body=csvStream(csvRows(project,snapshot,counts,priorities,metrics,records));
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
    const rows = Object.entries(counts).flatMap(([status, group]) => priorities.map(priority =>
      [project.code, project.name, snapshot, status, priority, group[priority]]));
    body=await excelWorkbook(project,snapshot,counts,rows,priorities,metrics,details);
    type=body.type;
  }
  return new Response(body, {headers: {
    'Content-Type':type,
    'Content-Disposition': `attachment; filename="${project.code}-statistics-${snapshot.toISOString().slice(0, 10)}.${format}"`,
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  }});
}
