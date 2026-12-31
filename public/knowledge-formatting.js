import {pageEditorTokens,pageInlineTokens} from './issue-markdown.js';

const markers={
  bold:{style:'bold',open:'**',close:'**'},
  italic:{style:'italic',open:'*',close:'*'},
  underline:{style:'underline',open:'<u>',close:'</u>'},
};
const opening=styles=>styles.map(marker=>marker.open).join('');
const closing=styles=>styles.map(marker=>marker.close).reverse().join('');

// Each position stores the active styles at the caret just before that
// character. Ignore delimiter characters when checking a range of text.
const bits={bold:1,italic:2,underline:4,heading:8}, syntax=16;
const inlineBits={strong:bits.bold,em:bits.italic,u:bits.underline};
function inlineStyles(block,base){
  const result=new Uint8Array(block.content.length+1), stack=[];
  let current=base, pos=0;
  for(const token of block.children){
    const flag=inlineBits[token.tag], offset=token.meta?.offset;
    if(!flag||offset===undefined)continue;
    result.fill(current,pos,offset);
    pos=offset+(token.tag==='u'?(token.nesting===1?3:4):token.markup.length);
    result.fill(current|syntax,offset,pos);
    if(token.nesting===1){
      stack.push(current);
      current|=flag;
    }else current=stack.pop();
  }
  result.fill(current,pos);
  return result;
}

function pageStyles(value){
  const result=new Uint8Array(value.length+1), lines=value.split('\n'), starts=[0];
  for(const line of lines)starts.push(starts.at(-1)+line.length+1);
  let heading=0, row=0, column=0;
  for(const block of pageEditorTokens(value)){
    if(block.type==='heading_open'){
      heading=bits.heading;
      result.fill(heading|syntax,starts[block.map[0]],starts[block.map[1]]);
    }
    if(block.type==='heading_close')heading=0;
    if(block.type==='tr_open'){row=block.map[0];column=0;}
    if(block.type!=='inline'||!block.content)continue;
    const styles=inlineStyles(block,heading);
    // The parser strips heading, quote and list prefixes. Table cells
    // share the row's line number and appear in source order.
    if(block.map){row=block.map[0];column=0;}
    let offset=0;
    for(const line of block.content.split('\n')){
      const index=lines[row]?.indexOf(line,column)??-1;
      if(index>=0){
        result.set(styles.subarray(offset,offset+line.length+1),starts[row]+index);
        column=index+line.length;
      }
      offset+=line.length+1;
      if(block.map){row++;column=0;}
    }
  }
  return result;
}

export function trackFormatting(field,buttons){
  let source,styles;
  function update(){
    const {value,selectionStart:start,selectionEnd:end}=field;
    let active=0;
    if(field.ownerDocument.activeElement===field){
      if(source!==value){
        styles=pageStyles(value);
        source=value;
      }
      if(start===end)active=styles[start];
      else{
        let common=bits.bold|bits.italic|bits.underline|bits.heading;
        for(let i=start;i<end&&common;i++){
          if((styles[i]&syntax)||/\s/.test(value[i]))continue;
          common&=styles[i];
          active=common;
        }
      }
    }
    for(const button of buttons){
      const pressed=String(!!(active&bits[button.dataset.format]));
      if(button.getAttribute('aria-pressed')!==pressed)button.setAttribute('aria-pressed',pressed);
    }
  }
  for(const event of ['focus','blur','selectionchange','select','input','keyup','click'])
    field.addEventListener(event,update);
  update();
}

// Ask the preview parser which styles wrap the entire line. This distinguishes
// nested emphasis (***word***) from separate spans (**one** and **two**).
function readLine(line){
  const heading=line.match(/^#{1,6}[ \t]/)?.[0]||'';
  const rest=line.slice(heading.length);
  let text=rest.trim();
  if(!text)return;
  const styles=[];
  if(/^[*_<]/.test(text)){
    const tokens=pageInlineTokens(text).filter(token=>token.type!=='text'||token.content);
    const firstClose=[];
    for(const token of tokens)if(token.nesting===-1)firstClose[token.level]??=token;
    for(let i=0;i<tokens.length/2;i++){
      const first=tokens[i],last=tokens.at(-1-i);
      const style={strong_open:'bold',em_open:'italic',u_open:'underline'}[first.type];
      if(!style||firstClose[first.level]!==last)break;
      const marker=style==='underline'?markers.underline:{style,open:first.markup,close:last.markup};
      styles.push(marker);
      text=text.slice(marker.open.length,-marker.close.length);
    }
  }
  return {heading,styles,text,leading:rest.slice(0,rest.length-rest.trimStart().length),trailing:rest.slice(rest.trimEnd().length)};
}

// The editor keeps just the words selected. Include adjacent Markdown when
// the first opening and last closing markers are outside that selection.
export function toggleFormat(value,start,end,format,placeholder){
  const heading=format==='heading';
  let source=value.slice(start,end);
  if(source){
    const left=value.slice(0,start).match(/(?:\*|(?<![\p{L}\p{N}])_|<u>){1,4}$/u)?.[0]||'';
    const right=value.slice(end).match(/^(?:\*|_(?![\p{L}\p{N}])|<\/u>){1,4}/u)?.[0]||'';
    if(left||right){
      const lines=(left+source+right).split('\n');
      const first=readLine(lines[0]),last=lines.length===1?first:readLine(lines.at(-1));
      if(opening(first?.styles||[]).startsWith(left)&&closing(last?.styles||[]).endsWith(right)){
        start-=left.length;
        end+=right.length;
      }
    }
    const prefix=value.slice(value.lastIndexOf('\n',start-1)+1,start);
    if(heading&&/^#{1,6}[ \t]+$/.test(prefix))start-=prefix.length;
    source=value.slice(start,end);
  }else source=placeholder;

  const lines=source.split('\n'), parts=lines.map(readLine);
  const active=parts.filter(Boolean);
  if(!active.length)return;
  const hasStyle=part=>heading?part.heading:part.styles.some(marker=>marker.style===format);
  const remove=active.every(hasStyle);
  let first,last,result='';
  for(const [index,part] of parts.entries()){
    if(index)result+='\n';
    if(!part){result+=lines[index];continue;}
    let {heading:prefix,styles}=part;
    if(heading)prefix=remove?'':prefix||'## ';
    else if(remove)styles=styles.filter(marker=>marker.style!==format);
    else if(!hasStyle(part))styles.push(markers[format]);
    result+=prefix+part.leading+opening(styles);
    first??=result.length;
    result+=part.text;
    last=result.length;
    result+=closing(styles)+part.trailing;
  }
  const before=heading&&!remove&&start&&value[start-1]!=='\n'?'\n':'';
  const after=heading&&!remove&&end<value.length&&value[end]!=='\n'&&!result.endsWith('\n')?'\n':'';
  return {start,end,text:before+result+after,from:before.length+first,to:before.length+last,
    split:!!(before||after)};
}
