import {t,tf,translateTree} from './i18n.js';
import {ic} from './visuals.js';
import {markdownField} from './issue-markdown.js';
import {documentTitle,downloadName,formats,short} from './knowledge-documents.js';
import {newPageId,pageError,pageValues,pageVisibilities,importTextLimit,importLimitMessage} from './knowledge-model.js';

const active=host=>host.isConnected&&host.closest('dialog').open;
const message=(node,text)=>{
  node.textContent=t(text);
  node.hidden=!text;
};

export function openImport(options){
  const {modal,root}=options;
  modal('Import document',`<div class="kb-transfer">
    <label class="kb-file-drop">
      ${ic('upload',26)}<strong>Choose a file or drop it here</strong>
      <span dir="ltr" data-no-i18n>DOCX · XLSX · PPTX · PDF &nbsp; / &nbsp; 20 MB</span>
      <input type="file" accept=".docx,.xlsx,.pptx,.pdf" aria-label="Choose file">
    </label>
    <p class="help">Review extracted text and tables before saving. Images, scans and complex layouts are skipped.</p>
    <p class="help">Your file stays on this device. New pages are visible to the team only.</p>
    <p role="status" hidden></p><p role="alert" data-message="error" hidden></p>
  </div>`,'kb-transfer-dialog');
  const box=root.querySelector('.kb-transfer'), drop=box.querySelector('label'), input=drop.querySelector('input');
  const status=box.querySelector('[role=status]'), error=box.querySelector('[role=alert]');
  async function convert(file){
    if(input.disabled||!file)return;
    input.disabled=true;
    message(error,'');
    message(status,'Reading document…');
    try{
      const {convertDocument}=await import('./knowledge-import.js');
      if(!active(box))return;
      const pages=await convertDocument(file);
      if(active(box))reviewImport(options,file.name,pages);
    }catch(e){
      if(!active(box))return;
      message(status,'');
      message(error,e.message);
      input.value='';input.disabled=false;
      input.focus();
    }
  }
  input.onchange=()=>convert(input.files[0]);
  drop.ondragover=event=>{event.preventDefault();drop.classList.add('kb-drag');};
  drop.ondragleave=()=>drop.classList.remove('kb-drag');
  drop.ondrop=event=>{
    event.preventDefault();drop.classList.remove('kb-drag');
    if(event.dataTransfer.files.length!==1)return message(error,'Choose one document at a time.');
    void convert(event.dataTransfer.files[0]);
  };
  input.focus();
}

function reviewImport({root,modal,esc,kindOptions,visibilityField,editField,addSizeControl,folder,folders},name,pages){
  // One choice for the whole file, so no sheet or slide is left open to the team by mistake.
  const access=visibilityField(pages.length>1?'Who can see these pages':'Who can see this page');
  const multiple=pages.length>1, group=folder??(multiple?short(documentTitle(name),60):'');
  modal('Review import',`<form data-form="knowledge-import" novalidate>
    <div class="kb-source"><span dir="auto" data-no-i18n>${esc(name)}</span>${access?'':'<small>Team members only</small>'}</div>
    ${multiple?`<div class="kb-sequence">
      <select data-article aria-label="Choose a page" data-no-i18n>${pages.map((_,i)=>`<option value="${i}"></option>`).join('')}</select>
      <button type="button" class="iconbtn" data-prev aria-label="Previous" title="Previous">${ic('chev',17)}</button>
      <button type="button" class="iconbtn" data-next aria-label="Next" title="Next">${ic('chev',17)}</button>
      <label class="kb-include"><input type="checkbox" checked>Include this page</label>
    </div>`:''}
    <div class="kb-fields">
      <label>Page title<input name="title" dir="auto" maxlength="160" required></label>
      <div class="form-grid"><label>Page type<select name="kind">${kindOptions}</select></label>
      <label>${multiple?'Folder for all pages':'Folder'}<input name="folder" maxlength="60" dir="auto" autocomplete="off"
        list="kb-folders" placeholder="Choose or type a folder" value="${esc(group)}"></label>${access}</div>
    </div>
    <datalist id="kb-folders" data-no-i18n>${folders.map(f=>`<option value="${esc(f)}"></option>`).join('')}</datalist>
    <div class="kb-review-body"></div>
    <p class="form-error" role="alert" data-message="error" hidden></p>
    <div class="modal-actions"><span role="status"></span>
      <button type="button" class="outline" data-action="dismiss">Cancel</button>
      <button class="primary" type="submit">${multiple?'Import pages':'Import page'}</button>
    </div></form>`,'kb-editor kb-review');
  const form=root.querySelector('[data-form=knowledge-import]'), fields=form.elements;
  const host=form.querySelector('.kb-review-body'), submit=form.querySelector('[type=submit]');
  const select=form.querySelector('[data-article]'), include=form.querySelector('[type=checkbox]');
  const prev=form.querySelector('[data-prev]'), next=form.querySelector('[data-next]');
  const selected=form.querySelector('[role=status]'), error=form.querySelector('[role=alert]');
  const drafts=pages.map(page=>({...page,kind:'note',include:true}));
  const requestId=newPageId();
  addSizeControl(form);
  let index;
  function showCount(){
    const count=drafts.filter(page=>page.include).length;
    selected.textContent=multiple?tf('{count} selected',{count}):'';
    submit.disabled=!count;
  }
  function updateTitle(i){
    if(select)select.options[i].textContent=`${drafts[i].include?'':'— '}${i+1}. ${drafts[i].title}`;
  }
  function saveDraft(){
    if(index===undefined)return;
    Object.assign(drafts[index],{title:fields.title.value,kind:fields.kind.value,body:fields.body.value,
      include:include?.checked??true});
    updateTitle(index);
    showCount();
  }
  function show(i){
    saveDraft();
    index=i;
    const draft=drafts[index];
    if(select){
      select.value=String(i);include.checked=draft.include;
      prev.disabled=i===0;next.disabled=i===drafts.length-1;
    }
    fields.title.value=draft.title;fields.kind.value=draft.kind;
    // Recreate the editor so an in-flight picker from another article cannot
    // change the newly selected text, and each preview uses its own source.
    host.innerHTML=markdownField('body');
    translateTree(host);
    editField(fields.body,draft.body);
    showCount();
  }
  if(select){
    drafts.forEach((_,i)=>updateTitle(i));
    select.onchange=()=>show(Number(select.value));
    prev.onclick=()=>show(index-1);next.onclick=()=>show(index+1);
  }
  form.oninput=event=>{
    if(event.target===select||event.target.closest('.knowledge-picker'))return;
    form.dataset.changed='true';
    error.hidden=true;
    saveDraft();
  };
  form.reviewedImport=()=>{
    saveDraft();
    const chosen=[];
    for(const [i,draft] of drafts.entries()){
      if(!draft.include)continue;
      const page=pageValues({...draft,folder:fields.folder.value,visibility:fields.visibility?.value}), problem=pageError(page);
      if(problem){
        show(i);
        if(!page.title)fields.title.focus();
        else if(!page.body.trim())fields.body.focus();
        else fields.folder.focus();
        throw Error(problem);
      }
      chosen.push(page);
    }
    if(!chosen.length||chosen.reduce((n,page)=>n+page.body.length,0)>importTextLimit)throw Error(importLimitMessage);
    return {requestId,pages:chosen};
  };
  show(0);
  fields.title.focus();
}

export function openExport({root,modal,page,read,query,urlFor,toast,workspace,esc}){
  modal(page?'Export page':'Export Knowledge',`<div class="kb-transfer">
    <fieldset class="kb-export-settings">
      ${page?`<strong data-no-i18n dir="auto">${esc(page.title)}</strong>`:
        `<div class="kb-choose"><label><input type="checkbox" checked> Select all</label><small></small></div>
        <div class="kb-checklist" aria-label="Knowledge pages" role="group"></div>`}
      <fieldset class="kb-formats"><legend>File format</legend>
        ${Object.entries(formats).map(([format,{label}])=>`<label>
          <input type="radio" name="format" value="${format}"${format==='docx'?' checked':''}>
          <span class="kb-file-icon" data-type="${format}" aria-hidden="true" data-no-i18n>${format==='pdf'?'PDF':label[0]}</span>
          <span data-no-i18n>${label}<small>.${format}</small></span></label>`).join('')}
      </fieldset>
    </fieldset>
    <p role="status" hidden></p><p role="alert" data-message="error" hidden></p>
    <div class="modal-actions"><button type="button" class="outline" data-action="dismiss">Cancel</button>
      <button type="button" class="primary" data-download disabled>${ic('download',16)}Download</button>
    </div></div>`,'kb-transfer-dialog');
  const box=root.querySelector('.kb-transfer'), options=box.querySelector('fieldset');
  const status=box.querySelector('[role=status]'), error=box.querySelector('[role=alert]');
  const all=box.querySelector('.kb-choose input'), list=box.querySelector('.kb-checklist'), save=box.querySelector('[data-download]');
  const chosen=()=>list?[...list.querySelectorAll('input:checked')].map(input=>input.value):[page.id];
  function count(){
    const length=chosen().length;
    if(all){
      all.checked=length===list.childElementCount;
      all.indeterminate=length>0&&!all.checked;
      box.querySelector('.kb-choose small').textContent=tf('{count} selected',{count:length});
    }
    save.disabled=!length;
  }
  async function items(){
    if(!list)return count();
    options.disabled=true;
    message(status,'Loading…');
    const ids=new Set();
    try{
      let offset=0;
      do{
        const result=await read('knowledge?'+query(offset)+'&picker=1',()=>active(box));
        if(!active(box))return;
        for(const item of result.items){
          if(ids.has(item.id))continue;
          ids.add(item.id);
          if(ids.size>100)throw Error('Choose a folder or search to export up to 100 pages.');
          list.insertAdjacentHTML('beforeend',`<label>
            <input type="checkbox" value="${esc(item.id)}" checked>
            <span data-no-i18n dir="auto">${esc(item.title)}
              ${item.folder?`<small>${esc(item.folder)}</small>`:''}${
                item.visibility==='admins'?`<small>${esc(t(pageVisibilities.admins))}</small>`:''}</span></label>`);
        }
        offset=result.next;
      }while(offset!=null);
      if(!ids.size)throw Error('No matching pages.');
      options.disabled=false;
      count();
      all.onchange=()=>{
        for(const input of list.querySelectorAll('input'))input.checked=all.checked;
        count();
      };
      list.onchange=count;
    }catch(e){
      if(active(box)){list.replaceChildren();message(error,e.message);}
    }finally{message(status,'');}
  }
  save.onclick=async()=>{
    const format=box.querySelector('[name=format]:checked').value, ids=chosen();
    save.disabled=options.disabled=true;
    message(error,'');
    message(status,'Preparing download…');
    try{
      const pages=page?[page]:[];
      // Keep only a few requests in flight and cancel the download if the
      // dialog has since been dismissed or the active project has changed.
      if(!page){
        let size=0;
        for(let i=0;i<ids.length;i+=4){
          const batch=await Promise.all(ids.slice(i,i+4).map(id=>read('knowledge/'+id,()=>active(box))));
          if(!active(box))return;
          for(const article of batch){
            size+=article.body.length;
            if(size>512000)throw Error('Choose fewer pages to export.');
            pages.push(article);
          }
        }
      }
      const {exportDocument}=await import('./knowledge-export.js');
      if(!active(box))return;
      const blob=await exportDocument(pages,format,urlFor);
      if(!active(box))return;
      const link=document.createElement('a');
      link.href=URL.createObjectURL(blob);
      link.download=downloadName(pages.length===1?pages[0].title:t('Knowledge')+' - '+workspace,format);
      box.append(link);
      link.click();
      link.remove();
      window.setTimeout(()=>URL.revokeObjectURL(link.href),60000);
      box.querySelector('[data-action=dismiss]').click();
      toast('Download started.');
    }catch(e){
      if(active(box))message(error,e.message==='Choose fewer pages to export.'||e.status?e.message:'Unable to export. Try again.');
    }finally{
      save.disabled=options.disabled=false;
      message(status,'');
    }
  };
  void items();
}
