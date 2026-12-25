import { attachmentNames } from '../public/attachment-names.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { workspaceCode, issueBody, memberName, byteRange, clientBucket } from '../server/api.mjs';
import { selectionError } from '../public/attachments.js';
import { storageEstimate, storagePanel } from '../public/storage.js';

const mb = 1024 ** 2;
const url = 'http://localhost/api/issues';
const part = (name, type, size) => ({name,type,size});
function multipart(entries) {
  const body = new FormData();
  for (const entry of entries) body.append(...entry);
  return new Request(url,{method:'POST',body});
}

test('workspace codes canonicalize case and whitespace and reject ambiguous, empty or oversized codes', () => {
  for (const [input, expected] of [[' A1-Test ','a1-test'],['X','x'],['a'.repeat(32),'a'.repeat(32)]])
    assert.equal(workspaceCode(input), expected);
  for (const input of [null,123,'','   ','1test','a--b','a/b','a-','-a','a b','x'.repeat(33)])
    assert.throws(()=>workspaceCode(input),{status:400});
});

test('attachment names keep extensions and counters within 180 characters',()=>{
  const reserve=attachmentNames([{name:'photo.PNG'},{name:'photo (2).png'}]);
  assert.equal(reserve('photo.png'),'photo (3).png');
  assert.equal(reserve(''),'attachment');
  assert.equal(reserve('attachment'),'attachment (2)');
  const long='x'.repeat(185)+'.jpg';
  assert.equal(reserve(long),'x'.repeat(176)+'.jpg');
  assert.equal(reserve(long),'x'.repeat(172)+' (2).jpg');
});

test('file limits apply per batch, allow exact boundaries and count ordinary files with unknown MIME types', () => {
  const image = part('screen.png','image/png',5*mb);
  const clip = part('clip.mp4','video/mp4',20*mb);
  const doc = part('trace.log','',4*mb);
  for (const files of [[],[clip,doc],[image],Array(10).fill({...doc,size:1}),[part('clip.webm','video/webm',20*mb)]])
    assert.equal(selectionError(files),'');
  for (const [files, reason] of [
    [[clip,image],/24 MB/],[Array(11).fill({...doc,size:1}),/10 files/],
    [[{...doc,size:0}],/empty/],[[{...image,size:5*mb+1}],/5 MB/],
    [[{...clip,size:20*mb+1}],/20 MB/],[[part('report.pdf','application/pdf',5*mb+1)],/5 MB/]
  ]) assert.match(selectionError(files),reason);
});

test('API accepts normal JSON, converts multipart versions and keeps arbitrary downloads separate from preview media',async()=>{
  const request = body => new Request(url,{method:'PATCH',body});
  assert.deepEqual(await issueBody(request('{"version":2}')),{b:{version:2},files:[]});
  const report={title:'多语言',description:'界'.repeat(12000)};
  assert.deepEqual((await issueBody(request(JSON.stringify(report)))).b,report);
  const escaped=JSON.stringify(report).replaceAll('界',String.raw`\u754c`);
  assert.deepEqual((await issueBody(request(escaped))).b,report);
  await assert.rejects(issueBody(request(' '.repeat(80001))),{status:413});
  for (const text of ['[]','null','{','42']) await assert.rejects(issueBody(request(text)),{status:400});
  for (const version of ['3','3.4','-1','abc']) {
    const {b}=await issueBody(multipart([['version',version]]));
    assert.equal(b.version,version==='3'?3:version);
  }
  const bad = new Request(url,{method:'POST',headers:{'Content-Type':'multipart/form-data'},body:'broken'});
  await assert.rejects(issueBody(bad),{status:400});
  const tooLarge=new Request(url,{method:'POST',headers:{'Content-Type':'multipart/form-data','Content-Length':String(26*mb)},body:'test'});
  await assert.rejects(issueBody(tooLarge),{status:413});
  const fileEntry=(bytes,type='text/plain')=>['files',new Blob([bytes],{type}),'file'];
  const files=await issueBody(multipart([fileEntry('notes'),['files','text field']]));
  assert.equal(files.files.length,1);
  await assert.rejects(issueBody(multipart([fileEntry('')])),{status:400});
  await assert.rejects(issueBody(multipart(Array(11).fill(fileEntry('x')))),{status:400});
  await assert.rejects(issueBody(multipart([fileEntry(new Uint8Array(5*mb+1))])),{status:400});
});

test('backend accepts valid preview signatures and rejects media mislabeled as each supported format',async()=>{
  for(const [type,signature] of Object.entries({
    'image/png':'89504e470d0a1a0a','image/jpeg':'ffd8ff','image/webp':'524946460000000057454250',
    'video/mp4':'0000001866747970','video/webm':'1a45dfa3'
  })){
    const request=bytes=>multipart([['files',new Blob([bytes],{type}),'evidence']]);
    assert.equal((await issueBody(request(Buffer.from(signature,'hex')))).files.length,1);
    await assert.rejects(issueBody(request('wrong signature')),{status:400});
  }
});

test('preview signatures are checked as bytes, whatever the binary size fields contain',async()=>{
  const accepts=async(type,signature)=>(await issueBody(multipart([['files',new Blob([Buffer.from(signature,'hex')],{type}),'evidence']]))).files.length;
  // RIFF lengths 43,467 and 43,000 (c3 a9 / f0 a7) and every low byte decode to different UTF-8 text.
  for(const size of ['c3a90000','f0a70000','ffffff7f','80000000'])
    assert.equal(await accepts('image/webp','52494646'+size+'5745425056503820'),1,size);
  for(const size of ['00000080','000000ff','0000c3a9'])
    assert.equal(await accepts('video/mp4',size+'667479706d703432'),1,size);
  await assert.rejects(accepts('image/webp','52494646c3a9000057454242'),{status:400});
});

test('backend rejects oversized videos and combined payloads after parsing as well as excessive streaming bodies',async()=>{
  const entry=(name,bytes,type)=>['files',new Blob([bytes],{type}),name];
  await assert.rejects(issueBody(multipart([entry('clip.mp4',new Uint8Array(20*mb+1),'video/mp4')])),{status:400});
  const doc=entry('test.log',new Uint8Array(5*mb),'text/plain');
  await assert.rejects(issueBody(multipart([doc,doc,doc,doc,entry('extra.log',new Uint8Array(4*mb+1),'text/plain')])),{status:400});
  const oversized=new Request(url,{method:'POST',headers:{'Content-Type':'multipart/form-data'},body:new Blob([new Uint8Array(25*mb+1)])});
  await assert.rejects(issueBody(oversized),{status:413});
});

test('project storage includes other files, handles missing or invalid measurements, and displays counts',()=>{
  const usage={databaseBytes:0,imageBytes:0,videoBytes:0,imageCount:0,videoCount:0,otherBytes:2**30,otherCount:2,measuredAt:'2026-11-18'};
  assert.equal(storageEstimate(usage,0,0,1).storage,28.75);
  assert.equal(storageEstimate(usage,NaN,0,1),null);
  assert.equal(storageEstimate(usage,0,-1,1),null);
  assert.match(storagePanel(usage),/Other files<\/h3><strong>1 GiB<\/strong><small>2 files/);
  assert.match(storagePanel(null),/could not be loaded/);
});

test('member names keep ordinary and multilingual names but reject hidden characters and mixed-alphabet words', () => {
  for (const name of ['Ana Souza','José','李雷','Дмитрий','Ελένη','Ali Иванов','Anne-Marie O’Neil','Ali (QA)'])
    assert.equal(memberName(name), name);
  const cyrillicA = String.fromCodePoint(0x430), zeroWidth = String.fromCodePoint(0x200B);
  const rightToLeft = String.fromCodePoint(0x202E), greekO = String.fromCodePoint(0x3BF);
  for (const name of ['P'+cyrillicA+'ul','Ad'+zeroWidth+'min','Admin'+rightToLeft,'Dem'+greekO,'tab\there','Ali P'+cyrillicA+'ul'])
    assert.throws(()=>memberName(name),{status:400}, JSON.stringify(name));
  assert.throws(()=>memberName('   '),{status:400});
});

test('byte ranges serve one satisfiable range and fall back to the whole file for anything else', () => {
  for (const [header, size, expected] of [
    ['bytes=0-0',10,{start:0,end:0}],['bytes=2-5',10,{start:2,end:5}],['bytes=4-',10,{start:4,end:9}],
    ['bytes=-3',10,{start:7,end:9}],['bytes=-99',10,{start:0,end:9}],['bytes=2-99',10,{start:2,end:9}],
    ['bytes=9-',10,{start:9,end:9}],
  ]) assert.deepEqual(byteRange(header,size),expected,header);
  for (const [header, size] of [['bytes=10-',10],['bytes=99-120',10],['bytes=-0',10],['bytes=0-',0],['bytes=-5',0]])
    assert.equal(byteRange(header,size),'unsatisfiable',header);
  for (const header of [null,'','bytes=','bytes=-','bytes=5-2','bytes=0-1,4-5','items=0-1','bytes=a-b','bytes=0-1 ','bytes=99999999999999999999-'])
    assert.equal(byteRange(header,10),null,String(header));
});

test('client limits count an IPv6 /64 as one client and IPv4-mapped addresses as IPv4',()=>{
  for(const [address,bucket] of [
    ['2001:db8:1:2::1','2001:db8:1:2::/64'],['2001:DB8:1:2:ffff:ffff:ffff:ffff','2001:db8:1:2::/64'],
    ['2001:0db8:0001:0002:0000:0000:0000:0001','2001:db8:1:2::/64'],['2001:db8:1:3::1','2001:db8:1:3::/64'],
    ['::ffff:198.51.100.7','198.51.100.7'],['::ffff:c633:6407','198.51.100.7'],['198.51.100.7','198.51.100.7'],
    ['local','local'],['1:2:3:4:5:6:7:8:9','1:2:3:4:5:6:7:8:9'],['::ffff:300.1.1.1','::ffff:300.1.1.1'],
  ])assert.equal(clientBucket(address),bucket,address);
});
