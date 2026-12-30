import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {strFromU8,unzipSync} from 'fflate';
import {JSDOM} from 'jsdom';

// Unlike the 1,205-issue test, only sharedStrings.xml should cross the old
// 160,000-byte Web Worker threshold. Use synthetic text, including two maximum-length reports.
export async function verifyLongDescriptionExport({db,call,outlookFixture}){
  const workspace='long-descriptions',now=Date.now(),day=86400000;
  const sql=(query,...args)=>db.prepare(query).bind(...args);
  await sql("INSERT INTO workspaces(code,name,created) VALUES(?,'Integration testing',?)",workspace,now-7*day).run();
  const admin=await sql(`INSERT INTO users(workspace,name,email,password,salt,role,created)
    VALUES(?,'Lead','lead@example.invalid','','','project-admin',?) RETURNING id`,workspace,now-7*day).first('id');
  const token=randomBytes(32).toString('hex');
  await sql("INSERT INTO sessions(token,user_id,expires,kind) VALUES(?,?,?,'browser')",
    createHash('sha256').update(token).digest('hex'),admin,now+day).run();

  const step='Select “Save & close” and verify the updated record appears in the list.\n';
  const descriptions=Array.from({length:283},(_,i)=>`Report ${i+1}\n`.padEnd(i<2?12000:800+i%100,step));
  const totals=[50,85,164,283];
  await db.batch([
    sql(`INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,created,updated,version)
      SELECT ?,key+1,'long-'||key,'Report '||(key+1),value,'Medium','General','Open',?,?,?,1
      FROM json_each(?) ORDER BY key`,workspace,admin,now-4*day,now-4*day,JSON.stringify(descriptions)),
    ...totals.map((total,i)=>sql(`INSERT INTO project_reviews(workspace,fingerprint,created,author,context,snapshot,report)
      VALUES(?,?,?,'Lead','Integration testing',?,?)`,workspace,'review-'+i,now-(3-i)*day,JSON.stringify({total}),
      JSON.stringify({health:'Stable',progress:`${total} reported`,recommendations:`Follow up on report ${total}`}))),
  ]);

  // GET leaves new AI comments off. The default details checkbox includes saved reviews.
  const snapshots=()=>db.prepare("SELECT COUNT(*) AS n FROM project_export_runs WHERE workspace LIKE ':statistics:%'").first('n');
  const request=(format,details,method='GET')=>call('v2/statistics?workspace='+workspace+'&format='+format+(details?'&includeReviews=1':''),
    {method,headers:{origin:'http://localhost',cookie:'it_session_'+workspace+'='+token}});
  const download=async (details,method='GET')=>{
    const response=await request('xlsx',details,method);
    assert.equal(response.status,200,(details?'Detailed workbook':'Summary workbook')+(response.status===200?'':': '+await response.text()));
    const archive=unzipSync(new Uint8Array(await response.arrayBuffer()));
    assert.equal(await snapshots(),0,'Excel snapshot must be released');
    return archive;
  };
  assert.equal(await snapshots(),0);
  const summary=await download(false);
  assert.ok(summary['xl/worksheets/sheet1.xml'] && !summary['xl/worksheets/sheet2.xml']);
  const files=await download(true);
  assert.ok(files['xl/sharedStrings.xml'].length>=160_000);
  assert.ok(files['xl/worksheets/sheet2.xml'].length<160_000);
  const xml=path=>new JSDOM(strFromU8(files['xl/'+path+'.xml']),{contentType:'text/xml'}).window.document;
  assert.deepEqual([...xml('workbook').querySelectorAll('sheet')].map(s=>s.getAttribute('name')),
    ['Summary','Issues','AI project reviews']);
  const strings=[...xml('sharedStrings').querySelectorAll('si')].map(s=>s.textContent);
  const rows=sheet=>[...xml('worksheets/sheet'+sheet).querySelectorAll('row')].slice(1).map(row=>
    [...row.querySelectorAll('c')].map(cell=>cell.getAttribute('t')==='s'?strings[Number(cell.textContent)]:Number(cell.textContent)));
  const issues=rows(2);
  assert.equal(issues.length,283);
  for(const [i,row] of issues.entries()){
    assert.equal(row[0],i+1);
    assert.equal(row[5],descriptions[i],`Description of report ${i+1}`);
  }
  assert.deepEqual(rows(3).map(row=>row.slice(1)),totals.toReversed().map(total=>
    ['Lead','Integration testing',total,'Stable',`${total} reported`,`Follow up on report ${total}`]));

  // The 2,000-record budget includes saved reviews, not just issues.
  await sql(`WITH RECURSIVE n(i) AS (SELECT 284 UNION ALL SELECT i+1 FROM n WHERE i<1996)
    INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,created,updated,version)
    SELECT ?,i,'long-'||(i-1),'Report '||i,'Short description','Medium','General','Open',?,?,?,1 FROM n`,
    workspace,admin,now-4*day,now-4*day).run();
  const boundary=await download(true,'POST');
  assert.equal(strFromU8(boundary['xl/worksheets/sheet2.xml']).match(/<row\b/g).length,1997);
  assert.equal(strFromU8(boundary['xl/worksheets/sheet3.xml']).match(/<row\b/g).length,5);
  const boundaryStrings=strFromU8(boundary['xl/sharedStrings.xml']);
  assert.match(boundaryStrings,/Report 1996/);
  assert.ok(boundaryStrings.includes(outlookFixture),'Large POST workbook includes the simulated AI analysis');

  const verifyFallback=async issueCount=>{
    const denied=await request('xlsx',true);
    assert.equal(denied.status,413,'Oversized detailed workbook');
    assert.match((await denied.json()).error,/Choose CSV.*details unchecked/);
    assert.equal(await snapshots(),0,'Rejected workbook must release its snapshot');

    const plain=await download(false);
    assert.ok(plain['xl/worksheets/sheet1.xml'] && !plain['xl/worksheets/sheet2.xml']);

    const csv=await request('csv',true);
    assert.equal(csv.status,200);
    const archive=unzipSync(new Uint8Array(await csv.arrayBuffer()));
    assert.deepEqual(Object.keys(archive),['statistics.csv','outlook.csv','issues.csv','reviews.csv']);
    const issueText=strFromU8(archive['issues.csv']);
    assert.deepEqual([...issueText.matchAll(/^(\d+),"Report \d+",/gm)].map(m=>Number(m[1])),
      Array.from({length:issueCount},(_,i)=>i+1),'CSV preserves all issues beyond the Excel limit');
    const reviewText=strFromU8(archive['reviews.csv']);
    for(const total of totals)assert.ok(reviewText.includes(`Follow up on report ${total}`));
    assert.equal(await snapshots(),0,'CSV snapshot must be released after consumption');
    return issueText;
  };

  // 1,997 issues + 4 reviews: one record over the limit, still well below the byte budget.
  await sql(`INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,created,updated,version)
    VALUES(?,1997,'long-1996','Report 1997','Short description','Medium','General','Open',?,?,?,1)`,
    workspace,admin,now-4*day,now-4*day).run();
  await verifyFallback(1997);

  // Independently exceed the UTF-8 byte budget with only 283 issues and four reviews.
  // Each description is below the field limit and the JS character count is below 1 MiB.
  await sql('DELETE FROM issues WHERE workspace=? AND number>283',workspace).run();
  const wideText='界'.repeat(4000);
  await sql('UPDATE issues SET description=? WHERE workspace=? AND number<=100',wideText,workspace).run();
  const oversizedCsv=await verifyFallback(283);
  assert.ok(oversizedCsv.includes(wideText),'CSV preserves multibyte text beyond the Excel byte limit');
}
