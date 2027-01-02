import {locale,t,tf} from './i18n.js';

export const stageLabels={merged:'Merged',staging:'Staging',production:'Production'};
export const releaseLabels={deployed:'Deployed',rolled_back:'Rolled back',failed:'Failed',inactive:'Inactive',
  pending:'In progress',requested:'Review requested'};
const states={eligible:'Eligible',applied:'Applied',blocked:'Blocked',stale:'Out of date',dismissed:'Dismissed',
  review:'Needs attention',undone:'Undone'};
export const reasons={
  ready:'All selected changes meet the rule.',
  disclosure:'Owner approval is required for shared status changes.',
  writeStop:'Status changes are disabled.',
  policy:'Renew repository approval.',
  missing:'A selected repository has no linked change.',
  unmerged:'Waiting for all linked changes to merge.',
  branch:'The destination branch is outside the rule.',
  refresh:'Waiting for fresh repository data.',
  checks:'Build checks must pass.',
  votes:'Waiting for required approvals.',
  release:'Waiting for verified deployment.',
  rollback:'Rolled back',
  author:'The PR authors must match one active project member.',
  reporter:'The issue reporter is not an active project member.',
  handoff:'The handoff rule prevents this change.',
  from:'The current status is outside the rule.',
  order:'The workflow order prevents this change.',
  excluded:'Excluded by this rule.',
  conflict:'Multiple rules match this issue.',
  superseded:'A newer edit or setting takes precedence.',
  permissions:'Check read permissions.',
  authority:'Administrator access required.',
  tooMany:'Too many linked changes to verify.',
  changed:'The issue or its evidence changed. Review it manually.',
  applied:'Applied',dismissed:'Dismissed',undone:'Undone',
};

export const checkedAt=at=>new Date(at).toLocaleString(locale(),{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});

export function deploymentRows(pr,esc){
  if(!pr.deployments?.length)return '';
  return `<div class="scm-signals scm-deployments">${pr.deployments.map(item=>`
    <div class="scm-signal" data-result="${esc(item.outcome)}">
      <div><span>${esc(stageLabels[item.stage])}</span><span class="scm-result">${esc(releaseLabels[item.outcome])}</span></div>
      <small><code dir="ltr">${esc(item.source.slice(0,8))}</code><time data-no-i18n>${esc(checkedAt(item.occurred))}</time></small>
    </div>`).join('')}</div>`;
}

function mergeDetails(item,esc,label){
  const branch=name=>`<code dir="ltr">${esc(name)}</code>`;
  return item.pendingMerges.map(row=>{
    const prefix=row.provider==='gitlab'?'MR !':'PR #';
    const repo=row.repository?esc(row.repository)+' · ':'';
    const state=row.state==='Open'?'':' ('+esc(t(row.state))+')';
    const change=`<strong><bdi dir="ltr">${repo}${prefix}${esc(row.number)}</bdi>${state}</strong>`;
    const destination=row.destination||(item.allowedBranches?.length===1?item.allowedBranches[0]:null);
    let message;
    if(!destination){
      message=change+' · '+esc(t('Destination branches'))+' '+item.allowedBranches.map(branch).join(', ');
    }else{
      const automatic=item.automatic&&item.trigger==='merged'&&item.pendingMerges.length===1;
      message=tf(automatic?'{change} must be merged into {branch} before this issue can be marked {status} automatically.':
        '{change} must be merged into {branch}.',{change,branch:branch(destination),status:'<bdi>'+esc(label(item.target))+'</bdi>'});
    }
    return `<p class="help" data-no-i18n>${message}</p>`;
  }).join('');
}

export function verdict(item,esc,label){
  const waiting=item.state==='blocked'&&item.reason==='unmerged';
  const stage=waiting&&item.trigger==='merged'?'':`<span>${esc(stageLabels[item.trigger])}</span> · `;
  const details=waiting&&item.pendingMerges?.length?mergeDetails(item,esc,label):`<p class="help">${esc(reasons[item.reason])}</p>`;
  return `<div class="wf-verdict">
    <span class="wf-pill" data-verdict="${waiting?'waiting':esc(item.state)}">${waiting?'Waiting for merge':esc(states[item.state])}</span>
    <strong data-no-i18n><bdi>${esc(label(item.from))}</bdi>${item.from!==item.target?(locale()==='ar'?' ← ':' → ')+'<bdi>'+esc(label(item.target))+'</bdi>':''}</strong>
    <span class="wf-scope">${stage}<span>Linked changes</span> <bdi>${esc(item.count)}</bdi></span>
  </div>
  ${item.targetAssignee?`<div><span>Target assigned to</span> · <bdi data-no-i18n>${esc(item.targetAssignee)}</bdi></div>`:''}
  ${details}`;
}

export function suggestionRows(items,esc,label){
  if(!items?.length)return '';
  return `<section class="wf-suggestions"><h4>Workflow suggestions</h4>${items.map(row=>`
    <article class="wf-card" data-wf-rule="${esc(row.rule)}" data-wf-key="${esc(row.token)}">
      <strong data-no-i18n>${esc(row.name)}</strong>
      ${verdict(row,esc,label)}
      ${row.canApply?`<details class="wf-confirm"><summary>Review suggestion</summary>
        <p class="help">Status changes, assignments and notes are visible to all issue readers.</p>
        <form data-wf-apply>${row.target==='Fixed'?'<label>Resolution note<textarea required maxlength="3800" rows="2" name="note"></textarea></label>':''}
          <button type="submit" class="primary">Apply suggestion</button></form>
      </details>`:''}
      ${row.canDismiss?'<button type="button" class="text-btn" data-wf-action="dismiss">Dismiss suggestion</button>':''}
      ${row.canUndo?`<button type="button" class="outline" data-wf-action="undo"><span>Undo status change</span> · <span data-no-i18n>${esc(label(row.undoTarget))}</span>
        ${Object.hasOwn(row,'undoAssignee')?` · <span>Assigned to</span> <bdi data-no-i18n>${esc(row.undoAssignee??t('Unassigned'))}</bdi>`:''}</button>`:''}
      <p role="alert" hidden></p>
    </article>`).join('')}</section>`;
}

// A read can change while a member types. Only restore text to the exact
// suggestion that owned it. Never forward a note to another revision.
export function saveNotes(panel){
  const saved=new Map();
  for(const field of panel.querySelectorAll('form[data-wf-apply] textarea')){
    const card=field.closest('[data-wf-key]');
    if(field.value||field.closest('details').open)saved.set(card.dataset.wfKey,{
      value:field.value,focused:field===panel.ownerDocument.activeElement,start:field.selectionStart,end:field.selectionEnd,
    });
  }
  return ()=>{
    for(const field of panel.querySelectorAll('form[data-wf-apply] textarea')){
      const draft=saved.get(field.closest('[data-wf-key]').dataset.wfKey);
      if(!draft)continue;
      field.closest('details').open=true;
      field.value=draft.value;
      if(draft.focused){
        field.focus({preventScroll:true});
        field.setSelectionRange(draft.start,draft.end);
      }
    }
  };
}

export function bindSuggestions(panel,actions,getRows,active,refresh){
  const win=panel.ownerDocument.defaultView;
  let busy=false;
  async function run(control,operation){
    if(busy||!active())return;
    const card=control.closest('[data-wf-rule]');
    const row=getRows().find(item=>item.rule===Number(card.dataset.wfRule)&&item.token===card.dataset.wfKey);
    if(!row)return;
    if(operation!=='apply'&&!win.confirm(t(operation==='dismiss'?'Dismiss this suggestion for everyone?':'Undo this status change?')))return;
    const notice=card.querySelector('[role=alert]');
    const comment=control.elements?.note?.value.trim();
    busy=true;notice.hidden=true;
    card.setAttribute('aria-busy','true');
    try{
      await actions.decide({rule:row.rule,revision:row.revision,version:row.version,token:row.token,operation,comment});
      if(active())await refresh();
    }catch(error){
      if(!active())return;
      if([401,403,404,409].includes(error.status))await refresh();
      if(card.isConnected){
        notice.hidden=false;notice.textContent=t(error.message);
      }
    }finally{
      busy=false;
      card.removeAttribute('aria-busy');
    }
  }
  function click(event){
    const button=event.target.closest('[data-wf-action]');
    if(button){event.stopPropagation();void run(button,button.dataset.wfAction);}
  }
  function submit(event){
    if(!event.target.matches('[data-wf-apply]'))return;
    event.preventDefault();event.stopPropagation();
    void run(event.target,'apply');
  }
  panel.addEventListener('click',click);
  panel.addEventListener('submit',submit);
  return ()=>{
    panel.removeEventListener('click',click);
    panel.removeEventListener('submit',submit);
  };
}
