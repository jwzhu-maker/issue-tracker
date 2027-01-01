import {pageEditorTokens,pageInlineTokens} from './issue-markdown.js';
import {bindTypingStyles,markerEscape,needsExplicitMarkers} from './knowledge-typing.js';

const markers={
  bold:{style:'bold',open:'**',close:'**',explicit:{open:'<strong>',close:'</strong>'}},
  italic:{style:'italic',open:'*',close:'*',explicit:{open:'<em>',close:'</em>'}},
  underline:{style:'underline',open:'<u>',close:'</u>'},
  strike:{style:'strike',open:'~~',close:'~~'},
};
const opening=styles=>styles.map(marker=>marker.open).join('');
const closing=styles=>styles.map(marker=>marker.close).reverse().join('');
const multilineHeading={error:'Choose H1 or H2 to keep this multiline heading together.'};

// Each position stores the active styles at the caret just before that
// character. Ignore delimiter characters when checking a range of text.
const bits={bold:1,italic:2,underline:4,heading:8,strike:32}, syntax=16;
const inlineBits={strong:bits.bold,em:bits.italic,u:bits.underline,s:bits.strike};
function inlineStyles(block,base,spans){
  const result=new Uint8Array(block.content.length+1), stack=[];
  let current=base, pos=0;
  for(const token of block.children){
    const flag=inlineBits[token.tag], offset=token.meta?.offset;
    if(!flag||offset===undefined)continue;
    result.fill(current,pos,offset);
    pos=offset+token.markup.length;
    result.fill(current|syntax,offset,pos);
    if(token.nesting===1){
      stack.push({current,open:offset,start:pos});
      current|=flag;
    }else{
      const opening=stack.pop();
      current=opening.current;
      spans.push({flag,open:opening.open,start:opening.start,end:offset,close:pos});
    }
  }
  result.fill(current,pos);
  return result;
}

// Keep the actual heading markers separate from quote and list prefixes.
function headingRange(block,lines,starts){
  const [first,after]=block.map, start=starts[first],end=starts[after]-1;
  if(!block.markup.startsWith('#')){
    // Setext headings use a separate underline. Drop that line with its
    // preceding newline, leaving the original paragraph in its container.
    const underline=starts[after-1]+lines[after-1].search(/[-=]+[ \t]*$/);
    return {start,end,underline,cuts:[[starts[after-1]-1,end]]};
  }
  const line=lines[first], marker=line.indexOf(block.markup);
  const next=marker+block.markup.length;
  const cuts=[[start+marker,start+next+Number(/[ \t]/.test(line[next]||''))]];
  const trailing=line.match(/[ \t]+#+[ \t]*$/);
  if(trailing&&trailing.index>=next)cuts.push([Math.max(cuts[0][1],start+trailing.index),end]);
  return {start,end,cuts};
}

function pageStyles(value){
  const result=new Uint8Array(value.length+1), lines=value.split('\n'), starts=[0];
  for(const line of lines)starts.push(starts.at(-1)+line.length+1);
  const spans=[],headings=[],units=[],code=[],tables=[],containers=[];
  let heading=0, row=0, column=0;
  for(const block of pageEditorTokens(value)){
    if(block.type==='paragraph_open'&&block.level>0){
      const [first,after]=block.map;
      if(after>first+1){
        const prefix=containerPrefix(lines[first]).replace(/[^> \t]/g,' ');
        containers.push({start:starts[first],end:starts[after]-1,prefix});
      }
    }
    if(block.type==='fence'||block.type==='code_block')
      code.push([starts[block.map[0]],starts[block.map[1]]-1,true]);
    if(block.type==='table_open')tables.push([starts[block.map[0]],starts[block.map[1]]-1]);
    if(block.type==='heading_open'){
      heading=bits.heading;
      headings.push({...headingRange(block,lines,starts),level:Number(block.tag.slice(1))});
      result.fill(heading|syntax,starts[block.map[0]],starts[block.map[1]]);
    }
    if(block.type==='heading_close')heading=0;
    if(block.type==='tr_open'){row=block.map[0];column=0;}
    if(block.type!=='inline'||!block.content)continue;
    const local=[],styles=inlineStyles(block,heading,local);
    const positions=local.length||block.units?.length?new Int32Array(styles.length).fill(-1):null;
    // The parser strips heading, quote and list prefixes. Table cells
    // share the row's line number and appear in source order.
    if(block.map){row=block.map[0];column=0;}
    let offset=0;
    for(const line of block.content.split('\n')){
      // Table parsing consumes the final backslash before each literal
      // pipe. Restore those bytes when mapping cell tokens to the textarea.
      const raw=block.map?line:line.replaceAll('|','\\|');
      const index=lines[row]?.indexOf(raw,column)??-1;
      if(index>=0){
        let pos=starts[row]+index;
        if(offset&&index)result.fill(syntax,starts[row],pos);
        for(let i=0;i<=line.length;i++){
          if(positions)positions[offset+i]=pos;
          if(!block.map&&line[i]==='|')result[pos++]=styles[offset+i];
          result[pos++]=styles[offset+i];
        }
        column=index+raw.length;
      }
      offset+=line.length+1;
      if(block.map){row++;column=0;}
    }
    for(const {flag,open,start,end,close} of local){
      if(positions[open]>=0&&positions[close]>=0)
        spans.push({flag,open:positions[open],start:positions[start],end:positions[end],close:positions[close]});
    }
    for(const [start,end,labelEnd] of block.units||[]){
      if(positions[start]<0||positions[end]<0)continue;
      const range=[positions[start],positions[end]];
      if(labelEnd!==undefined)range.push(positions[labelEnd]);
      units.push(range);
      if(block.content[start]==='`')code.push(range);
    }
  }
  return {styles:result,spans,headings,units,code,tables,containers};
}

function sharedStyles(value,start,end,styles){
  if(start===end)return styles[start];
  let active=0,common=bits.bold|bits.italic|bits.underline|bits.heading;
  for(let i=start;i<end&&common;i++){
    if((styles[i]&syntax)||/\s/.test(value[i]))continue;
    common&=styles[i];
    active=common;
  }
  return active;
}

export function bindFormatting(field,buttons,insert,levels){
  let source,page,preferred=2;
  function index(value){
    if(source!==value){
      page=pageStyles(value);
      source=value;
    }
    return page;
  }
  // Read the actual selection on keydown, even before selectionchange has
  // refreshed the dropdown. Mixed levels have no single active shortcut.
  function headingLevel(active){
    const {value,selectionStart:start,selectionEnd:end}=field;
    const current=index(value);
    const selected=selectedHeadings(current.headings,start,end);
    if(!selected.length)return;
    // Keep Normal text selectable when the range also includes plain lines.
    if(!((active??sharedStyles(value,start,end,current.styles))&bits.heading))return null;
    const level=selected[0].level;
    return selected.every(h=>h.level===level)?level:null;
  }
  function update(){
    const {value,selectionStart:start,selectionEnd:end}=field;
    let active=0;
    if(field.ownerDocument.activeElement===field){
      active=sharedStyles(value,start,end,index(value).styles);
      if(start===end)active=typing.active(active);
      const level=headingLevel(active);
      levels.value=level===null?'':String(level??0);
    }
    for(const button of buttons){
      const pressed=String(!!(active&bits[button.dataset.format]));
      if(button.getAttribute('aria-pressed')!==pressed)button.setAttribute('aria-pressed',pressed);
    }
  }
  const typing=bindTypingStyles(field,{bits,markers,index,update,insert,splitSpan});
  for(const event of ['focus','blur','selectionchange','select','input','keyup','click'])
    field.addEventListener(event,update);
  update();
  function toggle(format,requested){
    const {value,selectionStart:start,selectionEnd:end}=field;
    if(start===end&&format!=='heading'){
      typing.toggle(format);
      return;
    }
    // Zero only removes existing headings, including in mixed selections.
    if(format==='heading'&&requested===0)
      return editHeadings(value,start,end,selectedHeadings(index(value).headings,start,end),0);
    const level=requested||preferred;
    const edit=start===end?toggleLineHeading(value,start,index(value),level,requested):
      toggleFormat(value,start,end,format,index(value),level,requested);
    if(edit?.error)return edit;
    if(requested)preferred=requested;
    if(!edit&&start===end)update();
    return edit;
  }
  return {toggle,headingLevel,lineChanged:typing.lineChanged};
}

// Ask the preview parser which styles wrap the entire line. This distinguishes
// nested emphasis (***word***) from separate spans (**one** and **two**).
function readLine(line){
  const heading=line.match(/^#{1,6}[ \t]/)?.[0]||'';
  const rest=line.slice(heading.length);
  let text=rest.trim();
  if(!text)return;
  const styles=[];
  if(/^[*_~<]/.test(text)){
    const tokens=pageInlineTokens(text).filter(token=>token.type!=='text'||token.content);
    const firstClose=[];
    for(const token of tokens)if(token.nesting===-1)firstClose[token.level]??=token;
    for(let i=0;i<tokens.length/2;i++){
      const first=tokens[i],last=tokens.at(-1-i);
      const style={strong_open:'bold',em_open:'italic',u_open:'underline',s_open:'strike'}[first.type];
      if(!style||firstClose[first.level]!==last)break;
      const marker={style,open:first.markup,close:last.markup};
      styles.push(marker);
      text=text.slice(marker.open.length,-marker.close.length);
    }
  }
  return {heading,styles,text,leading:rest.slice(0,rest.length-rest.trimStart().length),trailing:rest.slice(rest.trimEnd().length)};
}

// The first or last word in a split fragment can be separated from its
// delimiter by a blockquote continuation. Keep the quote on its own line.
function wrapFragment(text,left,right){
  const leading=text.match(/^\s*\n[ \t>]*/)?.[0]||'';
  const trailing=text.match(/\n[ \t>]*$/)?.[0]||'';
  const content=text.slice(leading.length,text.length-trailing.length).trim();
  if(!content)return text;
  const start=text.indexOf(content,leading.length);
  return text.slice(0,start)+left+content+markerEscape(content)+right+text.slice(start+content.length);
}

// Split a formatted selection into before, selected and after. Each nested
// span needs balanced delimiters on each side of a cut. Use a stack rather
// than recursing through arbitrarily deep emphasis in pasted Markdown.
function splitSpan(value,spans,span,start,end,units,flags){
  // A link or inline code inside this style must stay intact. Move cuts
  // outside the construct, then restore the user's original selection.
  const selectedStart=start,selectedEnd=end;
  // Markdown cannot close emphasis between punctuation and a word, or
  // open it between a word and punctuation. Keep adjacent punctuation
  // with the word, without crossing other formatting delimiters.
  if(start!==end&&span.flag!==bits.underline){
    const punctuation=/[\p{P}\p{S}]/u, word=/[^\s\p{P}\p{S}]/u;
    if(word.test(value[start])){
      while(start>span.start&&!(flags[start-1]&syntax)&&punctuation.test(value[start-1]))start--;
    }
    if(word.test(value[end-1])){
      while(end<span.end&&!(flags[end]&syntax)&&punctuation.test(value[end]))end++;
    }
  }
  for(const [left,right] of units){
    if(left<span.start||right>span.end)continue;
    if(left<start&&start<right)start=left;
    if(left<end&&end<right)end=right;
  }
  const events=[];
  for(const item of spans){
    if(item.open<span.open||item.close>span.close)continue;
    if(units.some(([a,b])=>span.start<=a&&a<=item.open&&item.close<=b&&b<=span.end))continue;
    events.push({at:item.open,next:item.start,item,open:true},{at:item.end,next:item.close,item,open:false});
  }
  events.sort((a,b)=>a.at-b.at);
  const punctuationAtCut=[
    start===end&&/[\p{P}\p{S}]$/u.test(value.slice(Math.max(0,start-2),start)),
    false,
    start===end&&/^[\p{P}\p{S}]/u.test(value.slice(end,end+2)),
  ];
  const stack=[];
  let parts=['','',''],pos=span.open;
  for(const {at,next,item,open} of events){
    parts[0]+=value.slice(pos,Math.min(at,start));
    parts[1]+=value.slice(Math.max(pos,start),Math.min(at,end));
    parts[2]+=value.slice(Math.max(pos,end),at);
    pos=next;
    if(open){
      stack.push(parts);
      parts=['','',''];
      continue;
    }
    const parent=stack.pop();
    // Use stars inside words. When typing, punctuation on either side of
    // the caret must stay in its original fragment, even beside a letter.
    const marker=item.flag===inlineBits.s?markers.strike:item.flag===bits.underline?markers.underline:
      item.flag===bits.bold?markers.bold:markers.italic;
    for(const [i,text] of parts.entries()){
      const explicit=value[item.open]==='<'||punctuationAtCut[i];
      const {open:left,close:right}=explicit&&marker.explicit?marker.explicit:marker;
      if(!text.trim()||i===1&&item.flag===span.flag)parent[i]+=text;
      else if(item.flag===bits.underline)parent[i]+=left+text+markerEscape(text)+right;
      else parent[i]+=wrapFragment(text,left,right);
    }
    parts=parent;
  }
  const [before,selected,after]=parts;
  if(start===end)return {before,after};
  const middle=readLine(selected);
  const from=before.length+middle.leading.length+opening(middle.styles).length;
  const escape=/^[*~<]/.test(after)?markerEscape(selected):'';
  return {start:span.open,end:span.close,text:before+selected+escape+after,
    from:from+selectedStart-start,to:from+middle.text.length-(end-selectedEnd)};
}

// A heading is a line prefix, not a persistent typing style. The textarea's
// normal newline ends it and leaves the next line ready for ordinary text.
function toggleLineHeading(value,at,{headings,code,tables,units,spans,containers},level,requested){
  const heading=headings.find(h=>h.start<=at&&at<=h.end);
  if(heading)return editHeadings(value,at,at,[heading],requested);
  const start=at?value.lastIndexOf('\n',at-1)+1:0;
  const newline=value.indexOf('\n',at),end=newline<0?value.length:newline;
  // Don't turn a table row into a heading or break a multiline construct.
  const crosses=(a,b)=>a<start&&b>start||a<end&&b>end;
  if(code.some(([a,b,block])=>block&&a<=at&&at<=b)||tables.some(([a,b])=>a<=at&&at<=b)||
    units.some(([a,b])=>crosses(a,b))||spans.some(s=>crosses(s.open,s.close)))return;
  const line=value.slice(start,end);
  // Markdown allows a paragraph to continue without repeating a quote or
  // list indent. A heading breaks that paragraph on both sides, so make
  // the missing prefixes explicit here and on the next line.
  const container=containers.find(c=>c.start<=start&&end<=c.end);
  const original=container&&start>container.start?continuationPrefix(line):containerPrefix(line);
  const prefix=container&&start>container.start?completePrefix(original,container.prefix):original;
  let text=prefix+'#'.repeat(level)+' '+line.slice(original.length),finish=end;
  if(container&&end<container.end){
    const next=continuationPrefix(value.slice(end+1));
    const full=completePrefix(next,container.prefix);
    if(next!==full){
      text+='\n'+full;
      finish=end+1+next.length;
    }
  }
  const caret=Math.max(0,at-start-original.length)+prefix.length+level+1;
  return {start,end:finish,text,from:caret,to:caret,restore:prefix!==original||finish!==end};
}

const continuationPrefix=line=>line.match(/^[> \t]*/)[0];
function completePrefix(prefix,required){
  const width=part=>part.replace(/\t/g,'    ').length;
  const parts=prefix.split('>');
  return required.split('>').some((part,i)=>i>=parts.length||width(parts[i])<width(part))?required:prefix;
}

function containerPrefix(line){
  // Nested list continuations can span several indentation levels. The
  // parser already excludes indented code before we add heading markers.
  return line.match(/^[ \t]*(?:(?:>|(?:[-*+]|\d{1,9}[.)])[ \t])[ \t]*)*/)[0];
}

function selectedHeadings(headings,start,end){
  return headings.filter(h=>start===end?h.start<=start&&start<=h.end:h.start<end&&start<h.end);
}

// The button removes formatting. The dropdown replaces just the markers,
// keeping the selection anchored in the original content.
function editHeadings(value,start,end,headings,level){
  const cuts=[];
  for(const h of headings){
    if(!level){cuts.push(...h.cuts);continue;}
    if(h.level===level)continue;
    if(h.underline===undefined){
      cuts.push([...h.cuts[0],'#'.repeat(level)+' ']);
    }else if(level<=2){
      cuts.push([h.underline,h.end,level===1?'===':'---']);
    }else{
      const line=value.slice(h.start,h.cuts[0][0]);
      if(line.includes('\n'))return multilineHeading;
      const pos=h.start+containerPrefix(line).length;
      cuts.push([pos,pos,'#'.repeat(level)+' '],...h.cuts);
    }
  }
  if(!cuts.length)return;
  const begin=Math.min(start,cuts[0][0]),finish=Math.max(end,cuts.at(-1)[1]);
  let pos=begin,text='',from=start-begin,to=end-begin;
  for(const [left,right,replacement=''] of cuts){
    text+=value.slice(pos,left)+replacement;
    const delta=at=>at>=right?replacement.length-(right-left):-Math.max(0,at-left);
    from+=delta(start);
    to+=delta(end);
    pos=right;
  }
  return {start:begin,end:finish,text:text+value.slice(pos,finish),from,to};
}

// Joining pieces of literal text can create a new link. A removed delimiter
// can be inside an existing label, but never inside an existing destination.
function preserveLiteralLinks(value,start,end,text,from,to,joins){
  const draft=value.slice(0,start)+text+value.slice(end);
  const escapes=[];
  if(/[\[<]/.test(draft)){
    for(const [left,right,labelEnd] of pageStyles(draft).units){
      if(labelEnd===undefined||right<=start||left>=start+text.length)continue;
      const image=draft[left]==='!';
      if(image&&joins.has(left+1))escapes.push(left);
      else for(let at=labelEnd+1;at<right;at++){
        if(!joins.has(at))continue;
        escapes.push(left+Number(image));
        break;
      }
    }
  }
  if(!escapes.length)return preserveParagraphs(value,start,end,text,from,to);
  // The opening bracket can precede the selected phrase, e.g. [label]**(url)**.
  const begin=Math.min(start,escapes[0]);
  let output='',pos=begin;
  for(const at of escapes){
    output+=draft.slice(pos,at)+'\\';
    pos=at;
  }
  output+=draft.slice(pos,start+text.length);
  const offset=n=>start-begin+n+escapes.filter(at=>at<=start+n).length;
  return {...preserveParagraphs(value,begin,end,output,offset(from),offset(to)),restore:true};
}

// Removing inline markers must not turn a paragraph into a list, heading,
// quote, rule or fence. Keep existing container prefixes outside the edit.
function preserveParagraphs(value,start,end,text,from,to){
  const left=value.slice(start?value.lastIndexOf('\n',start-1)+1:0,start);
  const right=value.slice(end).split('\n',1)[0];
  const before=(left+value.slice(start,end)+right).split('\n');
  const after=(left+text+right).split('\n');
  const block=/^(?:#{1,6}(?:[ \t]|$)|>|[-+*](?:[ \t]|$)|(\d{1,9})[.)](?:[ \t]|$)|(?:-[ \t]*){3,}$|(?:\*[ \t]*){3,}$|(?:_[ \t]*){3,}$|=+[ \t]*$|-+[ \t]*$|`{3}|~{3})/;
  let pos=-left.length,added=0;
  for(const [i,line] of after.entries()){
    const prefix=containerPrefix(before[i]);
    const base=pos;
    pos+=line.length+1;
    if(line===before[i]||!line.startsWith(prefix))continue;
    const match=block.exec(line.slice(prefix.length));
    if(!match||block.test(before[i].slice(prefix.length)))continue;
    // For ordered lists, escape the punctuation after the number.
    const column=prefix.length+(match[1]?.length??0);
    const offset=base+column;
    if(offset<0||offset>=text.length)continue;
    after[i]=line.slice(0,column)+'\\'+line.slice(column);
    if(from>=offset+added)from++;
    if(to>=offset+added)to++;
    added++;
  }
  if(added)text=after.join('\n').slice(left.length,left.length+text.length+added);
  return {start,end,text,from,to,restore:added>0};
}

// The editor keeps just the words selected. Include adjacent Markdown when
// the first opening and last closing markers are outside that selection.
function toggleFormat(value,start,end,format,{styles:flags,spans,headings,units,code,tables},level,requested){
  const heading=format==='heading';
  let leadingEscape=0;
  let source=value.slice(start,end);
  if(source){
    // Format a complete link or a range inside its label. Never insert
    // delimiters across a link boundary or inside its destination.
    for(const [left,right,labelEnd] of units){
      if(labelEnd===undefined||end<=left||start>=right||start<=left&&end>=right)continue;
      if(start<=left+Number(value[left]==='!')||end>labelEnd)return;
      if(heading){start=left;end=right;}
    }
    // Match the parsed span before splitting into lines. A single pair can
    // enclose line breaks and its delimiters may be inside the selection.
    if(!heading&&(sharedStyles(value,start,end,flags)&bits[format])){
      let first=start,last=end;
      while(first<last&&((flags[first]&syntax)||/\s/.test(value[first])))first++;
      while(last>first&&((flags[last-1]&syntax)||/\s/.test(value[last-1])))last--;
      const matches=spans.filter(s=>s.flag===bits[format]&&s.start<last&&s.end>first).sort((a,b)=>a.open-b.open);
      if(matches.length){
        // A selection can cover separate formatted phrases. Preserve the
        // original separators and only split spans cut by a selection edge.
        const begin=matches[0].open,joins=new Set();
        let text='',from,to,pos=begin;
        for(let i=0;i<matches.length;i++){
          const span=matches[i];
          if(span.open<pos)continue;
          text+=value.slice(pos,span.open);
          if(first<=span.start&&last>=span.end){
            from??=text.length;
            joins.add(begin+text.length);
            // Strip every nested pair of this style, preserving unrelated
            // markers and the original text between them.
            const cuts=[];
            while(matches[i+1]?.open<span.close){
              const nested=matches[++i];
              cuts.push([nested.open,nested.start],[nested.end,nested.close]);
            }
            let cursor=span.start;
            for(const [left,right] of cuts.sort((a,b)=>a[0]-b[0])){
              text+=value.slice(cursor,left);
              joins.add(begin+text.length);
              cursor=right;
            }
            text+=value.slice(cursor,span.end);
            to=text.length;
            joins.add(begin+to);
          }else{
            const edit=splitSpan(value,spans,span,first,last,units,flags);
            from??=text.length+edit.from;
            to=text.length+edit.to;
            text+=edit.text;
          }
          pos=span.close;
        }
        return preserveLiteralLinks(value,begin,pos,text,from,to,joins);
      }
    }
    if(heading&&(sharedStyles(value,start,end,flags)&bits.heading))
      return editHeadings(value,start,end,selectedHeadings(headings,start,end),requested);
    if(heading&&tables.some(([a,b])=>start<b&&end>a))return;
    // Markers inside code are literal. Avoid inserting Markdown in code
    // or interpreting a selected example as a formatted substring.
    if(code.some(([left,right,block])=>start<right&&end>left&&(block||start>left||end<right)))return;
    // Spans arrive in closing order, so inner pairs expand before their
    // parents. Only adopt actual delimiters, never escaped lookalikes.
    for(const span of spans){
      if(span.start===start&&span.end<=end)start=span.open;
      if(span.end===end&&span.start>=start)end=span.close;
    }
    // A literal Markdown punctuation character and its escape must travel
    // together. Otherwise readLine can interpret the selection as markup.
    if(!(flags[start]&syntax)&&/[!-/:-@\x5b-\x60{-~]/.test(value[start])&&markerEscape(value,start)){
      start--;
      leadingEscape=1;
    }
    const prefix=value.slice(value.lastIndexOf('\n',start-1)+1,start);
    if(heading&&/^#{1,6}[ \t]+$/.test(prefix))start-=prefix.length;
    source=value.slice(start,end);
  }

  // A soft break inside a code span, link or existing emphasis pair
  // belongs to that inline construct. Never put markers on either side.
  const lines=[];
  let lineStart=0;
  if(source.includes('\n')){
    const ranges=[...units,...spans.map(s=>[s.open,s.close])]
      .filter(([a,b])=>a>=start&&b<=end).sort(([a],[b])=>a-b);
    let next=0,protectedEnd=0;
    for(let i=source.indexOf('\n');i>=0;i=source.indexOf('\n',i+1)){
      while(next<ranges.length&&ranges[next][0]<=start+i)
        protectedEnd=Math.max(protectedEnd,ranges[next++][1]);
      if(start+i<protectedEnd)continue;
      lines.push(source.slice(lineStart,i));
      lineStart=i+1;
    }
  }
  lines.push(source.slice(lineStart));
  const parts=lines.map(readLine);
  const active=parts.filter(Boolean);
  if(!active.length)return;
  const hasStyle=part=>heading?part.heading:part.styles.some(marker=>marker.style===format);
  let first,last,result='',escaped=false;
  for(const [index,part] of parts.entries()){
    if(index)result+='\n';
    if(!part){result+=lines[index];continue;}
    // ATX headings end at the first newline. A Setext heading keeps a
    // multiline inline construct in one block without editing its content.
    if(heading&&lines[index].includes('\n')){
      if(level>2)return multilineHeading;
      first??=result.length;
      result+=lines[index];
      last=result.length;
      result+=level===1?'\n===':'\n---';
      continue;
    }
    const {styles}=part,prefix=heading?'#'.repeat(level)+' ':part.heading;
    if(!heading&&!hasStyle(part)){
      const marker=markers[format];
      const explicit=marker.explicit&&needsExplicitMarkers(value,
        index||prefix||part.leading?0:start,index<parts.length-1||part.trailing?value.length:end,part.text);
      styles.push(explicit?marker.explicit:marker);
    }
    if(styles.length&&!index&&!prefix&&!part.leading&&markerEscape(value,start)){
      result+='\\';
      escaped=true;
    }
    result+=prefix+part.leading+opening(styles);
    first??=result.length;
    result+=part.text;
    last=result.length;
    if(styles.length&&markerEscape(part.text)){
      result+='\\';
      escaped=true;
    }
    result+=closing(styles)+part.trailing;
  }
  let before=heading&&start&&value[start-1]!=='\n'?'\n':'';
  // Avoid including the preceding paragraph in the Setext heading.
  if(heading&&lines[0].includes('\n')&&start&&!value.slice(0,start).endsWith('\n\n'))before+='\n';
  const after=heading&&end<value.length&&value[end]!=='\n'&&!result.endsWith('\n')?'\n':'';
  return {start,end,text:before+result+after,from:before.length+first+leadingEscape,to:before.length+last,
    restore:!!(before||after||escaped||leadingEscape)};
}
