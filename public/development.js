import {locale,t} from './i18n.js';
import {ic} from './visuals.js';
import {bindSuggestions,deploymentRows,saveNotes,suggestionRows} from './workflow-status.js';

const labels={reviews:'Reviews',checks:'Build checks'};
const results={passed:'Passed',failed:'Failed',cancelled:'Cancelled',skipped:'Skipped',unknown:'No result',
  stale:'Out of date',unavailable:'Unavailable',outdated:'Previous revision',changes_requested:'Changes requested'};
const when=value=>new Date(value).toLocaleString(locale(),{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});

function heading(delayed){
  return `<div class="development-head"><h4>Development</h4>
    ${delayed?`<span role="status">${ic('clock',14)}<span>Repository sync delayed.</span></span>`:''}
  </div>`;
}

function signalRows(pr,esc){
  if(!pr.signals)return '';
  const rows=Object.entries(labels).map(([kind,label])=>{
    const item=pr.signals[kind];
    if(!item)return '';
    const review=kind==='reviews';
    const state=item.state;
    let link='';
    try{
      const url=new URL(item.url);
      if(url.protocol==='https:'&&!url.username&&!url.password&&url.origin===new URL(pr.url).origin)link=url.href;
    }catch{ /* Pending and unavailable results have no details link. */ }
    const heading=link?`<a href="${esc(link)}" target="_blank" rel="noopener noreferrer"
      aria-label="${esc(t(label)+' · '+pr.repository+' #'+pr.number)}" data-scm-link="${esc(pr.url+'#'+kind)}">${label}</a>`:
      `<span>${label}</span>`;
    const outcome=state==='pending'?(!item.verified?'Waiting for sync':review?'Awaiting review':'In progress'):results[state];
    const count=review?item.changes:item[state];
    const amount=Number.isInteger(count)&&count>0?(!review&&count<item.total?count+'/'+item.total:count):'';
    const marker=outcome?`<span class="scm-result"><span>${esc(outcome)}</span>${amount?' <bdi>'+esc(amount)+'</bdi>':''}</span>`:'';
    const waiting=state==='outdated'?'<span>Awaiting review</span>':'';
    const votes=review&&Number.isInteger(item.approvals)?
      `<span class="scm-votes"><span>Approvals</span> <bdi>${esc(item.approvals)}</bdi></span>`:'';
    const need=item.required>0?`<span><span>Required</span> <bdi>${esc(item.required)}</bdi></span>`:'';
    const stamp=item.verified?`<span><span>Last checked</span> <time data-no-i18n>${esc(when(item.verified))}</time></span>`:'';
    return `<div class="scm-signal" data-result="${esc(state)}">
      <div>${heading}${votes}${marker}${waiting}${need}</div>
      <small>${item.source?'<code dir="ltr">'+esc(item.source.slice(0,8))+'</code>':''}${stamp}</small>
    </div>`;
  }).join('');
  return rows?`<div class="scm-signals">${rows}</div>`:'';
}

// Keep asynchronous updates inside the panel so in-progress issue edits survive.
export function watchDevelopment(panel,load,esc,translateTree,current,issueKey='',actions={}){
  if(!panel)return;
  const doc=panel.ownerDocument,win=doc.defaultView,dialog=panel.closest('dialog');
  const pages=[null];
  let previous,timer,loading=false,stopped=false,visible=false,request,workflows=[];
  const active=()=>!stopped&&panel.isConnected&&dialog?.open&&current();
  function render(html){
    if(previous===html)return;
    const focused=panel.contains(doc.activeElement);
    const button=doc.activeElement?.dataset?.prPage;
    const link=doc.activeElement?.dataset?.scmLink;
    const restoreNotes=saveNotes(panel);
    panel.innerHTML=html;
    previous=html;
    translateTree(panel);
    if(focused){
      const target=link?[...panel.querySelectorAll('[data-scm-link]')].find(a=>a.dataset.scmLink===link):
        panel.querySelector('[data-pr-page="'+button+'"]');
      (target||panel.querySelector('a,button'))?.focus({preventScroll:true});
    }
    restoreNotes();
  }
  function stop(){
    stopped=true;
    win.clearTimeout(timer);
    win.removeEventListener('focus',refresh);
    doc.removeEventListener('visibilitychange',refresh);
    panel.removeEventListener('click',navigate);
    unbind();
    request?.abort();
    panel.replaceChildren();
  }
  function navigate(event){
    const control=event.target.closest('[data-pr-page]');
    if(loading||!control)return;
    if(control.dataset.prPage==='next')pages.push(control.dataset.cursor);
    if(control.dataset.prPage==='prev')pages.pop();
    void refresh();
  }
  function offline(){
    const message='<div class="scm-actions"><span role="status">Could not refresh pull requests.</span><button type="button" class="outline" data-pr-page="retry">Retry</button></div>';
    const drafts=panel.querySelector('.wf-suggestions');
    const editing=drafts&&[...drafts.querySelectorAll('textarea')].some(field=>field.value||field.closest('details').open);
    if(!editing)return render(heading()+message);
    // Keep the live editor, focus and close protection across repeated
    // network failures. Only a successful fresh read may re-enable decisions.
    workflows=[];previous=undefined;
    for(const button of drafts.querySelectorAll('button'))button.disabled=true;
    if(!panel.querySelector('[data-pr-page=retry]')){
      drafts.insertAdjacentHTML('beforebegin',message);
      translateTree(drafts.previousElementSibling);
    }
  }
  async function refresh(){
    if(!active())return stop();
    if(loading||doc.hidden)return;
    loading=true;
    win.clearTimeout(timer);
    request=new AbortController();
    panel.setAttribute('aria-busy','true');
    try{
      const data=await load(active,pages.at(-1),request.signal);
      if(!active())return;
      if(!data.enabled)return stop();
      visible=true;
      workflows=data.workflows||[];
      const rows=data.pulls.map(pr=>`<li>
        <a class="scm-pull" data-no-i18n data-scm-link="${esc(pr.url)}" href="${esc(pr.url)}" target="_blank" rel="noopener noreferrer">
          ${ic('pullRequest',16)}<span><bdi dir="ltr">${esc(pr.repository)} ${pr.provider==='GitLab'?'!':'#'}${esc(pr.number)}</bdi></span>
          <span class="scm-title"><bdi>${esc(pr.title)}</bdi></span>
        </a>
        <small class="scm-meta">
          <span><strong>${esc(pr.state)}</strong> · <bdi data-no-i18n>${esc(pr.provider)} · ${esc(pr.author)}</bdi></span>
          <span><span>Last checked</span> <time data-no-i18n>${esc(new Date(pr.verified).toLocaleString(locale()))}</time></span>
        </small>
        ${signalRows(pr,esc)}${deploymentRows(pr,esc)}
      </li>`).join('');
      const empty=pages.length>1?'<p>No more pull requests.</p>':
        `<div class="scm-empty">${ic('pullRequest',16)}<p>No linked pull requests yet.</p>
          <p class="help"><span>Include the issue key in the title or branch.</span> <code dir="ltr">feature/${esc(issueKey)}-fix</code></p></div>`;
      const controls=`${pages.length>1?'<button type="button" class="outline" data-pr-page="prev">Previous</button>':''}
        ${data.nextCursor?`<button type="button" class="outline" data-pr-page="next" data-cursor="${esc(data.nextCursor)}">Next</button>`:''}`;
      render(`${heading(data.delayed)}
        ${rows?'<ul>'+rows+'</ul>':empty}${controls.trim()?'<div class="scm-actions">'+controls+'</div>':''}
        ${suggestionRows(workflows,esc,actions.label||t)}`);
    }catch(error){
      if(!active())return;
      if([401,403,404].includes(error.status))return stop();
      if(visible)offline();
    }finally{
      loading=false;
      panel.removeAttribute('aria-busy');
      if(active())timer=win.setTimeout(refresh,30000);
    }
  }
  const unbind=bindSuggestions(panel,actions,()=>workflows,active,refresh);
  panel.addEventListener('click',navigate);
  win.addEventListener('focus',refresh);
  doc.addEventListener('visibilitychange',refresh);
  void refresh();
  return stop;
}
