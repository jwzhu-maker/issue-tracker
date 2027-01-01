import {fileLimit,formats,documentTitle,short} from './knowledge-documents.js';
import {pageBodyLimit,importPageLimit,importTextLimit,importLimitMessage} from './knowledge-model.js';
import {tf,t} from './i18n.js';

const invalid='Choose a readable DOCX, XLSX, PPTX or PDF file.';
const oversized='This document is too large. Choose a smaller file.';
const empty='No text found. For scanned documents, run text recognition first.';
const locked='Remove the document password before importing.';
const large=()=>{throw Error(oversized);};
const parts=/^(?:word\/document|xl\/(?:workbook|sharedStrings|styles|worksheets\/sheet\d+)|ppt\/(?:presentation|slides\/slide\d+))\.xml$|^(?:xl\/_rels\/workbook|ppt\/_rels\/presentation)\.xml\.rels$/;

// Only expand the text parts we understand. Count actual decompressed bytes
// even for data descriptors, where the local ZIP header contains no sizes.
async function readOffice(bytes){
  const {Unzip,UnzipInflate}=await import('./vendor/knowledge/archive.js');
  const files=new Map();
  let count=0,size=0;
  const archive=new Unzip(file=>{
    if(++count>4096)large();
    if(!parts.test(file.name))return;
    if(files.has(file.name))throw Error(invalid);
    if(file.originalSize>fileLimit)large();
    const decoder=new TextDecoder('utf-8',{fatal:true});
    let source='';
    file.ondata=(error,data,last)=>{
      if(error)throw error;
      size+=data.length;
      if(size>fileLimit)large();
      source+=decoder.decode(data,{stream:!last});
      if(last)files.set(file.name,source);
    };
    file.start();
  });
  archive.register(UnzipInflate);
  for(let i=0;i<bytes.length;i+=8192){
    archive.push(bytes.subarray(i,i+8192),i+8192>=bytes.length);
  }
  return (name,optional=false)=>{
    if(optional&&!files.has(name))return null;
    const source=files.get(name);
    if(!source||/<!DOCTYPE|<!ENTITY/i.test(source))throw Error(invalid);
    const doc=new DOMParser().parseFromString(source,'application/xml');
    if(doc.getElementsByTagNameNS('*','parsererror').length)throw Error(invalid);
    return doc.documentElement;
  };
}

const all=(element,name)=>Array.from(element.getElementsByTagNameNS('*',name));
const first=(element,name)=>element.getElementsByTagNameNS('*',name)[0];
const children=(element,name)=>Array.from(element.children).filter(child=>child.localName===name);
const attr=(node,key)=>node&&Array.from(node.attributes).find(a=>a.localName===key)?.value;
const flag=value=>value==='true'||value==='1';
const label=text=>short(text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,' ').replace(/\s+/g,' ').trim(),160);
// A source document is text, not trusted tracker Markdown. In particular,
// literal [label](?issue=1) examples must not create outgoing issue links.
const escape=text=>text.replace(/\r\n?/g,'\n').replaceAll('\0','').replace(/[\\`*_[\]<>|~&]/g,'\\$&')
  .replace(/^([ \t]*)([#+=-])/gm,'$1\\$2').replace(/^([ \t]*\d{1,9})([.)])(?=\s)/gm,'$1\\$2');
const textOf=element=>all(element,'t').map(t=>t.textContent).join('');

function articles(){
  const pages=[];
  let total=0;
  function add(title,blocks){
    let body='',part=1;
    function flush(){
      if(!body.trim())return;
      total+=body.length;
      if(total>importTextLimit||pages.length>=importPageLimit)throw Error(importLimitMessage);
      const suffix=part===1?'':' · '+part;
      pages.push({title:short(label(title)||t('Knowledge page'),160-suffix.length)+suffix,body:body.trim()});
      body='';part++;
    }
    for(let block of blocks){
      if(!block.trim())continue;
      if(body.length+block.length+2>pageBodyLimit)flush();
      while(block.length>pageBodyLimit){
        const head=short(block,pageBodyLimit);
        let end=Math.max(head.lastIndexOf('\n'),head.lastIndexOf(' '));
        if(end<pageBodyLimit/2)end=head.length||pageBodyLimit;
        body=block.slice(0,end);
        block=block.slice(end).trimStart();
        flush();
      }
      body+=(body?'\n\n':'')+block;
    }
    flush();
  }
  return {pages,add};
}

// Keep real rows and columns, repeating headings when a table spans articles.
function table(rows){
  if(!rows.length)return [];
  const width=rows.reduce((n,row)=>Math.max(n,row.length),0);
  if(!width)return [];
  if(width>128||width*rows.length>100000)large();
  const line=row=>'| '+Array.from({length:width},(_,i)=>escape((row[i]??'').replace(/\s+/g,' ').trim())).join(' | ')+' |';
  const header=line(rows[0])+'\n|'+' --- |'.repeat(width);
  let current=header,written=0;
  const blocks=[];
  for(const row of rows.slice(1)){
    const next=line(row);
    if(header.length+next.length+1>pageBodyLimit)large();
    if(current.length+next.length+1>pageBodyLimit){
      written+=current.length;
      if(written+header.length>importTextLimit||blocks.length>=importPageLimit-1)throw Error(importLimitMessage);
      blocks.push(current);current=header;
    }
    current+='\n'+next;
  }
  if(current.length>pageBodyLimit)large();
  blocks.push(current);
  return blocks;
}

function wordRuns(paragraph){
  const runs=[];
  for(const run of all(paragraph,'r')){
    const enabled=name=>{
      const tag=first(run,name);
      return tag&&!['0','off','false'].includes(attr(tag,'val'));
    };
    if(enabled('vanish')||enabled('webHidden'))continue;
    const text=Array.from(run.children).map(node=>node.localName==='t'?node.textContent:
      node.localName==='br'||node.localName==='cr'?'\n':node.localName==='tab'?' ':'').join('');
    if(!text)continue;
    const style=(enabled('b')?'**':'')+(enabled('i')?'*':'');
    if(runs.at(-1)?.style===style)runs.at(-1).text+=text;
    else runs.push({text,style});
  }
  return runs;
}
function word(read,title,out){
  const body=first(read('word/document.xml'),'body'), blocks=[];
  let explicitTitle=false;
  for(const block of body.children){
    if(block.localName==='tbl'){
      const rows=children(block,'tr').map(row=>children(row,'tc').map(cell=>
        all(cell,'p').map(p=>wordRuns(p).map(run=>run.text).join('')).join(' ')));
      if(rows.some(row=>row.some(cell=>cell.trim())))blocks.push(...table(rows));
      continue;
    }
    if(block.localName!=='p')continue;
    const style=attr(first(block,'pStyle'),'val')??'';
    const runs=wordRuns(block), text=runs.map(run=>run.text).join('').trim();
    if(!text)continue;
    if(/^title$/i.test(style)&&text.length<=160){
      if(blocks.length||explicitTitle)out.add(title,blocks.length?blocks:[escape(title)]);
      blocks.length=0;
      title=text;explicitTitle=true;
      continue;
    }
    const heading=/^heading\s*([1-6])$/i.exec(style);
    const prefix=heading?'#'.repeat(Number(heading[1]))+' ':first(block,'numPr')||/^List(Bullet|Number)/i.test(style)?'- ':'';
    const formatted=runs.map(({text,style})=>{
      const escaped=escape(text);
      return style?escaped.replace(/\S(?:[\s\S]*\S)?/,match=>style+match+style):escaped;
    }).join('').trim();
    blocks.push(prefix+(heading?escape(text):formatted));
  }
  out.add(title,explicitTitle&&!blocks.length?[escape(title)]:blocks);
}

// Resolve package relationships inside the archive only. Filenames alone
// are not a reliable indicator of slide or sheet order after rearranging.
function relationships(read,dir,name){
  const rels=read(dir+'/_rels/'+name+'.xml.rels');
  const targets=new Map();
  for(const node of all(rels,'Relationship')){
    if(attr(node,'TargetMode')==='External')continue;
    const target=attr(node,'Target');
    if(!target)continue;
    const path=target.startsWith('/')?target.slice(1):dir+'/'+target;
    if(path.startsWith(dir+'/')&&parts.test(path))targets.set(attr(node,'Id'),path);
  }
  return targets;
}
function slides(read,out){
  const targets=relationships(read,'ppt','presentation');
  const order=all(read('ppt/presentation.xml'),'sldId');
  const seen=new Set();
  for(const [index,item] of order.entries()){
    const key=Array.from(item.attributes).find(a=>a.localName==='id'&&a.namespaceURI)?.value;
    const target=targets.get(key);
    if(seen.has(target))throw Error(invalid);
    seen.add(target);
    const slide=read(target);
    if(['false','0'].includes(attr(slide,'show')))continue;
    const blocks=[];
    let title='';
    for(const shape of all(slide,'*').filter(node=>node.localName==='sp'||node.localName==='tbl')){
      // A table's nonvisual properties belong to its surrounding frame.
      let hidden=false;
      for(let parent=shape;parent;parent=parent.parentElement){
        if(!['sp','graphicFrame','grpSp'].includes(parent.localName))continue;
        if(flag(attr(first(parent,'cNvPr'),'hidden'))){hidden=true;break;}
      }
      if(hidden)continue;
      if(shape.localName==='tbl'){
        blocks.push(...table(children(shape,'tr').map(row=>children(row,'tc').map(textOf))));
        continue;
      }
      const props=first(shape,'cNvPr'), name=attr(props,'name');
      if(name==='KnowledgeFooter')continue;
      const texts=all(shape,'p').map(p=>textOf(p).trim()).filter(Boolean);
      if(!title&&texts.length&&(name==='KnowledgeTitle'||['title','ctrTitle'].includes(attr(first(shape,'ph'),'type')))){
        title=texts.shift();
        if(title.length>160||!label(title)){texts.unshift(title);title='';}
      }
      blocks.push(...texts.map(escape));
    }
    const fallback=tf('Slide {number}',{number:index+1});
    out.add(title||fallback,blocks.length?blocks:[escape(title)]);
  }
}

function excelDate(value,style,epoch1904){
  const number=Number(value);
  if(!Number.isFinite(number)||number<0||number>=2958466)return value;
  const base=epoch1904?Date.UTC(1904,0,1):Date.UTC(1899,11,number<60?31:30);
  const date=new Date(base+Math.round(number*86400000)).toISOString();
  if([18,19,20,21,45,46,47].includes(style))return date.slice(11,19);
  return style===22?date.slice(0,19).replace('T',' '):date.slice(0,10);
}
function sheets(read,out){
  const preview=!out;
  const targets=relationships(read,'xl','workbook'), workbook=read('xl/workbook.xml');
  const strings=read('xl/sharedStrings.xml',true), styles=read('xl/styles.xml',true);
  const shared=strings?all(strings,'si').map(textOf):[];
  const cellStyles=styles&&first(styles,'cellXfs');
  const custom=new Map();
  for(const style of styles?all(styles,'numFmt'):[]){
    const code=(attr(style,'formatCode')??'').replace(/"[^"]*"|\\.|\[[^\]]*]/g,'');
    if(/[yd]/i.test(code))custom.set(Number(attr(style,'numFmtId')),/[hs]/i.test(code)?22:14);
    else if(/[hs]/i.test(code))custom.set(Number(attr(style,'numFmtId')),21);
  }
  const formats=cellStyles?children(cellStyles,'xf').map(node=>{
    const id=Number(attr(node,'numFmtId'));
    return custom.get(id)??id;
  }):[];
  const epoch1904=flag(attr(first(workbook,'workbookPr'),'date1904'));
  function valueOf(cell){
    const type=attr(cell,'t'),value=first(cell,'v')?.textContent??'';
    if(type==='inlineStr')return textOf(cell);
    if(!value)return '';
    if(type==='s')return shared[Number(value)]??'';
    if(type==='b')return flag(value)?'TRUE':'FALSE';
    const format=formats[Number(attr(cell,'s')??0)];
    if((!type||type==='n')&&((format>=14&&format<=22)||(format>=45&&format<=47)))
      return excelDate(value,format,epoch1904);
    // Read the saved result only. Never copy a formula or evaluate it.
    return value;
  }
  let size=0;
  const seen=new Set();
  for(const sheet of all(workbook,'sheet')){
    if(['hidden','veryHidden'].includes(attr(sheet,'state')))continue;
    const target=targets.get(attr(sheet,'id'));
    if(seen.has(target))throw Error(invalid);
    seen.add(target);
    const grid=read(target), rows=[];
    const hidden=new Uint8Array(16385);
    for(const col of all(grid,'col')){
      if(flag(attr(col,'hidden')))hidden.fill(1,Number(attr(col,'min')),Number(attr(col,'max'))+1);
    }
    for(const row of all(grid,'row')){
      if(flag(attr(row,'hidden')))continue;
      const values=[];
      let column=0;
      for(const cell of children(row,'c')){
        const letters=/^[A-Z]+/.exec(attr(cell,'r')??'')?.[0];
        column=letters?[...letters].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0):column+1;
        if(hidden[column]||(preview&&column>8))continue;
        const value=valueOf(cell);
        if(!value.trim())continue;
        size+=value.length;
        if(size>importTextLimit||column>128||rows.length>32000)large();
        values[column-1]=preview?short(value,160):value;
      }
      if(values.length)rows.push(values);
      if(preview&&rows.length===12)break;
    }
    if(preview){
      if(rows.length)return {title:label(attr(sheet,'name')??''),rows};
      continue;
    }
    out.add(attr(sheet,'name'),table(rows));
  }
}

// Build a short plain-text excerpt without importing pages or interpreting Markdown.
export async function officePreview(bytes,format){
  const read=await readOffice(bytes);
  if(format==='xlsx')return sheets(read);
  const body=first(read('word/document.xml'),'body'), paragraphs=[];
  for(const p of body.getElementsByTagNameNS('*','p')){
    const text=wordRuns(p).map(run=>run.text).join('').trim();
    if(text)paragraphs.push(short(text,400));
    if(paragraphs.length===10)break;
  }
  if(paragraphs.length)return {paragraphs};
}

export async function loadPdf(data,options){
  const pdf=await import('./vendor/knowledge/pdf.min.js');
  pdf.GlobalWorkerOptions.workerSrc=new URL('./vendor/knowledge/pdf.worker.min.js',import.meta.url).href;
  return pdf.getDocument({data,disableFontFace:true,isEvalSupported:false,useWasm:false,
    useWorkerFetch:false,enableXfa:false,verbosity:0,...options});
}
async function pdfText(data,title,out){
  const task=await loadPdf(data);
  try{
    const doc=await task.promise;
    if(doc.numPages>200)large();
    const ownExport=(await doc.getMetadata()).info?.Creator==='Issue tracker';
    const blocks=[];
    let length=0;
    for(let n=1;n<=doc.numPages;n++){
      const page=await doc.getPage(n);
      let text='',previous;
      for await(const {items} of page.streamTextContent())for(const item of items){
        if(typeof item.str!=='string')continue;
        const x=item.transform[4], y=item.transform[5];
        if(ownExport&&y===30&&(item.str==='Knowledge'||item.str===String(n)||!item.str.trim()))continue;
        if(previous&&!text.endsWith('\n')){
          if(Math.abs(y-previous.y)>Math.max(item.height*.65,3))text+='\n';
          else if(x-previous.end>item.height*.15&&!text.endsWith(' '))text+=' ';
        }
        text+=item.str+(item.hasEOL?'\n':'');
        if(length+text.length>importTextLimit)throw Error(importLimitMessage);
        previous={y,end:x+item.width};
      }
      if(text.trim()){
        if(doc.numPages>1)blocks.push('## '+tf('Page {number}',{number:n}));
        blocks.push(escape(text.trim()));
        length+=text.length;
      }
      page.cleanup();
    }
    out.add(title,blocks);
  }catch(error){
    if(error.name==='PasswordException')throw Error(locked);
    throw error;
  }finally{await task.destroy();}
}

export async function convertDocument(file){
  const extension=file.name.split('.').pop().toLowerCase(), title=documentTitle(file.name)||t('Knowledge page');
  if(!Object.hasOwn(formats,extension)||!file.size)throw Error(invalid);
  if(file.size>fileLimit)large();
  const out=articles();
  try{
    const bytes=new Uint8Array(await file.arrayBuffer());
    if(extension==='pdf')await pdfText(bytes,title,out);
    else{
      const read=await readOffice(bytes);
      if(extension==='docx')word(read,title,out);
      else if(extension==='xlsx')sheets(read,out);
      else slides(read,out);
    }
  }catch(error){
    if([oversized,locked,importLimitMessage].includes(error.message))throw error;
    throw Error(invalid,{cause:error});
  }
  if(!out.pages.length)throw Error(empty);
  return out.pages;
}
