import {pageInlineTokens} from './issue-markdown.js';

const markers={
  bold:{style:'bold',open:'**',close:'**'},
  italic:{style:'italic',open:'*',close:'*'},
  underline:{style:'underline',open:'<u>',close:'</u>'},
};
const opening=styles=>styles.map(marker=>marker.open).join('');
const closing=styles=>styles.map(marker=>marker.close).reverse().join('');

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
