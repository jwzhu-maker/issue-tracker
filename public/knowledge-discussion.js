import {ic} from './visuals.js';
import {locale,t,tf,translateTree} from './i18n.js';
import {commentLimit} from './issue-options.js';
import {pageText} from './issue-markdown.js';
import {newPageId} from './knowledge-model.js';
import {isWorkspaceAdmin} from './project-admins.js';
import {indexPassages,revealPassage} from './knowledge-passages.js';
import {labelLength,pageChanged,reactions,readingMinutes} from './knowledge-activity.js';

export const minuteText=minutes=>tf('{count} min read',{count:minutes});
const viewers=count=>count===1?t('1 viewer'):tf('{count} viewers',{count});
const comments=count=>count===1?t('1 comment'):tf('{count} comments',{count});

export function listStats(activity,esc){
  if(!activity)return '';
  return `<span>${ic('eye',13)}${esc(viewers(activity.viewers))}</span>
    ${activity.comments?`<span>${ic('comment',13)}${esc(comments(activity.comments))}</span>`:''}
    ${activity.labels.slice(0,3).map(label=>`<span class="kb-tag" dir="auto" data-no-i18n>${esc(label)}</span>`).join('')}
    ${activity.labels.length>3?`<span>+${activity.labels.length-3}</span>`:''}`;
}

function labels(host,initial,archived,change,esc,toast){
  const list=host.querySelector('[data-labels]'), add=host.querySelector('[data-add-label]');
  function render(values){
    list.innerHTML=values.map(label=>`<span class="kb-tag"><bdi data-no-i18n>${esc(label)}</bdi>
      ${archived?'':`<button type="button" title="${esc(t('Remove label'))}" aria-label="${esc(t('Remove label')+' · '+label)}">${ic('x',13)}</button>`}</span>`).join('');
    for(const [index,button] of list.querySelectorAll('button').entries()){
      button.onclick=()=>save(values[index],false);
    }
  }
  render(initial);
  if(archived)return;
  const form=host.querySelector('.kb-label-form'), field=form.elements.label;
  const close=()=>{form.hidden=true;add.hidden=false;field.value='';add.focus();};
  async function save(label,active){
    host.inert=true;
    try{
      const {activity}=await change('labels',{label,active});
      if(!host.isConnected)return;
      render(activity.labels);
      host.inert=false;
      close();
    }catch(error){if(host.isConnected)toast(error.message,'error');}
    finally{host.inert=false;}
  }
  add.onclick=()=>{add.hidden=true;form.hidden=false;field.focus();};
  form.querySelector('button[type=button]').onclick=close;
  field.onkeydown=event=>{
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}
  };
  form.onsubmit=event=>{event.preventDefault();if(!host.inert)void save(field.value,true);};
}

function feedback(host,page,change,toast){
  const read=host.querySelector('[data-read]'), counts=host.querySelector('.kb-stats');
  const stats=page.activity;
  function readership(activity){
    counts.querySelector('[data-viewers]').textContent=viewers(activity.viewers);
    counts.querySelector('[data-readers]').textContent=tf('{count} marked as read',{count:activity.readers});
    if(read){
      read.setAttribute('aria-pressed',String(Boolean(activity.read)));
      read.querySelector('span').textContent=t(activity.read?'Marked as read':'Mark as read');
    }
  }
  readership(stats);
  let recording=false;
  async function record(input){
    if(recording)return;
    recording=true;
    read.disabled=true;
    try{
      const {activity}=await change('readership',input);
      if(!host.isConnected)return;
      readership(activity);
      stats.viewed=activity.viewed;
    }catch(error){
      // A view is incidental. Leave the article usable on a failed background write.
      if(host.isConnected&&input.read!==undefined)toast(error.message,'error');
    }finally{recording=false;read.disabled=false;}
  }
  if(read)read.onclick=()=>record({read:read.getAttribute('aria-pressed')!=='true'});
  const buttons=host.querySelectorAll('[data-reaction]');
  function update(choices){
    for(const button of buttons){
      const key=button.dataset.reaction, choice=choices.find(row=>row.reaction===key);
      const total=choice?.count??0;
      button.querySelector('[data-count]').textContent=total||'';
      button.setAttribute('aria-pressed',String(Boolean(choice?.mine)));
      button.setAttribute('aria-label',t(reactions[key][1])+' · '+total);
      button.hidden=!!page.archived&&!total;
    }
  }
  update(stats.reactions);
  for(const button of buttons)button.onclick=async()=>{
    const group=button.parentElement;
    if(group.inert)return;
    group.inert=true;
    try{
      const {activity}=await change('reactions',{reaction:button.dataset.reaction,active:button.getAttribute('aria-pressed')!=='true'});
      if(host.isConnected)update(activity.reactions);
    }catch(error){if(host.isConnected)toast(error.message,'error');}
    finally{group.inert=false;}
  };
  return ()=>{
    if(read&&host.isConnected&&!stats.viewed&&!document.hidden)void record({});
  };
}

export function mountDiscussion({root,host,page,user,modal,read,write,esc,hint,toast,stamp,displayPerson}){
  const article=host.querySelector('article'), body=article.querySelector('.kb-body');
  const path='knowledge/'+page.id, archived=Boolean(page.archived);
  const active=()=>article.isConnected;
  const change=(action,input,method='PATCH')=>write(page.id,action,{...input,version:page.version},method);
  const minutes=page.minutes??readingMinutes(pageText(page.body));
  article.querySelector('.kb-byline').insertAdjacentHTML('afterend',`
    <div class="kb-overview">
      <div class="kb-stats">
        <span>${ic('clock',15)}${esc(minuteText(minutes))}</span>
        <span title="Each member is counted once.">${ic('eye',16)}<span data-viewers></span></span>
        <span title="Members who marked this version as read.">${ic('check',15)}<span data-readers></span></span>
        <button type="button" data-discussion>${ic('comment',15)}<span></span></button>
      </div>
      <div class="kb-labels"><div data-labels></div>${archived?'':`
        <button type="button" class="text-btn" data-add-label>${ic('tag',14)}Add label</button>
        <form class="kb-label-form" hidden>
          <input aria-label="Add label" autocomplete="off" name="label" dir="auto" maxlength="${labelLength}" required>
          <button class="outline">Add label</button>
          <button class="iconbtn" type="button" aria-label="Cancel">${ic('x',16)}</button>
        </form>`}</div>
    </div>`);
  const footer=article.querySelector('footer');
  footer.insertAdjacentHTML('beforebegin',`
    <div class="kb-feedback"${archived&&!page.activity.reactions.length?' hidden':''}>
      <div class="kb-reactions" role="group" aria-label="Reactions">
        ${Object.entries(reactions).map(([key,[emoji,label]])=>`<button type="button" title="${label}"
          data-reaction="${key}"${archived?' disabled':''}><span aria-hidden="true">${emoji}</span><span class="kb-reaction-name">${label}</span><b data-count></b></button>`).join('')}
      </div>
      ${archived?'':`<button class="outline" type="button" data-read>${ic('check',16)}<span></span></button>`}
    </div>`);
  article.insertAdjacentHTML('afterend',`<section class="panel kb-discussion" aria-labelledby="kb-comments">
    <div class="kb-comment-head">
      <h2 tabindex="-1" id="kb-comments">Comments <span></span></h2>
      <button type="button" class="iconbtn" data-refresh title="Refresh" aria-label="Refresh">${ic('rotate',15)}</button>
      ${archived?'':`<button type="button" data-action="knowledge-comment" class="outline">${ic('comment',15)}Add comment</button>`}
    </div>
    ${archived?'':'<p class="help">Select a sentence or paragraph to comment on it.</p>'}
    <ol></ol><div class="kb-notice" role="status"></div></section>`);
  const section=host.querySelector('.kb-discussion'), heading=section.querySelector('h2');
  const list=section.querySelector('ol'), notice=section.querySelector('[role=status]');
  const markers=passageMarkers(article,list);
  const link=host.querySelector('[data-discussion]');
  // Keep a text selection intact when the reader uses the main comment button.
  if(!archived)section.querySelector('[data-action=knowledge-comment]').onmousedown=event=>event.preventDefault();
  for(const node of [host.querySelector('.kb-overview'),host.querySelector('.kb-feedback'),section])translateTree(node);
  labels(host.querySelector('.kb-labels'),page.activity.labels,archived,change,esc,toast);
  const recordView=feedback(article,page,change,toast);
  recordView();
  function count(total){
    link.querySelector('span').textContent=comments(total);
    heading.querySelector('span').textContent=total;
  }
  count(page.activity.comments);
  function goToComments(){
    heading.focus({preventScroll:true});
    section.scrollIntoView({block:'start'});
  }
  link.onclick=goToComments;

  let positions, revision=0;
  function passages(){
    if(positions===undefined)positions=body.classList.contains('markdown')?indexPassages(body,pageText(page.body),page.version):null;
    return positions;
  }
  function item(row){
    const li=document.createElement('li'), author=displayPerson(row.author);
    const remove=!archived&&(row.author_id===user.id||isWorkspaceAdmin(user));
    const range=row.anchor&&passages()?.rangeFor(row);
    const date=new Date(row.created);
    li.innerHTML=`<div class="kb-author"><span class="avatar" aria-hidden="true" data-no-i18n>${esc([...author][0]?.toUpperCase()??'')}</span>
      <strong dir="auto" data-no-i18n>${esc(author)}</strong>
      <time datetime="${date.toISOString()}" title="${esc(date.toLocaleString(locale()))}">${esc(stamp(row.created,true))}</time>
      <span>v${row.version}</span>
      ${remove?`<button type="button" class="text-btn" data-delete>${esc(t('Delete comment'))}</button>`:''}</div>
      ${row.anchor?`<blockquote class="kb-quote">${range?`<button type="button" title="${esc(t('Show in article'))}"><span dir="auto" data-no-i18n>${esc(row.anchor.quote)}</span>${ic('arrow',15)}</button>`:
        `<span dir="auto" data-no-i18n>${esc(row.anchor.quote)}</span><small>${esc(t('Original passage changed'))}</small>`}</blockquote>`:''}
      <p dir="auto" data-no-i18n>${esc(row.comment)}</p>`;
    if(range){
      markers.ranges.set(li,range);
      li.querySelector('blockquote button').onclick=()=>revealPassage(range);
    }
    if(remove)li.querySelector('[data-delete]').onclick=async event=>{
      if(!window.confirm(t('Delete this comment?')))return;
      const button=event.currentTarget;
      button.disabled=true;
      try{
        const {activity}=await change('comments/'+row.id,{},'DELETE');
        if(!active())return;
        li.remove();
        markers.update();
        count(activity.comments);
        if(!list.children.length||loading)void load();
      }catch(error){if(active())toast(error.message,'error');}
      finally{button.disabled=false;}
    };
    return li;
  }

  let loading=false;
  async function load(cursor){
    const request=++revision, valid=()=>active()&&request===revision;
    loading=true;
    notice.textContent=t('Loading…');
    try{
      const batch=await read(path+'/comments'+(cursor?'?before='+cursor:''),valid);
      if(!valid())return;
      if(batch.version!==page.version)throw Error(pageChanged);
      if(!cursor)list.replaceChildren();
      for(const row of batch.items)list.append(item(row));
      markers.update();
      count(batch.total);
      notice.innerHTML=batch.next?`<button class="outline" type="button">${esc(t('Load more'))}</button>`:'';
      if(batch.next)notice.querySelector('button').onclick=()=>load(batch.next);
    }catch(error){
      if(!valid())return;
      notice.innerHTML=`${esc(t(error.message))} <button type="button" class="text-btn">${esc(t('Retry'))}</button>`;
      notice.querySelector('button').onclick=()=>load(cursor);
    }finally{if(valid())loading=false;}
  }
  section.querySelector('[data-refresh]').onclick=()=>load();
  if(page.activity.comments)void load();

  function compose(anchor){
    if(archived||!active())return;
    const requestId=newPageId();
    modal('Add comment',`<form data-form="knowledge-comment" data-id="${page.id}">
      ${anchor?`<blockquote class="kb-quote"><span dir="auto" data-no-i18n>${esc(anchor.quote)}</span>
        <button type="button" class="iconbtn" aria-label="Remove quote" title="Remove quote">${ic('x',16)}</button></blockquote>`:''}
      <label>Comment<textarea dir="auto" name="comment" rows="5" required maxlength="${commentLimit}" autofocus></textarea></label>
      ${page.shared?'<p class="help">People using the public link cannot see comments.</p>':''}
      <p class="form-error" role="alert" data-message="error" hidden></p>
      <div class="modal-actions"><button type="button" class="outline" data-action="dismiss">Cancel</button>
        <button class="primary"${hint('submit')}>Post comment</button></div></form>`,'kb-comment-editor');
    const form=root.querySelector('[data-form=knowledge-comment]'), field=form.elements.comment;
    if(anchor)form.querySelector('blockquote button').onclick=()=>{
      anchor=null;
      form.querySelector('blockquote').remove();
      field.focus();
    };
    field.focus();
    field.oninput=()=>field.setCustomValidity(field.value&&!field.value.trim()?t('Enter a valid comment (up to 4000 characters).'):'');
    form.postComment=async()=>{
      form.inert=true;
      try{
        const saved=await change('comments',{requestId,comment:field.value,anchor},'POST');
        if(!active()||!form.isConnected||!form.closest('dialog').open)return;
        form.closest('dialog').close();
        count(saved.activity.comments);
        list.prepend(item(saved.comment));
        markers.update();
        if(loading||list.children.length<saved.activity.comments&&!notice.childElementCount)void load();
        goToComments();
      }finally{form.inert=false;}
    };
  }
  const selection=archived?null:enablePassageComments(article,body,passages,compose,esc);
  return {recordView,selection,compose:()=>compose(selection?.current()??null)};
}

// Keep the margin buttons outside the text so selecting or copying a passage
// still works across formatting, paragraphs and overlapping quotes.
function passageMarkers(article,list){
  const ranges=new WeakMap(), margin=document.createElement('div');
  article.append(margin);
  function update(){
    if(!article.isConnected)return;
    const origin=article.getBoundingClientRect().top;
    const positions=[];
    for(const item of list.children){
      const rect=ranges.get(item)?.getClientRects?.()[0];
      if(rect)positions.push({top:rect.top-origin+(rect.height-24)/2,item});
    }
    // A single line can have several notes. Point to its newest visible one.
    const groups=[];
    for(const position of positions.sort((a,b)=>a.top-b.top)){
      const last=groups.at(-1);
      if(last&&position.top-last.top<24)last.count++;
      else groups.push({...position,count:1});
    }
    margin.replaceChildren(...groups.map(({top,item,count})=>{
      const button=document.createElement('button');
      button.type='button';
      button.className='kb-marker';
      button.style.top=top+'px';
      button.title=comments(count)+' · '+item.querySelector('strong').textContent+' · '+item.querySelector('p').textContent.slice(0,100);
      button.setAttribute('aria-label',button.title);
      button.innerHTML=ic('comment',15);
      button.onclick=()=>{
        item.querySelector('blockquote button').focus({preventScroll:true});
        item.scrollIntoView({block:'center'});
      };
      return button;
    }));
  }
  if(window.ResizeObserver){
    const observer=new window.ResizeObserver(()=>{
      if(article.isConnected)update();
      else observer.disconnect();
    });
    observer.observe(article);
  }
  return {ranges,update};
}

// These controls are siblings of the Markdown. Neither copying the article
// nor selecting a whole paragraph picks up button text or changes an offset.
function enablePassageComments(article,body,passages,compose,esc){
  article.insertAdjacentHTML('beforeend',`
    <button hidden type="button" class="primary kb-on-selection">${ic('comment',16)}${esc(t('Add comment'))}</button>
    <button hidden type="button" tabindex="-1" class="kb-on-block" title="${esc(t('Comment on paragraph'))}"
      aria-label="${esc(t('Comment on paragraph'))}">${ic('comment',16)}</button>`);
  const button=article.querySelector('.kb-on-selection'), blockButton=article.querySelector('.kb-on-block');
  let current=null,block=null;
  function changed(){
    if(!article.isConnected)return;
    const selection=window.getSelection();
    const range=selection?.rangeCount&&!selection.isCollapsed?selection.getRangeAt(0):null;
    current=range&&body.contains(range.commonAncestorContainer)?passages()?.selection(range):null;
    button.hidden=!current;
    if(!current)return;
    blockButton.hidden=true;
    const rect=range.getBoundingClientRect?.();
    if(!rect)return;
    const container=article.getBoundingClientRect();
    const left=Math.min(container.width-button.offsetWidth-6,Math.max(6,rect.left-container.left));
    button.style.left=left+'px';
    const above=rect.top-button.offsetHeight-7;
    const top=above>=64?above:Math.min(rect.bottom+7,window.innerHeight-button.offsetHeight-10);
    button.style.top=(top-container.top)+'px';
  }
  button.onmousedown=event=>event.preventDefault();
  button.onclick=()=>{
    if(current)compose(current);
    window.getSelection()?.removeAllRanges();
    button.hidden=true;
    current=null;
  };
  body.onpointerover=event=>{
    if(current||event.pointerType==='touch')return;
    block=event.target.closest('p,li,pre,h1,h2,h3,h4,h5,h6');
    blockButton.hidden=!block;
    if(block)blockButton.style.top=(block.getBoundingClientRect().top-article.getBoundingClientRect().top-2)+'px';
  };
  article.onpointerleave=()=>{blockButton.hidden=true;};
  blockButton.onclick=()=>{
    const range=document.createRange();
    range.selectNodeContents(block);
    const selected=passages()?.selection(range);
    if(selected)compose(selected);
    blockButton.hidden=true;
  };
  return {changed,current:()=>current};
}
