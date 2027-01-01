// Stars cannot open between a word and punctuation, or close between
// punctuation and a word. Both typing and selections need paired tags there.
export function needsExplicitMarkers(value,start,end,first,last=first){
  const word=/[^\s\p{P}\p{S}]/u;
  return word.test(value[start-1]||'')&&/^[\p{P}\p{S}]/u.test(first)||
    word.test(value[end]||'')&&/[\p{P}\p{S}]$/u.test(last)||
    first.startsWith('*')||last.trimEnd().endsWith('*');
}

// A generated marker after an odd run of backslashes needs one extra
// backslash to preserve the literal text on the left of the marker.
export function markerEscape(line,at=line.length){
  let pos=at;
  while(pos&&line[pos-1]==='\\')pos--;
  return (at-pos)%2?'\\':'';
}

// Typing styles belong to this editor only. Keep the choice separate from
// the Markdown so an empty toggle never changes the draft or its length.
export function bindTypingStyles(field,{bits,markers,index,update,insert,splitSpan}){
  let enabled=0, suppressed=0, offAt, run, previous, composition, writing=false;
  const active=styles=>(styles|enabled)&~(offAt===field.selectionStart?suppressed:0);
  const current=(value,at)=>run&&run.value===value&&run.caret===at;

  // Adding or removing a heading prefix moves the current phrase. Keep
  // its closing markers with it when Enter finishes the line.
  function lineChanged(value,at){
    const caret=field.selectionStart, shift=caret-at;
    if(offAt===at)offAt=caret;
    if(current(value,at)){
      const start=run.start+shift,end=run.end+shift;
      if(field.value.slice(start,end)===value.slice(run.start,run.end))
        run={...run,start,end,caret,value:field.value};
    }
    update();
  }

  function toggle(format){
    field.focus();
    const {value,selectionStart:at}=field, flag=bits[format];
    const page=index(value), on=active(page.styles[at])&flag;
    // Finish this run before starting a different combination of styles.
    if(current(value,at))previous=run;
    let next=current(value,at)?run.end:at;
    run=null;
    if(offAt!==at)suppressed=0;
    if(on){
      enabled&=~flag;
      const span=page.spans.find(s=>s.flag===flag&&s.end===next);
      if(span)next=span.close;
      if(page.styles[next]&flag)suppressed|=flag;
    }else{
      enabled|=flag;
      suppressed&=~flag;
    }
    // Switching off and back on without typing should continue the
    // original phrase, not produce two touching pairs of identical stars.
    if(previous?.value===value&&previous.end===next&&previous.mask===enabled&&!suppressed){
      run=previous;
      next=run.caret;
    }
    offAt=next;
    field.setSelectionRange(next,next);
    update();
  }

  function wrap(start,end,raw,mask,prior='',following=''){
    const tags=needsExplicitMarkers(field.value,start,end,prior||raw,following||raw);
    const styles=['strike','underline','bold','italic'].filter(f=>mask&bits[f])
      .map(f=>(tags&&markers[f].explicit)||markers[f]);
    const open=styles.map(m=>m.open).join(''),close=styles.reverse().map(m=>m.close).join('');
    // Trailing spaces must stay outside emphasis. Bring them back inside
    // when the next word arrives, leaving the draft valid at every step.
    // A final unpaired backslash escapes the closing marker. Keep its
    // temporary escape after the caret so further typing can replace it.
    let suffix=close;
    function surround(line,offset=0){
      const prefix=open&&!offset?markerEscape(field.value,start):'';
      suffix=close&&markerEscape(line)+close;
      return prefix+open+line+suffix;
    }
    if(following){
      const text=surround(raw+following);
      return {start,end,text,cursor:text.length-suffix.length-following.length};
    }
    const text=prior?surround(prior+raw.trimEnd())+raw.slice(raw.trimEnd().length):
      raw.replace(/\S(?:[^\n]*\S)?/g,surround);
    const cursor=text.length-(/\s$/.test(raw)||!text?0:suffix.length);
    return {start,end,text,cursor,run:mask&&raw.trim()?{start,raw,mask,prior,end:start+text.length}:null};
  }

  function plan(value,at,data){
    if(current(value,at)){
      if(data==='\n')return {start:run.end,end:run.end,text:data,cursor:1};
      return wrap(run.start,run.end,run.raw+data,run.mask,run.prior);
    }
    const page=index(value), present=page.styles[at];
    if(page.code.some(([left,right,block])=>block?at>=left&&at<=right:at>left&&at<right))return;
    if(page.units.some(([left,right])=>left<at&&at<right&&
      (value[left]==='<'||at>value.lastIndexOf(']',right-1))))return;
    const mask=enabled&~present;
    const remove=offAt===at?suppressed&present:0;
    if(remove){
      // Split surrounding Markdown only once the user actually types.
      const spans=page.spans.filter(s=>s.start<=at&&at<=s.end);
      const span=spans.findLast(s=>remove&s.flag);
      if(!span||page.units.some(([a,b])=>a<at&&at<b&&a>=span.start&&b<=span.end))return;
      const {before,after}=splitSpan(value,page.spans,span,at,at,page.units,page.styles);
      const inner=spans.reduce((flags,s)=>s.open>=span.open?flags|s.flag:flags,0);
      const edit=wrap(span.open+before.length,at,data,mask|(inner&~remove));
      return {start:span.open,end:span.close,text:before+edit.text+after,
        cursor:before.length+edit.cursor,run:edit.run};
    }
    if(!mask||!data.trim())return;
    const edit=wrap(at,at,data,mask);
    // Continue matching emphasis instead of leaving literal stars between
    // two words. At the start of a phrase, keep the caret before its text.
    const stars='*'.repeat((mask&bits.bold?2:0)+(mask&bits.italic?1:0));
    if(stars&&!(mask&bits.underline)&&/^\S/.test(data)){
      const adjacent=page.spans.find(s=>(s.close===at||s.open===at)&&
        value.startsWith(stars,s.open)&&value.endsWith(stars,s.close)&&
        value[s.open+stars.length]!=='*'&&value[s.close-stars.length-1]!=='*');
      if(adjacent){
        if(adjacent.close===at){
          const prior=value.slice(adjacent.open+stars.length,at-stars.length);
          return wrap(adjacent.open,at,data,mask,prior);
        }
        const following=value.slice(at+stars.length,adjacent.close-stars.length);
        return wrap(at,adjacent.close,data,mask,'',following);
      }
    }
    // Three adjacent emphasis runs can merge into a single ambiguous
    // row of stars. Alternate the middle pair only between two markers.
    if(edit.text.startsWith('*')&&value[at-1]==='*'){
      const middle=page.spans.find(s=>s.close===at&&value[s.open]==='*'&&value[s.open-1]==='*');
      if(middle){
        const marker='_'.repeat(middle.start-middle.open);
        const prefix=marker+value.slice(middle.start,middle.end)+marker;
        edit.start=middle.open;
        edit.text=prefix+edit.text;
        edit.cursor+=prefix.length;
      }
    }
    return edit;
  }

  function commit(value,at,data,event){
    const edit=plan(value,at,data);
    if(!edit)return;
    const {start,end,text,cursor}=edit;
    const result=value.slice(0,start)+text+value.slice(end);
    const caret=start+cursor;
    if(result!==value.slice(0,at)+data+value.slice(at)||caret!==at+data.length){
      if(event){
        event.preventDefault();
        writing=true;
        try{
          // setRangeText bypasses the textarea's undo stack. Where available,
          // use the browser's editing command for intercepted keystrokes.
          // It emits input synchronously, so keep the writing guard active.
          const doc=field.ownerDocument;
          if(result.length<=field.maxLength&&doc.activeElement===field&&doc.execCommand){
            field.setSelectionRange(start,end);
            try{doc.execCommand('insertText',false,text);}catch{/* Unsupported editing command. */}
          }
          if(field.value===value){
            if(!insert(text,cursor,cursor,start,end))return;
          }else field.setSelectionRange(caret,caret);
        }finally{writing=false;}
      }else{
        // A composition or non-cancelable insert has already changed the field.
        if(result.length>field.maxLength)return;
        field.setRangeText(text,start,end+data.length,'end');
        field.setSelectionRange(caret,caret);
      }
    }
    run=edit.run&&{...edit.run,value:result,caret};
    suppressed=0;
  }

  field.addEventListener('beforeinput',event=>{
    if(writing||composition||event.isComposing||event.defaultPrevented||!event.cancelable||
      !(enabled||suppressed||run)||field.selectionStart!==field.selectionEnd)return;
    const data=event.inputType==='insertLineBreak'?'\n':event.inputType==='insertText'?event.data:null;
    if(data)commit(field.value,field.selectionStart,data,event);
  });
  field.addEventListener('input',event=>{
    if(writing||composition||event.isComposing||!(enabled||suppressed||run))return;
    const {value,selectionStart:caret}=field;
    if(current(value,caret))return;
    if(event.inputType==='insertText'&&event.data){
      const at=caret-event.data.length;
      if(at>=0&&value.slice(at,caret)===event.data)
        commit(value.slice(0,at)+value.slice(caret),at,event.data);
    }else if(event.inputType==='deleteContentBackward'&&run){
      // Backspace should also remove empty delimiters and move any newly
      // trailing spaces out of emphasis, before the counter reads the field.
      const n=run.caret-caret;
      if(n<=0||n>run.raw.length||value!==run.value.slice(0,caret)+run.value.slice(run.caret))return;
      const edit=wrap(run.start,run.end-n,run.raw.slice(0,-n),run.mask,run.prior);
      if(value.slice(edit.start,edit.end)!==edit.text){
        field.setRangeText(edit.text,edit.start,edit.end,'end');
        field.setSelectionRange(edit.start+edit.cursor,edit.start+edit.cursor);
      }
      run=edit.run&&{...edit.run,value:field.value,caret:field.selectionStart};
    }
  },true);
  field.addEventListener('compositionstart',()=>{
    if((enabled||suppressed||run)&&field.selectionStart===field.selectionEnd)
      composition={value:field.value,at:field.selectionStart};
  });
  field.addEventListener('compositionend',event=>{
    const original=composition;
    composition=null;
    if(!original||!event.data)return;
    const {at,value}=original;
    if(field.value!==value.slice(0,at)+event.data+value.slice(at))return;
    commit(value,at,event.data);
    field.dispatchEvent(new window.Event('input',{bubbles:true}));
  });
  return {toggle,active,lineChanged};
}
