import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {strFromU8,unzipSync} from 'fflate';
import {JSDOM} from 'jsdom';

// Unlike the 1,205-issue test, only sharedStrings.xml should cross the old
// 160,000-byte Web Worker threshold. Use synthetic text, including two maximum-length reports.
export async function verifyLongDescriptionExport({db,call}){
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
  const download=async details=>{
    const response=await call('v2/statistics?workspace='+workspace+'&format=xlsx'+(details?'&includeReviews=1':''),
      {headers:{cookie:'it_session_'+workspace+'='+token}});
    assert.equal(response.status,200,details?'Detailed workbook':'Summary workbook');
    return unzipSync(new Uint8Array(await response.arrayBuffer()));
  };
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
}
