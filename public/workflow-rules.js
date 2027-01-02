import {t,translateTree} from './i18n.js';
import {checkedAt,reasons,stageLabels,verdict} from './workflow-status.js';

export const workflowSettings=`<details class="assignment-settings wf-settings">
  <summary>Repository workflows</summary><div class="scm-content"></div></details>`;
const modes={suggest:'Suggestions only',automatic:'Automatic',paused:'Paused'};
const changes={...modes,enable:'Status changes enabled',stop:'Status changes disabled',pause:'Paused',private:'Private',
  disclose:'Disclosure approved',revoke:'Revoked',apply:'Applied',dismiss:'Dismissed',undo:'Undone',skip:'Skipped'};
const field=(label,control)=>`<label><span>${label}</span>${control}</label>`;
export const box=(name,label,value,extra='')=>`<label class="scm-consent">
  <input type="checkbox" name="${name}" ${value?'checked':''} ${extra}><span>${label}</span></label>`;
const button=(cmd,label,variant='outline')=>`<button type="button" class="${variant}" data-wf="${cmd}">${label}</button>`;
const split=value=>value.split(',').map(item=>item.trim()).filter(Boolean);
function policy(row,esc){
  const approved=!!row.approved;
  return `<details class="wf-policy" data-policy="${esc(row.id)}"><summary>
    <bdi data-no-i18n>${esc(row.path)}</bdi> · <span>${approved?(row.disclose?'Disclosure approved':'Private'):'Disabled'}</span>
  </summary>
  ${row.available?`<form data-wf-form="policy">
    ${approved?'<p class="scm-warning">Saving replaces the release key and deployment history. Preview and save affected rules again.</p>':''}
    <div class="wf-columns">${['staging','production'].map(k=>field(stageLabels[k],
      `<input name="${k}" maxlength="80" dir="ltr" value="${esc(row[k])}" autocomplete="off">`)).join('')}</div>
    <p class="help">Enter exact environment names. Leave unused environments blank.</p>
    ${box('signed','Generate a signing key for a deployment job',row.signed)}
    ${box('disclose','Allow shared status changes and normal issue notifications',row.disclose)}
    ${box('approved','The owner approves branch, commit and deployment details for repository readers.',false,'required')}
    <div class="scm-actions"><button class="primary">Save permissions</button>
      ${approved?button('revoke','Revoke approval'):''}</div>
  </form>`:approved?button('revoke','Revoke approval'):'<p class="help">Check repository access.</p>'}
  </details>`;
}
const authorProviders={github:'GitHub',gitlab:'GitLab'};
function authorRow(members,esc,match={},removable=false){
  return `<div data-author>
    <div class="wf-columns">
      ${field('Author username',`<input name="login" dir="ltr" required maxlength="255" autocomplete="off" value="${esc(match.login||'')}">`)}
      ${field('Project member',`<select name="member" required><option value="">Choose a member</option>
        ${members.map(m=>`<option data-no-i18n value="${esc(m.id)}" ${match.member===m.id?'selected':''}>${esc(m.name)}</option>`).join('')}
      </select>`)}
    </div>
    ${removable?button('remove-author','Remove','text-btn'):''}
  </div>`;
}
function editor(data,esc,label,rule){
  const config=rule?.config||{target:'Fixed',checks:true,approvals:0,branches:['main'],repositories:[],areas:[],exclude:[],from:[]};
  const approved=data.connections.filter(c=>c.approved&&c.readable);
  if(!approved.length)return '<p class="scm-warning">Select active repositories you can read with owner approval.</p>';
  const target=data.statuses.filter((s,i,list)=>i>0&&!['Open','Closed'].includes(s)&&(!list.includes('Fixed')||i<=list.indexOf('Fixed')));
  if(!target.length)return `<p class="scm-warning">${reasons.order}</p>`;
  const select=(name,options)=>`<select name="${name}">${options.map(([value,title])=>`
    <option value="${esc(value)}" ${value===config[name]?'selected':''}>${esc(title)}</option>`).join('')}</select>`;
  const input=(name,limit,required=false)=>`<input name="${name}" maxlength="${limit}" ${required?'required':''}
    value="${esc(Array.isArray(config[name])?config[name].join(', '):config[name])}">`;
  return `<form data-wf-form="rule" data-rule-id="${rule?.id||''}">
    ${field('Rule name',input('name',70,true))}
    <fieldset><legend>Repositories (required)</legend>
      <p class="help">Every selected repository must have a linked change. All linked changes there must merge.</p>
      <p id="wf-repository-error" role="alert" hidden>Select at least one repository.</p>
      ${approved.map(c=>box('repositories',`<bdi data-no-i18n>${esc(c.path)}</bdi>`,config.repositories.includes(c.id),`value="${esc(c.id)}"`)).join('')}
    </fieldset>
    ${field('Destination branches',input('branches',2048,true))}
    <p class="help">Separate exact names with commas.</p>
    <div class="wf-columns">
      ${field('Trigger',select('trigger',Object.entries(stageLabels)))}
      ${field('Target status',select('target',target.map(s=>[s,label(s)])))}
    </div>
    ${field('Target assigned to',select('targetAssignee',[['keep','Keep current assignee'],['author','PR author'],['reporter','Issue reporter']]))}
    <div data-authors hidden>
      <p class="help">Match each GitHub or GitLab username to a project member. All linked changes must match the same member.</p>
      <p class="scm-warning" data-unsupported hidden>PR author requires GitHub or GitLab repositories.</p>
      ${Object.entries(authorProviders).map(([provider,name])=>{
        const matches=config.authors?.filter(m=>m.provider===provider)||[];
        return `<fieldset data-provider="${provider}" hidden disabled><legend data-no-i18n>${name}</legend>
          ${(matches.length?matches:[{}]).map((m,i)=>authorRow(data.members||[],esc,m,i>0)).join('')}
          ${button('add-author','Add author')}</fieldset>`;
      }).join('')}
    </div>
    <div class="wf-columns">
      ${field('Minimum approvals',`<input type="number" min="0" max="20" name="approvals" required value="${config.approvals}">`)}
      ${box('checks','Require passing checks',config.checks)}
    </div>
    <details class="wf-filters"><summary>Filters and exclusions</summary>
      <fieldset><legend>Starting statuses</legend>
        ${data.statuses.filter(s=>!['Fixed','Closed'].includes(s)).map(s=>
          box('from',`<bdi data-no-i18n>${esc(label(s))}</bdi>`,config.from.includes(s),`value="${esc(s)}"`)).join('')}
      </fieldset>
      ${field('Exclude issue numbers',input('exclude',1400))}
      ${field('Exclude work areas',input('areas',3000))}
      <p class="help">Separate exact names with commas.</p>
    </details>
    ${field('Mode',`<select name="mode"><option value="suggest">Suggestions only</option>
      <option value="automatic" ${data.pilot&&data.writes?'':'disabled'} ${rule?.mode==='automatic'&&data.pilot&&data.writes?'selected':''}>Automatic</option>
    </select>`)}
    ${!data.pilot?'<p class="help">Automatic mode requires site approval for this project.</p>':
      !data.writes?'<p class="help">Status changes are disabled.</p>':''}
    <div data-auto-note>
      ${config.anyAssignee?box('anyAssignee','Allow automatic fixes regardless of assignee',true):''}
      ${field('Public resolution note',`<textarea data-no-i18n rows="2" maxlength="500" name="note">${esc(config.note)}</textarea>`)}
      <p class="help">Status changes, assignments and notes are visible to all issue readers.</p>
    </div>
    <div class="scm-actions"><button class="primary" value="preview">Preview rule</button>${button('cancel','Cancel')}</div>
    <div data-wf-preview></div>
  </form>`;
}

export function bindWorkflowSettings(details,api,esc,current,formatStatus,code){
  if(!details)return;
  const host=details.querySelector('.scm-content'),win=host.ownerDocument.defaultView;
  const active=()=>details.isConnected&&current();
  let data,busy=false,preview,clear;
  const label=status=>formatStatus(status,data);
  const request=body=>api('scm/workflows',{isCurrent:active,method:body?'POST':'GET',
    body:body?JSON.stringify(body):undefined});
  const reset=()=>{
    preview=null;
    win.clearTimeout(clear);
    host.querySelector('.wf-secret')?.remove();
  };
  function render(message=''){
    reset();
    host.innerHTML=`<div class="scm-toolbar"><strong>${data.writes&&data.writesAllowed?'Status changes enabled':'Status changes disabled'}</strong>
      ${button('refresh','Refresh')}</div>
      <p class="help">Only repository readers can see suggestions. Shared status changes require owner approval.</p>
      ${data.writes?button('stop','Pause status changes'):data.writesAllowed?button('enable','Enable status changes'):''}
      <p class="scm-message" role="status">${esc(message)}</p>
      <article><strong>Repository permissions</strong>
      ${data.connections.length?data.connections.map(c=>policy(c,esc)).join(''):'<p class="help">Connect repository</p>'}</article>
      <article><header><strong>Rules</strong>${data.active?button('create','New rule'):''}</header>
        ${data.rules.map(r=>`<div class="wf-existing" data-rule="${r.id}">
          <span><bdi data-no-i18n>${esc(r.config?.name||'#'+r.id)}</bdi> · <span>${modes[r.mode]}</span> · v${r.revision}</span>
          <div>${r.config&&data.active?button('edit','Edit'):''}${r.mode!=='paused'?button('pause','Pause'):''}</div></div>`).join('')}
        <div data-wf-editor></div>
      </article>
      ${data.log.length?`<details class="scm-log"><summary>Recent changes</summary><ol>
        ${data.log.map(item=>`<li><time>${esc(checkedAt(item.created))}</time>
          <bdi data-no-i18n>${esc(item.actor)}${item.number?' · '+esc(code(item.number)):''}${item.rule?' · #'+item.rule+' v'+item.revision:''}</bdi>
          · <span>${esc(changes[item.action])}</span>${item.reason?' · <span>'+esc(reasons[item.reason])+'</span>':''}</li>`).join('')}
      </ol></details>`:''}`;
    translateTree(host);
  }
  function secret(result){
    if(!result?.signingKey)return;
    const notice=host.querySelector('.scm-message');
    notice.insertAdjacentHTML('afterend',`<section class="scm-setup wf-secret" tabindex="-1">
      <strong>Save this key now. It is shown once.</strong>
      ${field('Webhook URL',`<input readonly dir="ltr" data-no-i18n value="${esc(result.url)}">`)}
      ${field('Signing key',`<input readonly dir="ltr" autocomplete="off" data-no-i18n value="${esc(result.signingKey)}">`)}
      ${button('hide','Done')}</section>`);
    const section=host.querySelector('.wf-secret');
    translateTree(section);section.focus();
    clear=win.setTimeout(()=>section.remove(),300000);
  }
  function readRule(form){
    const fields=new FormData(form),rule=data.rules.find(r=>r.id===Number(form.dataset.ruleId));
    const targetAssignee=fields.get('targetAssignee');
    const authors=[...form.querySelectorAll('[data-provider]:enabled [data-author]')].map(row=>({
      provider:row.closest('fieldset').dataset.provider,login:row.querySelector('input').value.trim(),
      member:Number(row.querySelector('select').value),
    }));
    return {id:rule?.id,revision:rule?.revision,mode:fields.get('mode'),config:{
      targetAssignee,...(targetAssignee==='author'?{authors}:{}),
      name:fields.get('name').trim(),repositories:fields.getAll('repositories'),trigger:fields.get('trigger'),
      branches:split(fields.get('branches')),target:fields.get('target'),checks:fields.has('checks'),
      ...(fields.get('mode')==='automatic'&&fields.has('anyAssignee')?{anyAssignee:true}:{}),
      approvals:Number(fields.get('approvals')),from:fields.getAll('from'),areas:split(fields.get('areas')),
      exclude:split(fields.get('exclude')).map(Number),note:fields.get('mode')==='automatic'?fields.get('note').trim():'',
    }};
  }
  function repositoryError(form,show){
    const warning=form.querySelector('#wf-repository-error'),first=form.querySelector('[name=repositories]');
    warning.hidden=!show;
    if(show){
      first.setAttribute('aria-describedby',warning.id);
      first.focus();
    }else first.removeAttribute('aria-describedby');
  }
  function changed(form){
    if(!form)return;
    const picker=form.elements.targetAssignee,author=picker.value==='author';
    const selected=new FormData(form).getAll('repositories');
    const providers=data.connections.filter(c=>selected.includes(c.id)).map(c=>c.provider);
    form.querySelector('[data-authors]').hidden=!author;
    for(const group of form.querySelectorAll('[data-provider]'))
      group.disabled=group.hidden=!author||!providers.includes(group.dataset.provider);
    const warning=form.querySelector('[data-unsupported]');
    warning.hidden=!author||providers.every(p=>Object.hasOwn(authorProviders,p));
    picker.setCustomValidity(warning.hidden?'':warning.textContent);
    const auto=form.elements.mode.value==='automatic';
    form.querySelector('[data-auto-note]').hidden=!auto;
    form.elements.note.required=auto&&form.elements.target.value==='Fixed';
    preview=null;
    form.querySelector('[data-wf-preview]').replaceChildren();
  }
  function showPreview(form,result,payload){
    if(JSON.stringify(readRule(form))!==JSON.stringify(payload))return;
    preview={token:result.token,payload};
    const panel=form.querySelector('[data-wf-preview]');
    panel.innerHTML=`<strong tabindex="-1">Preview</strong>
      <p class="help">Up to ten recently checked issues. Preview makes no changes.</p>
      ${result.results.map(item=>`<div class="wf-card"><strong data-no-i18n>${esc(code(item.number))}</strong>
        ${verdict(item,esc,label)}</div>`).join('')||'<p>No linked pull requests yet.</p>'}
      ${payload.mode==='automatic'?box('confirmAutomatic','Apply future matches automatically using my authority.',false,'required'):''}
      <button class="primary" value="save">Save rule</button>`;
    translateTree(panel);panel.querySelector('strong').focus();
  }
  async function run(body,form){
    if(!active()||busy)return;
    busy=true;host.setAttribute('aria-busy','true');
    let saved;
    try{
      if(body?.operation==='preview'){
        const payload=readRule(form);
        const result=await request({...payload,operation:'preview'});
        if(active())showPreview(form,result,payload);
        return;
      }
      saved=body?await request(body):null;
      if(!active())return;
      data=await request();
      if(!active())return;
      render(body?'Settings saved':'');
      if(details.open)secret(saved);
    }catch(error){
      if(!active())return;
      if(!data||[401,403].includes(error.status)){
        reset();data=null;
        host.innerHTML=`<p class="scm-message"></p>${button('refresh','Retry')}`;
      }
      const notice=host.querySelector('.scm-message');
      notice.setAttribute('role','alert');notice.textContent=t(error.message);
      notice.tabIndex=-1;notice.focus();
      // A settings reload can fail after the one-time key was issued. Never
      // repeat the mutation or discard the key because a subsequent read failed.
      if(details.open&&data&&saved?.signingKey){reset();secret(saved);}
    }finally{
      busy=false;host.removeAttribute('aria-busy');
    }
  }
  details.addEventListener('toggle',()=>{
    if(!details.open){host.querySelector('.wf-secret')?.remove();return;}
    if(!data){host.textContent=t('Loading…');void run();}
  });
  details.closest('dialog')?.addEventListener('close',()=>{reset();host.replaceChildren();data=null;},{once:true});
  host.addEventListener('click',event=>{
    const button=event.target.closest('[data-wf]');
    if(!button||busy||!active())return;
    const cmd=button.dataset.wf;
    if(cmd==='add-author'||cmd==='remove-author'){
      const form=button.form;
      if(cmd==='add-author'){
        button.insertAdjacentHTML('beforebegin',authorRow(data.members,esc,{},true));
        translateTree(button.previousElementSibling);
        button.previousElementSibling.querySelector('input').focus();
      }else button.closest('[data-author]').remove();
      changed(form);
      return;
    }
    if(cmd==='hide')return reset();
    if(cmd==='refresh')return void run();
    if(cmd==='enable'||cmd==='stop'){
      const writes=cmd==='enable';
      if(!writes||win.confirm(t('Enable shared status changes for approved rules?')))
        void run({operation:'project',writes,revision:data.revision,confirmWrites:writes});
      return;
    }
    if(cmd==='revoke'){
      const row=data.connections.find(c=>c.id===button.closest('[data-policy]').dataset.policy);
      if(win.confirm(t('Revoke workflow approval and remove deployment history?')))
        void run({operation:'policy',connection:row.id,revision:row.revision,enable:false});
      return;
    }
    const rule=data.rules.find(r=>r.id===Number(button.closest('[data-rule]')?.dataset.rule));
    if(cmd==='pause')return void run({operation:'pause',id:rule.id,revision:rule.revision});
    const slot=host.querySelector('[data-wf-editor]');
    slot.innerHTML=cmd==='cancel'?'':editor(data,esc,label,rule);
    translateTree(slot);changed(slot.querySelector('form'));
    slot.querySelector('input')?.focus();
  });
  for(const type of ['input','change'])host.addEventListener(type,event=>{
    const form=event.target.form;
    if(form?.dataset.wfForm==='rule'&&event.target.name!=='confirmAutomatic'){
      if(event.target.name==='repositories'&&event.target.checked)repositoryError(form,false);
      changed(form);
    }
    if(form?.dataset.wfForm==='policy'&&event.target.name!=='approved')form.elements.approved.checked=false;
  });
  host.addEventListener('submit',event=>{
    event.preventDefault();event.stopPropagation();
    const form=event.target;
    if(form.dataset.wfForm==='policy'){
      const fields=new FormData(form),row=data.connections.find(c=>c.id===form.closest('[data-policy]').dataset.policy);
      const disclose=fields.has('disclose');
      if(disclose&&!win.confirm(t('Allow shared status changes and normal issue notifications')))return;
      void run({operation:'policy',connection:row.id,revision:row.revision,enable:true,approved:fields.has('approved'),
        disclose,confirmDisclosure:disclose,staging:fields.get('staging').trim(),production:fields.get('production').trim(),
        signed:fields.has('signed')});
    }else if(form.dataset.wfForm==='rule'){
      if(!form.querySelector('[name=repositories]:checked'))return repositoryError(form,true);
      if(event.submitter?.value==='save'&&preview&&JSON.stringify(readRule(form))===JSON.stringify(preview.payload))
        void run({...preview.payload,operation:'save',token:preview.token,confirmAutomatic:!!form.elements.confirmAutomatic?.checked});
      else void run({operation:'preview'},form);
    }
  });
}
