// Keep labels and key hints together so the help dialog and controls agree.
export function trackerShortcuts(root,{isBusy,runAction,translate}) {
  const mac=/Mac|iPhone|iPad|iPod/.test(window.navigator.platform);
  const mod=mac?'Cmd':'Ctrl';
  const shortcuts={
    new:['Report issue',`R / N / ${mod}+R / ${mod}+N`],
    open:['Open issue',`I / ${mod}+I / Enter`],
    rows:['Select next / previous issue','J / K'],
    search:['Search issues','/'],
    filter:['Filter by status','F'],
    'nav-overview':['Overview','G → O'],
    'nav-issues':['All issues','G → I'],
    'nav-mine':['My reports','G → M'],
    triage:['Edit issue','E'],
    comment:['Add comment','C'],
    assignee_id:['Assigned to','A'],
    status:['Update status','S'],
    priority:['Priority','P'],
    'copy-issue-link':['Copy link','Y'],
    previousIssue:['Previous issue','H / ←'],
    nextIssue:['Next issue','L / →'],
    scrollUp:['Scroll issue up','K / ↑'],
    scrollDown:['Scroll issue down','J / ↓'],
    submit:['Submit issue or feedback form',`${mod}+Enter`],
    dismiss:['Close','Esc'],
    shortcuts:['Keyboard shortcuts','?'],
  };
  function hint(action){
    if(action==='share-issue')return ' title="Y" aria-keyshortcuts="y"';
    if(action==='triage')return ' title="E · A · P" aria-keyshortcuts="e a p"';
    const keys=shortcuts[action]?.[1];
    if(!keys)return '';
    // ARIA cannot represent sequential chords.
    if(keys.includes(' → '))return ` title="${keys}"`;
    const aria=keys.split(' / ').map(key=>key.replace('Cmd+','Meta+').replace('Ctrl+','Control+')
      .replace('Esc','Escape').replace(/^[A-Z]$/,letter=>letter.toLowerCase())).join(' ');
    const title=action==='open'?keys+' · J / K':keys;
    return `${action==='submit'?' data-shortcut-submit':''} title="${title}" aria-keyshortcuts="${aria}"`;
  }

  // A separate dialog keeps the current issue and any unsaved edits intact.
  function help(){
    const dialog=document.createElement('dialog');
    dialog.className='shortcut-help';
    dialog.setAttribute('aria-labelledby','shortcut-title');
    dialog.innerHTML=`<div class="dialog-head"><h2 id="shortcut-title">Keyboard shortcuts</h2>
      <button class="iconbtn" aria-label="Close"${hint('dismiss')}>×</button></div>
      <dl>${Object.values(shortcuts).map(([label,keys])=>
        `<div><dt>${label}</dt><dd><kbd dir="ltr" data-no-i18n>${keys}</kbd></dd></div>`).join('')}</dl>`;
    translate(dialog);
    root.append(dialog);
    const close=()=>{dialog.close();dialog.remove();};
    dialog.querySelector('button').onclick=close;
    dialog.oncancel=event=>{event.preventDefault();close();};
    dialog.showModal();
  }

  let prefixUntil=0;
  const reset=()=>{prefixUntil=0;};
  window.addEventListener('blur',reset);
  root.addEventListener('pointerdown',reset);
  document.addEventListener('keydown',event=>{
    const key=event.key?.toLowerCase();
    const prefix=Date.now()<prefixUntil;
    // Keyboard layouts differ on which symbols need Shift. German types / as Shift+7, for
    // example, so allow Shift with a typed symbol and keep it off letters and named keys.
    const symbol=key?.length===1&&!/[\p{L}\p{N}\s]/u.test(key);
    reset();
    if(!key||event.defaultPrevented||event.isComposing||event.keyCode===229||event.altKey||
      (event.metaKey&&(!mac||event.ctrlKey))||(event.shiftKey&&!symbol)||isBusy()||
      root.querySelector('.shortcut-help[open],.attachment-viewer[open],#workspace-navigation.shown'))return;
    const dialog=root.querySelector('#modal[open]');
    const modified=event.ctrlKey||event.metaKey;
    if(modified&&key==='enter'){
      const form=event.target.closest?.('form')||dialog?.querySelector('form');
      const button=form?.querySelector('button[data-shortcut-submit]:enabled');
      if(button&&root.contains(form)&&(!dialog||dialog.contains(form))){
        event.preventDefault();
        if(!event.repeat)form.requestSubmit(button);
      }
      return;
    }
    if(event.target.closest?.('input,textarea,select,[contenteditable],audio,video,.filter-options,.filter-toggle[aria-expanded="true"]'))return;
    if(modified&&!['r','n','i'].includes(key))return;
    if(event.repeat&&!['j','k'].includes(key)){
      if(modified&&!dialog)event.preventDefault();
      return;
    }
    if(key==='?'){event.preventDefault();help();return;}
    if(dialog){
      if(modified)return;
      if(key==='y'&&dialog.matches('.share-modal')){
        dialog.querySelector('[data-action="copy-issue-link"]')?.click();
        return;
      }
      if(!dialog.matches('.issue-detail-modal'))return;
      if(key==='s'){
        const status=dialog.querySelector('select[name="status"]:enabled');
        if(status){event.preventDefault();status.focus();}
        return;
      }
      const action={e:'triage',a:'triage',p:'triage',c:'comment',y:'share-issue'}[key];
      if(!action)return;
      const button=dialog.querySelector(`[data-action="${action}"]:enabled`);
      if(button){
        event.preventDefault();
        void runAction(button,{a:'assignee_id',p:'priority',y:'copy',c:'comment'}[key]);
      }
      return;
    }
    if(!root.querySelector('.shell'))return;
    if(!modified&&key==='g'){event.preventDefault();prefixUntil=Date.now()+1500;return;}
    const page=prefix&&!modified&&{o:'overview',i:'issues',m:'mine'}[key];
    if(page){
      event.preventDefault();
      root.querySelector(`nav [data-action="nav-${page}"]`)?.click();
      return;
    }
    if(key==='/'||key==='f'){
      const selector=key==='/'?'#query':'#status-filter';
      event.preventDefault();
      if(!root.querySelector(selector))root.querySelector('nav [data-action="nav-issues"]')?.click();
      root.querySelector(selector)?.focus();
      return;
    }
    if(key==='r'||key==='n'){
      event.preventDefault();
      root.querySelector('[data-action="new"]')?.click();
      return;
    }
    if(!['j','k','enter','i'].includes(key))return;
    const links=[...root.querySelectorAll('main .issue-link:enabled')].filter(link=>!link.closest('[hidden]'));
    if(!links.length)return;
    const current=links.indexOf(document.activeElement);
    if(key==='j'||key==='k'){
      event.preventDefault();
      const next=current<0?(key==='j'?0:links.length-1):current+(key==='j'?1:-1);
      links[next]?.focus();
      return;
    }
    if(key==='enter'&&current<0)return;
    event.preventDefault();
    (links[current]||links.find(link=>link.closest('tr:hover,.due-row:hover'))||links[0]).click();
  });
  return {hint,help};
}
