// Keep asynchronous updates inside the panel so in-progress issue edits survive.
export function watchDevelopment(panel,load,esc,translateTree,current){
  if(!panel)return;
  let previous;
  const dialog=panel.closest('dialog');
  const active=()=>panel.isConnected&&dialog?.open&&current();
  async function refresh(){
    if(!active())return;
    if(!panel.ownerDocument.hidden){
      try{
        const data=await load(active);
        if(!active())return;
        if(!data.enabled){panel.replaceChildren();return;}
        const rows=data.pulls.map(pr=>`<li>
          <a data-no-i18n href="${esc(pr.url)}" target="_blank" rel="noopener noreferrer">${esc(pr.repository)} #${esc(pr.number)} · ${esc(pr.title)}</a>
          <small><span data-no-i18n>${esc(pr.provider)} · ${esc(pr.author)}</span> · <strong>${esc(pr.state)}</strong> ·
          <span>Last checked</span> <time data-no-i18n>${esc(new Date(pr.verified).toLocaleString())}</time></small>
        </li>`).join('');
        const html=`<h4>Development</h4>${rows?'<ul>'+rows+'</ul>':'<p>No linked pull requests yet.</p>'}
          ${data.more?'<small>Showing the 50 most recently checked pull requests.</small>':''}`;
        if(previous!==html){
          panel.innerHTML=html;
          previous=html;
          translateTree(panel);
        }
      }catch{
        if(!active())return;
        panel.replaceChildren();
        previous=undefined;
      }
    }
    if(active())panel.ownerDocument.defaultView.setTimeout(refresh,30000);
  }
  refresh();
}
