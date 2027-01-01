import {MarkdownIt} from './vendor/markdown.js';
import {trackerMarkdown,trackerTarget,httpsLink} from './knowledge-model.js';
import {formats,short} from './knowledge-documents.js';

const markdown=trackerMarkdown(MarkdownIt);
const ink='332741', accent='67408B', quiet='685D73';
const clean=text=>text.replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu,'');
const plain=runs=>runs.map(run=>run.text).join('');

// Work from the same Markdown grammar as the reader. Never put HTML, active
// Office content, or the public link secret in a generated document.
function inline(tokens,urlFor){
  const runs=[];
  let bold=false,italics=false,underline=0,link;
  for(const token of tokens){
    switch(token.type){
      case 'strong_open':case 'strong_close':bold=token.nesting===1;break;
      case 'em_open':case 'em_close':italics=token.nesting===1;break;
      case 'u_open':case 'u_close':underline+=token.nesting;break;
      case 'link_open':{
        const href=token.attrGet('href'), target=trackerTarget(href);
        // Attachment references are private to a page. Export only their labels.
        if(target&&target.type!=='attachment'&&urlFor)link=new URL(urlFor(target.type,target.id),location.origin).href;
        else if(httpsLink(href))link=href;
        break;
      }
      case 'link_close':link=undefined;break;
      case 'softbreak':case 'hardbreak':runs.push({text:'\n'});break;
      default:
        if(token.content)runs.push({text:clean(token.content),bold,italics,underline,code:token.type==='code_inline',link});
    }
  }
  return runs;
}

function sections(page,urlFor){
  const blocks=[], lists=[];
  let level=0,quote=0,prefix='',table,row;
  for(const token of markdown.parse(page.body,{tableCellBudget:512,knowledge:true})){
    switch(token.type){
      case 'heading_open':level=Number(token.tag.slice(1));break;
      case 'heading_close':level=0;break;
      case 'blockquote_open':quote++;break;
      case 'blockquote_close':quote--;break;
      case 'ordered_list_open':lists.push(Number(token.attrGet('start')??1));break;
      case 'bullet_list_open':lists.push(null);break;
      case 'bullet_list_close':case 'ordered_list_close':lists.pop();break;
      case 'list_item_open':
        prefix='  '.repeat(lists.length-1)+(lists.at(-1)===null?'• ':String(lists[lists.length-1]++)+'. ');
        break;
      case 'list_item_close':prefix='';break;
      case 'table_open':table=[];break;
      case 'tr_open':row=[];table.push(row);break;
      case 'table_close':blocks.push({table});table=null;break;
      case 'hr':blocks.push({runs:[{text:'—'}]});break;
      case 'code_block':case 'fence':blocks.push({runs:[{text:clean(token.content).trimEnd(),code:true}]});break;
      case 'inline':{
        const runs=inline(token.children,urlFor);
        if(table){row.push(plain(runs));break;}
        if(prefix){runs.unshift({text:prefix});prefix='';}
        blocks.push({level,runs,quote:quote>0});
        break;
      }
    }
  }
  return {title:clean(page.title),blocks};
}

async function word(articles){
  const {Document,HeadingLevel,Packer,Paragraph,TextRun,Table,TableCell,TableRow,WidthType,ExternalHyperlink}=
    await import('./vendor/knowledge/word.js');
  const children=[];
  function textRuns({text,link,bold,italics,underline,code},level,quote){
    const pieces=text.split('\n').map((part,i)=>new TextRun({text:part,break:i?1:0,bold:bold||!!level,
      italics:italics||quote,font:code?'Consolas':'Calibri',color:link||level?accent:quote?quiet:ink,
      size:level?Math.max(24,36-level*3):22,...(link||underline?{underline:{}}:{})}));
    return link?[new ExternalHyperlink({link,children:pieces})]:pieces;
  }
  for(const [index,{title,blocks}] of articles.entries()){
    children.push(new Paragraph({heading:HeadingLevel.TITLE,pageBreakBefore:index>0,spacing:{after:260},
      children:[new TextRun({text:title,bold:true,color:ink,size:44})]}));
    for(const {level,runs,table,quote} of blocks){
      if(table){
        // Word accepts at most 63 columns in a table.
        if(table[0].length>63){
          for(const row of table)children.push(new Paragraph({text:row.join('  |  ')}));
          continue;
        }
        children.push(new Table({width:{size:100,type:WidthType.PERCENTAGE},
          rows:table.map((cells,i)=>new TableRow({tableHeader:i===0,children:cells.map(text=>
            new TableCell({shading:{fill:i===0?accent:i%2?'F6F3FA':'FFFFFF'},
              margins:{top:75,bottom:75,left:100,right:100},
              children:[new Paragraph({children:[new TextRun({text,bold:i===0,color:i===0?'FFFFFF':ink,size:21})]})],
            }))}))}));
        children.push(new Paragraph({text:''}));
      }else children.push(new Paragraph({
        ...(level?{heading:HeadingLevel['HEADING_'+level],keepNext:true}:{}),
        ...(quote?{indent:{left:360}}:{}),spacing:{before:level?180:0,after:150,line:304},
        children:runs.flatMap(run=>textRuns(run,level,quote)),
      }));
    }
  }
  return Packer.toBlob(new Document({creator:'Issue tracker',title:articles[0].title,sections:[{children}]}));
}

function sheetName(title,used){
  let base=title.replace(/[\\/?*[\]:]/g,' ').trim().replace(/^'+|'+$/g,'').trim();
  if(!base||base.toLowerCase()==='history')base='Knowledge';
  let suffix='',n=1;
  for(;;){
    const name=short(base,31-suffix.length).replace(/'+$/,'')+suffix;
    if(!used.has(name.toLowerCase())){used.add(name.toLowerCase());return name;}
    suffix=' ('+(++n)+')';
  }
}

// Excel clips wrapped content above its 409-point row height limit. Keep
// ordinary values in a single cell and split long ones at a nearby word.
function cellParts(value,width){
  const lines=wrapText(value,width,units).length;
  if(lines<=20)return [{value,lines}];
  const middle=Math.floor(value.length/2);
  let cut=value.lastIndexOf(' ',middle)+1;
  if(cut<middle*.7)cut=middle;
  if(/[\ud800-\udbff]/.test(value[cut-1]))cut--;
  return [...cellParts(value.slice(0,cut),width),...cellParts(value.slice(cut),width)];
}
async function excel(articles){
  const {default:write,workbookFeatures}=await import('./vendor/knowledge/excel.js');
  const names=new Set();
  const sheets=articles.map(({title,blocks})=>{
    const width=Math.max(1,...blocks.map(b=>b.table?.[0]?.length??1));
    const columns=Array.from({length:width},()=>({width:width===1?94:Math.max(20,Math.ceil(98/width))}));
    const textColumns=Math.min(width,Math.ceil(98/columns[0].width));
    const data=[];
    function addRow(values,header=false,merge=false){
      const capacity=columns[0].width*(merge?textColumns:1)*.46;
      const parts=values.map(value=>cellParts(value,capacity));
      const count=Math.max(...parts.map(part=>part.length));
      const backgroundColor=header?'#'+accent:data.length%2?'#F5F2F9':'#FFFFFF';
      for(let i=0;i<count;i++){
        const height=10+17*Math.max(...parts.map(part=>part[i]?.lines??1));
        const cells=parts.map(part=>({type:String,value:part[i]?.value??'',wrap:true,alignVertical:'top',align:'left',
          fontWeight:header?'bold':'normal',height,backgroundColor,textColor:header?'#FFFFFF':'#'+ink,
          ...(textColumns>1&&merge?{columnSpan:textColumns}:{})}));
        if(merge)while(cells.length<textColumns)cells.push(null);
        data.push(cells);
      }
    }
    addRow([title],true,true);
    for(const block of blocks){
      if(block.table)block.table.forEach((row,i)=>addRow(row,i===0));
      else for(const line of plain(block.runs).split('\n'))addRow([line],Boolean(block.level),true);
    }
    return {sheet:sheetName(title,names),stickyRowsCount:1,showGridLines:false,columns,data};
  });
  return write(sheets,{features:workbookFeatures()}).toBlob();
}

function* linesOf(blocks){
  for(const block of blocks){
    if(block.table){
      // Keep compact tables editable in a presentation. For very wide grids
      // or tall cells, let text flow across as many slides or pages as needed.
      const table=block.table, columns=table[0].length;
      if(columns<=6){
        const width=(11.7/columns-.22)*72/15;
        const heights=table.map(row=>Math.max(...row.map(text=>wrapText(text,width,units).length)));
        if(heights.every(height=>height<=7)){
          yield {table,heights};
          continue;
        }
      }
      for(const [n,row] of table.entries())yield {text:row.join('     |     '),header:n===0};
    }else yield {text:plain(block.runs),level:block.level,quote:block.quote};
  }
}

// Wrap at words when possible and at code point boundaries for long URLs,
// CJK text and logs. Yield real continuation rows instead of clipping a box.
export function wrapText(text,width,measure){
  const lines=[];
  for(const paragraph of text.replaceAll('\t','    ').split(/\r?\n/)){
    let line='';
    for(const word of paragraph.split(/(\s+)/).filter(Boolean)){
      if(line&&measure(line+word)>width){
        lines.push(line.trimEnd());line='';
        if(!word.trim())continue;
      }
      if(measure(word)<=width){line+=word;continue;}
      for(const char of word){
        if(line&&measure(line+char)>width){lines.push(line);line='';}
        line+=char;
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}
const units=text=>Array.from(text).reduce((n,c)=>n+(c.codePointAt(0)>0x2ff?1.05:/[MW@%]/.test(c)?.9:/[ilI.,' ]/.test(c)?.32:.61),0);

async function slides(articles){
  const {default:Presentation}=await import('./vendor/knowledge/slides.js');
  const deck=new Presentation();
  deck.layout='LAYOUT_WIDE';deck.author='Issue tracker';deck.title=articles[0].title;
  let count=0;
  const base={margin:0,fontFace:'Calibri',valign:'middle',align:'left',color:ink,wrap:false,fit:'shrink'};
  for(const {title,blocks} of articles){
    let slide,y;
    function start(){
      if(++count>400)throw Error('Choose fewer pages to export.');
      slide=deck.addSlide();
      slide.background={color:'FFFFFF'};
      slide.addShape(deck.ShapeType.rect,{x:0,y:0,w:.15,h:7.5,fill:{color:accent},line:{transparency:100}});
      const fontSize=Math.min(29,Math.max(10,Math.floor(1610/Math.max(1,units(title)))));
      slide.addText(title,{...base,x:.73,y:.33,w:11.92,h:.92,fontSize,bold:true,wrap:true,objectName:'KnowledgeTitle'});
      slide.addShape(deck.ShapeType.line,{x:.73,y:1.41,w:11.86,h:0,line:{color:'D7C8E2',width:1}});
      slide.addText('Knowledge',{...base,x:.73,y:7.02,w:9,h:.23,fontSize:11,bold:true,color:accent,objectName:'KnowledgeFooter'});
      slide.addText(String(count),{...base,x:11.34,y:7.02,w:1.25,h:.23,fontSize:11,align:'right',color:quiet,objectName:'KnowledgeFooter'});
      y=1.68;
    }
    start();
    for(const {text,level,header,quote,table,heights} of linesOf(blocks)){
      if(table){
        const sizes=heights.map(lines=>.13+lines*.3);
        let next=1;
        do{
          if(y+sizes[0]+(sizes[next]??0)>6.8)start();
          const top=y, indices=[0];
          y+=sizes[0];
          while(next<table.length&&y+sizes[next]<=6.8){
            indices.push(next);
            y+=sizes[next++];
          }
          const cells=indices.map(i=>table[i].map(text=>({text,options:{
            bold:i===0,color:i===0?'FFFFFF':ink,fill:{color:i===0?accent:i%2?'F5F2F9':'FFFFFF'},
          }})));
          slide.addTable(cells,{x:.76,y:top,w:11.82,h:y-top,rowH:indices.map(i=>sizes[i]),autoPage:false,
            border:{color:'DBD2E5',pt:.6},margin:[.04,.09,.04,.09],fontFace:'Calibri',fontSize:15,
            align:'left',valign:'middle'});
          y+=.16;
        }while(next<table.length);
        continue;
      }
      const size=level?21:header?17:18, height=level?.43:.36;
      const rows=wrapText(text,11.55*72/size,units);
      if(level&&y+height+.48>6.8)start();
      for(const line of rows){
        if(y+height>6.8)start();
        if(line)slide.addText(line,{...base,x:.76,y,w:11.82,h:height,fontSize:size,bold:Boolean(level||header),
          color:level||header?accent:quote?quiet:ink,italic:quote});
        y+=height;
      }
      y+=.13;
    }
  }
  return deck.write({outputType:'blob',compression:true});
}

export async function exportDocument(pages,format,urlFor){
  if(!pages.length||!Object.hasOwn(formats,format))throw Error('Choose a file format.');
  const articles=pages.map(page=>sections(page,urlFor));
  const writer={docx:word,xlsx:excel,pptx:slides,pdf:async articles=>{
    const {pdfDocument}=await import('./knowledge-pdf.js');
    return pdfDocument(articles.map(({title,blocks})=>({title,lines:linesOf(blocks)})),wrapText);
  }}[format];
  const blob=await writer(articles);
  return new Blob([blob],{type:formats[format].mime});
}
