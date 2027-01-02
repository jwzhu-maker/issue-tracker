import {fileRenderer} from './knowledge-attachments.js';
import {fileRefs} from './knowledge-media.js';
import {ic} from './visuals.js';
import {locale,t,tf,translateTree} from './i18n.js';
import {isWorkspaceAdmin} from './project-admins.js';
import {markdownField,renderMarkdown} from './issue-markdown.js';
import {editMarkdown} from './knowledge-editor.js';
import {listStats,mountDiscussion} from './knowledge-discussion.js';
import {openSharing} from './knowledge-sharing.js';
import {openImport,openExport} from './knowledge-files.js';
import {editorScreenKeys} from './shortcuts.js';
import {isTicketNumber,pageBodyLimit,pageExcerpt,pageKinds,pageVisibilities,trackerLink} from './knowledge-model.js';

const icons={note:'mine',project:'list',module:'layers',decision:'decision',resolution:'check',release:'release'};
const templates={
  note:[],
  project:['Goals','Scope','Requirements','Acceptance criteria'],
  module:['Purpose','Expected behavior','Edge cases','Acceptance criteria'],
  decision:['Context','Options considered','Decision','Rationale','Consequences'],
  resolution:['Symptoms','Root cause','Resolution','Verification'],
  release:['Highlights','Changes','Fixes','Known issues'],
};
const libraryCacheMs=2*60_000;
const emptyFilters=()=>({q:'',folder:null,kind:'',archived:false});
const templateText=kind=>templates[kind].map(section=>'## '+t(section)+'\n\n').join('\n');
const stamp=(time,withTime=false)=>new Date(time).toLocaleString(locale(),{
  month:'short',day:'numeric',year:'numeric',...(withTime?{hour:'numeric',minute:'2-digit'}:{}),
});
const typeIcon=kind=>`<span class="kb-icon kb-${kind}">${ic(icons[kind],19)}</span>`;
const options=(choices,selected)=>Object.entries(choices).map(([value,label])=>
  `<option value="${value}"${value===selected?' selected':''}>${label}</option>`).join('');
const restricted=page=>page?.visibility==='admins';
const privacyLabel=page=>restricted(page)?`<span class="kb-private">${ic('lock',12)}${pageVisibilities.admins}</span>`:'';
// A folder named after the page type repeats the label beside it.
const folderLabel=({folder,kind})=>[pageKinds[kind],t(pageKinds[kind])]
  .some(label=>label.toLowerCase()===folder.toLowerCase())?'':folder;

// Use actual dimensions so text stays sharp as the centered dialog and its rows resize.
function editorFrames(dialog,form,fields,panel){
  const frames=new Map();
  function frame(element,keys,values={}){
    const style=window.getComputedStyle(element);
    for(const key of keys)values[key]=style[key];
    frames.set(element,values);
  }
  frame(dialog,['width','height','borderRadius'],{margin:'auto',maxWidth:'none',maxHeight:'none',borderWidth:'0'});
  frame(dialog.querySelector('.dialog-head'),['paddingTop','paddingBottom']);
  frame(form,['paddingTop']);
  frame(form.querySelector('.markdown-editor'),['marginBottom']);
  frame(panel,['height'],{flex:'none',maxHeight:'none'});
  // Anchor opposite corners while the fields change from two rows to one.
  const rowWidth=fields.getBoundingClientRect().width;
  if(rowWidth){
    const title=fields.querySelector('label'), metadata=fields.querySelector('.form-grid');
    const width=el=>el.getBoundingClientRect().width/rowWidth*100+'%';
    frame(fields,['height'],{position:'relative',display:'block'});
    frames.set(title,{width:width(title)});
    frames.set(metadata,{width:width(metadata),position:'absolute',insetInlineEnd:'0',bottom:'0'});
  }
  return frames;
}

// Keep the same form, selection, undo stack and preview when resizing.
function addSizeControl(form){
  const dialog=form.closest('dialog'), close=dialog.querySelector('.dialog-head [data-action=dismiss]');
  const resize=document.createElement('button'), shortcut=close.title;
  resize.type='button';
  resize.className='iconbtn kb-resize';
  function setSize(full){
    dialog.classList.toggle('kb-fullscreen',full);
    const label=t(full?'Exit full screen':'Enter full screen');
    resize.setAttribute('aria-label',label);
    resize.title=label+' ('+editorScreenKeys.title+(full?' / '+shortcut:'')+')';
    resize.setAttribute('aria-keyshortcuts',editorScreenKeys.aria+(full?' Escape':''));
    resize.innerHTML=ic(full?'restore':'maximize');
    close.title=full?t('Close'):shortcut;
    if(full)close.removeAttribute('aria-keyshortcuts');
    else close.setAttribute('aria-keyshortcuts','Escape');
  }
  resize.onmousedown=event=>{
    if(event.button===0&&form.contains(document.activeElement))event.preventDefault();
  };
  const fields=form.querySelector('.kb-fields'), title=fields.querySelector('label');
  const motion=[];
  function stopMotion(){
    if(motion.length)motion[0].onfinish=null;
    for(const animation of motion)animation.cancel();
    motion.length=0;
  }
  resize.onclick=()=>{
    const preview=form.querySelector('#preview-panel'), panel=preview.hidden?form.elements.body:preview;
    const top=panel.scrollTop;
    const atEnd=top>0&&panel.scrollHeight-panel.clientHeight-top<=1;
    function keepEndVisible(){
      // Keep a long draft at the bottom unless the reader scrolled during the transition.
      if(atEnd&&panel.scrollTop===top)panel.scrollTop=panel.scrollHeight;
    }
    // Sample before cancelling so a second toggle reverses from the current size.
    const animate=typeof dialog.animate==='function'&&!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const from=animate&&editorFrames(dialog,form,fields,panel);
    stopMotion();
    const full=!dialog.classList.contains('kb-fullscreen');
    setSize(full);
    if(!from)return keepEndVisible();
    const target=editorFrames(dialog,form,fields,panel);
    const stacked=from.get(title)?.width==='100%'&&target.get(title)?.width==='100%';
    for(const [element,to] of target){
      if(stacked&&fields.contains(element))continue;
      const start=from.get(element), frames=[start,to];
      // Fit the title and metadata side by side before bringing the two rows together.
      if(element.parentElement===fields){
        frames.splice(1,0,full?{...to,offset:.17}:{...start,offset:.83});
      }
      motion.push(element.animate(frames,{duration:240,easing:'cubic-bezier(.4,0,.2,1)'}));
    }
    motion[0].onfinish=()=>{
      motion.length=0;
      keepEndVisible();
    };
    dialog.addEventListener('close',stopMotion,{once:true});
  };
  setSize(false);
  close.before(resize);
}

export function createKnowledge({root,esc,read,write,writeActivity,go,modal,toast,hint,user,demo,workspace,urlFor,inbox,
  fileOptions,canShare,share,resolveShare,canImport,writeImport,canRestrict,findIssues,issueText,code,statusLabel,displayPerson,newIssue}){
  let filters=emptyFilters(), folders=[], current=null, discussion=null;
  // Keep just one first batch in this tab. A cache hit never extends its lifetime.
  let batch=null, generation=0;
  const scope=()=>JSON.stringify([workspace(),user()?.id,user()?.role]);
  const invalidate=()=>{batch=null;generation++;};
  function cached(){
    if(batch&&(demo()||batch.scope!==scope()||Date.now()>=batch.expires))invalidate();
    return batch;
  }
  const reset=()=>{invalidate();filters=emptyFilters();folders=[];current=discussion=null;};
  document.addEventListener('selectionchange',()=>discussion?.selection?.changed());
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)invalidate();
    else discussion?.recordView();
  });
  const pageAnchor=(page,content)=>`<a href="${esc(urlFor('knowledge',page.id))}" data-action="knowledge-page-${page.id}">${content}</a>`;
  // The team choice covers a page that also has a public link. Limiting it to admins turns the link off.
  const visibilityField=(label,selected='members',shared=false)=>canRestrict()?`<label>${label}<select name="visibility">${
    options(shared?{...pageVisibilities,members:'Anyone with the link'}:pageVisibilities,selected)}</select></label>`:'';
  const button=(name,label,icon,style='outline')=>`<button type="button" class="${style}" data-action="knowledge-${name}"${hint('knowledge-'+name)}>${ic(icon,16)}${label}</button>`;
  const tool=(name,label,icon)=>`<button type="button" data-action="knowledge-${name}" class="outline kb-tool"
    aria-label="${label}" title="${label}">${ic(icon,16)}<span>${label}</span></button>`;
  const shareButton=tool('share','Share','share'), exportButton=tool('export','Export','download');
  const back=()=>button('home','All pages','arrow','text-btn kb-back');
  const rememberFolders=groups=>{
    if(groups)folders=[...new Set(groups.map(g=>g.folder).filter(Boolean))].sort((a,b)=>a.localeCompare(b,locale()));
  };
  function link(a,{type,id},preview=false){
    a.setAttribute('href',urlFor(type,id));
    a.className='kb-reference';
    a.dataset.targetId=id;
    a.dataset.targetType=type;
    // A ticket number stays on one line. A page title or a custom label can be long, so it still wraps.
    if(type==='issue'&&isTicketNumber(a.textContent))a.classList.add('kb-key');
    a.insertAdjacentHTML('afterbegin',ic(type==='issue'?'issues':'knowledge',14));
    if(!a.textContent.trim()){
      a.dataset.generatedLabel='';
      a.append(type==='issue'?code(id):t(id==='all'?'Knowledge':'Knowledge page'));
    }
    if(preview){
      a.target='_blank';
      a.rel='noopener noreferrer';
    }else a.dataset.action=type==='issue'?'issue-'+id:'knowledge-page-'+id;
  }
  function editField(field,value,attachments){
    if(field)editMarkdown(field,value,{attachments,read,findIssues,code,issueText,esc,toast,link,workspace:workspace(),demo:demo(),
      resolveShare:canShare()?resolveShare:null});
  }
  function failure(host,error,retry){
    host.innerHTML=`<p class="kb-error" role="alert" data-message="error">${esc(t(error.message))}
      <button class="text-btn" type="button">${esc(t('Retry'))}</button></p>`;
    host.querySelector('button').onclick=retry;
  }
  function pageRow(page){
    const snippet=pageExcerpt(page.excerpt??''), folder=folderLabel(page);
    return `<li>${pageAnchor(page,`${typeIcon(page.kind)}
      <span class="kb-row-title"><strong dir="auto" data-no-i18n>${esc(page.title)}</strong>
      ${snippet?`<span dir="auto" data-no-i18n>${esc(snippet)}</span>`:''}
      <small><span>${pageKinds[page.kind]}</span>${folder?`<span data-no-i18n>${ic('folder',13)}${esc(folder)}</span>`:''}${privacyLabel(page)}
      ${page.shared?`<span>${ic('globe',13)}Anyone with the link</span>`:''}${listStats(page.activity,esc)}</small></span>
      <span class="kb-row-meta"><time>${esc(stamp(page.updated))}</time><small data-no-i18n>${esc(displayPerson(page.editor))}</small></span>
      ${ic('chev',15)}`)}</li>`;
  }
  function emptyLibrary(){
    if(filters.q||filters.folder!==null||filters.kind)return `<div class="kb-empty">${ic('search',26)}
      <h3>No matching pages.</h3><button class="text-btn" type="button" data-clear>Clear filters</button></div>`;
    if(filters.archived)return `<div class="kb-empty">${ic('archive',27)}<h3>No archived pages.</h3></div>`;
    return `<div class="kb-empty kb-start">${ic('knowledge',32)}<h2>Start your project library</h2>
      <p>Choose a template or start with a blank page.</p>
      <div class="kb-templates">${Object.keys(templates).map(kind=>`<button type="button" data-action="knowledge-new-${kind}">
        ${typeIcon(kind)}<span>${kind==='note'?'Blank page':pageKinds[kind]}</span></button>`).join('')}</div></div>`;
  }
  function query(offset){
    const params=new URLSearchParams({offset});
    if(filters.q)params.set('q',filters.q);
    if(filters.folder!==null)params.set('folder',filters.folder);
    if(filters.kind)params.set('kind',filters.kind);
    if(filters.archived)params.set('archived','1');
    return params;
  }
  function library(host){
    host.innerHTML=`<div class="page-heading kb-heading"><div><h1>Knowledge</h1>
      <p>Project requirements, decisions and release notes</p></div>
      <div class="kb-actions">${shareButton}${canImport()?tool('import','Import','upload'):''}${exportButton}
      ${button('new','New page','plus','primary')}</div></div>
      <div class="kb-library"><nav class="kb-folders" aria-label="Folders"></nav>
        <section class="panel kb-results" aria-label="Knowledge pages">
          <div class="kb-toolbar">
            <label class="knowledge-query">${ic('search',17)}<input type="search" maxlength="512" id="knowledge-search"
              aria-label="Search Knowledge pages" placeholder="Search titles, content and labels" value="${esc(filters.q)}"></label>
            <select aria-label="Page type"><option value="">All types</option>${options(pageKinds,filters.kind)}</select>
          </div>
          <div class="kb-list-heading"><h2></h2><small>Last updated</small></div>
          <ul></ul><div class="kb-notice" role="status"></div>
        </section>
      </div>`;
    translateTree(host);
    const nav=host.querySelector('nav'), search=host.querySelector('input'), kind=host.querySelector('select');
    const rows=host.querySelector('ul'), notice=host.querySelector('.kb-notice'), heading=host.querySelector('.kb-list-heading h2');
    let revision=0, timer, groups=[];
    const active=()=>host.isConnected&&nav.isConnected;
    function showFolders(){
      const activeFolders=groups.filter(g=>!g.archived);
      const count=archived=>groups.reduce((n,g)=>n+(Boolean(g.archived)===archived?g.count:0),0);
      const folderButton=(icon,name,total,selected,attr)=>`<button type="button" ${attr}${selected?' aria-current="true"':''}>
        ${ic(icon,17)}<span data-no-i18n dir="auto">${esc(name)}</span><small>${total}</small></button>`;
      nav.innerHTML=folderButton('knowledge',t('All pages'),count(false),!filters.archived&&filters.folder===null,'data-all')+
        (activeFolders.length?`<h2>${esc(t('Folders'))}</h2>`+activeFolders.map(g=>
          folderButton('folder',g.folder||t('Unfiled'),g.count,g.folder===filters.folder,`data-folder="${esc(g.folder)}"`)).join(''):'')+
        folderButton('archive',t('Archived'),count(true),filters.archived,'data-archive');
    }
    function filter(folder=null,archived=false){
      filters={...emptyFilters(),folder,archived};
      kind.value=search.value='';
      showFolders();
      load();
    }
    nav.onclick=event=>{
      const choice=event.target.closest('button');
      if(choice)filter(choice.dataset.folder??null,choice.hasAttribute('data-archive'));
    };
    function load(offset=0,delay=0){
      clearTimeout(timer);
      const request=++revision;
      const isCurrent=()=>active()&&request===revision;
      const params=query(offset);
      heading.textContent=filters.q?t('Search results'):filters.archived?t('Archived'):
        filters.folder===null?t('Recently updated'):filters.folder||t('Unfiled');
      if(!offset)rows.replaceChildren();
      notice.textContent=t('Loading…');
      async function fetchPages(){
        if(!isCurrent())return;
        try{
          const preload=!offset&&!demo();
          if(preload)params.set('preload','1');
          const path='knowledge?'+params, saved=preload&&cached();
          let result;
          if(saved?.path===path)result=saved.result;
          else{
            if(preload)invalidate();
            const owner=scope(), started=generation, expires=Date.now()+libraryCacheMs;
            result=await read(path,isCurrent);
            if(!isCurrent())return;
            if(preload&&started===generation&&owner===scope()&&result.items.some(row=>typeof row.body==='string'))
              batch={path,scope:owner,expires,result};
          }
          if(result.groups){
            groups=result.groups;
            rememberFolders(groups);
            showFolders();
          }
          rows.insertAdjacentHTML('beforeend',result.items.map(pageRow).join(''));
          notice.innerHTML=!rows.children.length?emptyLibrary():result.next===null?'':
            '<button type="button" class="outline" data-more>Load more</button>';
          translateTree(rows);
          translateTree(notice);
          const more=notice.querySelector('[data-more]'), clear=notice.querySelector('[data-clear]');
          if(more)more.onclick=()=>load(result.next);
          if(clear)clear.onclick=()=>filter();
        }catch(error){if(isCurrent())failure(notice,error,()=>load(offset));}
      }
      if(delay)timer=setTimeout(fetchPages,delay);
      else void fetchPages();
    }
    search.oninput=()=>{filters.q=search.value;load(0,demo()?0:220);};
    kind.onchange=()=>{filters.kind=kind.value;load();};
    load();
  }

  // A link can originate in either editor. Read current titles and statuses
  // independently of cached issue details, whose versions don't change on a page edit.
  async function related(host,path,issueSide=false,offset=0,initial=null){
    const list=host.querySelector('ul'), notice=host.querySelector('[role=status]');
    const active=()=>list.isConnected;
    notice.textContent=t('Loading…');
    try{
      const result=initial??await read(path+(path.includes('?')?'&':'?')+'offset='+offset,active);
      if(!active())return;
      for(const row of result.items){
        const title=issueSide?row.title:issueText(row,'title');
        const item=issueSide?pageAnchor(row,`${ic('knowledge',15)}<span data-no-i18n dir="auto">${esc(title)}</span>
          ${row.archived?'<small>Archived</small>':''}${restricted(row)?`<small>${pageVisibilities.admins}</small>`:''}`):
          `<a href="${esc(urlFor('issue',row.id))}" data-action="issue-${row.id}"><small dir="ltr" data-no-i18n>${esc(code(row.id))}</small>
          <span dir="auto" data-no-i18n>${esc(title)}</span><small data-no-i18n>${esc(statusLabel(row.status))}</small></a>`;
        list.insertAdjacentHTML('beforeend','<li>'+item+'</li>');
        const container=host.closest('.details,.kb-reader');
        const selector=`.kb-reference[data-target-id="${row.id}"]`;
        for(const anchor of container?.querySelectorAll(selector)??[]){
          anchor.title=title;
          if(issueSide&&anchor.textContent===t('Knowledge page'))anchor.lastChild.textContent=title;
        }
      }
      notice.innerHTML=result.next!=null?'<button type="button" class="text-btn">Load more</button>':
        list.children.length?'':issueSide?'':'No linked issues.';
      translateTree(host);
      const more=notice.querySelector('button');
      if(more)more.onclick=()=>related(host,path,issueSide,result.next);
    }catch(error){if(active())failure(notice,error,()=>related(host,path,issueSide,offset));}
  }
  function refreshIssues(){
    const host=root.querySelector('.kb-context .kb-related');
    if(!host||!current)return;
    // An earlier response may still be in flight. Disconnect its list first.
    host.querySelector('ul').replaceWith(document.createElement('ul'));
    void related(host,'knowledge/'+current.id+'/issues');
  }
  function issuePanel(host,issue){
    host.innerHTML=`<div class="kb-related"><div class="kb-issue-head"><h4>Knowledge</h4>
      <div>${button('link','Link page','link','text-btn')}${button('from-issue','New page','plus','text-btn')}</div></div>
      <ul></ul><div role="status"></div></div>`;
    translateTree(host);
    void related(host,'knowledge?issue='+issue.id,true);
  }
  function outline(host){
    const contents=host.querySelector('.kb-contents');
    const headings=host.querySelectorAll('.kb-body :is(h1,h2,h3)');
    if(headings.length<2)return;
    contents.hidden=false;
    for(const heading of headings){
      const button=document.createElement('button');
      button.type='button';
      button.textContent=heading.textContent;
      button.dir='auto';
      button.dataset.noI18n='';
      heading.tabIndex=-1;
      button.onclick=()=>{
        heading.focus({preventScroll:true});
        heading.scrollIntoView({block:'start'});
      };
      contents.append(button);
    }
  }
  async function show(host,id){
    current=discussion=null;
    if(!id)return library(host);
    host.innerHTML=`<div class="kb-top">${back()}</div><div role="status">Loading…</div>`;
    translateTree(host);
    const notice=host.querySelector('[role=status]');
    const active=()=>notice.isConnected;
    const notification=inbox.selection(id);
    if(notification)invalidate();
    // The reader and editor need the file metadata supplied by the detail endpoint.
    const row=cached()?.result.items.find(item=>item.id===id&&typeof item.body==='string'&&
      (item.files||!fileRefs(item.body).size));
    let page;
    try{page=row?{...row}:await read('knowledge/'+id,active);}
    catch(error){if(active())failure(notice,error,()=>show(host,id));return;}
    if(!active())return;
    current=page;
    const manage=page.author_id===user().id||isWorkspaceAdmin(user());
    const archiveButton=manage?button('archive',page.archived?'Reopen page':'Archive page',page.archived?'rotate':'archive','text-btn'):'';
    document.title=page.title+' · '+t('Knowledge')+' · '+t('Issue tracker');
    host.innerHTML=`<div class="kb-top"><div class="kb-path">${back()}${page.folder?
      `${ic('chev',13)}<button type="button" class="text-btn" data-action="knowledge-folder" data-no-i18n dir="auto">${esc(page.folder)}</button>`:''}</div>
      <div class="kb-actions">${shareButton + exportButton + tool('history','Version history','clock')}
        ${page.archived?'':button('edit','Edit page','edit','primary')}</div></div>
      <div class="kb-reader">
        <div class="kb-column">
        <article class="panel">
          <div class="kb-kind">${typeIcon(page.kind)}<span>${pageKinds[page.kind]}</span>${privacyLabel(page)}${page.archived?'<strong>Archived</strong>':''}
            <strong data-shared${page.shared?'':' hidden'}>${ic('globe',14)}Anyone with the link</strong></div>
          <h1 data-no-i18n dir="auto">${esc(page.title)}</h1>
          <div class="kb-byline"><span>${esc(tf('Updated by {name}',{name:displayPerson(page.editor)}))}</span>
            <time>${esc(stamp(page.updated,true))}</time><span>v${page.version}</span></div>
          <div class="body-copy kb-body" data-no-i18n dir="auto"></div>
          <footer><small>${esc(tf('Created by {name}',{name:displayPerson(page.author)}))} · ${esc(stamp(page.created))}</small>${archiveButton}</footer>
        </article>
        </div>
        <div class="kb-context">
          <nav class="kb-contents" hidden aria-label="On this page"><h2>On this page</h2></nav>
          <section class="kb-related"><h2>Linked issues</h2><ul></ul><div role="status"></div>
          ${page.archived?'':button('report','Report issue','plus','text-btn')}</section>
        </div>
      </div>`;
    translateTree(host);
    renderMarkdown(host.querySelector('.kb-body'),page.body,pageBodyLimit,link,fileRenderer(page.files,fileOptions(id)));
    outline(host);
    const path='knowledge/'+id+'/issues';
    const issueList=host.querySelector('.kb-related ul');
    let links;
    if(row){
      // Paint the Markdown immediately. Confirm access and version in the usual
      // linked-issues request before enabling edits or recording a view.
      const article=host.querySelector('article'), connected=()=>article.isConnected, started=generation;
      const actions=host.querySelectorAll('.kb-actions button, .kb-reader button[data-action]');
      for(const button of actions)button.disabled=true;
      try{
        links=await read(path+'?reader=1',connected);
      }catch(error){
        if(started===generation)invalidate();
        if(!connected())return;
        current=null;
        document.title=t('Knowledge')+' · '+t('Issue tracker');
        host.innerHTML=`<div class="kb-top">${back()}</div><div role="status"></div>`;
        translateTree(host);
        failure(host.lastElementChild,error,()=>show(host,id));
        return;
      }
      const reader=links.reader;
      if(!reader||reader.version!==page.version||reader.visibility!==page.visibility||reader.shared!==page.shared){
        if(started===generation)invalidate();
        if(connected())return show(host,id);
        return;
      }
      if(!connected())return;
      page.activity=row.activity=reader.activity;
      for(const button of actions)button.disabled=false;
    }
    if(page.activity)discussion=mountDiscussion({root,host,page,user:user(),modal,read,write:changeActivity,notification,
      esc,hint,toast,stamp,displayPerson,editField,link});
    if(issueList.isConnected)void related(host.querySelector('.kb-related'),path,false,0,links);
  }

  async function changeActivity(id,action,fields,method){
    const saved=cached();
    try{
      const result=await writeActivity(id,action,fields,method);
      // A label change can change the membership of a search result.
      if(action==='labels')invalidate();
      else if(saved&&saved===cached()){
        const row=saved.result.items.find(item=>item.id===id);
        if(row)row.activity=result.activity;
      }
      return result;
    }catch(error){
      if([403,404,409].includes(error.status))invalidate();
      throw error;
    }
  }

  function editor({page,source=page,kind=source?.kind??'note',issue}={}){
    const preface=issue?trackerLink('issue',issue.id,code(issue.id))+'\n\n':'';
    const folder=source?.folder??(issue?'':filters.folder??'');
    const title=source?.title??(issue?issueText(issue,'title'):'');
    const heading=page?'Edit page':'New page';
    // Restoring an old version must never open an internal page, or an internal draft, to members.
    const visibility=[page,source].some(restricted)?'admins':'members';
    modal(heading,`<form data-form="knowledge"${page?` data-id="${page.id}" data-version="${page.version}"`:''}>
      ${page?.shared?'<p data-public-edit data-message="warning">Anyone with the public link will see your changes.</p>':''}
      <div class="kb-fields"><label>Page title<input name="title" required maxlength="160" dir="auto" value="${esc(title)}" autofocus></label>
      <button type="button" class="kb-details-toggle" aria-expanded="false" aria-controls="kb-page-details">
        ${ic('settings',16)}Page details<span data-no-i18n></span>${ic('down',16)}
      </button>
      <div class="form-grid" id="kb-page-details"><label>Page type<select name="kind">${options(pageKinds,kind)}</select></label>
        <label>Folder <small>Optional</small><input name="folder" list="kb-folders" maxlength="60" autocomplete="off"
          value="${esc(folder)}" dir="auto" placeholder="Choose or type a folder"></label>
        ${visibilityField('Who can see this page',visibility,page?.shared)}</div></div>
      <datalist id="kb-folders" data-no-i18n></datalist>
      ${markdownField('body')}
      <p class="form-error" role="alert" data-message="error" hidden></p>
      <div class="modal-actions"><button type="button" class="outline" data-action="dismiss">Cancel</button>
      <button class="primary"${hint('submit')}>Save page</button></div></form>`,'kb-editor');
    const form=root.querySelector('[data-form="knowledge"]'), fields=form.elements;
    addSizeControl(form);
    const details=form.querySelector('.kb-details-toggle');
    details.onclick=()=>details.setAttribute('aria-expanded',String(details.getAttribute('aria-expanded')!=='true'));
    const summary=fields.visibility||fields.kind;
    const updateSummary=()=>details.querySelector('span').textContent=summary.selectedOptions[0].textContent;
    summary.addEventListener('change',updateSummary);
    updateSummary();
    if(issue){
      form.dataset.issue=issue.id;
      const cancel=form.querySelector('[data-action="dismiss"]');
      cancel.dataset.action='issue-'+issue.id;
      cancel.textContent=t('Back');
    }
    const fillFolders=()=>{
      const suggestions=new Set([...Object.values(pageKinds).map(label=>t(label)),...folders]);
      form.querySelector('datalist').innerHTML=[...suggestions].map(f=>`<option value="${esc(f)}"></option>`).join('');
    };
    fillFolders();
    if(!folders.length){
      void read('knowledge',()=>form.isConnected).then(result=>{
        if(!form.isConnected)return;
        rememberFolders(result.groups);
        fillFolders();
      }).catch(()=>{}); // Typing a folder always works, even if suggestions are unavailable.
    }
    let template=preface+templateText(kind);
    const optionsForFiles=fileOptions(page?.id);
    editField(fields.body,source?.body??template,optionsForFiles&&{...optionsForFiles,saved:source?.files??[],toast});
    if(source&&source!==page){
      // Restoring a snapshot is an edit against the current version, with a chance
      // to review and amend the old content before committing a new version.
      fields.body.defaultValue=page.body;
      fields.body.value=source.body;
      fields.title.defaultValue=page.title;
      fields.title.value=source.title;
      fields.folder.defaultValue=page.folder;
      fields.folder.value=source.folder;
      fields.kind.dataset.initialValue=page.kind;
      if(fields.visibility)fields.visibility.dataset.initialValue=page.visibility;
    }
    const notice=form.querySelector('[data-public-edit]');
    if(notice&&fields.visibility){
      const describe=()=>notice.textContent=t(fields.visibility.value==='admins'?
        'Saving turns off the public link.':'Anyone with the public link will see your changes.');
      fields.visibility.addEventListener('change',describe);
      describe();
    }
    fields.kind.addEventListener('change',()=>{
      const next=preface+templateText(fields.kind.value);
      if(!page&&(fields.body.value===template||!fields.body.value.trim())){
        form.querySelector('#write-tab').click();
        fields.body.value=next;
        fields.body.dispatchEvent(new window.Event('input',{bubbles:true}));
      }
      template=next;
    });
    fields.title.focus();
  }
  async function save(form,fields){
    const {id,version}=form.dataset;
    if(id)fields.version=Number(version);
    if(form.querySelector('[data-public-edit]'))fields.shared=true;
    form.inert=true;
    try{
      const saved=await write(id,fields,form.pageUploads?.()).finally(invalidate);
      if(!form.isConnected||!form.closest('dialog').open)return;
      go(saved.id,form.dataset.issue);
      toast('Page saved');
    }finally{form.inert=false;}
  }
  async function archive(){
    const page=current;
    if(!window.confirm(t(page.archived?'Reopen this page for editing?':
      page.shared?'Archive this page and turn off its public link?':'Archive this page? Existing links will still work.')))return;
    await write(page.id,{version:page.version,archived:!page.archived}).finally(invalidate);
    if(current!==page||!root.querySelector('[data-knowledge]'))return;
    go(page.id);
    toast(page.archived?'Page reopened':'Page archived');
  }
  async function saveImport(form){
    const imported=form.reviewedImport();
    form.inert=true;
    try{
      const {ids}=await writeImport(imported).finally(invalidate);
      if(!form.isConnected||!form.closest('dialog').open)return;
      filters={...emptyFilters(),folder:imported.pages[0].folder||null};
      go(ids.length===1?ids[0]:null);
      toast('Pages imported');
    }finally{form.inert=false;}
  }
  function shareLink(){
    const page=current;
    return openSharing({root,page,modal,read,update:share,toast,enabled:canShare(),demo:demo(),
      teamUrl:new URL(urlFor('knowledge',page?.id??'all'),location.origin).href,
      onAccess(shared){
        if(Boolean(page.shared)!==shared)invalidate();
        if(current!==page)return;
        page.shared=shared;
        const badge=root.querySelector('[data-knowledge] [data-shared]');
        if(badge)badge.hidden=!shared;
      }});
  }
  async function history(){
    let page=current;
    const path='knowledge/'+page.id+'/versions';
    modal('Version history',`<div class="details kb-history">
      <p class="help">The last 20 versions are available here.</p>
      <div role="status">Loading…</div></div>`,'kb-history-dialog');
    const host=root.querySelector('.kb-history'), notice=host.querySelector('[role=status]');
    const active=()=>host.isConnected&&host.closest('dialog').open;
    let versions;
    try{
      versions=(await read(path,active)).items;
      // Another editor can save while the reader is open. A snapshot of the
      // displayed version means it is no longer the current one.
      if(active()&&versions[0]?.version>=page.version){
        invalidate();
        page=await read('knowledge/'+page.id,active);
      }
    }catch(error){if(active())failure(notice,error,history);return;}
    if(!active())return;
    if(!versions.length){notice.textContent=t('No previous versions.');return;}
    notice.remove();
    const rows=[page,...versions];
    host.insertAdjacentHTML('beforeend',`<label>${esc(t('Version'))}<select data-no-i18n>${rows.map(row=>
      `<option value="${row.version}">v${row.version} · ${esc(stamp(row.updated,true))} · ${esc(displayPerson(row.editor))}${row===page?' · '+esc(t('Current')):''}</option>`).join('')}</select></label>
      <div class="kb-snapshot"></div>`);
    const select=host.querySelector('select'), contents=host.querySelector('.kb-snapshot');
    let revision=0;
    async function preview(){
      const request=++revision, version=Number(select.value);
      const latest=()=>active()&&revision===request;
      contents.textContent=t('Loading…');
      try{
        const snapshot=version===page.version?page:await read(path+'/'+version,latest);
        if(!latest())return;
        contents.innerHTML=`<h3 data-no-i18n dir="auto">${esc(snapshot.title)}</h3>
          <small data-no-i18n>${[t(pageKinds[snapshot.kind]),snapshot.folder?folderLabel(snapshot):t('Unfiled'),
            restricted(snapshot)&&t(pageVisibilities.admins),snapshot.archived&&t('Archived')].filter(Boolean).map(esc).join(' · ')}</small>
          <div class="body-copy kb-body" data-no-i18n dir="auto"></div>
          ${page.archived||snapshot===page?'':`<button class="outline" type="button">${esc(t('Restore in editor'))}</button>`}`;
        renderMarkdown(contents.querySelector('.kb-body'),snapshot.body,pageBodyLimit,(a,target)=>link(a,target,true),
          fileRenderer(snapshot.files,fileOptions(page.id)));
        const restore=contents.querySelector(':scope > button');
        if(restore)restore.onclick=()=>editor({page,source:snapshot});
      }catch(error){if(latest())failure(contents,error,preview);}
    }
    select.onchange=preview;
    await preview();
  }
  function action(name,issue){
    if(name==='new')return editor();
    if(name.startsWith('new-'))return editor({kind:name.slice(4)});
    if(name==='from-issue')return editor({issue,kind:'resolution'});
    if(name==='home'){
      filters=emptyFilters();
      return go(null);
    }
    if(name==='folder'){
      filters={...emptyFilters(),folder:current.folder};
      return go(null);
    }
    if(name==='edit')return editor({page:current});
    if(name==='comment')return discussion?.compose();
    if(name==='history')return history();
    if(name==='archive')return archive();
    if(name==='share')return shareLink();
    if(name==='import'&&canImport())return openImport({root,modal,esc,kindOptions:options(pageKinds,'note'),visibilityField,editField,addSizeControl,folder:filters.folder,folders});
    if(name==='export')return openExport({root,modal,esc,page:current,read,query,urlFor,toast,workspace:workspace()});
    if(name==='report'){
      const reference=current&&!current.archived?trackerLink('knowledge',current.id,
        restricted(current)?t('Knowledge page'):current.title)+'\n\n':'';
      return newIssue(null,reference);
    }
  }
  return {reset,show,editField,link,issuePanel,refreshIssues,action,save,saveImport};
}
