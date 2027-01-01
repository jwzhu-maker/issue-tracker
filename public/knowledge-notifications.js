import {t,tf,locale} from './i18n.js';
import {ic} from './visuals.js';
import {positiveInteger} from './knowledge-model.js';

const path='knowledge/notifications';

// One watcher per signed-in account. Rebuilding a page only remounts the
// button. A late read from a previous account must never populate this one.
export function createKnowledgeInbox({root,api,send,modal,currentDialog,esc,toast,open,href}){
  let state;
  function reset(){
    if(!state)return;
    window.clearInterval(state.timer);
    document.removeEventListener('visibilitychange',state.refresh);
    state=null;
  }
  function connect(unread){
    reset();
    if(!Number.isSafeInteger(unread))return;
    const active=state={unread,revision:0};
    active.refresh=async()=>{
      if(document.hidden||state!==active||active.pending)return;
      const revision=active.revision, valid=()=>active===state&&revision===active.revision;
      active.pending=true;
      try{
        const result=await api(path+'?count=1',{isCurrent:valid,signal:AbortSignal.timeout?.(15000)});
        if(valid())update(result.unread);
      }catch{ /* A later check or opening the inbox refreshes the count. */ }
      finally{active.pending=false;}
    };
    active.timer=window.setInterval(active.refresh,60000);
    document.addEventListener('visibilitychange',active.refresh);
  }
  function update(unread){
    state.unread=unread;
    state.revision++;
    const bell=root.querySelector('.kb-bell');
    if(!bell)return;
    bell.title=t('Knowledge notifications')+(unread?' · '+tf('{count} unread',{count:unread}):'');
    bell.setAttribute('aria-label',bell.title);
    const badge=bell.querySelector('b');
    badge.hidden=!unread;
    badge.textContent=unread>99?'99+':String(unread);
  }
  function mount(){
    const target=root.querySelector('.topright .shortcut-trigger');
    if(!target||!state)return;
    const bell=document.createElement('button');
    bell.type='button';
    bell.className='iconbtn kb-bell';
    bell.setAttribute('aria-haspopup','dialog');
    bell.innerHTML=ic('bell',19)+'<b aria-hidden="true"></b>';
    bell.onclick=show;
    target.before(bell);
    update(state.unread);
  }
  async function mark(fields){
    const active=state;
    try{
      const result=await send(path,fields,'PATCH');
      if(active===state)update(result.unread);
      return true;
    }catch(error){
      if(active===state)toast(error.message,'error');
      return false;
    }
  }
  function show(){
    modal('Knowledge notifications',`<div class="kb-alert-tools">
      <span aria-live="polite"></span><button type="button" class="text-btn" data-read-all>Mark all as read</button>
      <button type="button" class="iconbtn" aria-label="Refresh" title="Refresh" data-reload>${ic('rotate',16)}</button>
    </div><ol></ol><div class="kb-alert-status" role="status"></div>`,'kb-inbox');
    const dialog=root.querySelector('.kb-inbox'), current=currentDialog(dialog);
    const list=dialog.querySelector('ol'), status=dialog.querySelector('[role=status]');
    const label=dialog.querySelector('.kb-alert-tools span'), all=dialog.querySelector('[data-read-all]');
    const refresh=dialog.querySelector('[data-reload]');
    let newest;
    function summary(){
      label.textContent=tf('{count} unread',{count:state.unread});
      all.hidden=!newest||!state.unread;
    }
    async function load(before,keyboard=false){
      refresh.disabled=all.disabled=true;
      status.textContent=t('Loading…');
      try{
        const result=await api(path+(before?'?before='+before:''),{isCurrent:current});
        if(!current())return;
        if(!before){
          list.replaceChildren();
          newest=result.items[0]?.id;
        }
        update(result.unread);
        const firstNew=list.children.length;
        for(const item of result.items){
          const li=document.createElement('li');
          const time=new Date(item.created);
          const title=tf(item.reply?'{name} replied to your comment':'{name} commented on your article',{name:item.author});
          const link=document.createElement('a');
          link.href=href(item.pageId,item.id);
          if(item.readAt==null)link.className='kb-unread';
          link.innerHTML=`<span class="kb-alert-icon" aria-hidden="true">${ic(item.reply?'reply':'comment',18)}</span>
            <span class="kb-alert-body" data-no-i18n>
              <strong dir="auto">${esc(title)}</strong><bdi>${esc(item.title)}</bdi>
              <span dir="auto">${esc(item.excerpt)}</span>
              <time datetime="${time.toISOString()}">${esc(time.toLocaleString(locale(),{dateStyle:'medium',timeStyle:'short'}))}</time>
            </span><span class="kb-alert-dot" role="img" aria-label="${esc(t('Unread'))}"></span>`;
          link.onclick=event=>{
            if(event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||event.button!==0)return;
            event.preventDefault();
            if(current())open(item.pageId,item.id);
          };
          li.append(link);
          list.append(li);
        }
        status.textContent=list.children.length?'':t('No Knowledge notifications yet.');
        if(result.next)more('Load more',result.next);
        if(keyboard)list.children[firstNew]?.querySelector('a').focus();
      }catch(error){
        if(!current())return;
        status.textContent=t(error.message)+' ';
        more('Retry',before);
      }finally{
        if(current()){
          refresh.disabled=all.disabled=false;
          summary();
        }
      }
    }
    function more(text,cursor){
      const button=document.createElement('button');
      button.className='text-btn';
      button.textContent=t(text);
      button.onclick=event=>load(cursor,event.detail===0);
      status.append(button);
    }
    all.onclick=async event=>{
      all.disabled=refresh.disabled=true;
      const moreButton=status.querySelector('button');
      if(moreButton)moreButton.disabled=true;
      const saved=await mark({through:newest});
      if(!current())return;
      if(saved){
        for(const link of list.querySelectorAll('.kb-unread'))link.classList.remove('kb-unread');
        if(state.unread)return load(undefined,event.detail===0);
      }
      all.disabled=refresh.disabled=false;
      if(moreButton)moreButton.disabled=false;
      summary();
      if(saved&&event.detail===0)refresh.focus();
    };
    refresh.onclick=()=>load();
    summary();
    void load();
  }

  function selection(pageId){
    if(!state)return null;
    const params=new URLSearchParams(location.search), id=Number(params.get('notification'));
    if(!positiveInteger(id)||params.get('knowledge')!==pageId)return null;
    return {id,seen:()=>mark({id}),clear(){
      const url=new URL(location.href);
      url.searchParams.delete('notification');
      const history={...window.history.state};
      if(history.trackerView)history.trackerView={...history.trackerView,notification:null};
      window.history.replaceState(history,'',url);
    }};
  }
  return {connect,reset,mount,selection};
}
