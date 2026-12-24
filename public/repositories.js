import {t,locale,translateTree} from './i18n.js';

export const repositorySettings='<details class="assignment-settings scm-settings"><summary>Repository connections</summary><div class="scm-content"></div></details>';
const names={github:'GitHub',gitlab:'GitLab',bitbucket:'Bitbucket Cloud',codecommit:'AWS CodeCommit'};
const states={pending:'Awaiting verification',active:'Connected',denied:'Access lost',paused:'Paused',expired:'Setup expired'};
const changes={connect:'Setup started',verify:'Connected',share:'Readers saved',rotate:'Credentials replaced',
  sync:'Sync requested',disconnect:'Disconnected',pause:'Paused',resume:'Resumed'};
const warnings={access:'Check repository access.',throttled:'Provider rate limit reached. Sync will retry.',
  invalid:'Some requests could not be imported.',unavailable:'Sync delayed. The tracker will retry.'};
const clock=value=>value?new Date(value).toLocaleString(locale()):'—';
const button=(cmd,label,style='outline')=>`<button type="button" class="${style}" data-scm="${cmd}">${label}</button>`;
const consent=`<label class="scm-consent"><input type="checkbox" name="approved" required>
  <span>The repository owner approves sharing this metadata with the selected members.</span></label>`;

function providerInputs(provider,data,esc,row){
  const path=`<label>Repository path<input name="path" required autocomplete="off" autocapitalize="off" maxlength="255"
    value="${esc(row?.path)}" placeholder="${provider==='gitlab'?'group/project':'owner/repository'}"></label>`;
  if(provider==='github')return `<p class="help">Install the GitHub App on the repository, then authorize as a repository administrator.</p>
    ${data.githubInstall?`<a href="${esc(data.githubInstall)}" target="_blank" rel="noopener noreferrer">Install GitHub App</a>`:''}${path}`;
  if(provider==='codecommit'){
    const [account,region,name]=row?.path.split('/')||[];
    return `<p class="help">Use the account, region and repository name from the AWS console.</p>
      <label>AWS account ID<input name="account" value="${esc(account)}" inputmode="numeric" required pattern="[0-9]{12}" maxlength="12"></label>
      <label>AWS region<input name="region" value="${esc(region)}" required placeholder="us-east-1" autocapitalize="off"></label>
      <label>Repository name<input name="path" value="${esc(name)}" required maxlength="100" autocapitalize="off"></label>
      <label>Repository ID<input name="repository" value="${esc(row?.relayRepository?.split(':').at(-1))}" required autocomplete="off" autocapitalize="off"></label>`;
  }
  return path+`<label>Access token<input name="token" type="password" required autocomplete="new-password" maxlength="2048"></label>
    <p class="help">${provider==='gitlab'?'Use a project access token with read_api.':'Use a repository access token with repository and pull request read access.'}</p>`;
}

function setupInstructions(info,esc){
  const {provider,hook,secret,userCode}=info;
  const field=(label,value)=>`<div class="scm-copy"><label>${label}<input readonly data-no-i18n dir="ltr" value="${esc(value)}" autocomplete="off"></label>
    ${button('copy','Copy')}</div>`;
  return `<section class="scm-setup" tabindex="-1">
    <h4>Finish setup</h4>
    ${userCode?`<p>Approve this code on GitHub. Only enter codes you requested yourself.</p>
      <code dir="ltr">${esc(userCode)}</code> <a href="https://github.com/login/device" target="_blank" rel="noopener noreferrer">Authorize on GitHub</a>`:
    `<p>${provider==='codecommit'?'Deploy the relay in the repository region with this URL and secret.':
      provider==='gitlab'?'Add a project webhook for merge request events and send a test event.':
      'Add a signed webhook for pull requests, then open or edit a pull request.'}</p>
      ${provider==='codecommit'?'<a href="/codecommit-relay.yaml" download>Download CloudFormation template</a>':''}
      ${field('Webhook URL',hook)}${field('One-time secret',secret)}
      <p class="help">Save the secret now. You cannot view it again.</p>`}
    <p><span>Expires</span> <time>${esc(clock(info.expires))}</time></p>
    ${button('hide','Hide setup details','text-btn')}
  </section>`;
}

// Keep repository edits local to this section. Other project settings may have
// unsaved drafts, and the one-time setup secret must never enter their payloads.
export function bindRepositories(details,api,esc,current){
  if(!details)return;
  const host=details.querySelector('.scm-content'),win=details.ownerDocument.defaultView;
  let data,setup,expiration,busy=false;
  const active=()=>current()&&details.isConnected;
  const request=(path='',method='GET',body)=>api('scm/connections'+path,
    {isCurrent:active,method,body:body?JSON.stringify(body):undefined});
  const share=row=>`<form data-scm-form="share">
    <fieldset><legend>Readers</legend>
      <p class="help">Readers can see copied PR details even without repository access. Remove them here to revoke access.</p>
      <div class="scm-readers">${data.members.map(member=>`<label><input type="checkbox" name="reader" value="${member.id}"
        ${row.readers.includes(member.id)?'checked':''}><span data-no-i18n>${esc(member.name)}</span></label>`).join('')}</div>
    </fieldset>${consent}<button class="primary">Save readers</button></form>`;
  function card(row){
    const pending=row.state==='pending',available=data.providers.includes(row.provider);
    const showing=setup?.id===row.id;
    const status=!available?'Disabled':row.state==='active'&&(!row.verified||Date.now()-row.verified>=86400000)?
      'Awaiting verification':states[row.state];
    return `<article data-connection="${esc(row.id)}">
      <header><b data-no-i18n>${esc(names[row.provider])}</b><span class="pill ${status==='Connected'?'fixed':'closed'}">${status}</span></header>
      <strong data-no-i18n>${esc(row.path)}</strong>
      ${showing?setupInstructions(setup,esc):''}
      ${row.error?`<p class="scm-warning">${warnings[row.error]}</p>`:''}
      ${pending?(showing?'':`<p class="help"><span>Expires</span> ${esc(clock(row.expires))}</p>`):
        `<div class="scm-health"><span>Last webhook</span><time>${esc(clock(row.hookAt))}</time>
          <span>Last checked</span><time>${esc(clock(row.verified))}</time>
          <span>Last sync</span><time>${esc(clock(row.synced))}</time></div>
          ${available&&row.state==='active'&&!row.hookAt?'<p class="help">Waiting for the first webhook.</p>':''}
          ${row.scanning?'<p class="help">Import in progress</p>':''}`}
      <div class="scm-actions">
        ${available&&pending&&row.provider==='github'&&row.canVerify?button('verify','Check authorization','primary'):''}
        ${available&&row.state==='active'?button('sync','Sync now'):''}
        ${row.state==='active'?button('pause','Pause'):['paused','denied'].includes(row.state)&&available?button('resume','Resume'):''}
        ${available?button('rotate',row.provider==='github'?'Restart authorization':'Rotate credentials','text-btn'):''}
        ${button('remove','Disconnect','text-btn')}
      </div>
      <div data-scm-edit></div>
      <details><summary><span>Readers</span> (${row.readers.length})</summary>${share(row)}</details>
    </article>`;
  }
  function render(message=''){
    host.innerHTML=`<div class="scm-toolbar">${data.providers.length?button('new','Connect repository','primary'):
      '<span>Ask the site owner to enable repository connections.</span>'}${button('refresh','Refresh')}</div>
      <p role="status" class="scm-message">${esc(message)}</p>
      <div data-scm-create></div>${data.connections.map(card).join('')}
      ${data.audit.length?`<details class="scm-log"><summary>Recent changes</summary><ol>
        ${data.audit.map(entry=>`<li><time>${esc(clock(entry.created))}</time>
          <span data-no-i18n>${esc(entry.actor)} · ${esc(data.connections.find(row=>row.id===entry.connection)?.path??entry.connection.slice(0,8))}</span>
          · <span>${esc(changes[entry.action])}</span>
          ${entry.readers?`<span data-no-i18n>${esc(entry.readers.map(id=>data.members.find(member=>member.id===id)?.name||'#'+id).join(', ')||'—')}</span>`:''}</li>`).join('')}</ol></details>`:''}`;
    translateTree(host);
  }
  function edit(row,container){
    const provider=row?.provider||data.providers[0];
    container.innerHTML=`<form data-scm-form="${row?'rotate':'connect'}">
      ${row?'<p>Replacing credentials hides linked requests until verification succeeds.</p>':
        `<label>Provider<select name="provider">${data.providers.map(key=>`<option data-no-i18n value="${esc(key)}">${esc(names[key])}</option>`).join('')}</select></label>`}
      <div data-scm-inputs>${providerInputs(provider,data,esc,row)}</div>
      ${row?'':'<p class="help">New repositories start with no readers.</p>'}${consent}
      <div class="scm-actions">${button('cancel','Cancel')}<button class="primary">Continue</button></div>
    </form>`;
    translateTree(container);
    container.querySelector('select,input')?.focus();
  }
  async function run(task){
    if(busy||!active())return;
    busy=true;
    host.setAttribute('aria-busy','true');
    const notice=host.querySelector('.scm-message');
    if(notice)notice.textContent=t('Loading…');
    try{
      const message=await task();
      if(!active())return;
      data=await request();
      if(!active())return;
      if(setup&&!data.connections.some(row=>row.id===setup.id&&row.state==='pending'))setup=null;
      render(message);
      if(setup)host.querySelector('.scm-setup')?.focus();
    }catch(error){
      if(!active())return;
      if(error.status===403||error.status===401)setup=null;
      if(!notice||error.status===403||error.status===401){
        host.innerHTML=`<p class="scm-message"></p>${button('refresh','Retry')}`;
      }
      const output=host.querySelector('.scm-message');
      output.setAttribute('role','alert');
      output.textContent=t(error.message);
      if(setup&&!host.querySelector('.scm-setup'))host.insertAdjacentHTML('beforeend',setupInstructions(setup,esc));
      translateTree(host);
    }finally{
      busy=false;
      host.removeAttribute('aria-busy');
    }
  }
  function rowOf(element){
    const id=element.closest('[data-connection]')?.dataset.connection;
    return id?data.connections.find(row=>row.id===id):null;
  }
  details.addEventListener('toggle',()=>{
    if(details.open&&!data){
      host.textContent=t('Loading…');
      void run(async()=>'');
    }
  });
  details.closest('dialog')?.addEventListener('close',()=>{
    if(active())return;
    win.clearTimeout(expiration);
    setup=null;
    host.replaceChildren();
  },{once:true});
  host.addEventListener('change',event=>{
    if(event.target.name!=='provider')return;
    const inputs=event.target.form.querySelector('[data-scm-inputs]');
    inputs.innerHTML=providerInputs(event.target.value,data,esc);
    event.target.form.elements.approved.checked=false;
    translateTree(inputs);
  });
  host.addEventListener('submit',event=>{
    event.preventDefault();
    event.stopPropagation();
    if(busy)return;
    const form=event.target,mode=form.dataset.scmForm,row=rowOf(form);
    const fields=new FormData(form);
    const body={...Object.fromEntries(fields),approved:fields.has('approved'),revision:row?.revision};
    if(mode==='share')body.readers=fields.getAll('reader').map(Number);
    if(form.elements.token)form.elements.token.value='';
    void run(async()=>{
      if(mode==='share'){
        await request('/'+row.id,'PATCH',body);
        return 'Readers saved';
      }
      const result=await request(row?'/'+row.id+'/rotate':'','POST',body);
      if(!active())return;
      setup={...result,provider:row?.provider||body.provider};
      win.clearTimeout(expiration);
      expiration=win.setTimeout(()=>{
        setup=null;
        host.querySelector('.scm-setup')?.remove();
      },Math.max(0,setup.expires-Date.now()));
      return 'Follow the setup instructions, then refresh.';
    });
  });
  host.addEventListener('click',event=>{
    const target=event.target;
    if(target.matches('input[readonly]'))target.select();
    const cmd=target.closest('[data-scm]')?.dataset.scm;
    if(!cmd||busy)return;
    if(cmd==='copy'){
      const input=target.closest('.scm-copy').querySelector('input');
      const fallback=()=>{input.focus();input.select();target.textContent=t('Copy manually');};
      if(!win.navigator.clipboard?.writeText)return fallback();
      void win.navigator.clipboard.writeText(input.value).then(()=>{target.textContent=t('Copied');},fallback);
      return;
    }
    const row=rowOf(target);
    const editor=row?target.closest('article').querySelector('[data-scm-edit]'):host.querySelector('[data-scm-create]');
    if(cmd==='new'||cmd==='rotate')return edit(row,editor);
    if(cmd==='cancel')return editor.replaceChildren();
    if(cmd==='hide'){setup=null;return render();}
    if(cmd==='refresh')return void run(async()=>'');
    if(cmd==='remove'){
      editor.innerHTML=`<p>Remove all cached pull requests and reader grants? Also remove the webhook or relay at the provider.</p>
        <div class="scm-actions">${button('cancel','Cancel')}${button('disconnect','Confirm disconnect','primary')}</div>`;
      translateTree(editor);
      editor.querySelector('button').focus();
      return;
    }
    void run(async()=>{
      const path='/'+row.id;
      const revision=row.revision;
      if(cmd==='disconnect')await request(path,'DELETE',{revision});
      else if(cmd==='pause')await request(path,'PATCH',{revision,paused:true});
      else await request(path+'/'+cmd,'POST',{revision});
      return cmd==='sync'?'Sync requested':'Repository settings updated';
    });
  });
}
