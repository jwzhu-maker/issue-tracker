import {enablePageFiles} from './knowledge-attachments.js';
import {enableMarkdown,isKnowledgeField} from './issue-markdown.js';
import {pageKinds,pageVisibilities,sharedTarget,trackerLink} from './knowledge-model.js';
import {ic} from './visuals.js';
import {appleKeyboard} from './shortcuts.js';
import {bindFormatting} from './knowledge-formatting.js';
import {t,translateTree} from './i18n.js';

export function editMarkdown(field,value,options){
  const {read,findIssues,code,issueText,link,esc,toast,workspace,demo}=options;
  let fileLink;
  enableMarkdown(field,value,(a,target)=>link(a,target,true),(a,ref)=>fileLink?fileLink(a,ref):a.replaceWith(...a.childNodes));
  const editor=field.closest('.markdown-editor');
  const showFormatting=isKnowledgeField(field);
  const tools=document.createElement('div');
  tools.className='knowledge-tools';
  tools.innerHTML=`${showFormatting?`<span class="kb-heading-tool">
      <button type="button" data-format="heading" aria-label="Heading" title="Heading">H</button>
      <select data-heading-level aria-label="Heading level" title="Heading level">
        <option value="0">Normal text</option>
        ${[1,2,3,4,5,6].map(n=>`<option value="${n}">H${n}</option>`).join('')}
        <option value="" hidden disabled>–</option>
      </select>
    </span>
    <span class="kb-tool-group">
      <button type="button" data-format="bold" aria-label="Bold" title="Bold"><b>B</b></button>
      <button type="button" data-format="italic" aria-label="Italic" title="Italic"><i>I</i></button>
      <button type="button" data-format="underline" aria-label="Underline" title="Underline"><u>U</u></button>
      <button type="button" data-format="list" aria-label="List item" title="List item">${ic('list',16)}</button>
    </span>`:''}
    <span class="kb-tool-group">
      ${showFormatting?`<button type="button" data-insert="issue">${ic('issues',15)}Insert issue</button>`:''}
      <button type="button" data-insert="knowledge">${ic('knowledge',15)}Insert page</button>
    </span>`;
  const picker=document.createElement('div');
  picker.hidden=true;
  picker.className='knowledge-picker';
  picker.id='knowledge-picker';
  for(const button of tools.querySelectorAll('[data-insert]')){
    button.setAttribute('aria-expanded','false');
    button.setAttribute('aria-controls',picker.id);
  }
  translateTree(tools);
  let formatting;
  if(showFormatting){
    const shortcuts=new Map(), mac=appleKeyboard(), mod=mac?'Cmd':'Ctrl';
    for(const [key,format] of Object.entries({b:'bold',i:'italic',u:'underline',h:'heading'})){
      const button=tools.querySelector('[data-format="'+format+'"]');
      button.title+=' · '+mod+'+'+key.toUpperCase();
      button.setAttribute('aria-keyshortcuts','Control+'+key+' Meta+'+key);
      shortcuts.set(key,button);
    }
    const levels=tools.querySelector('[data-heading-level]');
    const headingKeys=mac?'Cmd+Option+':'Ctrl+Alt+';
    levels.title+=' · '+headingKeys+'1–6 · '+t('Normal text')+' · '+headingKeys+'0';
    const styledPicker=window.CSS?.supports?.('appearance','base-select');
    for(const option of levels.options){
      if(!option.value)continue;
      const shortcut=headingKeys+option.value;
      option.setAttribute('aria-keyshortcuts','Control+Alt+'+option.value+' Meta+Alt+'+option.value);
      // Native system pickers can only display the option's plain text.
      if(styledPicker)option.dataset.shortcut=shortcut;
      else option.append(' · '+shortcut);
    }
    formatting=bindFormatting(field,[...shortcuts.values()],insert,levels);
    levels.addEventListener('change',()=>{
      if(levels.value!=='')applyFormat('heading',Number(levels.value));
      field.focus();
    });
    field.addEventListener('keydown',event=>{
      if(event.defaultPrevented||event.isComposing||event.keyCode===229||event.shiftKey||
        event.ctrlKey===event.metaKey)return;
      if(event.altKey){
        // Option can produce a symbol on Mac. Keep AltGr text input intact.
        const altGraph=event.ctrlKey&&event.getModifierState('AltGraph');
        const digit=altGraph?event.key:event.code.match(/^Digit([0-6])$/)?.[1]??event.key;
        if(!/^[0-6]$/.test(digit))return;
        event.preventDefault();
        const level=Number(digit);
        if(!event.repeat)applyFormat('heading',formatting.headingLevel()===level?undefined:level);
        return;
      }
      const button=shortcuts.get(event.key?.toLowerCase());
      if(!button)return;
      event.preventDefault();
      if(!event.repeat)button.click();
    });
  }
  const write=editor.querySelector('#write-panel');
  write.prepend(tools,picker);
  let trigger, timer, request=0;
  function close(focus=false){
    request++;
    clearTimeout(timer);
    trigger?.setAttribute('aria-expanded','false');
    trigger=null;
    picker.hidden=true;
    picker.replaceChildren();
    if(focus)field.focus();
  }
  function insert(text,selectStart=text.length,selectEnd=selectStart,start=field.selectionStart,end=field.selectionEnd){
    if(field.value.length+text.length-(end-start)>field.maxLength){
      toast('The link or formatting would exceed the character limit.','error');
      return;
    }
    close();
    field.setRangeText(text,start,end,'end');
    field.focus();
    field.setSelectionRange(start+selectStart,start+selectEnd);
    field.dispatchEvent(new window.Event('input',{bubbles:true}));
    return true;
  }
  // Everyone who can read this text sees the link label, so an admins-only title stays out of it.
  // Administrators still see the title: a "Knowledge page" label is filled in on the issue.
  const pageLabel=page=>page.visibility==='admins'&&field.form.elements.visibility?.value!=='admins'?t('Knowledge page'):page.title;
  if(options.attachments)fileLink=enablePageFiles(field,tools,insert,options.attachments);
  const selected=()=>field.value.slice(field.selectionStart,field.selectionEnd);
  function insertLink(type,id,label){
    const text=selected().trim()||label;
    insert(trackerLink(type,id,text));
  }
  field.addEventListener('paste',event=>{
    if(event.defaultPrevented)return;
    const source=event.clipboardData?.getData?.('text/plain')?.trim();
    const prefix=location.origin+'/?share=knowledge#';
    const token=source?.startsWith(prefix)&&source.slice(prefix.length);
    if(options.resolveShare&&token&&/^[a-f0-9]{64}$/.test(token)){
      event.preventDefault();
      const before=field.value, start=field.selectionStart, end=field.selectionEnd;
      const active=()=>field.isConnected&&!field.form.inert&&field.closest('dialog')?.open!==false;
      void options.resolveShare(token).then(({id,title})=>{
        if(!active())return;
        if(before!==field.value||field.selectionStart!==start||field.selectionEnd!==end){
          toast('The draft changed. Paste the link again.','warning');return;
        }
        if(before.slice(0,start).endsWith(']('))insert('?knowledge='+id);
        else insertLink('knowledge',id,id==='all'?t('Knowledge'):title);
        const preview=editor.querySelector('#preview-tab');
        if(preview.getAttribute('aria-selected')==='true')preview.click();
      }).catch(error=>{if(active())toast(error.status===404?'This link is unavailable in this project.':error.message,'error');});
      return;
    }
    const target=sharedTarget(source,location.origin,workspace,demo);
    if(!target)return;
    event.preventDefault();
    const {type,id}=target;
    if(field.value.slice(0,field.selectionStart).endsWith(']('))insert('?'+type+'='+id);
    else if(id==='all')insertLink(type,id,t('Knowledge'));
    else if(type==='issue'||selected().trim())insertLink(type,id,code(id));
    else{
      // Insert immediately, then give the link a readable label when the page arrives.
      // Don't touch a draft that the author has continued typing in the meantime.
      const start=field.selectionStart;
      insertLink(type,id,t('Knowledge page'));
      const original=field.value, end=field.selectionEnd;
      if(!original.slice(start,end).endsWith('](?knowledge='+id+')'))return;
      const active=()=>field.isConnected&&field.value===original&&!field.form.inert;
      void read('knowledge/'+id,active).then(page=>{
        if(!active())return;
        const text=trackerLink(type,id,pageLabel(page));
        if(original.length+text.length-(end-start)>field.maxLength)return;
        field.setRangeText(text,start,end,'preserve');
        field.dispatchEvent(new window.Event('input',{bubbles:true}));
        const preview=editor.querySelector('#preview-tab');
        if(preview.getAttribute('aria-selected')==='true')preview.click();
      }).catch(()=>{}); // A valid link can still be saved when the lookup is unavailable.
    }
  });
  // Undo generated prefixes, line breaks and escapes only when toggling
  // unchanged text back to its original Markdown.
  let reversibleEdit;
  field.addEventListener('input',()=>{reversibleEdit=null;});
  tools.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button||button.dataset.insert==='file')return;
    if(button.dataset.insert)return trigger===button?close(true):open(button);
    applyFormat(button.dataset.format);
  });
  function applyFormat(format,level){
    const {value,selectionStart:start,selectionEnd:end}=field;
    if(format==='list'){
      const prefix=start&&value[start-1]!=='\n'?'\n- ':'- ';
      const text=selected()||t('List item');
      insert(prefix+text,prefix.length,prefix.length+text.length);
      return;
    }
    const prior=reversibleEdit?.format===format&&reversibleEdit.value===value&&
      reversibleEdit.from===start&&reversibleEdit.to===end?reversibleEdit:null;
    if(prior&&!level){
      const {text,originalStart,originalEnd,begin,finish}=prior;
      if(insert(text,originalStart-begin,originalEnd-begin,begin,finish)&&start===end)
        formatting.lineChanged(value,start);
      return;
    }
    const edit=formatting.toggle(format,level);
    if(!edit)return;
    if(edit.error)return toast(edit.error,'warning');
    if(!insert(edit.text,edit.from,edit.to,edit.start,edit.end))return;
    if(start===end)formatting.lineChanged(value,start);
    if(prior){
      reversibleEdit={...prior,value:field.value,from:field.selectionStart,to:field.selectionEnd,
        finish:prior.finish+field.value.length-value.length};
    }else if(edit.restore){
      reversibleEdit={format,value:field.value,from:field.selectionStart,to:field.selectionEnd,
        originalStart:start,originalEnd:end,
        begin:edit.start,finish:edit.start+edit.text.length,text:value.slice(edit.start,edit.end)};
    }
  }
  function open(button){
    close();
    trigger=button;
    trigger.setAttribute('aria-expanded','true');
    const type=button.dataset.insert, issue=type==='issue';
    const prompt=issue?'Search by issue key or title':'Search Knowledge pages';
    picker.innerHTML=`<div class="knowledge-query">${ic('search',16)}
      <input type="search" autocomplete="off" maxlength="160" aria-label="${prompt}" placeholder="${prompt}">
      <button type="button" class="iconbtn" aria-label="Close">${ic('x',16)}</button></div>
      <div class="knowledge-suggestions" role="group" aria-label="${prompt}"></div><small role="status"></small>
      ${issue?'':`<button type="button" class="text-btn" data-library>${ic('knowledge',16)}Link to all pages</button>`}`;
    translateTree(picker);
    picker.hidden=false;
    const input=picker.querySelector('input'), list=picker.querySelector('.knowledge-suggestions');
    const notice=picker.querySelector('small');
    picker.querySelector('button').onclick=()=>close(true);
    const library=picker.querySelector('[data-library]');
    if(library)library.onclick=()=>insertLink('knowledge','all',t('Knowledge'));
    const search=delay=>{
      const query=input.value.trim(), revision=++request;
      clearTimeout(timer);
      list.replaceChildren();
      notice.textContent=t('Loading…');
      const active=()=>input.isConnected&&revision===request;
      async function load(){
        if(!active())return;
        try{
          const rows=issue?await findIssues(query,active):
            (await read('knowledge?'+new URLSearchParams({q:query,picker:'1'}),active)).items;
          if(!active())return;
          const matches=rows.slice(0,10);
          notice.textContent=matches.length?'':t(issue?'No matching issues.':'No matching pages.');
          for(const row of matches){
            const choice=document.createElement('button');
            choice.type='button';
            const title=issue?issueText(row,'title'):row.title;
            choice.innerHTML=`${ic(issue?'issues':'knowledge',16)}<span dir="auto" data-no-i18n>${esc(title)}</span>
              <small data-no-i18n>${esc(issue?code(row.id):row.visibility==='admins'?t(pageVisibilities.admins):row.folder||t(pageKinds[row.kind]))}</small>`;
            choice.onclick=()=>insertLink(type,row.id,issue?code(row.id):pageLabel(row));
            list.append(choice);
          }
        }catch(error){if(active())notice.textContent=t(error.message);}
      }
      if(delay)timer=setTimeout(load,delay);
      else void load();
    };
    input.addEventListener('input',()=>search(demo?0:200));
    picker.onkeydown=event=>{
      if(event.isComposing||event.keyCode===229)return;
      if(event.key==='Escape'){
        event.preventDefault();
        event.stopPropagation();
        close(true);
      }else if(event.key==='Enter'&&!event.altKey&&event.target===input){
        event.preventDefault();
        list.firstElementChild?.click();
      }else if(['ArrowDown','ArrowUp'].includes(event.key)){
        event.preventDefault();
        const down=event.key==='ArrowDown';
        const target=event.target===input?(down?list.firstElementChild:list.lastElementChild):
          (down?event.target.nextElementSibling:event.target.previousElementSibling);
        (target?.matches('button')?target:input).focus();
      }
    };
    search(0);
    input.focus();
  }
  field.addEventListener('focus',()=>{if(trigger)close();});
  editor.querySelector('#preview-tab').addEventListener('click',()=>close());
}
