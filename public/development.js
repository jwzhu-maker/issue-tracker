import {locale,t} from './i18n.js';

const labels={reviews:'Reviews',checks:'Build checks'};
const results={passed:'Passed',failed:'Failed',cancelled:'Cancelled',skipped:'Skipped',unknown:'No result',
  stale:'Out of date',unavailable:'Unavailable',outdated:'Previous revision',changes_requested:'Changes requested'};
const when=value=>new Date(value).toLocaleString(locale(),{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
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
    const outcome=state==='pending'?(review?'Awaiting review':'In progress'):results[state];
    const count=review?item.changes:state==='failed'?item.failed:state==='pending'?item.pending:item.total;
    const amount=review||!item.total?count:count===item.total?count:count+'/'+item.total;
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
export function watchDevelopment(panel,load,esc,translateTree,current,issueKey=''){
  if(!panel)return;
  const doc=panel.ownerDocument,win=doc.defaultView,dialog=panel.closest('dialog');
  const pages=[null];
  let previous,timer,loading=false,stopped=false,visible=false,request;
  const active=()=>!stopped&&panel.isConnected&&dialog?.open&&current();
  function render(html){
    if(previous===html)return;
    const focused=panel.contains(doc.activeElement);
    const button=doc.activeElement?.dataset?.prPage;
    const link=doc.activeElement?.dataset?.scmLink;
    panel.innerHTML=html;
    previous=html;
    translateTree(panel);
    if(focused){
      const target=link?[...panel.querySelectorAll('[data-scm-link]')].find(a=>a.dataset.scmLink===link):
        panel.querySelector('[data-pr-page="'+button+'"]');
      (target||panel.querySelector('a,button'))?.focus({preventScroll:true});
    }
  }
  function stop(){
    stopped=true;
    win.clearTimeout(timer);
    win.removeEventListener('focus',refresh);
    doc.removeEventListener('visibilitychange',refresh);
    panel.removeEventListener('click',navigate);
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
      const rows=data.pulls.map(pr=>`<li>
        <a data-no-i18n data-scm-link="${esc(pr.url)}" href="${esc(pr.url)}" target="_blank" rel="noopener noreferrer">${esc(pr.repository)} ${pr.provider==='GitLab'?'!':'#'}${esc(pr.number)} · ${esc(pr.title)}</a>
        <small><span data-no-i18n>${esc(pr.provider)} · ${esc(pr.author)}</span> · <strong>${esc(pr.state)}</strong> ·
        <span>Last checked</span> <time data-no-i18n>${esc(new Date(pr.verified).toLocaleString())}</time></small>
        ${signalRows(pr,esc)}
      </li>`).join('');
      const empty=pages.length>1?'<p>No more pull requests.</p>':
        `<p>No linked pull requests yet.</p><p class="help"><span>Include the issue key in the title or branch.</span> <code>feature/${esc(issueKey)}-fix</code></p>`;
      const controls=`${pages.length>1?'<button type="button" class="outline" data-pr-page="prev">Previous</button>':''}
        ${data.nextCursor?`<button type="button" class="outline" data-pr-page="next" data-cursor="${esc(data.nextCursor)}">Next</button>`:''}`;
      render(`<h4>Development</h4>${data.delayed?'<p role="status">Repository sync delayed.</p>':''}
        ${rows?'<ul>'+rows+'</ul>':empty}${controls.trim()?'<div class="scm-actions">'+controls+'</div>':''}`);
    }catch(error){
      if(!active())return;
      if([401,403,404].includes(error.status))return stop();
      if(visible)render('<h4>Development</h4><p role="status">Could not refresh pull requests.</p><button type="button" class="outline" data-pr-page="retry">Retry</button>');
    }finally{
      loading=false;
      panel.removeAttribute('aria-busy');
      if(active())timer=win.setTimeout(refresh,30000);
    }
  }
  panel.addEventListener('click',navigate);
  win.addEventListener('focus',refresh);
  doc.addEventListener('visibilitychange',refresh);
  void refresh();
  return stop;
}
