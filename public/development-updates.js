import {locale,t,translateTree} from './i18n.js';
import {box} from './workflow-rules.js';
import {checkedAt,stageLabels,releaseLabels} from './workflow-status.js';

export const updateSettings=`<details class="assignment-settings wf-updates">
  <summary>Development updates</summary><div class="scm-content"></div></details>`;
const topics={checks:'Failed checks',reviews:'Review requests',deployments:'Verified deployments'};
const mineLabel='Only issues I reported or am assigned to';
const hour=value=>String(value).padStart(2,'0')+':00';

function savedSummary({settings,subscribed},esc){
  if(!subscribed)return `<strong>Development updates are off.</strong><br>
    No topics selected. The issue filter and quiet hours were reset.`;
  const selected=Object.entries(topics).filter(([name])=>settings[name]).map(([,label])=>t(label));
  const {start,end,zone}=settings;
  return `<strong>Development updates saved</strong><br>
    <span data-no-i18n>${esc(new Intl.ListFormat(locale()).format(selected))}</span><br>
    <span>${settings.mine?mineLabel:'All issues I can view'}</span><br>
    ${start===end?'<span>Quiet hours off</span> · <span>Time zone</span>':
      `<span>Quiet hours</span> <bdi dir="ltr">${hour(start)}–${hour(end)}</bdi>`}
    <bdi data-no-i18n>${esc(zone)}</bdi>`;
}

export function bindSubscription(details,api,esc,current,saved){
  if(!details)return;
  const host=details.querySelector('.scm-content');
  const active=()=>current()&&details.isConnected;
  let busy=false;
  function render(data,updated){
    const {settings}=data;
    const zones=new Set(['UTC',settings.zone,Intl.DateTimeFormat().resolvedOptions().timeZone,
      ...(Intl.supportedValuesOf?.('timeZone')||[])]);
    const hours=(name,label)=>`<label>${label}<select name="${name}">
      ${Array.from({length:24},(_,h)=>`<option value="${h}" ${h===settings[name]?'selected':''}>${hour(h)}</option>`).join('')}
    </select></label>`;
    host.innerHTML=`<form>
      <p>Show private updates on Overview. Clear all topics to turn them off.</p>
      ${Object.entries(topics).map(([name,label])=>box(name,label,settings[name])).join('')}
      ${box('mine',mineLabel,settings.mine)}
      <fieldset><legend>Quiet hours</legend><div class="wf-columns">
        ${hours('start','Start time')}${hours('end','End time')}
      </div>
      <label>Time zone<select name="zone">${[...zones].map(z=>
        `<option data-no-i18n value="${esc(z)}" ${z===settings.zone?'selected':''}>${esc(z)}</option>`).join('')}</select></label>
      <p class="help">Use the same start and end time to turn off quiet hours.</p></fieldset>
      <button class="outline">Save updates</button>
      <p class="scm-message" role="status">${updated?savedSummary(data,esc):''}</p>
    </form>`;
    translateTree(host);
  }
  async function run(body){
    if(busy||!active())return;
    busy=true;host.setAttribute('aria-busy','true');
    try{
      const data=await api('scm/updates',{isCurrent:active,...(body?{method:'POST',body:JSON.stringify(body)}:{})});
      if(!active())return;
      render(data,!!body);
      if(body)saved(data.subscribed);
    }catch(error){
      if(!active())return;
      if(!body)host.innerHTML='<p class="scm-message"></p>';
      const notice=host.querySelector('.scm-message');
      notice.setAttribute('role','alert');notice.textContent=t(error.message);
    }finally{
      busy=false;host.removeAttribute('aria-busy');
    }
  }
  details.addEventListener('toggle',()=>{
    if(!details.open||host.querySelector('form'))return;
    host.textContent=t('Loading…');void run();
  });
  host.addEventListener('change',()=>{
    host.querySelector('[role=status]')?.replaceChildren();
  });
  host.addEventListener('submit',event=>{
    event.preventDefault();event.stopPropagation();
    const f=new FormData(event.target);
    void run({operation:'subscribe',checks:f.has('checks'),reviews:f.has('reviews'),deployments:f.has('deployments'),
      mine:f.has('mine'),start:Number(f.get('start')),end:Number(f.get('end')),zone:f.get('zone')});
  });
}

// Group repeated signals without disclosing private titles, repository names or links.
function summary(items,code,esc){
  const groups=new Map();
  for(const item of items){
    const key=[item.number,item.topic,item.outcome].join('/');
    if(!groups.has(key))groups.set(key,{...item,count:0});
    groups.get(key).count++;
  }
  return `<div class="panel-head"><h2>Development updates</h2>
    <button type="button" class="text-btn" data-wf-seen>Mark shown as read</button></div>
    <ul>${[...groups.values()].map(({number,topic,outcome,at,count})=>`<li>
      <button type="button" class="issue-link" aria-haspopup="dialog" data-action="issue-${esc(number)}">
        <bdi data-no-i18n>${esc(code(number))}</bdi>
      </button><span>${esc(topics[topic]||stageLabels[topic])}</span>
      ${topics[topic]?'':`<span>${esc(releaseLabels[outcome])}</span>`}
      ${count>1?`<bdi>×${count}</bdi>`:''}
      <time data-no-i18n>${esc(checkedAt(at))}</time>
    </li>`).join('')}</ul>`;
}

export function watchUpdates(panel,api,esc,current,code){
  const doc=panel.ownerDocument,win=doc.defaultView;
  let timer,request,closed=false,previous='',keys=[];
  const active=()=>!closed&&current()&&panel.isConnected;
  function clear(){
    previous='';keys=[];panel.hidden=true;panel.replaceChildren();
  }
  function stop(){
    closed=true;clear();
    win.clearTimeout(timer);request?.abort();
    doc.removeEventListener('visibilitychange',resume);
    win.removeEventListener('focus',resume);
    panel.removeEventListener('click',mark);
  }
  function resume(){
    if(doc.hidden){request?.abort();clear();}
    else if(!request)void refresh();
  }
  function mark(event){
    if(event.target.closest('[data-wf-seen]')&&keys.length)void refresh({operation:'seen',keys});
  }
  async function refresh(body){
    if(!active())return stop();
    if(doc.hidden)return;
    win.clearTimeout(timer);
    request?.abort();
    const controller=request=new AbortController();
    try{
      const data=await api('scm/updates',{signal:controller.signal,isCurrent:()=>false,
        ...(body?{method:'POST',body:JSON.stringify(body)}:{})});
      if(!active()||controller!==request||controller.signal.aborted||doc.hidden)return;
      if(!data.subscribed)return stop();
      if(!data.items.length||data.quiet)return clear();
      keys=data.items.map(item=>item.key);
      const html=summary(data.items,code,esc);
      if(html!==previous){
        previous=html;panel.innerHTML=html;translateTree(panel);
      }
      panel.hidden=false;
    }catch(error){
      if(controller!==request)return;
      clear();
      if([401,403,404].includes(error.status))stop();
    }finally{
      if(request===controller){
        request=null;
        if(active())timer=win.setTimeout(resume,60000);
      }
    }
  }
  doc.addEventListener('visibilitychange',resume);
  win.addEventListener('focus',resume);
  panel.addEventListener('click',mark);
  resume();
  return stop;
}
