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

function excelWorkbook(project, snapshot, counts, rows, priorities, metrics, details) {
  const total = rows.reduce((sum, row) => sum + row[5], 0);
  const data = [
    [{value: 'Project statistics', columnSpan: 6, height: 32, fontSize: 18, fontWeight: 'bold', textColor: '#4F377A'}],
    ['Project', {value: project.name, columnSpan: 5, wrap: true, height: 30}],
    ['Project code', project.code],
    ['Snapshot (UTC)', {value: snapshot, format: excelTime, columnSpan: 3, align: 'left'}],
    ['Scope', {value: 'All issues in this project, grouped by current status and priority.', columnSpan: 5}],
    [],
    ['Status', ...priorities, 'Total issues', 'Share of all issues'].map(header),
  ];
  for (const [status, group] of Object.entries(counts)) {
    const values = priorities.map(priority => group[priority]);
    const subtotal = values.reduce((sum, value) => sum + value, 0);
    data.push([status, ...[...values, subtotal].map(value => ({value, format: integer})),
      {value: total ? subtotal / total : 0, format: '0.0%'}]);
  }
  const totals = priorities.map(priority => Object.values(counts).reduce((sum, group) => sum + group[priority], 0));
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
      {sheet:'Issues', stickyRowsCount:1, columns:widths(15,58,18,14,25),
        data:[issueHeaders.map(header), ...details.issues]},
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

const issueHeaders = ['Issue number','Title','Status','Priority','Module'];
const reviewHeaders = ['Reviewed (UTC)','Requested by','Project context','Issues at review','Project health','Progress','Recommended actions'];

function combinedCsv(project, snapshot, counts, details, metrics) {
  const metricValues = Object.values(metrics);
  const emptyMetrics = metricValues.map(()=>'');
  const headers = ['Record type', ...dataHeaders, 'Issue number','Title','Module',...reviewHeaders,...Object.keys(metrics)];
  const base = [project.code,project.name,snapshot];
  return [headers,
    ...counts.map(row=>['Issue count',...row,...Array(10).fill(''),...metricValues]),
    ...details.issues.map(([id,title,status,priority,area])=>[
      'Issue',...base,status,priority,'',id,title,area,...Array(7).fill(''),...emptyMetrics,
    ]),
    ...details.reviews.map(row=>['AI project review',...base,...Array(6).fill(''),...row,...emptyMetrics]),
  ];
}

export async function statisticsDownload(format, project, snapshot, counts, priorities, {metrics={}, records}={}) {
  const rows = Object.entries(counts).flatMap(([status, group]) => priorities.map(priority =>
    [project.code, project.name, snapshot, status, priority, group[priority]]));
  const details = records && {
    issues:records.issues.map(i=>[i.number,i.title,i.status,i.priority,i.area]),
    reviews:records.reviews.map(r=>[new Date(r.created),r.author,r.context,r.snapshot.total,
      r.report.health,r.report.progress,r.report.recommendations]),
  };
  const csv = () => details ? combinedCsv(project,snapshot,rows,details,metrics)
    : [[...dataHeaders,...Object.keys(metrics)], ...rows.map(row=>[...row,...Object.values(metrics)])];
  const file = format === 'xlsx' ? await excelWorkbook(project, snapshot, counts, rows, priorities, metrics, details)
    : new Blob(['\uFEFF', csv().map(row => row.map(csvCell).join(',')).join('\r\n'), '\r\n'],
      {type: 'text/csv;charset=utf-8'});
  return new Response(file, {headers: {
    'Content-Type': file.type,
    'Content-Disposition': `attachment; filename="${project.code}-statistics-${snapshot.toISOString().slice(0, 10)}.${format}"`,
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  }});
}
