import {ic} from './visuals.js';
import {locale,t,tf} from './i18n.js';
import {isWorkspaceAdmin} from './project-admins.js';
import {renderMarkdown} from './issue-markdown.js';
import {commentLimit} from './issue-options.js';
import {commentPosition,pageChanged} from './knowledge-activity.js';
import {revealPassage} from './knowledge-passages.js';

// Each list pages independently. Article comments are newest first. Replies
// read in conversation order, with earlier messages available above them.
export function mountThreads({section,page,user,read,change,onReply,count,markers,passages,displayPerson,stamp,esc,toast,notification,internalLink}){
  const list=section.querySelector('ol'), entries=new WeakMap();
  const find=id=>entries.get(list.querySelector('[data-comment-id="'+id+'"]'));
  const main=group(list,section.querySelector('[role=status]'));
  section.querySelector('[data-refresh]').onclick=()=>main.load();
  if(notification){
    const all=document.createElement('button');
    all.type='button';
    all.className='text-btn kb-all-comments';
    all.textContent=t('Show all comments');
    all.onclick=showAll;
    list.before(all);
  }
  if(page.activity.comments||notification)void main.load();

  function showAll(){
    notification.clear();
    notification=null;
    section.querySelector('.kb-all-comments').remove();
    section.querySelector('h2').focus();
    return main.load();
  }

  function group(ol,notice,parent=null){
    let request=0,loading=false;
    const level={load,render,insert,afterRemoval,parent,depth:parent?parent.level.depth+1:0};
    function render(rows,next,unopened=0){
      for(const row of rows){
        const li=message(row,level);
        if(parent)ol.prepend(li);
        else ol.append(li);
      }
      if(!parent)markers.update();
      notice.replaceChildren();
      if(!next&&!unopened)return;
      const button=document.createElement('button');
      button.type='button';
      button.className=parent?'text-btn':'outline';
      button.textContent=unopened?tf('View replies ({count})',{count:unopened}):t(parent?'Show earlier replies':'Load more');
      button.onclick=event=>load(next,event.detail===0);
      notice.append(button);
    }
    async function load(cursor,keyboard=false){
      if(!ol.isConnected)return;
      const current=++request, valid=()=>ol.isConnected&&current===request;
      const params=new URLSearchParams();
      if(parent)params.set('parentId',parent.row.id);
      else if(notification)params.set('notification',notification.id);
      if(cursor)params.set('before',cursor);
      loading=true;
      notice.textContent=t('Loading…');
      try{
        const batch=await read('knowledge/'+page.id+'/comments'+(params.size?'?'+params:''),valid);
        if(!valid())return;
        if(batch.version!==page.version)throw Error(pageChanged);
        if(!parent&&notification){
          // The selected message may be older than any loaded page. Show
          // its ancestry without pretending other replies are earlier pages.
          const selected=batch.thread.at(-1);
          const branch=batch.thread.slice(0,-1).reduceRight((child,row)=>
            ({...row,replyCount:1,replies:[child]}),selected);
          ol.replaceChildren();
          render([branch],null);
          count(batch.total);
          const target=find(selected.id).post;
          target.classList.add('kb-highlight');
          target.focus({preventScroll:true});
          target.scrollIntoView({block:'center'});
          void notification.seen();
          return;
        }
        const focused=!cursor&&ol.contains(document.activeElement)&&document.activeElement.closest('[data-comment-id]');
        if(!cursor)ol.replaceChildren();
        render(batch.items,batch.next);
        count(batch.total);
        if(focused)find(focused.dataset.commentId)?.post.focus();
        // The paging button is gone. Keep keyboard users in this thread
        // unless they moved elsewhere while the request was in flight.
        if(keyboard&&document.activeElement===document.body&&batch.items.length){
          const target=parent&&!cursor?batch.items.at(-1):batch.items[0];
          find(target.id)?.post.focus();
        }
      }catch(error){
        if(!valid())return;
        if(!parent&&notification&&error.status===404){
          toast(error.message,'error');
          return showAll();
        }
        notice.innerHTML=esc(t(error.message))+' <button type="button" class="text-btn">'+esc(t('Retry'))+'</button>';
        notice.querySelector('button').onclick=event=>load(cursor,event.detail===0);
      }finally{if(valid())loading=false;}
    }
    function insert(row,changed){
      const existing=find(row.id);
      if(existing)return existing.li;
      const li=message(row,level);
      if(parent){
        // Show the saved reply immediately, then reconcile this branch if
        // it was collapsed or someone else posted while the form was open.
        const collapsed=!ol.children.length&&notice.hasChildNodes();
        ol.append(li);
        if(loading||collapsed||changed)void load();
      }else{
        ol.prepend(li);
        markers.update();
        if(loading||changed)void load();
      }
      return li;
    }
    function afterRemoval(){
      if(loading||(!ol.children.length&&notice.hasChildNodes()))void load();
    }
    return level;
  }

  function replies(entry){
    if(!entry.replies){
      const thread=document.createElement('div');
      thread.className='kb-thread';
      thread.innerHTML='<div class="kb-earlier" role="status"></div><ol></ol>';
      entry.li.append(thread);
      entry.replies=group(thread.querySelector('ol'),thread.firstElementChild,entry);
    }
    return entry.replies;
  }

  // After two levels the layout stops indenting so long conversations still
  // fit on phones. Point back to the exact message at every deeper level.
  function parentLink({level,post}){
    if(level.depth<=2)return;
    const target=level.parent.post;
    const name=target.querySelector('.kb-author strong')?.textContent;
    const button=post.querySelector('.kb-parent')??document.createElement('button');
    button.type='button';
    button.className='kb-parent text-btn';
    button.setAttribute('data-no-i18n','');
    button.innerHTML=ic('arrow',14)+esc(name?tf('In reply to {name}',{name}):t('Comment deleted'));
    button.onclick=()=>{
      target.focus({preventScroll:true});
      target.scrollIntoView({block:'center'});
    };
    post.prepend(button);
  }
  function deleted(entry){
    markers.ranges.delete(entry.li);
    entry.post.innerHTML='<p class="kb-deleted">'+esc(t('Comment deleted'))+'</p>';
    parentLink(entry);
    for(const child of entry.li.querySelectorAll(':scope > .kb-thread > ol > li'))parentLink(entries.get(child));
  }
  async function remove(row,button){
    if(!window.confirm(t('Delete this comment?')))return;
    button.disabled=true;
    try{
      const {activity,removed=[row.id]}=await change('comments/'+row.id,{},'DELETE');
      if(!section.isConnected)return;
      count(activity.comments);
      if(notification)return void showAll();
      // A deleted parent retains its replies. Deleting the last child can
      // also remove one or more empty ancestors in the same transaction.
      const entry=find(row.id);
      if(!entry)return void main.load();
      if(!removed.length){
        deleted(entry);
        if(!entry.li.querySelector('li'))void replies(entry).load();
      }else{
        const affected=new Set();
        for(const id of removed){
          const target=find(id);
          if(!target)continue;
          target.li.remove();
          affected.add(target.level);
        }
        for(const level of affected)level.afterRemoval();
      }
      markers.update();
    }catch(error){if(section.isConnected)toast(error.message,'error');}
    finally{button.disabled=false;}
  }

  function message(row,level){
    const li=document.createElement('li'),post=document.createElement('div');
    li.dataset.commentId=row.id;
    post.className='kb-message';
    post.tabIndex=-1;
    li.append(post);
    const entry={li,post,row,level};
    entries.set(li,entry);
    if(row.comment===null)deleted(entry);
    else{
      const author=displayPerson(row.author), date=new Date(row.created);
      const canDelete=!page.archived&&(row.author_id===user.id||isWorkspaceAdmin(user));
      const range=row.anchor&&passages()?.rangeFor(row);
      post.innerHTML=`<div class="kb-author"><span class="avatar" aria-hidden="true" data-no-i18n>${esc([...author][0]?.toUpperCase()??'')}</span>
        <strong dir="auto" data-no-i18n>${esc(author)}</strong>
        <span class="kb-when"><time datetime="${date.toISOString()}" title="${esc(date.toLocaleString(locale()))}">${esc(stamp(row.created,true))}</time>
          <span>v${row.version}</span></span></div>
        ${row.anchor?`<blockquote class="kb-quote">${range?`<button type="button" title="${esc(t('Show in article'))}"><span dir="auto" data-no-i18n>${esc(row.anchor.quote)}</span>${ic('arrow',15)}</button>`:
          `<span dir="auto" data-no-i18n>${esc(row.anchor.quote)}</span><small>${esc(t('Original passage changed'))}</small>`}</blockquote>`:''}
        <div class="body-copy" dir="auto" data-no-i18n></div>
        ${page.archived?'':`<div class="kb-message-actions">
          ${row.replyCount==null?'':`<button type="button" class="text-btn" data-reply aria-label="${esc(tf('Reply to {name}',{name:author}))}">${ic('reply',15)}${esc(t('Reply'))}</button>`}
          ${canDelete?`<button type="button" class="text-btn" data-delete>${esc(t('Delete comment'))}</button>`:''}</div>`}`;
      renderMarkdown(post.querySelector('.body-copy'),row.comment,commentLimit,internalLink);
      if(range){
        markers.ranges.set(li,range);
        post.querySelector('blockquote button').onclick=()=>revealPassage(range);
      }
      const reply=post.querySelector('[data-reply]');
      if(reply)reply.onclick=()=>onReply(row);
      if(canDelete)post.querySelector('[data-delete]').onclick=event=>remove(row,event.currentTarget);
      parentLink(entry);
    }
    if(row.replyCount){
      const preview=row.replies??[], more=preview.length&&preview.length<row.replyCount;
      replies(entry).render(preview,more?commentPosition(preview.at(-1)):null,preview.length?0:row.replyCount);
    }
    return li;
  }

  return (row,changed)=>{
    if(notification&&!row.parentId)return void showAll();
    if(!row.parentId){main.insert(row,changed);return;}
    const parent=find(row.parentId);
    if(!parent)return void main.load();
    const li=replies(parent).insert(row,changed);
    li.firstElementChild.focus({preventScroll:true});
    li.firstElementChild.scrollIntoView({block:'center'});
  };
}
