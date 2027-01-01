import {t,translateTree} from './i18n.js';
import {ic,brand} from './visuals.js';
import {isTicketNumber,pageBodyLimit,pageKinds,pageVisibilities} from './knowledge-model.js';
import {pageText,renderMarkdown} from './issue-markdown.js';
import {readingMinutes} from './knowledge-activity.js';
import {minuteText} from './knowledge-discussion.js';

// The fragment stays out of access logs and referrers. Only the anonymous
// reader sends the grant, in a same-origin JSON body without login cookies.
const publicUrl=token=>new URL('/?share=knowledge#'+token,location.origin).href;

export async function openSharing({root,page,modal,read,update,teamUrl,enabled,demo,toast,onAccess}){
  const path='knowledge/'+(page?.id??'all')+'/share';
  modal(page?'Share page':'Share Knowledge',`<div class="kb-sharing">
    <strong dir="auto" data-no-i18n></strong><div class="kb-share-options" role="status">Loading…</div>
    <div class="kb-copy"><input aria-label="Page link" dir="ltr" readonly>
      <button type="button" class="primary">${ic('copy',15)}Copy link</button></div>
    <div class="kb-share-links" hidden>
      <a class="text-btn" target="_blank" rel="noopener noreferrer">${ic('eye',16)}Open public link</a>
      <button type="button" class="text-btn" data-team>Copy team link</button>
    </div>
    <input data-manual aria-label="Copy team link" dir="ltr" readonly hidden>
    <p role="alert" data-message="error" hidden></p>
  </div>`);
  const box=root.querySelector('.kb-sharing'), panel=box.querySelector('.kb-share-options');
  const field=box.querySelector('input'), copy=box.querySelector('.kb-copy button'), team=box.querySelector('[data-team]');
  const links=box.querySelector('.kb-share-links'), preview=links.querySelector('a');
  const error=box.querySelector('[role=alert]'), manual=box.querySelector('[data-manual]');
  const active=()=>box.isConnected&&box.closest('dialog').open;
  box.querySelector('strong').textContent=page?.title??t('Knowledge');
  field.value=teamUrl;
  field.onclick=()=>field.select();
  async function copyUrl(url){
    try{
      await window.navigator.clipboard.writeText(url);
      if(active())toast(page?'Page link copied':'Library link copied');
    }catch{
      if(!active())return;
      const input=field.value===url?field:manual;
      input.value=url;
      input.hidden=false;
      input.focus();
      input.select();
    }
  }
  copy.onclick=()=>copyUrl(field.value);
  team.onclick=()=>copyUrl(teamUrl);
  function showError(message){
    error.hidden=false;
    error.textContent=t(message);
  }
  function render({manage,token}){
    const publicAccess=Boolean(token), restricted=page?.visibility==='admins';
    if(page)onAccess(publicAccess);
    panel.removeAttribute('role');
    panel.innerHTML=`<fieldset><legend>Who can view</legend>
      ${restricted?`<label><input type="radio" name="audience" value="admins">
        <span>${ic('lock',18)}${pageVisibilities.admins}</span></label>`:''}
      <label><input type="radio" name="audience" value="team">
        <span>${ic('users',18)}Team members only</span></label>
      <label><input type="radio" name="audience" value="anyone">
        <span>${ic('globe',18)}Anyone with the link</span></label>
      </fieldset><p class="help"></p>
      <button type="button" class="primary" hidden></button>`;
    translateTree(panel);
    const radios=panel.querySelector('fieldset'), description=panel.querySelector('.help'), apply=panel.querySelector('button');
    const choice=panel.querySelector('[value='+(restricted?'admins':publicAccess?'anyone':'team')+']');
    choice.checked=true;
    radios.disabled=!manage;
    function updateChoice(){
      const anyone=panel.querySelector('[value=anyone]').checked;
      const pending=anyone!==publicAccess;
      field.parentElement.hidden=pending;
      field.value=publicAccess?publicUrl(token):teamUrl;
      manual.hidden=true;
      links.hidden=pending||!publicAccess;
      if(links.hidden)preview.removeAttribute('href');
      else preview.href=field.value;
      apply.hidden=!pending;
      apply.textContent=t(anyone?'Create public link':'Turn off public link');
      description.textContent=t(restricted?'Only administrators can open this link. To share the page, first change who can see it.':anyone?
        page?'Anyone with a public page or library link can read this page and future edits. Linked issues stay private.':
          'Only pages shared with anyone appear here. Private pages stay hidden.':
        pending?(page?'This link will stop working and the page will leave the public library.':
          'This library link will stop working. Individual public page links will still work.'):
          'Project members must sign in to use this link.');
      if(anyone&&pending&&page?.body?.includes(']('))
        description.append(' '+t('Link labels are visible. Check them for private information before sharing.'));
      if(demo)description.textContent=t('Demo links work in this browser only.');
      else if(enabled&&!manage&&!restricted&&!page?.archived)description.append(' '+t(page?
        'Only the author or a project administrator can change access.':'Only a project administrator can change access.'));
      error.hidden=true;
    }
    updateChoice();
    radios.onchange=updateChoice;
    apply.onclick=async()=>{
      apply.disabled=radios.disabled=true;
      error.hidden=true;
      const audience=panel.querySelector(':checked').value;
      try{
        const result=await update(path,{audience,token,version:page?.version});
        if(!active()){
          if(page)onAccess(Boolean(result.token));
          return;
        }
        render(result);
        field.focus();field.select();
        toast(result.token?'Public link created':'Public link turned off');
      }catch(e){
        if(active()){
          apply.disabled=radios.disabled=false;
          showError(e.message);
        }
      }
    };
  }
  if(!enabled){render({manage:false,token:null});return;}
  copy.disabled=true;
  try{
    const access=await read(path,active);
    if(active())render(access);
  }catch(e){
    if(active()){panel.replaceChildren();showError(e.message);}
  }finally{copy.disabled=false;}
}

// Internal links are plain text in public. Ticket numbers still stay on one line.
function publicLabel(link,{type}){
  const label=document.createElement('span');
  if(type==='issue'&&link.textContent&&isTicketNumber(link.textContent))label.className='kb-key';
  label.append(...link.childNodes);
  link.replaceWith(label);
}

// A public URL always renders an isolated read-only view, even for a signed-in
// member. Do not open a project, resolve references, or load the issue tracker.
export function showPublicKnowledge(root){
  let revision=0;
  async function open(){
    const current=++revision, token=location.hash.slice(1);
    const active=()=>revision===current&&root.isConnected;
    root.innerHTML=`<div class="kb-public" data-knowledge>
      <header><a href="/" class="brand">${brand}Issue tracker</a><span>${ic('globe',16)}Shared Knowledge</span></header>
      <article class="panel"><div role="status">Loading…</div></article></div>`;
    translateTree(root);
    document.title=t('Shared Knowledge')+' · '+t('Issue tracker');
    const host=root.querySelector('article'), notice=host.querySelector('[role=status]');
    const get=async offset=>{
      if(!/^[a-f0-9]{64}$/.test(token))throw Error('This public link is unavailable.');
      const response=await fetch('/api/v2/shared-knowledge',{method:'POST',credentials:'omit',cache:'no-store',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({token,offset})});
      if(!response.ok)throw Error(response.status===404?'This public link is unavailable.':'Unable to load shared content.');
      return response.json();
    };
    async function load(offset=0){
      try{
        const data=await get(offset);
        if(!active())return;
        if(data.type==='page'){
          host.innerHTML='<div class="kb-kind"></div><h1 dir="auto"></h1><div class="kb-stats"></div><div class="kb-body body-copy" dir="auto"></div>';
          host.querySelector('.kb-kind').textContent=t(pageKinds[data.kind]);
          host.querySelector('h1').textContent=data.title;
          host.querySelector('.kb-stats').textContent=minuteText(readingMinutes(pageText(data.body)));
          document.title=data.title+' · '+t('Shared Knowledge');
          renderMarkdown(host.querySelector('.kb-body'),data.body,pageBodyLimit,publicLabel);
          return;
        }
        if(!offset){
          host.innerHTML='<h1>Knowledge</h1><div class="kb-public-list"></div>';
          translateTree(host);
          host.append(notice);
        }
        const list=host.querySelector('.kb-public-list');
        for(const item of data.items){
          const link=document.createElement('a');
          link.href=publicUrl(item.token);
          link.innerHTML=ic('knowledge',19)+'<span dir="auto"></span><small></small>'+ic('chev',15);
          link.querySelector('span').textContent=item.title;
          link.querySelector('small').textContent=t(pageKinds[item.kind]);
          list.append(link);
        }
        notice.textContent=list.childElementCount?'':t('No public pages yet.');
        if(data.next!=null){
          const more=document.createElement('button');
          more.className='outline';
          more.textContent=t('Load more');
          more.onclick=()=>{more.disabled=true;void load(data.next);};
          notice.append(more);
        }
      }catch(e){
        if(!active())return;
        host.replaceChildren(notice);
        notice.textContent=t(e.message==='This public link is unavailable.'?e.message:'Unable to load shared content.');
        const retry=document.createElement('button');
        retry.className='outline';retry.textContent=t('Retry');retry.onclick=open;
        notice.append(retry);
      }
    }
    await load();
  }
  window.addEventListener('hashchange',open);
  return open();
}
