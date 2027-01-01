export const appleKeyboard=()=>/Mac|iPhone|iPad|iPod/.test(window.navigator.platform);

// Option+Return sends Alt+Enter. ARIA uses the same key names on every platform.
export const editorScreenKeys={
  aria:'Alt+Enter',
  get title(){return appleKeyboard()?'Option+Return':this.aria;},
};

export function trackerShortcuts(root,{isBusy,isKnowledgeLibrary=()=>false,runAction,translate}) {
  const mac=appleKeyboard();
  const mod=mac?'Cmd':'Ctrl';
  const list={
    nextRow:['Select next issue','J / ↓'],
    previousRow:['Select previous issue','K / ↑'],
    open:['Open issue',`I / ${mod}+I / Enter`],
    search:['Search issues','/'],
    filter:['Filter by status','F'],
  };
  const issue={
    scrollDown:['Scroll issue down','J / ↓'],
    scrollUp:['Scroll issue up','K / ↑'],
    previousIssue:['Previous issue','H / ←'],
    nextIssue:['Next issue','L / →'],
    triage:['Edit issue','E'],
    comment:['Add comment','C'],
    assignee_id:['Assigned to','A'],
    status:['Update status','S'],
    priority:['Priority','P'],
    'copy-issue-link':['Copy link','Y'],
  };
  const images={
    previousImage:['Previous image','H / ←'],
    nextImage:['Next image','L / →'],
    imageDown:['Scroll image down','J / ↓'],
    imageUp:['Scroll image up','K / ↑'],
    rotateImage:['Rotate 90° clockwise','R'],
  };
  const navigation={
    down:['Scroll down','J / ↓'],
    up:['Scroll up','K / ↑'],
    back:['Page up or previous page','H / ←'],
    forward:['Page down or next page','L / →'],
    collapse:['Collapse focused section','H / ←'],
    expand:['Expand focused section','L / →'],
  };
  const workspace={
    new:['Report issue','R / N'],
    'nav-overview':['Overview','G → O'],
    'nav-issues':['All issues','G → I'],
    'nav-mine':['My work','G → M'],
    'nav-knowledge':['Knowledge','G → K'],
  };
  const libraryWorkspace={...workspace,new:['Report issue','R'],'knowledge-new':['New page','N']};
  const workspaceKeys=()=>isKnowledgeLibrary()?libraryWorkspace:workspace;
  const forms={
    submit:['Submit issue or feedback form',`${mod}+Enter`],
    dismiss:['Close','Esc'],
    shortcuts:['Keyboard shortcuts','?'],
  };
  const shortcuts={...list,...issue,...forms};
  function hint(action){
    if(action==='share-issue')return ' title="Y" aria-keyshortcuts="y"';
    if(action==='triage')return ' title="E · P" aria-keyshortcuts="e p"';
    const keys=(shortcuts[action]??workspaceKeys()[action])?.[1];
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
    const groups=[['Issue list',list],['Issue dialog',issue]];
    if(root.querySelector('#modal.issue-detail-modal[open]'))groups.reverse();
    const preview=['Image preview',images];
    if(root.querySelector('.attachment-viewer[open] img'))groups.unshift(preview);
    else groups.push(preview);
    const general=['Pages and dialogs',navigation];
    if(!root.querySelector('.attachment-viewer[open],#modal.issue-detail-modal[open]')&&
      (root.querySelector('#modal[open]')||!root.querySelector('main .issue-link')))groups.unshift(general);
    else groups.push(general);
    if(root.querySelector('.kb-editor[open],[data-action="nav-knowledge"]')){
      const editor=['Knowledge',{
        toggle:['Toggle full screen in the editor',editorScreenKeys.title],
        restore:['Exit full screen','Esc'],
      }];
      if(root.querySelector('.kb-editor[open]'))groups.unshift(editor);
      else groups.push(editor);
    }
    groups.push(['Workspace',workspaceKeys()],['Forms and help',forms]);
    const row=([label,keys])=>
      `<div><dt>${label}</dt><dd><kbd dir="ltr" data-no-i18n>${keys}</kbd></dd></div>`;
    dialog.innerHTML=`<div class="dialog-head"><h2 id="shortcut-title">Keyboard shortcuts</h2>
      <button class="iconbtn" aria-label="Close"${hint('dismiss')}>×</button></div>
      ${groups.map(([title,actions],index)=>`
        <section aria-labelledby="shortcut-group-${index}">
          <h3 id="shortcut-group-${index}">${title}</h3>
          <dl>${Object.values(actions).map(row).join('')}</dl>
        </section>`).join('')}`;
    translate(dialog);
    root.append(dialog);
    const close=()=>{dialog.close();dialog.remove();};
    dialog.querySelector('button').onclick=close;
    dialog.oncancel=event=>{event.preventDefault();close();};
    dialog.showModal();
  }

  const nativeControls='input,textarea,select,#preview-panel,[contenteditable],audio,video,.filter-options,.filter-toggle[aria-expanded="true"]';
  function issueLinks(){
    return [...root.querySelectorAll('main .issue-link:enabled')].filter(link=>!link.closest('[hidden]'));
  }

  // Route directions to the topmost surface, even if an async render dropped focus to body.
  const directions=new Map([
    ['h','arrowleft'],['j','arrowdown'],['k','arrowup'],['l','arrowright'],
    ['arrowleft','arrowleft'],['arrowdown','arrowdown'],['arrowup','arrowup'],['arrowright','arrowright'],
  ]);
  function navigate(event,direction){
    const target=event.target;
    if(event.defaultPrevented||event.isComposing||event.keyCode===229||event.altKey||
      event.ctrlKey||event.metaKey||event.shiftKey||
      target.closest?.(nativeControls))return;
    // A dialog opened over another one, such as the issue-limit request over Project settings, is the surface.
    const dialog=root.querySelector('.shortcut-help[open]')||root.querySelector('.attachment-viewer[open]')||
      root.querySelector('#modal[open] dialog[open]')||root.querySelector('#modal[open]');
    if(dialog?.matches('.attachment-viewer')&&dialog.querySelector('video'))return;
    const inside=dialog&&!dialog.contains(target)?dialog:target;
    const sidebar=!dialog&&(root.querySelector('#workspace-navigation.shown')||inside.closest?.('.sidebar'));
    const vertical=direction==='arrowdown'||direction==='arrowup';
    const forward=direction==='arrowdown'||direction==='arrowright';
    const step=forward?1:-1;
    const panel=inside.closest?.('.history,.due-scroll.expanded');
    if(!vertical){
      const section=inside.closest?.('details > summary');
      if(section){
        event.preventDefault();
        section.parentElement.open=forward;
        return;
      }
      // Reuse the real buttons, including their disabled states and unsaved-draft checks.
      const controls=panel?null:dialog?.querySelector('.issue-navigation,.attachment-navigation,.page-navigation');
      if(controls?.querySelector('button')){
        event.preventDefault();
        const arrow=forward?'ArrowRight':'ArrowLeft';
        if(!event.repeat)controls.querySelector(`button[aria-keyshortcuts~="${arrow}"]:enabled`)?.click();
        return;
      }
      const table=inside.closest?.('.table-scroll,.issue-board');
      if(table&&table.scrollWidth>table.clientWidth){
        event.preventDefault();
        table.scrollLeft+=step*40;
        return;
      }
    }
    if(vertical&&!dialog&&!sidebar&&!isBusy()){
      const links=issueLinks();
      if(links.length){
        event.preventDefault();
        const current=links.indexOf(document.activeElement);
        const next=current<0?(forward?0:links.length-1):current+step;
        links[next]?.focus();
        return;
      }
    }
    const viewport=panel||sidebar||dialog?.querySelector('.attachment-scroll,.archive-entries,.due-modal .due-list')||
      dialog||document.scrollingElement||document.documentElement;
    event.preventDefault();
    const header=viewport===dialog?dialog.querySelector('.dialog-head')?.offsetHeight||0:0;
    const distance=vertical?40:Math.max(40,viewport.clientHeight-header-40);
    const before=viewport.scrollTop;
    viewport.scrollTop+=step*distance;
    // Match native scroll chaining when the history has reached either edge.
    if(dialog&&panel?.matches('.history')&&panel.scrollTop===before)dialog.scrollTop+=step*distance;
  }

  let prefixUntil=0;
  const reset=()=>{prefixUntil=0;};
  window.addEventListener('blur',reset);
  root.addEventListener('pointerdown',reset);
  document.addEventListener('keydown',event=>{
    const key=event.key?.toLowerCase();
    const prefix=Date.now()<prefixUntil;
    // Keyboard layouts differ on which symbols need Shift. German types / as Shift+7, for
    // example. The Knowledge library also accepts Shift+N for a new page.
    const symbol=key?.length===1&&!/[\p{L}\p{N}\s]/u.test(key);
    const newPage=key==='n'&&isKnowledgeLibrary();
    reset();
    if(directions.has(key)&&!(prefix&&key==='k')){
      navigate(event,directions.get(key));
      return;
    }
    if(!key||event.defaultPrevented||event.isComposing||event.keyCode===229||
      (event.metaKey&&(!mac||event.ctrlKey))||(event.shiftKey&&!symbol&&!newPage)||isBusy()||
      root.querySelector('.shortcut-help[open],#workspace-navigation.shown'))return;
    const viewer=root.querySelector('.attachment-viewer[open]');
    const dialog=root.querySelector('#modal[open]');
    const modified=event.ctrlKey||event.metaKey;
    if(event.altKey){
      if(key==='enter'&&!modified&&!viewer&&dialog?.matches('.kb-editor')&&!dialog.querySelector('dialog[open]')){
        event.preventDefault();
        if(!event.repeat)dialog.querySelector('.kb-resize:enabled')?.click();
      }
      return;
    }
    if(viewer){
      if(!viewer.querySelector('img'))return;
      if(key==='r'&&!event.ctrlKey&&!event.metaKey&&!event.target.closest?.(nativeControls)){
        event.preventDefault();
        if(!event.repeat)viewer.querySelector('[aria-keyshortcuts="r"]')?.click();
        return;
      }
      if(key!=='?')return;
    }
    if(modified&&key==='enter'){
      const form=event.target.closest?.('form')||dialog?.querySelector('form[data-form=update]')||dialog?.querySelector('form');
      const button=form?.querySelector('button[data-shortcut-submit]:enabled');
      if(button&&root.contains(form)&&(!dialog||dialog.contains(form))){
        event.preventDefault();
        if(!event.repeat)form.requestSubmit(button);
      }
      return;
    }
    if(event.target.closest?.(nativeControls))return;
    if(modified&&key!=='i')return;
    if(event.repeat){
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
      if(key==='s'||key==='a'){
        const field=dialog.querySelector(key==='s'?'select[name="status"]:enabled':'select[name="assignee_id"]:enabled');
        if(field){event.preventDefault();field.focus();}
        return;
      }
      const action={e:'triage',p:'triage',c:'comment',y:'share-issue'}[key];
      if(!action)return;
      const button=dialog.querySelector(`[data-action="${action}"]:enabled`);
      if(button){
        event.preventDefault();
        void runAction(button,{p:'priority',y:'copy',c:'comment'}[key]);
      }
      return;
    }
    if(!root.querySelector('.shell'))return;
    if(!modified&&key==='g'){event.preventDefault();prefixUntil=Date.now()+1500;return;}
    const page=prefix&&!modified&&{o:'overview',i:'issues',m:'mine',k:'knowledge'}[key];
    if(page){
      event.preventDefault();
      root.querySelector(`nav [data-action="nav-${page}"]`)?.click();
      return;
    }
    if(key==='/'||key==='f'){
      if(key==='/'&&root.querySelector('#knowledge-search')){
        event.preventDefault();
        root.querySelector('#knowledge-search').focus();
        return;
      }
      const selector=key==='/'?'#query':'#status-filter';
      event.preventDefault();
      if(!root.querySelector(selector))root.querySelector('nav [data-action="nav-issues"]')?.click();
      root.querySelector(selector)?.focus();
      return;
    }
    if(key==='r'||key==='n'){
      event.preventDefault();
      root.querySelector(newPage?'[data-action="knowledge-new"]':'[data-action="new"]')?.click();
      return;
    }
    if(key!=='enter'&&key!=='i')return;
    const links=issueLinks();
    if(!links.length)return;
    const current=links.indexOf(document.activeElement);
    if(key==='enter'&&current<0)return;
    event.preventDefault();
    (links[current]||links.find(link=>link.closest('tr:hover,.due-row:hover,.issue-card:hover'))||links[0]).click();
  });
  return {hint,help};
}
