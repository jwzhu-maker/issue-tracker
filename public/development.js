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
    panel.innerHTML=html;
    previous=html;
    translateTree(panel);
    if(focused)(panel.querySelector('[data-pr-page="'+button+'"]')||panel.querySelector('a,button'))?.focus({preventScroll:true});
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
        <a data-no-i18n href="${esc(pr.url)}" target="_blank" rel="noopener noreferrer">${esc(pr.repository)} ${pr.provider==='GitLab'?'!':'#'}${esc(pr.number)} · ${esc(pr.title)}</a>
        <small><span data-no-i18n>${esc(pr.provider)} · ${esc(pr.author)}</span> · <strong>${esc(pr.state)}</strong> ·
        <span>Last checked</span> <time data-no-i18n>${esc(new Date(pr.verified).toLocaleString())}</time></small>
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
