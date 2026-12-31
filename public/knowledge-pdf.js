import {PDFDocument,StandardFonts,rgb,PDFHexString,beginText,endText,showText,
  pushGraphicsState,popGraphicsState,setTextRenderingMode,setTextMatrix,setFontAndSize} from './vendor/knowledge/pdf.js';

const ink=rgb(.20,.15,.26), accent=rgb(.40,.25,.55), muted=rgb(.41,.37,.45);
const width=595, height=842, margin=52, available=width-margin*2;

// Helvetica covers the standard PDF Latin repertoire. For other scripts let
// the browser shape a line with local fonts, including joined scripts and
// emoji. A transparent Type 3 font with a Unicode map keeps the text available
// to PDF readers, copy/paste and subsequent imports. No font files leave the device.
function searchableLine(doc,page,text,x,y,size,lineWidth){
  const ctx=doc.context, code=n=>n.toString(16).padStart(2,'0');
  // PDF extraction applies the Unicode bidirectional algorithm to glyphs in
  // visual order. Canvas already places the visible glyphs in that order.
  const chars=Array.from(text.replace(/[\p{Script=Arabic}\p{Script=Hebrew}\p{M}]+/gu,
    part=>Array.from(part).reverse().join('')));
  const blank=ctx.register(ctx.stream('1000 0 d0'));
  const advance=lineWidth/chars.length;
  for(let start=0;start<chars.length;start+=100){
    const part=chars.slice(start,start+100);
    const names=part.map((_,index)=>'g'+index);
    const entries=part.map((c,i)=>'<'+code(i+1)+'> <'+PDFHexString.fromText(c).asString().slice(4)+'>');
    const cmap=`/CIDInit /ProcSet findresource begin 12 dict begin begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Knowledge-UCS def /CMapType 2 def
1 begincodespacerange <01> <64> endcodespacerange
${part.length} beginbfchar
${entries.join('\n')}
endbfchar endcmap CMapName currentdict /CMap defineresource pop end end`;
    const font=ctx.register(ctx.obj({Type:'Font',Subtype:'Type3',FontBBox:[0,0,1000,1000],
      FontMatrix:[.001,0,0,.001,0,0],FirstChar:1,LastChar:part.length,Widths:part.map(()=>1000),
      CharProcs:Object.fromEntries(names.map(name=>[name,blank])),Resources:{},
      Encoding:{Type:'Encoding',Differences:[1,...names]},ToUnicode:ctx.register(ctx.flateStream(cmap))}));
    const key=page.node.newFontDictionary('Unicode',font);
    page.pushOperators(pushGraphicsState(),beginText(),setFontAndSize(key,size),setTextRenderingMode(3),
      setTextMatrix(advance/size,0,0,1,x+start*advance,y),
      showText(PDFHexString.of(part.map((_,i)=>code(i+1)).join(''))),endText(),popGraphicsState());
  }
}

function localFont(size,bold,color){
  const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d');
  const font=(bold?'bold ':'')+size+'px sans-serif';
  ctx.font=font;
  return {
    measure:text=>ctx.measureText(text).width,
    async draw(doc,page,text,y){
      const lineWidth=Math.max(1,ctx.measureText(text).width), scale=2;
      canvas.width=Math.ceil((lineWidth+4)*scale);
      canvas.height=Math.ceil(size*1.6*scale);
      ctx.scale(scale,scale);ctx.font=font;
      ctx.fillStyle=color===accent?'#67408b':color===muted?'#685d73':'#332741';
      ctx.textAlign='left';
      ctx.fillText(text,2,size*1.15);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      const image=await doc.embedPng(await blob.arrayBuffer());
      page.drawImage(image,{x:margin-2,y:y-size*.45,width:canvas.width/scale,height:canvas.height/scale});
      searchableLine(doc,page,text,margin,y,size,lineWidth);
    },
  };
}

export async function pdfDocument(articles,wrap){
  const doc=await PDFDocument.create();
  doc.setTitle(articles[0].title);doc.setCreator('Issue tracker');
  const regular=await doc.embedFont(StandardFonts.Helvetica), bold=await doc.embedFont(StandardFonts.HelveticaBold);
  const latin=new Set(regular.getCharacterSet());
  let page,y;
  function start(){
    if(doc.getPageCount()>=400)throw Error('Choose fewer pages to export.');
    page=doc.addPage([width,height]);y=height-margin-13;
    page.drawRectangle({x:margin,y:height-margin+8,width:42,height:3,color:accent});
    page.drawLine({start:{x:margin,y:47},end:{x:width-margin,y:47},thickness:.6,color:rgb(.84,.80,.89)});
    page.drawText('Knowledge',{x:margin,y:30,font:bold,size:9,color:accent});
    const number=String(doc.getPageCount());
    page.drawText(number,{x:width-margin-regular.widthOfTextAtSize(number,9),y:30,font:regular,size:9,color:muted});
  }
  async function write({text,level,quote,header},title=false){
    const size=title?23:level?Math.max(12,18-level*1.5):11;
    const face=title||level||header?bold:regular;
    const color=level||header?accent:quote?muted:ink;
    const drawable=Array.from(text).every(c=>latin.has(c.codePointAt(0))||/[\r\n\t]/.test(c));
    const fallback=drawable?null:localFont(size,face===bold,color);
    const rows=wrap(text,available,fallback?.measure??(line=>face.widthOfTextAtSize(line,size)));
    if(level)y-=5;
    if(level&&y-size*1.42*rows.length<83)start();
    for(const line of rows){
      if(y-size<62)start();
      y-=size;
      if(line){
        if(fallback)await fallback.draw(doc,page,line,y);
        else page.drawText(line,{x:margin,y,size,font:face,color});
      }
      y-=size*.42;
    }
    y+=title?-12:-6;
  }
  for(const article of articles){
    start();
    await write({text:article.title},true);
    for(const line of article.lines)await write(line);
  }
  return new Blob([await doc.save()],{type:'application/pdf'});
}
