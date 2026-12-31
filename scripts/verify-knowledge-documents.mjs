import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {zipSync,unzipSync,strToU8,strFromU8} from 'fflate';
import {downloadName,fileLimit,formats} from '../public/knowledge-documents.js';
import {pageBodyLimit,linkedIds,trackerMarkdown} from '../public/knowledge-model.js';
import {convertDocument} from '../public/knowledge-import.js';
import MarkdownIt from 'markdown-it';

export const officeFile=(name,parts)=>new File([zipSync(Object.fromEntries(
  Object.entries(parts).map(([path,xml])=>[path,strToU8(xml)])))],name);

export function sampleWorkbook(){
  const sheet=value=>`<worksheet><cols><col min="4" max="5" hidden="1"/></cols>
    <sheetData><row><c t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Due</t></is></c></row>
    <row hidden="1"><c t="inlineStr"><is><t>Hidden row</t></is></c></row>
    <row><c t="inlineStr"><is><t>${value}</t></is></c><c s="1"><v>46384</v></c><c><f>11+3</f><v>14</v></c>
      <c t="inlineStr"><is><t>Hidden cell</t></is></c></row></sheetData></worksheet>`;
  return officeFile('Rollout.xlsx',{
    'xl/workbook.xml':`<workbook xmlns:r="urn:rel"><sheets><sheet name="Launch" r:id="r2"/>
      <sheet name="Internal" r:id="r3" state="veryHidden"/><sheet name="Follow-up" r:id="r1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels':`<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/>
      <Relationship Id="r2" Target="/xl/worksheets/sheet2.xml"/><Relationship Id="r3" Target="worksheets/sheet3.xml"/></Relationships>`,
    'xl/sharedStrings.xml':'<sst><si><r><t>Task</t></r><r><t> name</t></r></si></sst>',
    'xl/styles.xml':'<styleSheet><numFmts><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><cellXfs><xf/><xf numFmtId="164"/></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml':sheet('Later'),'xl/worksheets/sheet2.xml':sheet('First | phase'),
    'xl/worksheets/sheet3.xml':sheet('Hidden sheet'),
  });
}

export async function verifyDocuments(t){
  const {exportDocument,wrapText}=await import('../public/knowledge-export.js');
  const dom=new JSDOM();
  globalThis.DOMParser=dom.window.DOMParser;
  t.after(()=>{delete globalThis.DOMParser;dom.window.close();});
  const unpack=async file=>unzipSync(new Uint8Array(await file.arrayBuffer()));
  const article={title:'Project review',body:'## Checkout\n\nA **clear** [guide](https://example.org/start) for <u>café staff</u>.\n\n1. Save\n2. Check\n\n| Item | Total |\n|---|---|\n|Value|=2+3|'};
  for(const extension of Object.keys(formats)){
    await t.test('Native '+extension+' output and local text round trip',async()=>{
      const blob=await exportDocument([article,{...article,body:'End of document'}],extension);
      assert.equal(blob.type,formats[extension].mime);
      const file=new File([blob],'Review.'+extension);
      if(extension==='pdf')assert.match(await file.slice(0,8).text(),/^%PDF-/);
      else{
        const parts=await unpack(file);
        assert.ok(parts['[Content_Types].xml']);
        if(extension==='docx'){
          const xml=strFromU8(parts['word/document.xml']);
          assert.match(xml,/w:tbl/);assert.match(xml,/Heading2/);
          const doc=new DOMParser().parseFromString(xml,'application/xml');
          const run=[...doc.getElementsByTagName('w:r')].find(node=>node.textContent==='café staff');
          assert.equal(run.getElementsByTagName('w:u').length,1);
          assert.match(strFromU8(parts['word/_rels/document.xml.rels']),/https:\/\/example\.org\/start/);
        }else if(extension==='xlsx'){
          const xml=strFromU8(parts['xl/worksheets/sheet1.xml']);
          assert.doesNotMatch(xml,/<f[ >]/);
          assert.match(strFromU8(parts['xl/workbook.xml']),/Project review \(2\)/);
          assert.ok(parts['xl/worksheets/sheet2.xml']);
        }else{
          assert.ok(parts['ppt/slides/slide2.xml']);
          assert.match(strFromU8(parts['ppt/slides/slide1.xml']),/<a:tbl>/);
        }
      }
      const pages=await convertDocument(file);
      const body=pages.map(page=>page.body).join('\n');
      assert.match(body,/Checkout/);assert.match(body,/café staff/);assert.match(body,/End of document/);
      assert.match(body,/2\+3/);
      if(extension==='docx'){
        assert.equal(pages.length,2);
        assert.match(body,/\*\*clear\*\*/);
      }else assert.doesNotMatch(body,/\*\*clear\*\*/);
      if(extension==='pptx'){
        assert.equal(pages[0].title,article.title);
        assert.match(body,/\| Item \| Total \|/);
      }
      if(extension==='pptx'||extension==='pdf')assert.doesNotMatch(body,/Knowledge/);
    });
  }
  await t.test('Long PowerPoint and PDF tables repeat headers and keep all rows',async()=>{
    const data=Array.from({length:48},(_,i)=>'| Task '+(i+1)+' | Scheduled for milestone '+(i+1)+' |');
    const article={title:'Plan',body:['| Task name | Status |','| --- | --- |',...data].join('\n')};
    for(const ext of ['pptx','pdf']){
      const file=new File([await exportDocument([article],ext)],'Plan.'+ext);
      const pages=await convertDocument(file), text=pages.map(page=>page.body).join('\n');
      assert.ok((text.match(/Task name/g)??[]).length>=2);
      assert.equal((text.match(/Scheduled for milestone/g)??[]).length,48);
      assert.match(text,/Task 48/);
    }
  });
  await t.test('Excel preserves relationship order, visible sparse columns, stored results and dates',async()=>{
    const pages=await convertDocument(sampleWorkbook());
    assert.deepEqual(pages.map(p=>p.title),['Launch','Follow-up']);
    assert.match(pages[0].body,/Task name \|  \| Due/);
    assert.ok(pages[0].body.includes('First \\| phase | 2026-12-28 | 14'));
    assert.doesNotMatch(pages[0].body,/Hidden|Later|11\+3/);
  });
  await t.test('Excel shows long paragraphs in readable rows and keeps their full text',async()=>{
    const text='Monthly review with André and 洋. '.repeat(800)+'End of review';
    const file=new File([await exportDocument([{title:'Progress',body:text}],'xlsx')],'Review.xlsx');
    const parts=await unpack(file), xml=strFromU8(parts['xl/worksheets/sheet1.xml']);
    const heights=[...xml.matchAll(/<row [^>]*ht="([\d.]+)"/g)].map(match=>Number(match[1]));
    assert.ok(heights.length>10&&heights.every(h=>h>0&&h<=350));
    const [page]=await convertDocument(file);
    const paragraphs=page.body.split('\n').slice(2).map(row=>row.slice(2,-2));
    assert.ok(paragraphs.join(' ')===text);
  });
  await t.test('Imported text cannot inadvertently link an issue or execute HTML',async()=>{
    const file=officeFile('Decisions.DOCX',{'word/document.xml':`<w:document xmlns:w="urn:word"><w:body>
      <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Agreement</w:t></w:r></w:p>
      <w:p><w:r><w:t>[request](?issue=1) &lt;img&gt;</w:t></w:r></w:p></w:body></w:document>`});
    const [page]=await convertDocument(file);
    assert.equal(page.title,'Decisions');
    assert.match(page.body,/^# Agreement/);
    assert.deepEqual(linkedIds(trackerMarkdown(MarkdownIt),page.body,'issue'),[]);
    assert.match(page.body,/\\<img\\>/);
  });
  await t.test('Long text splits without breaking Unicode or losing content',async()=>{
    const text='😀'.repeat(22000);
    const file=officeFile('Long.docx',{'word/document.xml':`<document><body><p><r><t>${text}</t></r></p></body></document>`});
    const pages=await convertDocument(file);
    assert.equal(pages.length,2);assert.equal(pages.map(page=>page.body).join(''),text);
    assert.ok(pages.every(page=>page.body.length<=pageBodyLimit&&page.body.isWellFormed()));
    assert.equal(wrapText(text,64,s=>s.length).join(''),text);
    assert.equal(downloadName(' ../QA\\test: A|B * ? ','docx'),'QA test A B.docx');
  });
  await t.test('Ignore hidden slides, speaker notes and non-slide relationships',async()=>{
    const file=officeFile('Deck.pptx',{
      'ppt/presentation.xml':'<presentation xmlns:r="urn:rel"><sldIdLst><sldId id="4" r:id="r2"/><sldId id="7" r:id="r1"/></sldIdLst></presentation>',
      'ppt/_rels/presentation.xml.rels':'<Relationships><Relationship Id="r1" Target="slides/slide1.xml"/><Relationship Id="r2" Target="slides/slide2.xml"/></Relationships>',
      'ppt/slides/slide1.xml':'<sld show="0"><sp><p><t>Hidden</t></p></sp></sld>',
      'ppt/slides/slide2.xml':`<sld><sp><ph type="title"/><p><t>Welcome</t></p></sp><sp><p><t>Start here</t></p></sp>
        <grpSp><nvGrpSpPr><cNvPr hidden="true"/></nvGrpSpPr><sp><p><t>Hidden group</t></p></sp></grpSp>
        <graphicFrame><cNvPr hidden="1"/><tbl><tr><tc><t>Hidden table</t></tc></tr></tbl></graphicFrame></sld>`,
      'ppt/notesSlides/notesSlide2.xml':'<sld><sp><p><t>Notes</t></p></sp></sld>',
    });
    assert.deepEqual(await convertDocument(file),[{title:'Welcome',body:'Start here'}]);
  });
  await t.test('Reject malformed, oversized, unsupported and empty documents',async()=>{
    for(const file of [new File(['invalid'],'notes.docx'),new File(['a'],'macro.docm'),new File(['old'],'book.xls'),
      officeFile('bad.docx',{'word/document.xml':'<document>'}),
      officeFile('bad.docx',{'word/document.xml':'<!DOCTYPE document><document><body/></document>'})]){
      await assert.rejects(convertDocument(file),/readable DOCX/);
    }
    await assert.rejects(convertDocument({name:'big.docx',size:fileLimit+1}),/too large/);
    const blank=officeFile('blank.docx',{'word/document.xml':'<document><body><p><r/></p></body></document>'});
    await assert.rejects(convertDocument(blank),/No text found/);
  });
  await t.test('Non-Latin PDF text stays searchable on a new import',async()=>{
    const {createCanvas}=await import('@napi-rs/canvas');
    globalThis.document={createElement:()=>createCanvas(1,1)};
    const body='エクスポートを確認\n\nمرحبا بالعالم';
    let blob;
    try{blob=await exportDocument([{title:'知识库',body}],'pdf');}
    finally{delete globalThis.document;}
    const [page]=await convertDocument(new File([blob],'Check.pdf'));
    assert.ok(page.body.includes('知识库'));
    assert.ok(page.body.includes('エクスポートを確認'));
    assert.ok(page.body.includes('مرحبا بالعالم'));
  });
}
