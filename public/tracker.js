import {demoWork,workActionFilters,workPeriod} from './issue-work.js';
import {commentAccess,commentHistory,descriptionChanges,descriptionDiff} from './issue-history.js';
import {nameRank} from './issue-people.js';
import {markdownField,enableMarkdown,markdownLinks,pageText,renderMarkdown} from './issue-markdown.js';
import {createKnowledge} from './knowledge.js';
import {createKnowledgeInbox} from './knowledge-notifications.js';
import {knowledgeApiReference} from './knowledge-api.js';
import {showPublicKnowledge} from './knowledge-sharing.js';
import {isKnowledgeTarget,isPageId} from './knowledge-model.js';
import {readDemoKnowledge,saveDemoActivity,saveDemoPage} from './knowledge-demo.js';
import {bindRepositories,repositorySettings} from './repositories.js';
import {watchDevelopment} from './development.js';
import {workflowSettings,bindWorkflowSettings} from './workflow-rules.js';
import {updateSettings,bindSubscription,watchUpdates} from './development-updates.js';
import {issueReference,linkRelations} from './issue-links.js';
import {issueView as savedIssueView,viewNameLimit} from './issue-views.js';
import {bindDocumentPreviews,copyHistoryCard,previewImageFormats} from './document-previews.js';
import {archiveFormats,archiveViewer} from './archive-previews.js';
import {audioFormats} from './audio-previews.js';
import {videoFormats} from './video-previews.js';
import {enableImageZoom} from './image-zoom.js';
import {trackerShortcuts} from './shortcuts.js';
import {tabAccounts} from './tab-accounts.js';
import {sha256} from './vendor/sha256.js';
import {exportFile} from './export-file.js';
import {scheduleHealthReminder} from './health-reminder.js';
import {projectAdminLimit, firstAdminId, canonicalRole, isSiteOwner, isWorkspaceAdmin} from './project-admins.js';
import {assignmentRoleChoices} from './assignment-roles.js';
import {clarificationStatus, coreStatuses, defaultStatuses, initialStatuses, statusRules, statusRestrictions, handoffMessages, handoffRefusal, handoffSubject, statusName, statusKey, workflowText, resolutionLabel, resolutionLabels} from './issue-workflow.js';
import {freeIssueLimit, freeStorageMiB} from './free-tier.js';
import {defaultVideoMiB, maxVideoMiB} from './upload-limits.js';
import {trafficPanel,bindTraffic} from './traffic-logs.js';
import {storagePanel, updateEstimate, size} from './storage.js';
import {attachmentField, enableAttachments, stagedAttachments, pasteAttachments, uploadAttachments} from './attachments.js';
import {browserLocale, languages, locale, setLocale, t, tf, translateTree} from './i18n.js';
import {ic,iconMask,brand,artwork} from './visuals.js';
import {buildLabel, pageBuild} from './build-label.js';
import {defaultProjectType, projectTemplates, moduleChoices, priorities, commentLimit} from './issue-options.js';
import {sampleAttempts, sampleReviewLog, sampleScenarios} from './sample-reviews.js';
import {sample,colors} from './sample.js';
import {createDemoToken, demoAreas, demoHealth, demoIssues, demoRequest, editDemoIssue, editDemoMember, editDemoSettings, guest, linkDemoIssue, newDemo, sampleMedia, saveDemoView} from './demo.js';
import {openDemo} from './demo-storage.js';

// Keep each page's state and event handlers scoped to its own tracker instance.
export function mountTracker(){
const defaultPasswordPolicy={minLength:10,requireUpper:false,requireLower:false,requireNumber:false,requireSymbol:false};
let storageUsage=null, storageState='loading', storageRequest=0, videoMiB=defaultVideoMiB, feedbackVideoMiB, passwordPolicy={...defaultPasswordPolicy};
// Only configured choices can be assigned. Include retired values still in use in filters and charts.
let choicesForStatus=defaultStatuses,states=defaultStatuses;
let activeWorkflow={projectType:defaultProjectType};
const software=()=>activeWorkflow.projectType===defaultProjectType;
const usesFixed=()=>resolutionLabel(activeWorkflow)==='Fixed';
const completionPrompt=()=>usesFixed()?'Explain how the issue was fixed or what caused it.':'Describe the work completed.';
function syncStatuses(choices=choicesForStatus,workflow=activeWorkflow){
  const typeChanged=resolutionLabel(activeWorkflow)!==resolutionLabel(workflow);
  activeWorkflow={...statusRules(workflow),projectType:workflow.projectType??defaultProjectType,resolutionLabel:workflow.resolutionLabel??null};
  choicesForStatus=choices;
  const used=workspaceLoad?.paged?Object.keys(workspaceLoad.overview?.counts??{}):issues.map(i=>i.status);
  const next=[...new Set([...choices,...used])];
  if(!typeChanged&&next.length===states.length&&next.every((s,i)=>s===states[i]))return;
  states=next;
  if(typeChanged){
    const option=root.querySelector('#actions-options input[value=fixed] + span');
    if(option){
      option.textContent=workActionLabel('fixed');
      syncPicker(option.closest('.filter-picker'));
      if(!demo)refreshWorkedIssues(true);
    }
  }
  const picker=root.querySelector('[data-filter="status"]');
  if(picker){
    const template=document.createElement('template');
    template.innerHTML=filterPicker('status');
    picker.replaceChildren(...template.content.firstElementChild.childNodes);
    translateTree(picker);
    syncPicker(picker);
  }
}
// A workflow edit does not change issue versions. Ignore late dashboard responses
// and prefetched details from before a settings save.
function applyWorkflow(workflow){
  if(!workspaceLoad||!workflow||!Number.isSafeInteger(workflow.revision)||
    workflow.revision<(workspaceLoad.workflowRevision??0))return false;
  workspaceLoad.workflowRevision=workflow.revision;
  const choices=workflow.statuses??defaultStatuses,type=workflow.projectType??defaultProjectType;
  const rules=statusRules(workflow);
  const changed=type!==activeWorkflow.projectType||(workflow.resolutionLabel??null)!==activeWorkflow.resolutionLabel||
    rules.assigneeRule!==activeWorkflow.assigneeRule||rules.reporterRule!==activeWorkflow.reporterRule||
    choices.length!==choicesForStatus.length||choices.some((s,i)=>s!==choicesForStatus[i]);
  if(changed)syncStatuses(choices,workflow);
  return changed;
}
const workflowRevision=()=>(demo?demo.state.areaSettings.revision:workspaceLoad?.workflowRevision)??0;
// Pass the workflow of another project to use its label for the resolved stage.
const statusLabel=(name,workflow=activeWorkflow)=>defaultStatuses.includes(name)?t(statusName(name,workflow)):name;
function statusColor(name){
  return colors[coreStatuses.indexOf(name)]??`hsl(${(states.indexOf(name)*137+20)%360} 50% 54%)`;
}
const root=document.getElementById('tracker');
if(new URLSearchParams(location.search).get('share')==='knowledge'){
  setLocale(null);
  return showPublicKnowledge(root);
}
document.addEventListener('paste',pasteAttachments);
// A saved image's preview can be unavailable: too large to decode, damaged, or not generated yet.
// Show the original instead of a broken image. Error events do not bubble, so listen in the capture phase.
document.addEventListener('error',event=>{
  const media=event.target, original=media.dataset?.original;
  if(media.localName==='img' && original && media.getAttribute('src')!==original){
    media.src=original;
    return;
  }
  const button=media.closest?.('[data-issue-files] .attachment-preview');
  if(!button||(!original&&media.localName!=='video'))return;
  const gallery=button.closest('[data-issue-files]');
  const name=button.querySelector('[data-no-i18n]').textContent;
  const {fileId,eventVersion}=button.dataset;
  const focused=button===document.activeElement;
  button.insertAdjacentHTML('afterend',documentCard(name,fileId,eventVersion,original||media.src,false));
  const card=button.nextElementSibling;
  const links=gallery.closest('.details').querySelectorAll('.history-attachments');
  const link=Array.from(links).find(item=>item.dataset.eventVersion===eventVersion);
  if(link)copyHistoryCard(card,link);
  if(button.classList.contains('history-match'))card.classList.add('history-match');
  button.remove();
  if(focused)card.querySelector('a').focus({preventScroll:true});
  gallery.dispatchEvent(new window.Event('attachments-refreshed'));
},true);
setLocale(null);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const projectPath = /^\/projects\/([^/]+)\/(login|admin)\/?$/;
const projectRoute = location.pathname.match(projectPath);
// Bootstrap through the permanent alias so the home page works across public code changes.
let workspaceCode = (projectRoute?.[1] || new URLSearchParams(location.search).get('workspace'))?.trim().toLowerCase() || 'uat';
const defaultWorkspaceAliases=new Set(['uat','issue-tracker']);
let workspaceName = defaultWorkspaceAliases.has(workspaceCode) ? 'Issue tracker' : workspaceCode;
let defaultWorkspaceCode='uat';
const isDefaultProject=code=>code==='uat'||code===defaultWorkspaceCode;
const accounts=tabAccounts(workspaceCode,choicesChanged=>{
  if(choicesChanged){
    if(root.querySelector('dialog[open] .account-choice')){
      if(accounts.choices.length)chooseAccount();else auth();
    }else if(!accounts.choices.length)root.querySelector('[data-action="choose-account"]')?.remove();
    return;
  }
  accounts.remember(workspaceCode,null);
  void signedOutHere();
});
// A sign-out that ends here, not at a sign-in prompt, returns the home page to the interactive demo.
async function signedOutHere(){
  clearAccount();render();
  await enterDemo();
  if(demo)render();
  toast('Signed out');
}
function setWorkspaceCode(code){
  if(!code||code===workspaceCode)return;
  workspaceCode=code;
  const url=new URL(location.href);
  if(projectRoute)url.pathname=workspaceUrl('/'+projectRoute[2],code);
  if(!projectRoute || url.searchParams.has('workspace'))url.searchParams.set('workspace',code);
  const history=window.history, state={...history.state};
  if(state.trackerView)state.trackerView={...state.trackerView,workspace:code};
  history.replaceState(state,'',url);
}
let otherWorkspaces=[];
let developmentUpdates=false, stopUpdates;
let knowledgeSupported=false, knowledgeSharing=false, knowledgeImport=false, knowledgeVisibility=false, knowledgeAttachments=false, knowledgePage=null;
const canUseKnowledge=()=>Boolean(demo||(me&&knowledgeSupported));
// The home page spans every project this person is signed in to in this browser.
let homeSupported=false, personalHome=null;
let workspaceMissing = false, workspaceDeleteAt=null, workspaceLifecycleId=null, dailyDigestsEnabled=false, isFirstAdmin=false, adminHandover=null, requireReporterVerification, reporterPasswordSetup=false, requestEmailVerification=false;
let projects = [], apiTokens = [];
let reviews = [], nextReview = null, expandedReview = null;
const owner = () => isSiteOwner(me);
const publicSample = () => !me && isDefaultProject(workspaceCode);
const canExport = () => isWorkspaceAdmin(me) || publicSample();
// A guest can interact with the sample without ever becoming an authenticated account.
let demo=null, cleanupTimer=null;
const participant=()=>me??(demo?guest:null);
const projectEditor=()=>Boolean(demo)||isWorkspaceAdmin(me);
const projectLabel=()=>demo?.state.name||displayWorkspaceName();
const displayPerson=name=>demo&&name===guest.name?t(guest.name):name;
let demoAttempts=[];
try {demoAttempts=sampleAttempts(JSON.parse(window.sessionStorage.getItem('sample-project-reviews')),Date.now());} catch { /* Storage can be disabled. */ }
function loadSampleReviews(){
  const now=Date.now();
  demoAttempts=sampleAttempts(demoAttempts,now);
  reviews=sampleReviewLog(issues,demoAttempts,now,locale());
  nextReview=null;expandedReview=reviews[0].id;
}
const displayWorkspaceName = (name=workspaceName, code=workspaceCode) => isDefaultProject(code) && ['Issue tracker','UAT workspace'].includes(name) ? t(name) : name;
function workspaceUrl(path, code = workspaceCode) {
  if(path==='/login'||path==='/admin')return '/projects/'+encodeURIComponent(code)+path;
  const url = new URL(accounts.path(path), location.origin);
  url.searchParams.set('workspace', code);
  return url.pathname + url.search;
}
const slug=s=>s.toLowerCase().replaceAll(' ','-'), code=(id,workspace=workspaceCode)=>workspace.toUpperCase()+'-'+String(id).padStart(3,'0');
const date=(value,options={month:'short',day:'numeric'})=>new Date(value).toLocaleDateString(locale(),options);
const shortTime=value=>new Date(value).toLocaleTimeString(locale(),{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const builtInAreas=new Set(['General', ...[...projectTemplates.values()].flat()]);
function workAreaLabel(area,configuredAreas=[]) {
  if(!builtInAreas.has(area)&&!(demo&&demoAreas.includes(area)))return area;
  const label=t(area);
  // Keep the built-in and custom names distinguishable when their labels coincide.
  return label!==area&&configuredAreas.includes(label)?area:label;
}
function issueText(issue,field) {
  if(field==='area'){
    const area=issue.area||'';
    if(issue.sample===true)return t(area);
    const label=workAreaLabel(area);
    return label===area?area:`${label} (${area})`;
  }
  if(issue.sample!==true||locale()==='en') return issue[field]||'';
  if(field==='title') return t(issue.sample_title)+(issue.sample_platform?' · '+issue.sample_platform:'');
  if(field==='description' && issue.sample_description)return t(issue.sample_description);
  if(field==='description') return tf('During UAT, {issue}. This was observed while testing the {module} module.',{
    issue:t(issue.sample_title),module:t(issue.area),
  });
  return issue[field]||'';
}
function dueBy(issue) {
  const parts=[];
  if(/^\d{4}-\d{2}-\d{2}$/.test(issue.due_date||'')) {
    parts.push(date(issue.due_date+'T00:00:00Z',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}));
  }
  if(/^\d{2}:\d{2}$/.test(issue.due_time||'')) {
    parts.push(new Date('1970-01-01T'+issue.due_time+':00Z').toLocaleTimeString(locale(),{
      hour:'numeric',minute:'2-digit',timeZone:'UTC',
    }));
  }
  return parts.join(' · ')||'—';
}
const initial=s=>s.trim().split(/\s+/).map(w=>w[0]).slice(0,2).join('').toUpperCase();
const issueViews={
  issues:['All issues','Track issues across your workspace.'],
  assigned:['Issues assigned to me','Track issues assigned to you in this workspace.'],
  mine:['My work','Issues you reported, commented on, or updated.']
};
const workspaceNav=[['overview','Overview','overview'],
  ...Object.entries(issueViews).map(([id,[title]])=>[id,title,id]),
  ['knowledge','Knowledge','knowledge'],['reviews','AI project reviews','bars']];
const adminNav=[['users','User management','users'],['api','API access','code']];
const currentAssignment=()=>page==='assigned'?['mine']:filters.assignment;
const emptyFilters=()=>({status:[],priority:[],area:[],due:[],assignment:[],reporter:[],created:null});
let filters=emptyFilters(), excludeReporters=false, ordering='newest', visibleRows=50;
let me=null,{issues,events}=isDefaultProject(workspaceCode)?sample():{issues:[],events:[]},page='overview',range=7,q='',members=[],sessionError='';
let rosterProject=null, pageLoad=null;
const rosterCode=()=>rosterProject?.code??workspaceCode;
const rosterName=()=>rosterProject?displayWorkspaceName(rosterProject.name,rosterCode()):projectLabel();
const rosterPolicy=()=>rosterProject?.policy??passwordPolicy;
const rosterPath=(suffix='')=>(rosterProject?'workspaces/'+rosterProject.code+'/members':'users')+suffix;
const refreshRoster=request=>request===navigationRequest && navigate('users',rosterProject);
let exportingStatistics=false;
let pendingFixSummary=[], dueAlertPending=false, healthReminder=null, sessionExpires=null, healthReport=null;
const frontendBuild=pageBuild();
let backendBuild=null;
let accountEpoch=0, navigationRequest=0, workspaceLoad=null, activityRequest=0, modalRevision=0;
const {hint,help}=trackerShortcuts(root,{
  isBusy:()=>busy,isKnowledgeLibrary:()=>page==='knowledge'&&!knowledgePage,runAction,translate:translateTree,
});
const openIssueKeys=hint('open');
const reportButton=(mobile=false)=>`<button type="button" class="primary${mobile?' mobile-report':''}" data-action="new"${hint('new')}>${ic('plus',mobile?15:18)}Report issue</button>`;
const copyTimers=new WeakMap();
function resetCopy(button){
  clearTimeout(copyTimers.get(button));
  copyTimers.delete(button);
  button.classList.remove('copied');
}
function confirmCopy(button,notice,message){
  resetCopy(button);
  button.classList.add('copied');
  if(notice)setMessage(notice,'success',t(message));
  copyTimers.set(button,setTimeout(()=>{
    resetCopy(button);
    if(notice)notice.textContent='';
  },2000));
}
function copyButton(actionName='',label='Copy link'){
  const attrs=actionName?` data-action="${actionName}"`:'';
  return `<button type="button" class="iconbtn copy-button"${attrs} aria-label="${label}" title="${label}">${ic('copy',16)}</button>`;
}
const action=(a,label,cls='',icon='')=>`<button type="button" class="${cls}" data-action="${a}"${hint(a)}>${icon?ic(icon):''}${label}</button>`;
const option=(s,current)=>`<option value="${esc(s)}" ${s===current?'selected':''}>${esc(s)}</option>`;
// Real sign-in and registration remain available from the sample. Never send demo actions,
// member details, attachments or issue text to a workspace, even if a new control is added.
const publicRequests=new Set(['session','login','register','admin/setup','admin/recover','workspace-signup','workspace-signup/verify','sample/statistics']);
// Safari before 16 cannot time a request out by itself. Leave the request without a limit there.
const timeoutSignal=ms=>AbortSignal.timeout?.(ms);
async function requestApi(path,{isCurrent=()=>true,uploadForm,...options}={}) {
  if(demo&&!publicRequests.has(path.split('?')[0]))throw Error('This issue is part of the sample workspace.');
  const epoch=accountEpoch;
  const jsonBody=options.body && !(options.body instanceof FormData);
  const route=path.split('?')[0];
  const url=workspaceUrl('/api/v2/'+(route==='login' && accounts.enabled?'browser/login':path));
  const response=uploadForm && options.body.has('files')
    ? await uploadAttachments(url,options.method,options.body,uploadForm)
    : await fetch(url,{
      ...options,
      headers:{...(jsonBody?{'Content-Type':'application/json'}:{}),
        ...(route==='session'?accounts.discoveryHeaders():{}),...options.headers}
    });
  if(response.status===401 && epoch===accountEpoch && isCurrent() && me && path!=='login'){
    // A form being submitted keeps its dialog and draft, including staged files. Its error offers
    // sign-in in a new tab, after which the same form can be submitted again.
    if(submittingForm)sessionLapsed=true;
    else if(unsentDraft()){
      // A lookup or background refresh found the session expired. Keep what the member has written until
      // they submit it, which offers the same sign-in, or discard it.
      if(!sessionLapsed)toast('Your session has expired. Sign in again in a new tab to keep this form, then submit it again.','warning');
      sessionLapsed=true;
    }
    else {clearAccount();render();auth(workspaceDeleteAt?'admin':'login');}
  }
  if(!response.ok) {
    // A proxy or gateway can answer with a page instead of the API's JSON error.
    const body=await response.json().catch(()=>({}));
    throw Object.assign(new Error(body.error||(response.status>=500?'The server could not complete the request. Please try again.':'Request failed.')),{status:response.status,suggestions:body.suggestions,secondFactorRequired:body.secondFactorRequired});
  }
  return response;
}
const sessionEndRoutes=new Set(['logout','logout-browser','account/logout-all','account/password','account/leave','account/mfa/confirm','account/mfa/remove']);
async function api(path,options){
  const account=accounts.id;
  const data=await (await requestApi(path,options)).json();
  // A sign-out from a sibling tab can race a read, upload or settings save.
  if(account && account!==accounts.id)throw Error('Signed out');
  if(sessionEndRoutes.has(path))accounts.signOut(workspaceCode,path==='logout-browser');
  return data;
}
const send=(p,b,m='POST')=>api(p,{method:m,body:JSON.stringify(b)});
function syncDemo(){
  ({issues,events}=demoIssues(demo.state));
  members=demo.state.members.map(m=>m.id===guest.id?{...m,name:t(guest.name)}:m);
  apiTokens=demo.state.tokens;
  syncStatuses(demo.state.areaSettings.statuses??defaultStatuses,demo.state.areaSettings);
  if(page==='mine')refreshWorkedIssues(true);
  demoAttempts=demo.state.attempts;
  if(page==='health')healthReport=demoHealth(demo.state,issues);
  forgetIssueChoices();
  window.clearTimeout(cleanupTimer);
  const next=demo.state.changes.reduce((time,i)=>Math.min(time,i.expiresAt??Infinity),Infinity);
  if(Number.isFinite(next))cleanupTimer=window.setTimeout(refreshDemo,Math.min(2147483647,Math.max(0,next-Date.now())));
}
async function refreshDemo(onFocus=false){
  const active=demo;
  if(!active)return;
  try{
    const {revision,generation}=active.state;
    await active.run();
    if(demo!==active || (onFocus && active.state.revision===revision))return;
    syncDemo();
    if(page==='knowledge'&&!root.querySelector('dialog[open]'))void knowledge.show(root.querySelector('[data-knowledge]'),knowledgePage);
    if(page==='reviews')loadSampleReviews();
    if(generation!==active.state.generation){
      detail=null;render();return;
    }
    const project=root.querySelector('.space b');
    if(project)project.textContent=projectLabel();
    const heading=root.querySelector('.demo-hero h1');
    if(heading)heading.textContent=overviewTitle();
    updateWorkspacePanels();
    if(['reviews','health','users','api'].includes(page))updateNavigationPanel();
    // The report may have expired while its detail was open.
    const current=detail&&findIssue(detail.id);
    if(detail?.expiresAt && detail.expiresAt<=Date.now() && (!current||current.version<detail.version)
       && root.querySelector('#modal[open] :is([data-issue-files],form[data-form="comment"],form[data-form="triage"],form[data-form="delete-issue"])')){
      releaseIssueResources();
      detail=null;
      const modal=root.querySelector('#modal');
      modal.querySelector('.attachment-viewer[open]')?.close();
      modal.close();modal.replaceChildren();
      toast('Issue unavailable.','error');
    }
  }catch(error){if(active===demo)toast(error.message,'error');}
}
window.addEventListener('focus',()=>{if(demo&&!busy&&!root.querySelector('dialog[open]'))void refreshDemo(true);});
async function enterDemo(){
  const params=new URLSearchParams(location.search);
  if(!publicSample()||location.pathname!=='/'||workspaceDeleteAt||
    (!params.has('demo')&&(params.has('issue')||params.has('knowledge'))))return;
  const epoch=accountEpoch, workspace=await openDemo();
  if(epoch!==accountEpoch){workspace.close();return;}
  demo=workspace;
  syncDemo();
}
function clearAccount() {
  knowledgeInbox.reset();
  knowledge.reset();knowledgePage=null;knowledgeSupported=knowledgeSharing=knowledgeImport=knowledgeVisibility=knowledgeAttachments=false;
  workedList=null;workFilter={};savedViews=null;endSelection();
  window.clearTimeout(cleanupTimer);
  demo?.close();demo=null;
  releaseIssueResources();
  if(window.history.state?.trackerView && (me || !savedTrackerView()))window.history.replaceState({...window.history.state,trackerView:null},'');
  healthReminder?.stop();healthReminder=null;sessionExpires=null;healthReport=null;sessionLapsed=false;
  accountEpoch++;navigationRequest++;pendingFixSummary=[];dueAlertPending=false;workspaceLoad=null;pageLoad=null;activityRequest++;storageRequest++;storageState='loading';
  reviews=[]; nextReview=null; expandedReview=null;
  stopUpdates?.();stopUpdates=null;developmentUpdates=false;
  me=null; otherWorkspaces=[]; homeSupported=false; personalHome=null; detail=null; cleanup=null; videoMiB=defaultVideoMiB;
  isFirstAdmin=false; adminHandover=null;
  choicesForStatus=states=defaultStatuses; activeWorkflow={projectType:defaultProjectType};
  members=[]; projects=[]; apiTokens=[]; projectAdministrators=[]; storageUsage=null;
  managingProject=null; rosterProject=null; destination=null; page='overview'; q=''; filters=emptyFilters(); excludeReporters=false; ordering='newest';
  ({issues,events}=isDefaultProject(workspaceCode)?sample():{issues:[],events:[]});
  setLocale(null);
}
// The public frontend can be released before its Worker.
function normalizeIssue(issue) {
  if(issue.status==='New') issue.status='Open';
  if(issue.history) for(const event of issue.history) {
    if(event.status==='New') event.status='Open';
  }
  return issue;
}
async function issuePage(before=null) {
  const page=await api('issues?limit=100'+(before===null?'':'&before='+before));
  // An older Worker may return the entire list instead of a cursor page.
  if(Array.isArray(page)) return {items:page.map(normalizeIssue),nextBefore:null,legacy:true};
  if(page.nextBefore!==null && (!Number.isSafeInteger(page.nextBefore)||page.nextBefore<1||
      (before!==null && page.nextBefore>=before))) throw Error('Invalid issue page.');
  return {items:page.items.map(normalizeIssue),nextBefore:page.nextBefore};
}
function sortIssues(rows) {
  return [...rows].sort((a,b)=>b.created-a.created||b.id-a.id);
}
function findIssue(id){
  const data=workspaceLoad?.overview;
  const worked=workedList?.items.find(i=>i.id===id);
  const listed=workspaceLoad?.list?.items.find(i=>i.id===id);
  if(worked&&(!listed||worked.version>listed.version))return worked;
  return listed || data?.due.items.find(i=>i.id===id) ||
    data?.recent.find(i=>i.id===id) || issues.find(i=>i.id===id);
}
function compareDue(a,b){
  return a.due_date.localeCompare(b.due_date)||(a.due_time||'').localeCompare(b.due_time||'')||a.id-b.id;
}
const issueCount=()=>workspaceLoad?.overview?.total??issues.length;
const statusCount=status=>workspaceLoad?.paged?(workspaceLoad.overview?.counts[status]??0):issues.filter(i=>i.status===status).length;
function rememberIssue(issue) {rememberIssues([issue]);}
// Take in every saved issue first, so a bulk edit refreshes the totals and the list once.
function rememberIssues(changed) {
  if(page==='mine')refreshWorkedIssues(true);
  if(page==='home')void refreshHome();
  if(knowledgePage)knowledge.refreshIssues();
  const load=workspaceLoad, listed=Object.hasOwn(issueViews,page);
  let rowsChanged=false;
  for(const issue of changed){
    if(load&&Number.isSafeInteger(issue.id)&&Number.isSafeInteger(issue.version)){
      const versions=load.issueVersions??=new Map();
      versions.set(issue.id,Math.max(versions.get(issue.id)??0,issue.version));
      const saved=load.details?.get(issue.id);
      if(saved&&saved.version!==issue.version)load.details.delete(issue.id);
      saveDetail(load,issue);
    }
    const rows=load?.paged?listed&&load.list?.items||[]:issues;
    const at=rows.findIndex(i=>i.id===issue.id);
    if(at>=0&&(rows[at].version??0)<=(issue.version??0)){rows[at]=issue;rowsChanged=true;}
    if(!load?.paged){
      if(at<0)issues.unshift(issue);
      continue;
    }
    const due=load.overview?.due;
    if(due){
      const at=due.items.findIndex(i=>i.id===issue.id);
      const last=due.items.at(-1);
      if(at<0 || due.items[at].version<=issue.version){
        if(at>=0)due.items.splice(at,1);
        if(isDueIssue(issue,localDateValue(Date.now()))&&(!due.next||!last||compareDue(issue,last)<=0)){
          due.items.push(issue);
          due.items.sort(compareDue);
        }
      }
    }
    if(load.seen?.has(issue.id))rememberSeenIssues(load,[issue]);
  }
  if(!load?.paged)return;
  load.areas=null;
  load.people=null;
  void refreshDashboard(load);
  if(listed){
    // Show the saved rows at once, then refresh the pages already read in the background.
    if(rowsChanged&&root.querySelector('#results'))updateResults();
    void refreshIssueSearch(load);
  }
}
function updateWorkspacePanels() {
  const counter=root.querySelector('[data-issue-total]');
  if(counter) counter.textContent=workspaceLoad?.issues==='ready'||!workspaceLoad?issueCount():'';
  const due=root.querySelector('[data-due-issues]');
  if(due){
    refreshDueSection(due);
    if(demo)due.hidden=!due.querySelector('.due-row,[data-due-drafts] > *');
  }
  const examples=root.querySelector('[data-examples]');
  if(examples){examples.innerHTML=demoExamples();translateTree(examples);}
  const recent=root.querySelector('[data-recent-issues]');
  if(recent)setPanel(recent,recentIssues());
  const overview=root.querySelector('[data-workspace-metrics]');
  if(overview)setPanel(overview,workspaceLoad?.issues!=='ready'&&workspaceLoad?loadNotice('issues'):metrics());
  const breakdown=root.querySelector('[data-workspace-breakdown]');
  if(breakdown)setPanel(breakdown,workspaceLoad?.issues!=='ready'&&workspaceLoad?'':donut());
  refreshAreaChoices();
  if(!workspaceLoad?.paged)refreshPeopleChoices();
  if(root.querySelector('#results'))updateResults();
  updateActivityPanel();
}
function updateActivityPanel(){
  const element=root.querySelector('[data-workspace-activity]');
  if(element)setPanel(element,activityPanel());
}
// Background refreshes rebuild these panels every 30 seconds. Leave a panel alone when nothing in
// it changed, and otherwise return keyboard focus to the same control, so readers keep their place.
const panelHtml=new WeakMap();
function setPanel(element,html){
  if(panelHtml.get(element)===html)return;
  const focused=element.contains(document.activeElement)?document.activeElement:null;
  element.innerHTML=html;
  translateTree(element);
  panelHtml.set(element,html);
  keepFocus(element,focused);
}
function loadNotice(type){
  const state=workspaceLoad?.[type];
  const message=type==='issues'
    ? state==='failed'?'Could not load all issues.':'Loading remaining issues…'
    : state==='failed'?'Could not load issue activity.':'Loading issue activity…';
  return `<p class="help" role="status" ${state==='failed'?'data-message="error"':''}>`+esc(t(message))+' '+(state==='failed'?action('retry-'+type,'Retry','text-btn'):'')+'</p>';
}
function activityPanel(){
  if(!workspaceLoad || (workspaceLoad.issues==='ready'&&workspaceLoad.activity==='ready')) return chart();
  return workspaceLoad.issues==='failed'&&workspaceLoad.activity!=='failed'?'':loadNotice('activity');
}
async function refreshDashboard(load,available){
  load.summaryPending=true;
  const pendingTotal=load.pendingTotal;
  const request=load.summaryRequest=(load.summaryRequest??0)+1;
  const isCurrent=()=>workspaceLoad===load&&request===load.summaryRequest&&(!available||available());
  const signal=available?timeoutSignal(10000):undefined;
  const today=localDateValue(Date.now());
  try{
    const snapshot=await api('dashboard?today='+today,{isCurrent,signal});
    if(!isCurrent())return;
    // Replay the pages the user opened against the new cursor chain. Reusing
    // old rows or the old end cursor can leave gaps after edits on other tabs.
    const old=load.overview;
    snapshot.due.pages=1;
    // Count an in-flight Show more request as well, even if this refresh wins the race.
    const requestedPages=()=>old.due.pages+(old.due.loading?1:0);
    while(old?.today===today&&snapshot.due.next&&snapshot.due.pages<requestedPages()){
      const page=await readDuePage(snapshot.due,today,isCurrent,signal);
      if(!isCurrent())return;
      appendDuePage(snapshot.due,page);
    }
    load.overview={...snapshot,today,total:Object.values(snapshot.counts).reduce((sum,n)=>sum+n,0)};
    if(!applyWorkflow(snapshot.workflow))syncStatuses();
    if(load.pendingTotal===pendingTotal)load.pendingTotal=null;
    load.issues='ready';
  }catch{
    if(available||!isCurrent())return;
    load.issues='failed';
  }finally{
    if(request===load.summaryRequest)load.summaryPending=false;
  }
  updateWorkspacePanels();
  maybeShowLoginAlert();
}
function readDuePage(due,today,isCurrent,signal){
  return api('issue-due?'+new URLSearchParams({today,after:due.next}),{isCurrent,signal});
}
function appendDuePage(due,page){
  const seen=new Set(due.items.map(i=>i.id));
  due.items.push(...page.items.filter(i=>!seen.has(i.id)));
  due.next=page.next;
  due.pages++;
}
async function moreDueIssues(){
  const overview=workspaceLoad?.overview, due=overview?.due;
  if(!due?.next||due.loading)return;
  const isCurrent=()=>workspaceLoad?.overview===overview;
  due.loading=true;due.failed=false;
  const section=root.querySelector('[data-due-issues]');
  if(section)refreshDueSection(section);
  try{
    const next=await readDuePage(due,overview.today,isCurrent);
    if(!isCurrent())return;
    appendDuePage(due,next);
    dueExpanded=true;
  }catch{if(isCurrent())due.failed=true;}
  if(isCurrent()){
    due.loading=false;
    const current=root.querySelector('[data-due-issues]');
    if(current)refreshDueSection(current);
  }
}
async function finishIssues(load) {
  try {
    const older=[];
    let before=load.before;
    while(before!==null){
      const next=await issuePage(before);
      if(workspaceLoad!==load)return;
      older.push(...next.items);
      before=next.nextBefore;
    }
    // A save made during paging has a newer version than a delayed page.
    const combined=new Map(older.map(i=>[i.id,i]));
    for(const i of issues){
      if((combined.get(i.id)?.version??0)<=(i.version??0))combined.set(i.id,i);
    }
    issues=sortIssues(combined.values());
    load.issues='ready';
  }catch{
    if(workspaceLoad!==load)return;
    load.issues='failed';
  }
  updateWorkspacePanels();
  maybeShowLoginAlert();
}
async function refreshActivity(load=workspaceLoad,available){
  if(!load)return;
  const request=++activityRequest;
  try {
    const latest=await api('activity?days=30',available?{isCurrent:available,signal:timeoutSignal(10000)}:undefined);
    if(workspaceLoad!==load||request!==activityRequest||(available&&!available()))return;
    events=latest;load.activity='ready';
  }catch{
    if(available||workspaceLoad!==load||request!==activityRequest)return;
    load.activity='failed';
  }
  updateActivityPanel();
}
async function applyIssueChange(updated) {
  if(!Number.isInteger(updated?.id) || typeof updated.status!=='string') {await refresh();return;}
  rememberIssue(normalizeIssue(updated));
  // The change is saved. A slow chart must not hold the form open.
  void refreshActivity();
}
// Rebuilding the page would also rebuild the due-issue editors and lose what was typed in them.
function closeSavedIssue(){
  detail=null;
  if(page!=='overview'){render();return;}
  releaseIssueResources();
  modalRevision++;
  root.querySelector('#modal').close();
  if(workspaceLoad?.list?.view==='overview')workspaceLoad.list=null;
  updateWorkspacePanels();
}
function isDueIssue(issue,today){
  return issue.due_date && issue.due_date<=today && !['Fixed','Closed'].includes(issue.status) &&
    (projectEditor()||issue.reporter_id===me.id||issue.assignee_id===me.id);
}
function dueIssues(today=localDateValue(Date.now())) {
  if(!participant())return [];
  if(workspaceLoad?.paged)return workspaceLoad.overview?.due.items??[];
  return issues.filter(issue=>isDueIssue(issue,today))
    .sort(compareDue);
}
function issueAttachmentCount(issue){
  // Demo rows and full issue details already have the files. List rows only need the total.
  const count=issue.files?.length??issue.attachment_count;
  return Number.isSafeInteger(count)&&count>0?count:0;
}
function issueLabel(issue){
  const count=issueAttachmentCount(issue);
  const label=count?esc(tf(count===1?'{count} attachment':'{count} attachments',{count})):'';
  const tally=count?` <span class="file-tally" role="img" aria-label="${label}" title="${label}">${ic('clip',12)}${count}</span>`:'';
  return `<small>${esc(code(issue.id))}${tally}</small><b data-no-i18n>${esc(issueText(issue,'title'))}</b>`;
}
function dueSummary(issue,today,onHome) {
  const title=issueLabel(issue);
  return `${onHome?`<button type="button" class="issue-link"${openIssueKeys} data-action="issue-${issue.id}">${title}</button>`:`<div class="due-title">${title}</div>`}
    <div class="due-meta"><span>${issue.due_date===today?'Due today':'Overdue'}</span>
    <span data-no-i18n>${esc(dueBy(issue))}</span>${status(issue.status)}</div>`;
}
function dueRow(issue,today,onHome,hidden=false) {
  return `<li class="due-row" data-due-id="${issue.id}" data-version="${issue.version}" data-attachments="${issueAttachmentCount(issue)}"${hidden?' hidden':''}><div>${dueSummary(issue,today,onHome)}</div>
    ${onHome?'<details data-due-editor><summary>Update status</summary></details>':''}</li>`;
}
function dueList(rows,today,onHome) {
  return `<ul class="due-list" data-day="${today}">${rows.map((issue,index)=>dueRow(issue,today,onHome,onHome&&dueHidden(index))).join('')}</ul>`;
}
// The overview lists a few due issues; Show more opens the rest in a scrolling area of limited height.
// Collapsed rows are hidden rather than removed, so their open editors and chosen files survive.
const duePreview=5;
let dueExpanded=false;
const dueHidden=index=>!dueExpanded&&index>=duePreview;
function dueListNotice(count) {
  if(workspaceLoad&&workspaceLoad.issues!=='ready')return loadNotice('issues');
  const due=workspaceLoad?.overview?.due;
  if(due?.loading)return '<p class="help" role="status" tabindex="-1" data-more-pending>Loading…</p>';
  const controls=[];
  if(!dueExpanded&&count>duePreview)controls.push(action('more-due-shown','Show more issues','outline'));
  else if(due?.next)controls.push((due.failed?'<p class="help" role="status" data-message="error">Could not load all issues.</p>':'')+action('more-due',due.failed?'Retry':'Show more issues','outline'));
  if(dueExpanded&&count>duePreview)controls.push(action('due-show-less','Show less','outline'));
  if(controls.length)return `<div class="due-controls">${controls.join('')}</div>`;
  if(count)return '';
  const message=projectEditor()
    ? 'No issues in this project are due today or overdue.'
    : 'No issues you reported or that are assigned to you are due today or overdue.';
  return `<p class="help">${esc(t(message))}</p>`;
}
function dueSection() {
  const today=localDateValue(Date.now()), rows=dueIssues(today);
  return `<div class="panel-head"><h2 tabindex="-1" id="due-issues-title">Due issues</h2></div>
    <div data-due-feedback role="status"></div><div data-due-drafts></div><div class="due-scroll${dueExpanded?' expanded':''}">${dueList(rows,today,true)}</div>
    <div data-due-notice>${dueListNotice(rows.length)}</div>`;
}
// An unrelated save can remove another editor's row from the due list.
const recoveredDrafts=new WeakMap();
function statusDraft(form){
  const selected=assignmentChanged(form)?form.elements.assignee_id.selectedOptions[0]:null;
  return {recovered:recoveredDrafts.get(form),assignee:selected?{value:selected.value,label:selected.text}:null,
    statusChanged:form.elements.status.value!==form.dataset.currentStatus,status:form.elements.status.value,comment:form.elements.comment.value,build:fixBuildChanged(form)?form.elements.fixed_in_build_version.value:null,files:stagedAttachments(form)};
}
function recoverDueDraft(section,form,id){
  const draft=statusDraft(form);
  const panel=document.createElement('div');
  panel.innerHTML=`<label>${esc(t('Unsent comment'))} · ${esc(code(id))} · ${esc(statusLabel(draft.status))}<textarea readonly></textarea></label>
    <span data-no-i18n>${draft.files.map(file=>esc(file.name)).join(', ')}</span>
    <button type="button" class="outline">${esc(t('Update status'))}</button>`;
  panel.querySelector('textarea').value=draft.comment;
  panel.querySelector('button').addEventListener('click',()=>{
    if(!busy)openIssue(id,[],false,null,{...draft,recovered:panel});
  });
  section.querySelector('[data-due-drafts]').append(panel);
  recoveredDrafts.set(form,panel);
}
function refreshDueSection(section) {
  const list=section.querySelector('.due-list'), today=localDateValue(Date.now()), rows=dueIssues(today);
  section.querySelector('.due-scroll')?.classList.toggle('expanded',dueExpanded);
  const notice=section.querySelector('[data-due-notice]');
  const focused=notice.contains(document.activeElement)?document.activeElement:null, before=new Set(list.children);
  const typing=list.contains(document.activeElement)?document.activeElement:null;
  const existing=new Map([...list.children].map(row=>[Number(row.dataset.dueId),row]));
  const wanted=new Set(rows.map(issue=>issue.id));
  for(const [id,row] of existing)if(!wanted.has(id)){
    const form=row.querySelector('form');
    // A background refresh never removes the row someone is editing. It goes on a later refresh,
    // once the editor is closed; saving it meanwhile reports any conflict.
    if(row.contains(typing) && row.querySelector('[data-due-editor][open]'))continue;
    if(statusDraftChanged(form))recoverDueDraft(section,form,id);
    row.remove();
  }
  // Keep existing editors and file selections when issues arrive or another row is saved.
  for(const [index,issue] of rows.entries()){
    const row=existing.get(issue.id), next=list.children[index];
    if(!row){
      if(next)next.insertAdjacentHTML('beforebegin',dueRow(issue,today,true,dueHidden(index)));
      else list.insertAdjacentHTML('beforeend',dueRow(issue,today,true,dueHidden(index)));
      translateTree(list.children[index]);
      continue;
    }
    const editor=row.querySelector('form');
    if(editor&&Number(editor.dataset.workflowRevision)!==workflowRevision()&&
      editor.dataset.version===String(issue.version)&&!statusDraftChanged(editor)){
      refreshStatusRule(editor,issue);
      syncStatusFields(editor);
      editor.dataset.workflowRevision=String(workflowRevision());
    }
    const attachments=String(issueAttachmentCount(issue));
    if(row.dataset.version!==String(issue.version)||row.dataset.attachments!==attachments||list.dataset.day!==today){
      row.firstElementChild.innerHTML=dueSummary(issue,today,true);
      row.dataset.version=issue.version;
      row.dataset.attachments=attachments;
      translateTree(row.firstElementChild);
    }
    if(row!==next)list.insertBefore(row,next??null);
    row.hidden=dueHidden(index);
  }
  list.dataset.day=today;
  // Moving a row takes focus from the field inside it. Give it back so typing continues there.
  if(typing?.isConnected && document.activeElement!==typing)typing.focus({preventScroll:true});
  notice.innerHTML=dueListNotice(rows.length);
  translateTree(notice);
  keepFocus(notice,focused,[...list.children].find(row=>!before.has(row)&&!row.hidden));
}
root.addEventListener('toggle',event=>{
  const editor=event.target;
  if(!editor.matches('[data-due-editor]')||!editor.open||editor.querySelector('form'))return;
  const issue=findIssue(Number(editor.closest('[data-due-id]').dataset.dueId));
  if(!issue)return;
  editor.insertAdjacentHTML('beforeend',statusForm(issue.status,issue));
  const form=editor.querySelector('form');
  translateTree(form);
  enableAttachments(form,videoMiB,count=>syncStatusSubmit(form,count),issue.files);
},true);
function showDueReminder(rows) {
  dueAlertPending=false;
  const extra=rows.length-duePreview, more=Boolean(workspaceLoad?.paged&&workspaceLoad.overview?.due.next);
  const rest=more?t('More due issues are listed under Due issues.'):extra>0?tf('{count} more due issues are listed under Due issues.',{count:extra}):'';
  modal('Issues due today',`${dueList(rows.slice(0,duePreview),localDateValue(Date.now()),false)}
    ${rest?`<p class="help due-modal-more" data-no-i18n>${esc(rest)}</p>`:''}
    <div class="due-modal-actions">${action('go-to-due-issues','Go to Due issues','primary')}</div>`,'due-modal');
}
function statusUpdateResult(result,id) {
  if(result?.id!==id||!Number.isSafeInteger(result.version)||result.version<1||
      typeof result.title!=='string'||typeof result.priority!=='string'||
      typeof result.status!=='string')return null;
  return normalizeIssue(result);
}
// Another member may have used a status this page has not seen, so read the workflow with the issue.
async function readStatusUpdate(id,epoch){
  const result=await api('issues/'+id+'?workflow=1');
  if(epoch!==accountEpoch)return null;
  if(applyWorkflow(result.workflow))updateWorkspacePanels();
  return statusUpdateResult(result,id);
}
function finishDueUpdate(form,issue,conflict) {
  const section=form.closest('[data-due-issues]');
  const active=form.isConnected, focused=active&&form.contains(document.activeElement);
  const editor=form.closest('[data-due-editor]');
  if(!conflict){
    recoveredDrafts.get(form)?.remove();
    form.remove();
  }
  updateWorkspacePanels();
  if(!active)return;
  const feedback=section.querySelector('[data-due-feedback]');
  setMessage(feedback,conflict?'warning':'success',t(conflict||'Status saved'));
  if(conflict&&form.isConnected){
    form.dataset.currentStatus=issue.status;
    form.dataset.version=issue.version;
    refreshStatusRule(form,issue);
    syncStatusFields(form);
  }else{
    editor.open=false;
    if(focused)(editor.isConnected?editor.querySelector('summary'):section.querySelector('h2')).focus();
  }
}
function maybeShowLoginAlert(){
  const dialog=root.querySelector('#modal');
  if(!me||!dialog||dialog.open||workspaceLoad?.issues==='loading')return;
  if(dueAlertPending){
    const rows=dueIssues();
    if(rows.length){showDueReminder(rows);return;}
    if(workspaceLoad?.issues==='ready')dueAlertPending=false;
  }
  if(!pendingFixSummary.length)return;
  const days=pendingFixSummary;
  pendingFixSummary=[];
  modal(usesFixed()?'Fixes to your reports':'Completed reports',`<div class="details"><p class="form-intro">Review the ${usesFixed()?'fixes':'completed work'} in My reports and close the issues when ready.</p>
    <ul>${days.map(({day,count})=>'<li>'+esc(tf(usesFixed()?(count===1?'1 issue fixed on {day} (UTC)':'{count} issues fixed on {day} (UTC)'):(count===1?'1 issue completed on {day} (UTC)':'{count} issues completed on {day} (UTC)'),{count,day}))+'</li>').join('')}</ul>
    <div class="actions">${action('nav-mine','My work','primary')}</div></div>`);
  const epoch=accountEpoch;
  void send('reporter-fixes/seen',{reporterId:me.id,days}).catch(error=>{if(accountEpoch===epoch)toast(error.message,'error');});
}
root.addEventListener('close',maybeShowLoginAlert,true);

function deadlineMessage(notice){
  if(!notice)return '';
  const key=notice.days===1?'Project deadline tomorrow ({date} UTC).':'Project deadline in {days} days ({date} UTC).';
  return '<p class="deadline-notice" data-message="warning">'+esc(tf(key,{days:notice.days,date:notice.deadline}))+'</p>';
}
function startLoginReminders(snapshot){
  if(!me||workspaceDeleteAt)return;
  pendingFixSummary=snapshot?.reporterId===me.id?snapshot.days:[];
  dueAlertPending=true;
  maybeShowLoginAlert();
  if(!isWorkspaceAdmin(me))return;
  healthReminder?.stop();
  healthReminder=scheduleHealthReminder({
    accountId:me.id,sessionExpires,
    canShow:()=>isWorkspaceAdmin(me) && !workspaceDeleteAt && !root.querySelector('#modal')?.open &&
      !(dueAlertPending && workspaceLoad?.issues!=='failed'),
    readReport:(isCurrent,deadlineOnly)=>api('project-health'+(deadlineOnly?'?view=deadline':''),{isCurrent}),
    updateDeadline:notice=>{
      if(page!=='health'||!healthReport)return;
      healthReport.deadlineNotice=notice;
      const target=root.querySelector('[data-health-deadline]');
      if(target)target.innerHTML=deadlineMessage(notice);
    },
    show:(notice,issues)=>modal('Project health',`<div class="details">${deadlineMessage(notice)}${issues?'<p data-message="warning">Some issues need attention.</p>':''}
      <div class="actions">${action('nav-health','View health report','primary')}</div></div>`),
  });
  if(page==='health' && healthReport)healthReminder.acknowledge(healthReport);
}

function updateHealthView(report){
  healthReport=report;
  if(!pageLoad)updateNavigationPanel();
}
async function refreshVisibleHealth(){
  if(page!=='health'||pageLoad)return;
  if(demo){updateHealthView(demoHealth(demo.state,issues));return;}
  const previous=healthReport, request=navigationRequest, epoch=accountEpoch;
  const isCurrent=()=>healthReport===previous && request===navigationRequest && epoch===accountEpoch;
  try {
    const report=await api('project-health',{isCurrent});
    if(isCurrent())updateHealthView(report);
  } catch(error){if(isCurrent())toast(error.message,'error');}
}
function healthView(){
  const {items,unresolvedDays,nextBefore}=healthReport;
  const rows=items.map(issue=>{
    const warnings=[];
    if(issue.inactiveAssignee)warnings.push(t('The assignee cannot sign in to work on this issue.'));
    if(issue.inactiveReporter)warnings.push(t('The reporter cannot sign in to verify and close this issue.'));
    if(issue.unresolvedAgeDays!==null)warnings.push(tf('Unresolved for {days} days',{days:issue.unresolvedAgeDays}));
    return `<li class="due-row"><div><button type="button" class="issue-link"${openIssueKeys} data-action="issue-${issue.id}">
      ${issueLabel(issue)}</button>
      <div class="due-meta">${status(issue.status)}</div><ul>${warnings.map(w=>'<li data-message="warning">'+esc(w)+'</li>').join('')}</ul></div></li>`;
  });
  return `<div class="page-heading"><div><h1>Project health</h1>
    <p>${esc(tf('Issues are flagged after {days} unresolved days.',{days:unresolvedDays}))}</p></div>${action('nav-health','Refresh report','outline')}</div>
    <div data-health-deadline role="status">${deadlineMessage(healthReport.deadlineNotice)}</div>
    <section class="panel health-warnings"><div class="panel-head"><h2>Issue warnings</h2></div>
    ${rows.length?`<ul class="due-list">${rows.join('')}</ul>`:'<p class="help" data-message="success">No issue warnings.</p>'}
    ${nextBefore?action('more-health','Show more issues','outline'):''}</section>`;
}

async function refresh(includeFixSummary=false){
  const epoch=++accountEpoch;
  workspaceLoad=null;
  const session=await api(includeFixSummary?'session?includeFixSummary=1':'session');
  if(epoch!==accountEpoch)return;
  backendBuild=session.build??null;
  passwordPolicy={...defaultPasswordPolicy,...session.passwordPolicy};
  dailyDigestsEnabled=session.dailyDigestsEnabled===true;
  developmentUpdates=session.developmentUpdates===true;
  viewsSupported=session.savedViews===true;
  knowledgeSupported=session.knowledge===true;
  knowledgeSharing=session.knowledgeSharing===true;
  knowledgeImport=session.knowledgeImport===true;
  knowledgeVisibility=session.knowledgeVisibility===true;
  knowledgeAttachments=session.knowledgeAttachments===true;
  homeSupported=Boolean(session.user)&&session.personalHome===true;
  requireReporterVerification=session.requireReporterVerification;
  reporterPasswordSetup=session.reporterPasswordSetup===true;
  requestEmailVerification=session.requestEmailVerification===true;
  const code=session.workspace?.code??workspaceCode;
  if(session.user && (session.user.workspace || 'uat') !== code) throw Error('Workspace mismatch.');
  if(session.workspace?.isDefaultWorkspace)defaultWorkspaceCode=code;
  setWorkspaceCode(session.workspace?.code);
  if(accounts.useLatest(code))return refresh(includeFixSummary);
  accounts.accept(session,code);
  const resolvedWorkspaceName=session.workspace?.name||workspaceCode;
  workspaceDeleteAt=session.workspace?.deleteAt??null;
  workspaceLifecycleId=session.workspace?.lifecycleId??null;
  if(workspaceDeleteAt){
    clearAccount();
    me=session.user;
    setLocale(me?.locale??null);
    workspaceName=resolvedWorkspaceName;
    workspaceMissing=false;sessionError='';
    return;
  }
  if(session.user){
    const first=session.pagedIssueViews?null:await issuePage();
    if(epoch!==accountEpoch)return;
    otherWorkspaces=session.workspace?.otherWorkspaces??[];
    me=session.user;sessionExpires=session.sessionExpires;
    knowledgeInbox.connect(knowledgeSupported?session.knowledgeUnread:undefined);
    isFirstAdmin=session.firstAdmin===true;adminHandover=session.adminHandover??null;
    setLocale(me.locale);
    videoMiB=session.workspace?.videoMiB??defaultVideoMiB;
    feedbackVideoMiB=session.workspace?.feedbackVideoMiB;
    workspaceName=resolvedWorkspaceName;
    issues=first?(first.legacy?first.items:sortIssues(first.items)):[];
    events=[];
    const load=workspaceLoad={paged:!first,before:first?.nextBefore,issues:first?.nextBefore===null?'ready':'loading',activity:'loading'};
    syncStatuses(session.workspace?.statuses??defaultStatuses,session.workspace??{});
    if(load.paged){
      void refreshDashboard(load);
      if(Object.hasOwn(issueViews,page))startIssueSearch();
    }else if(load.issues==='loading')void finishIssues(load);
    void refreshActivity(load);
  }else {
    clearAccount();
    workspaceName=resolvedWorkspaceName;
    await enterDemo();
  }
  workspaceMissing = !session.user && !isDefaultProject(workspaceCode) && session.workspace === null;
  sessionError='';
  if(includeFixSummary && session.user)return {reporterId:session.user.id,days:session.fixSummary??[]};
}
function nav(id,label,icon){return `<button class="navitem ${page===id?'active':''}" data-action="nav-${id}"${hint('nav-'+id)} ${page===id?'aria-current="page"':''}>${ic(icon,19)}<span>${label}</span>${id==='issues'?' <small data-issue-total>'+(workspaceLoad&&workspaceLoad.issues!=='ready'?'':issueCount())+'</small>':''}</button>`;}
const dialogAndToast = '<dialog id="modal"></dialog><div class="toast" role="status"></div>';
function startDashboardUpdates(){
  stopUpdates?.();stopUpdates=null;
  const panel=root.querySelector('[data-development-updates]'),epoch=accountEpoch;
  if(panel&&me&&developmentUpdates)stopUpdates=watchUpdates(panel,api,esc,()=>epoch===accountEpoch,code);
}
function render(){
  releaseIssueResources();
  modalRevision++;
  // The Recent issues list belongs to the dialog this removes. Its rows would hide newer ones.
  if(workspaceLoad?.list?.view==='overview')workspaceLoad.list=null;
  renderPage();
  knowledgeInbox.mount();
  const library=root.querySelector('[data-knowledge]');
  if(library)void knowledge.show(library,knowledgePage);
  startDashboardUpdates();
  if(me && me.id===accounts.id)displayAccount();
}
function renderPage(){
  if (workspaceMissing) {
    const title = tf('Workspace ‘{code}’ was not found', {code: workspaceCode});
    root.innerHTML = `<main class="workspace-missing panel">
      <h1 data-message="error">${esc(title)}</h1>
      <div class="actions"><a class="outline" href="/">Back to home</a>
      ${action('switch-workspace','Open another workspace','primary')}
      ${action('free-signup','Create free workspace','text-btn')}</div>
    </main>${dialogAndToast}`;
    translateTree(root);
    document.title = title;
    return;
  }
  if(workspaceDeleteAt){
    const expired=workspaceDeleteAt<=Date.now();
    root.innerHTML=`<main class="workspace-missing panel"><h1 data-no-i18n>${esc(displayWorkspaceName())}</h1>
      <h2>Archived project</h2>${archiveDeadline(workspaceDeleteAt)}
      <div class="actions" data-lifecycle-id="${esc(workspaceLifecycleId??'')}">${expired?'':me?projectLifecycleControls(workspaceCode,{status:'Archive'}):action('admin','Administrator sign in','primary')}
      ${me?action('account-security','Account security','outline')+action('archived-tokens','Your API access tokens','outline')+action('logout','Sign out','outline'):''}</div></main>${dialogAndToast}`;
    translateTree(root);document.title=t('Issue tracker');return;
  }
  const name=page==='home'?'Home':page==='health'?'Project health':[...workspaceNav,...adminNav].find(n=>n[0]===page)?.[1]||(page==='workspaces'?'Site management':'Overview');
  const breadcrumb=rosterProject
    ? action('back-to-site-management','Site management','crumb-parent desktop-crumb')+ic('chev',12)+'<strong aria-current="page">Manage members</strong>'
    : `<strong aria-current="page">${name}</strong>`;
const workspaceCard=`<span class="space-logo">${esc(workspaceCode[0].toUpperCase())}</span><span><b data-no-i18n>${esc(projectLabel())}</b><small>${me?'Workspace':isDefaultProject(workspaceCode)?'Sample workspace':'Project sign-in'}</small></span>`;
const workspaceCardElement=me && otherWorkspaces.length
  ? `<details class="workspace-switcher"><summary class="space">${workspaceCard}${ic('chev',14)}</summary>
      <nav aria-label="${esc(t('Open another workspace'))}">${otherWorkspaces.map(project=>
        `<button type="button" data-no-i18n data-action="open-project-${project.id}"><b>${esc(displayWorkspaceName(project.name,project.code))}</b><small>${esc(project.code)}</small></button>`).join('')}
      </nav></details>`
  : me ? `<button type="button" class="space" data-action="switch-workspace" aria-label="${esc(t('Open another workspace'))}">${workspaceCard}${ic('chev',14)}</button>`
  : !me&&!isDefaultProject(workspaceCode)?`<button type="button" class="space" data-action="login" aria-label="${esc(tf('Sign in to {workspace}',{workspace:displayWorkspaceName()}))}">${workspaceCard}</button>`:`<div class="space">${workspaceCard}</div>`;
root.innerHTML=`<div class="shell${demo?' demo-shell':''}"><aside class="sidebar" id="workspace-navigation"><a class="brand" href="/">${brand}<span>Issue tracker</span></a>${workspaceCardElement}${homeSupported?`<nav class="home-nav" aria-label="Home">${nav('home','Home','home')}</nav>`:''}<p class="section-label">Workspace</p><nav aria-label="Workspace">${workspaceNav.filter(([id])=>id!=='knowledge'||canUseKnowledge()).map(n=>nav(...n)).join('')}${participant()?nav('health','Project health','activity'):''}</nav><p class="section-label second">Administration</p><nav aria-label="Administration">${adminNav.map(n=>nav(...n)).join('')}${owner()?nav('workspaces','Site management','layers'):''}${projectEditor()?action('workspace-settings','Project settings','navitem','key'):''}${me?action('settings','Settings','navitem','settings'):''}${me?action('account-security','Account security','navitem','user'):''}${me?action('switch-workspace','Open another workspace','navitem','arrow'):''}</nav>
${me?action('feedback','Improve Issue-tracker','navitem feedback-link','sparkles'):''}<div class="side-foot"><div class="avatar">${me?esc(initial(me.name)):ic('user',18)}</div><div class="profile"><b data-no-i18n>${esc(me?.name||t('Guest user'))}</b><small>${me?esc(roleLabel(me.role)):demo?'Interactive demo':'Workspace preview'}</small></div><button class="iconbtn" aria-label="${me?'Sign out':'Sign in'}" data-action="${me?'logout':'login'}">${ic('logout',17)}</button></div>${buildFooter()}</aside><div class="menu-backdrop" aria-hidden="true"></div><div class="main"><header><div class="crumb"><button class="mobilemenu iconbtn" data-action="menu" aria-label="Toggle menu" aria-controls="workspace-navigation" aria-expanded="false">${ic('menu')}</button>${ic('board',17)}<span class="desktop-crumb">Workspace</span><a class="mobilebrand" href="/">${brand}Issue tracker</a>${ic('chev',12)}${breadcrumb}</div><div class="topright">${demo&&page==='overview'?'':reportButton(true)}<button class="iconbtn shortcut-trigger" data-action="shortcuts" aria-label="Keyboard shortcuts"${hint('shortcuts')}>?</button><span class="today">${ic('calendar',15)} ${date(Date.now(),{month:'short',day:'numeric',year:'numeric'})}</span>${me?'':'<button class="sign-btn" data-action="login">Sign in '+ic('arrow',14)+'</button>'}</div></header><main>${demo&&!demo.persistent?'<p class="error" role="status" data-message="warning">Browser storage is unavailable. Changes last only until you reload this page.</p>':''}${sessionError?'<p class="error" role="alert" data-message="error">'+esc(sessionError)+' <button data-action="retry">Retry</button></p>':''}${handoverNotice()}${page==='overview'?dashboard():page==='knowledge'?'<div data-knowledge></div>':page==='api'?apiView():['home','health','reviews','users','workspaces'].includes(page)?navigationPanel():issueView()}</main></div></div>${dialogAndToast}`;
translateTree(root);bindTrafficPanel();syncPickers();syncSelection();if(selecting)void loadBulkAssignees();document.title=t('Issue tracker');watchMoreIssues();}

function handoverNotice(){
  if(!adminHandover || adminHandover.expires<=Date.now())return '';
  return `<div class="handover-notice" role="status" data-message="info"><span data-no-i18n>${
    esc(tf('You have been asked to take over from {name} as the first project administrator.',{name:adminHandover.name}))}</span>
    ${action('review-handover','Review request','outline')}</div>`;
}
function displayAccount(){
  document.title=me.name+' · '+t('Issue tracker');
  const target=root.querySelector('.topright,.workspace-missing .actions');
  target.insertAdjacentHTML('beforeend',`<button class="account-menu" type="button" data-action="accounts" aria-haspopup="dialog"
    aria-label="${esc(t('Accounts')+' · '+me.name+' · '+me.email)}" title="${esc(me.email)}">
    <span class="avatar" data-no-i18n>${esc(initial(me.name))}</span><b data-no-i18n>${esc(me.name)}</b>${ic('chev',12)}</button>`);
}
function accountMenu(){
  modal('Accounts',`<div class="details account-options">
    <div class="account-identity" data-no-i18n><b>${esc(me.name)}</b><span>${esc(me.email)}</span></div>
    <a class="primary" data-action="dismiss" href="${esc(workspaceUrl('/login'))}?account=new" target="_blank" rel="noopener">
      ${ic('plus',16)}<span>Sign in with another account</span></a>
    <p class="help">A new tab opens in this workspace. This tab stays signed in.</p>
    ${action('account-security','Account security','outline','user')}
    ${action('logout','Sign out','outline','logout')}
    ${action('confirm-logout-browser','Sign out all accounts on this browser','text-btn')}</div>`);
}
function chooseAccount(){
  modal('Choose an account',`<div class="details account-options">
    <p data-no-i18n>${esc(displayWorkspaceName())}</p>
    ${accounts.choices.map(u=>`<button type="button" class="outline account-choice" data-action="choose-account-${u.id}">
      <span class="avatar" data-no-i18n>${esc(initial(u.name))}</span>
      <span class="account-identity" data-no-i18n><b>${esc(u.name)}</b><span>${esc(u.email)}</span></span>
      ${ic('arrow',16)}</button>`).join('')}
    ${action('add-account','Sign in with another account','text-btn','plus')}</div>`);
}
function buildFooter(){
  const label=buildLabel(frontendBuild,backendBuild);
  return label?`<p class="build-label${label.differ?' differ':''}" data-no-i18n title="${esc(label.title)}">${esc(label.text)}</p>`:'';
}
function openReview(review, savedMessage) {
  reviews=[review,...reviews.filter(r=>r.id!==review.id)].sort((a,b)=>b.id-a.id);
  expandedReview=review.id;
  render();
  if(savedMessage)toast(savedMessage);
  else toast('Opened the saved daily review.','info');
}
function waitForDailyReview(day) {
  modal('AI project reviews',`<p class="details" data-message="info" data-pending-review role="status">A teammate is generating the review. It will open here when ready.</p>`);
  const status=document.querySelector('[data-pending-review]');
  const visible=()=>status.isConnected && status.closest('dialog').open;
  async function poll() {
    if(!visible()) return;
    try {
      const state=await api('project-reviews/daily?day='+encodeURIComponent(day));
      if(!visible()) return;
      if(state.review) openReview(state.review);
      else if(state.pending) setTimeout(poll,2000);
      else setMessage(status,'error',t('The review could not be completed. Please try again.'));
    } catch(error) {if(visible()) setMessage(status,'error',t(error.message));}
  }
  setTimeout(poll,2000);
}
// One home page for work and private projects: every project, and every open issue that waits on you.
const homeProject=id=>personalHome?.projects.find(project=>project.id===id);
function homeView(){
  const {projects,issues,total}=personalHome, today=localDateValue(Date.now());
  const cards=projects.map(project=>{
    const name=displayWorkspaceName(project.name,project.code);
    return `<li class="home-project">
      <button type="button" class="home-project-open" data-action="home-project-${project.id}"><b data-no-i18n>${esc(name)}</b>
        <small data-no-i18n>${esc(project.code)} · ${esc(t(project.admin?'Administrator':'Member'))}</small></button>
      <p data-no-i18n>${esc(project.open?tf('{count} open for you',{count:project.open}):t('Nothing open for you'))}${
        project.overdue?` · <span class="home-overdue">${esc(tf('{count} overdue',{count:project.overdue}))}</span>`:''}</p>
      <button type="button" class="text-btn" data-action="home-invite-${project.id}" aria-label="${esc(tf('Invite people to {name}',{name}))}">Invite people</button></li>`;
  }).join('');
  const rows=issues.map(issue=>{
    const project=homeProject(issue.account);
    const role=t(issue.assigned?'Assigned to you':'Reported by you');
    const due=issue.due_date?(issue.due_date<today?'Overdue':issue.due_date===today?'Due today':'Due by'):'';
    return `<li class="due-row"><button type="button" class="issue-link" data-action="home-issue-${issue.account}-${issue.number}">
        <small data-no-i18n>${esc(code(issue.number,project.code))}</small><b data-no-i18n>${esc(issue.title)}</b></button>
      <div class="due-meta"><span data-no-i18n>${esc(displayWorkspaceName(project.name,project.code))}</span><span data-no-i18n>${esc(role)}</span>
        ${due?`<span class="${due==='Overdue'?'home-overdue':''}">${due}</span><span data-no-i18n>${esc(dueBy(issue))}</span>`:''}${status(issue.status,project)}</div></li>`;
  }).join('');
  return `<div class="page-heading"><div><h1>Home</h1><p>All your projects and open issues in one place.</p></div>
      <div class="actions">${action('home-new-project','New project','primary','plus')}</div></div>
    <section class="panel home-projects" aria-labelledby="home-projects-title">
      <div class="panel-head"><div class="title-row"><h2 id="home-projects-title">Your projects</h2><span class="count">${projects.length}</span></div></div>
      <ul class="home-project-list">${cards}</ul>
      <div class="home-missing"><p class="help">Missing a project? Sign in to it once in this browser and it appears here.</p>
        <div class="actions">${action('switch-workspace','Open another workspace','outline')}${action('home-project-links','Email me my project links','outline')}</div></div>
    </section>
    <section class="panel home-issues" aria-labelledby="home-issues-title">
      <div class="panel-head"><div class="title-row"><h2 id="home-issues-title">Issues you’re tracking</h2><span class="count">${total}</span></div></div>
      ${rows?`<ul class="due-list">${rows}</ul>`:'<p class="help">Nothing is waiting on you. Issues you report or are assigned appear here until they are resolved.</p>'}
      ${total>issues.length?`<p class="help" data-no-i18n>${esc(tf('Showing the first {shown} of {total}. Open a project to see the rest.',{shown:issues.length,total}))}</p>`:''}
    </section>`;
}
async function refreshHome(){
  const epoch=accountEpoch, request=navigationRequest;
  const isCurrent=()=>page==='home'&&!pageLoad&&epoch===accountEpoch&&request===navigationRequest;
  try{
    const home=await api('home?today='+localDateValue(Date.now()),{isCurrent});
    if(!isCurrent())return;
    personalHome=home;
    updateNavigationPanel();
  }catch{ /* The saved change is already confirmed. The next visit reads the list again. */ }
}
// Other projects open as full pages, because each has its own account, language and settings.
function openHomeProject(id,path,search=''){
  const project=homeProject(id);
  if(!project)throw Error('Your account changed. Sign in again.');
  accounts.selectWorkspace(project.code,project.id);
  location.assign(workspaceUrl(path,project.code)+search);
}
function reviewsView() {
  const cards=reviews.map(review=>{
    const when=new Date(review.created);
    const timestamp=when.toLocaleString(locale(),{dateStyle:'medium',timeStyle:'short'});
    const section=(label,value)=>`<div><h3>${label}</h3><p data-no-i18n>${esc(value)}</p></div>`;
    return `<details class="review-card" ${expandedReview===review.id?'open':''}>
      <summary><span><time datetime="${when.toISOString()}">${esc(timestamp)}</time><small data-no-i18n>${esc(review.author)}</small></span>
      <span class="review-count">${esc(tf('{count} issues',{count:review.snapshot.total}))} ${ic('down',16)}</span></summary>
      <div class="review-body">${review.context?section('Project context',review.context):''}
      ${section('Project health',review.report.health)}${section('Progress',review.report.progress)}
      ${section('Recommended actions',review.report.recommendations)}</div></details>`;
  }).join('');
  return `<div class="page-heading"><div><h1>AI project reviews</h1><p>${demo?'Explore example reviews of fictional issues. Try a sample scenario to add a review.':publicSample()?'Explore example reviews of fictional issues. Try a sample scenario to add a review in this tab.':'Track project health, progress and recommended actions over time.'}</p></div>
    <div class="actions">${canExport()?action('export-stats','Export statistics','outline','download'):''}
    ${action('new-review','Generate review','primary','plus')}</div></div>
    <section class="panel review-log"><div class="panel-head"><h2>Review log</h2></div>
    ${cards||`<div class="empty token-empty">${ic('activity',28)}<h3>No reviews yet</h3><p>Generate a review to save the first assessment for your team.</p></div>`}
    ${nextReview?action('more-reviews','Show older reviews','outline'):''}</section>`;
}
function summaryButton(action,label,count){
  const name=tf('View {count} {label}',{count,label:t(label)});
  return `<button type="button" class="summary-count" data-action="${action}" aria-label="${esc(name)}"><strong>${count}</strong></button>`;
}
function projectSummary(){
  let summary=workspaceLoad?.overview;
  if(!workspaceLoad?.paged){
    const priorityCounts=Object.fromEntries(priorities.map(p=>[p,issues.filter(i=>i.priority===p).length]));
    const unresolvedWithoutDueDate=issues.filter(i=>!i.due_date&&!['Fixed','Closed'].includes(i.status)).length;
    summary={priorityCounts,unresolvedWithoutDueDate};
  }
  // Older dashboard responses only contain a subset of issues.
  if(!summary?.priorityCounts)return '';
  return `<div class="panel project-summary">
    <div><span>Unresolved without a due date</span>${summaryButton('metric-undated','Unresolved without a due date',summary.unresolvedWithoutDueDate)}</div>
    <div><span>All issues by priority</span><div class="priority-totals">${priorities.map(p=>
      `<span class="pri ${slug(p)}"><i></i>${esc(t(p))} ${summaryButton('metric-priority-'+p,p,summary.priorityCounts[p])}</span>`).join('')}</div></div>
  </div>`;
}
// New reports take the first status of the list. Issues still Open after a list change wait for work too.
const openStatuses=()=>states.filter((s,i)=>i===0||s==='Open');
const activeStatuses=()=>states.filter(s=>!resolvedStatuses.includes(s)&&!openStatuses().includes(s));
// Issues waiting for an answer count as active work, so the card says how many of them there are.
function activeNote(){
  const waiting=activeStatuses().includes(clarificationStatus)?statusCount(clarificationStatus):0;
  if(!waiting)return 'Between open and resolved';
  return esc(waiting===1?t('1 needs clarification'):tf('{count} need clarification',{count:waiting}));
}
function metrics(){const total=issueCount(),open=openStatuses().reduce((n,s)=>n+statusCount(s),0),done=statusCount('Fixed')+statusCount('Closed'),prog=total-open-done;
const custom=activeStatuses().some(s=>s!=='In progress');
const cards=[['Total issues',total,'layers','#8656b5','#f0e9f7','All reported issues','metric-all'],['Open issues',open,'circle','#5d81c4','#eaf0fb','Awaiting work',openStatuses().length===1?'filter-0':'metric-open'],[custom?'Active work':'In progress',prog,'clock','#bb852f','#fbf1dc',custom?activeNote():'Currently being worked on',!custom&&states[1]==='In progress'?'filter-1':'metric-progress'],['Resolved',done,'check','#348b72','#e4f3ed',usesFixed()?'Fixed and closed':'Completed and closed','metric-resolved']];
return `<div class="metrics">${cards.map(([label,n,icon,color,bg,note,cardAction])=>`<div class="metric"><div class="metric-top"><span>${label}</span><i style="color:${color};background:${bg}">${ic(icon,19)}</i></div><button type="button" class="metric-count" data-action="${cardAction}" aria-label="${esc(tf('View {count} {label}',{count:n,label:t(label)}))}"><strong>${n}</strong></button><small>${note}</small></div>`).join('')}</div>${projectSummary()}`;}
function recentIssues(){
  const loading=workspaceLoad&&workspaceLoad.issues!=='ready';
  return '<div class="panel-head"><div class="title-row"><h2>Recent issues</h2>'+
    (loading?'':'<span class="count">'+issueCount()+'</span>')+'</div><div class="actions">'+
    action('nav-issues','View all','text-btn')+reportButton()+
    '</div></div>'+(workspaceLoad?.paged&&loading?loadNotice('issues'):table(workspaceLoad?.overview?.recent??issues.slice(0,5)));
}
function overviewTitle(){
  return projectLabel()===t('UAT workspace')&&isDefaultProject(workspaceCode)?t('UAT workspace overview'):tf('{workspace} overview',{workspace:projectLabel()});
}
function overviewHero(){
  const title=overviewTitle();
  if(!demo)return `<section class="hero"><div class="hero-info"><h1>${esc(title)}</h1><p>See what’s open, what’s been resolved, and which issues are due.</p>${isDefaultProject(workspaceCode)?action('free-signup','Create free workspace','free-signup-btn'):''}</div>${artwork}</section>`;
  return `<section class="hero demo-hero">
    <div class="hero-info">
      <div class="eyebrow"><i></i>Interactive demo</div>
      <h1>${esc(title)}</h1>
      <p>Report and assign issues without signing in.${demo.persistent?' <span>Changes stay in this browser.</span>':''}</p>
      <div class="actions">${reportButton()}${action('free-signup','Create free workspace','free-signup-btn','arrow')}</div>
    </div>
    <div class="demo-examples" data-examples>${demoExamples()}</div>
  </section>`;
}
function demoExamples(){
  return `<div class="example-heading"><h2>Explore sample issues</h2>
    <button type="button" data-action="watch-demo" aria-haspopup="dialog">${ic('play',13)}Watch tour <span dir="ltr">0:20</span></button>
  </div><div class="example-list">${[61,59,58].map(id=>{
    const issue=findIssue(id), [cover,extra]=sampleMedia[id];
    const length=extra.endsWith('.mp4')?(id===61?'0:05':'0:06'):null;
    const title=issueText(issue,'title');
    const label=tf(length?'Play video for {title}':'View screenshots for {title}',{title});
    return `<div class="example-card">
      <button type="button" class="example-cover" data-action="preview-sample-${id}" aria-label="${esc(label)}" aria-haspopup="dialog">
        <img src="/demo/${cover}" alt="" width="240" height="150">
        <span class="example-count">${length?ic('play',12)+length:ic('images',13)+'2'}</span>
      </button>
      <button type="button" class="example-title" data-action="issue-${id}" aria-haspopup="dialog"><b data-no-i18n>${esc(title)}</b></button>
    </div>`;
  }).join('')}</div>`;
}
function dashboard(){return `${overviewHero()}${me?'<section class="panel wf-inbox" data-development-updates hidden></section>':''}${participant()?`<section class="panel due-panel" aria-labelledby="due-issues-title" data-due-issues${demo&&!dueIssues().length?' hidden':''}>${dueSection()}</section>`:''}<div data-workspace-metrics>${workspaceLoad&&workspaceLoad.issues!=='ready'?loadNotice('issues'):metrics()}</div>${canExport()?'<div class="report-tools">'+action('export-stats','Export statistics','outline','download')+'</div>':''}<div class="charts"><section class="panel trend"><div class="panel-head"><div><h2>Issue activity</h2><p>Reported and resolved issues over time</p></div><select id="range" aria-label="Activity period">${[7,14,30].map(d=>`<option value="${d}" ${range===d?'selected':''}>${esc(tf('Last {days} days',{days:d}))}</option>`).join('')}</select></div><div data-workspace-activity>${activityPanel()}</div><div class="chart-legend"><span><i class="dot" style="--c:#9863c3"></i>Reported</span><span><i class="dot" style="--c:#69b69d"></i>Resolved</span></div></section><section class="panel breakdown"><div class="panel-head"><div><h2>Status breakdown</h2><p>Issues by current status</p></div></div><div data-workspace-breakdown>${workspaceLoad&&workspaceLoad.issues!=='ready'?'':donut()}</div></section></div><section class="panel recent" data-recent-issues>${recentIssues()}</section>`;}
function donut(){let sum=0,total=issueCount();const nums=states.map(statusCount);
const stops=nums.map((n,i)=>{const start=sum;sum+=total?100*n/total:0;return statusColor(states[i])+' '+start+'% '+sum+'%';}).join(',');
return `<div class="donut-area"><div class="donut-wrap"><div class="donut" tabindex="0" role="img" data-values="${nums.join(',')}" aria-label="${esc(nums.map((n,i)=>statusLabel(states[i])+' '+n).join(', '))}" style="background:${total?'conic-gradient('+stops+')':'#eeeaf1'}"><div><b>${total}</b><small>Total issues</small></div></div><div class="graph-tooltip" role="status" hidden></div></div><div class="break-legend">${states.map((s,i)=>`<button data-action="filter-${i}"><i class="dot" style="--c:${statusColor(s)}"></i><span data-no-i18n>${esc(statusLabel(s))}</span><b>${nums[i]}</b></button>`).join('')}</div></div>`;}
function chart(){const end=new Date();end.setUTCHours(0,0,0,0);const start=+end-(range-1)*86400000;const a=Array(range).fill(0),b=[...a];const add=(arr,t,n=1)=>{const i=Math.floor((t-start)/86400000);if(i>=0&&i<range)arr[i]+=n;};if(workspaceLoad?.paged)workspaceLoad.overview?.reported.forEach(i=>add(a,i.created,i.n));else issues.forEach(i=>add(a,i.created));const last=new Map();events.filter(e=>!e.kind||e.kind==='status').sort((x,y)=>x.created-y.created||x.version-y.version).forEach(e=>{if(Number.isInteger(e.resolutions)){add(b,e.created,e.resolutions);return;}if(['Fixed','Closed'].includes(e.status)&&!['Fixed','Closed'].includes(last.get(e.issue_id)))add(b,e.created);last.set(e.issue_id,e.status);});
const max=Math.max(4,Math.ceil(Math.max(...a,...b)/4)*4),y=n=>125-110*n/max;
// The y-axis labels end 15 units before the plot. Widen that gutter for the top label, at about 6.5 units a digit, so three or more digits are not clipped at the chart's left edge.
const digits=String(max).length,plotLeft=digits<3?28:Math.ceil(digits*6.5)+17,plotWidth=532-plotLeft,x=i=>plotLeft+i*plotWidth/(range-1);
function line(arr){return arr.map((v,i)=>{if(!i)return 'M'+x(i)+','+y(v);const mid=(x(i)+x(i-1))/2;return 'C'+mid+','+y(arr[i-1])+' '+mid+','+y(v)+' '+x(i)+','+y(v);}).join(' ');}
const step=plotWidth/(range-1),slots=a.map((reported,i)=>{const day=date(start+i*86400000,{month:'short',day:'numeric',timeZone:'UTC'}),left=i?x(i)-step/2:plotLeft-13,right=i===range-1?545:x(i)+step/2;
return `<g class="chart-slot"><line class="chart-guide" x1="${x(i)}" x2="${x(i)}" y1="15" y2="125"/><circle class="chart-focus reported" cx="${x(i)}" cy="${y(reported)}" r="4"/><circle class="chart-focus resolved" cx="${x(i)}" cy="${y(b[i])}" r="4"/><rect class="chart-hover" x="${left}" y="10" width="${right-left}" height="120" tabindex="0" role="img" aria-label="${esc(tf('{date}: {reported} reported, {resolved} resolved',{date:day,reported,resolved:b[i]}))}" data-date="${day}" data-reported="${reported}" data-resolved="${b[i]}"/></g>`;}).join('');
// The plot stretches to fill its box, so the axis labels are HTML placed over it: SVG text would be squeezed on narrow screens.
const at=(value,size)=>(value/size*100).toFixed(2)+'%';
const yLabels=[0,1,2,3,4].map(i=>`<span class="chart-y" style="top:${at(y(max*i/4),155)};right:calc(100% - ${at(plotLeft-15,550)})">${max*i/4}</span>`).join('');
const xLabels=a.map((v,i)=>i%Math.ceil(range/7)===0?`<span class="chart-x" style="left:${at(x(i),550)}">${date(start+i*86400000,{month:'short',day:'numeric',timeZone:'UTC'})}</span>`:'').join('');
return `<div class="chart-wrap"><div class="chart-plot"><svg class="chart" viewBox="0 0 550 155" preserveAspectRatio="none" role="img" aria-label="${esc(tf('Daily reported issues: {reported}. Daily resolutions: {resolved}.',{reported:a.join(', '),resolved:b.join(', ')}))}"><defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ab77cf" stop-opacity=".24"/><stop offset="1" stop-color="#ab77cf" stop-opacity=".025"/></linearGradient></defs>${[0,1,2,3,4].map(i=>`<path d="M${plotLeft} ${y(max*i/4)}H533" stroke="#e8e4ed" stroke-dasharray="3 4"/>`).join('')}<path d="${line(a)} L532 125H${plotLeft}Z" fill="url(#fade)"/><path d="${line(a)}" stroke="#9561bd" stroke-width="2.8" fill="none"/><path d="${line(b)}" stroke="#62ab92" stroke-width="2.4" fill="none"/>${a.map((v,i)=>i%Math.ceil(range/7)===0?`<circle cx="${x(i)}" cy="${y(v)}" r="3.1" fill="white" stroke="#9561bd" stroke-width="1.8"/>`:'').join('')}${slots}</svg><div class="chart-labels" aria-hidden="true" data-no-i18n>${yLabels}${xLabels}</div></div><div class="graph-tooltip" role="status" hidden></div></div>`;}
const status=(s,workflow=activeWorkflow)=>`<span data-no-i18n class="pill ${coreStatuses.includes(s)?slug(s):'in-progress'}"><i></i>${esc(statusLabel(s,workflow))}</span>`;
// The row strings of the latest table() call, so updateResults() can tell when rows were only added.
let lastTableRows=null;
const issueTableEnd='</tbody></table></div>';
const issueRow=i=>'<tr role="row">'+[
  `<td role="cell">${selecting?selectBox(i):''}<button class="issue-link"${openIssueKeys} data-action="issue-${i.id}">${issueLabel(i)}</button></td>`,
  `<td role="cell">${status(i.status)}</td>`,
  `<td role="cell"><span class="pri ${esc(slug(i.priority))}"><i></i>${esc(i.priority)}</span></td>`,
  `<td role="cell" data-label="${esc(t('Reporter'))}"><span class="reporter"><i class="person c${i.reporter_id%4}">${esc(initial(i.reporter))}</i>${esc(displayPerson(i.reporter))}</span></td>`,
  `<td role="cell" data-label="${esc(t('Assignee'))}" ${i.assignee?'data-no-i18n':''}>${esc(displayPerson(i.assignee)||'Unassigned')}</td>`,
  `<td role="cell" data-label="${esc(t('Due by'))}" class="muted" data-no-i18n>${esc(dueBy(i))}</td>`,
  `<td role="cell" data-label="${esc(t('Reported'))}" class="muted" data-no-i18n>${date(i.created)}</td>`,
].join('')+'</tr>';
function table(rows){
  lastTableRows=null;
  if(!rows.length)return `<div class="empty">${ic('issues',28)}<h3>No issues found</h3>${q||Object.values(filters).some(value=>Array.isArray(value)?value.length:value)?`<p>Adjust the search or filters.</p>${action('clear-filters','Clear filters','outline')}`:'<p>Reported issues will appear here.</p>'}</div>`;
  const columns=['Issue','Status','Priority','Reporter','Assignee','Due by','Reported'];
  lastTableRows=rows.map(issueRow);
  return `<div class="table-scroll"><table class="issue-table${selecting?' selecting':''}" role="table">
    <thead role="rowgroup"><tr role="row">${columns.map(label=>`<th role="columnheader" scope="col">${label}</th>`).join('')}</tr></thead>
    <tbody role="rowgroup">${lastTableRows.join('')}${issueTableEnd}`;
}
function workAreaFilterOptions(){
  const names=new Set(workspaceLoad?.areas?.[page]?.items??[]);
  for(const issue of issues){
    if(issue.area && (page!=='mine'||issue.reporter_id===participant()?.id))names.add(issue.area);
  }
  for(const area of filters.area)names.add(area);
  const areas=[...names];
  const options=areas.map(area=>({area,label:workAreaLabel(area,areas)}))
    .sort((a,b)=>a.label.localeCompare(b.label,locale()))
    .map(({area,label})=>`<label data-no-i18n><input type="checkbox" value="${esc(area)}">${esc(label)}</label>`);
  const more=workspaceLoad?.areas?.[page]?.next?'<button type="button" class="text-btn" data-more-areas>'+esc(t('Show more work areas'))+'</button>':'';
  return options.join('')+more;
}
function issuePeople(){
  if(workspaceLoad?.people)return workspaceLoad.people;
  const people=new Map();
  for(const issue of issues){
    if(issue.reporter)people.set('r'+issue.reporter_id,{role:'reporter',id:issue.reporter_id,name:displayPerson(issue.reporter)});
    if(issue.assignee)people.set('a'+issue.assignee_id,{role:'assignment',id:issue.assignee_id,name:displayPerson(issue.assignee)});
  }
  return [...people.values()];
}
function peopleChoices(key){
  const names=new Map();
  for(const {id,role,name} of issuePeople()){
    if(role===key && !(role==='assignment'&&id===participant()?.id))names.set(String(id),name);
  }
  // A selected person can disappear from the list after their last issue is reassigned.
  for(const id of filters[key])if(!names.has(id)&&/^\d+$/.test(id))names.set(id,'#'+id);
  return [...names].sort((a,b)=>a[1].localeCompare(b[1],locale())).map(([id,name])=>
    `<label data-no-i18n><input type="checkbox" value="${esc(id)}">${esc(name)}</label>`).join('');
}
function refreshPeopleChoices(){
  for(const choices of root.querySelectorAll('[data-people-choices]')){
    const focused=choices.contains(document.activeElement)?document.activeElement:null;
    const picker=choices.closest('.filter-picker');
    choices.innerHTML=peopleChoices(picker.dataset.filter);
    syncPicker(picker);
    if(focused)([...choices.querySelectorAll('input')].find(box=>box.value===focused.value)||picker.querySelector('button')).focus();
  }
  const field=root.querySelector('#query');
  // Names can arrive after the text was typed. A list closed with Escape or by choosing stays closed.
  if(field&&document.activeElement===field&&suggesting)showNameSuggestions(field);
}
const creationModes={
  any:'Any time',today:'Today',yesterday:'Yesterday',week:'Last 7 days',month:'Last 30 days',
  range:'Custom date range',specific:'Specific dates',
};
function creationPreset(mode){
  const today=new Date(Date.now());
  const offset=days=>localDateValue(new Date(today.getFullYear(),today.getMonth(),today.getDate()+days));
  const from=offset({today:0,yesterday:-1,week:-6,month:-29}[mode]);
  const day=offset(0);
  return {mode,from,to:mode==='yesterday'?from:day,today:day};
}
// Use the same half-open local intervals for cached rows, the demo and paged searches.
function creationRanges(filter){
  if(!filter)return [];
  const interval=(from,to)=>{
    const end=new Date(to+'T00:00:00');
    end.setDate(end.getDate()+1);
    end.setHours(0,0,0,0);
    return [new Date(from+'T00:00:00').getTime(),end.getTime()];
  };
  return filter.days?filter.days.map(day=>interval(day,day)):[interval(filter.from,filter.to)];
}
const creationDayLabel=day=>date(day+'T12:00:00',{dateStyle:'medium'});
function creationLabel(filter){
  if(!filter)return t('Created date');
  if(filter.days)return filter.days.length===1?creationDayLabel(filter.days[0]):t('Specific dates')+' · '+filter.days.length;
  if(filter.mode!=='range')return t(creationModes[filter.mode]);
  const {from,to}=filter;
  return new Intl.DateTimeFormat(locale(),{dateStyle:'medium'}).formatRange(
    new Date(from+'T12:00:00'),new Date(to+'T12:00:00'));
}
function creationMenu(picker,view='menu'){
  const options=picker.querySelector('.filter-options'),filter=filters.created;
  const active=filter?.mode??'any';
  const back=`<button type="button" class="date-back" data-date-mode="menu">${ic('chev',14)}<span>Created date</span></button>`;
  const bounds='type="date" min="0001-01-01" max="9999-12-31" required';
  if(view==='range'){
    options.innerHTML=back+`<div class="date-range">
      <label>From<input ${bounds} id="created-from" value="${filter?.from??''}"></label>
      <label>To<input ${bounds} id="created-to" value="${filter?.to??''}"></label>
      <button type="button" class="primary" data-apply-range>Apply</button></div>`;
    const from=options.querySelector('#created-from'),to=options.querySelector('#created-to');
    const updateMinimum=()=>{to.min=from.value||from.min;};
    from.addEventListener('input',updateMinimum);
    updateMinimum();
  }else if(view==='specific'){
    options.innerHTML=back+`<div class="date-entry">
      <input ${bounds} aria-label="Specific dates">
      <button type="button" class="text-btn" data-add-date>Add date</button>
    </div><div data-date-choices>${(filter?.days??[]).map(day=>
      `<label><input type="checkbox" value="${day}" checked>${esc(creationDayLabel(day))}</label>`).join('')}</div>`;
  }else{
    options.innerHTML=Object.entries(creationModes).map(([mode,label])=>{
      const more=mode==='range'||mode==='specific';
      return `<button type="button" data-date-mode="${mode}" aria-pressed="${active===mode}">
        <span>${label}</span>${active===mode?ic('check',15):''}${more?ic('chev',14):''}</button>`;
    }).join('');
  }
  translateTree(options);
  if(!options.hidden)setPickerOpen(picker,true);
}
function syncCreationPicker(picker){
  const button=picker.querySelector('.filter-toggle');
  button.textContent=creationLabel(filters.created);
  button.title=filters.created?.days?.map(creationDayLabel).join(', ')||button.textContent;
  button.setAttribute('aria-label',filters.created?t('Created date')+' · '+button.title:t('Created date'));
  const options=picker.querySelector('.filter-options');
  if(options.hidden)options.replaceChildren();
}
function applyCreationFilter(picker,filter,keepOpen=false){
  filters.created=filter;
  visibleRows=50;
  if(!keepOpen)setPickerOpen(picker,false);
  syncCreationPicker(picker);
  if(keepOpen){
    creationMenu(picker,'specific');
    picker.querySelector('input[type=date]').focus();
  }else picker.querySelector('.filter-toggle').focus();
  startIssueSearch();
}
function selectCreationMode(picker,mode){
  if(['menu','specific','range'].includes(mode)){
    creationMenu(picker,mode);
    picker.querySelector('.filter-options input[type=date],.filter-options [aria-pressed=true]').focus();
  }else applyCreationFilter(picker,mode==='any'?null:creationPreset(mode));
}
function submitCreationDates(picker){
  const from=picker.querySelector('#created-from');
  if(from){
    const to=picker.querySelector('#created-to');
    to.min=from.value||from.min;
    if(!from.reportValidity()||!to.reportValidity())return;
    applyCreationFilter(picker,{mode:'range',from:from.value,to:to.value});
  }else{
    const field=picker.querySelector('input[type=date]');
    if(!field.reportValidity())return;
    const days=[...new Set([...(filters.created?.days??[]),field.value])].sort();
    applyCreationFilter(picker,{mode:'specific',days},true);
  }
}

function closeNameSuggestions(field){
  field.setAttribute('aria-expanded','false');
  field.removeAttribute('aria-activedescendant');
  field.nextElementSibling.hidden=true;
}
let suggesting=false;
function showNameSuggestions(field){
  suggesting=true;
  const query=field.value.trim().toLowerCase();
  if(!query)return closeNameSuggestions(field);
  const names=[...new Set(issuePeople().map(person=>person.name))];
  const matches=names.map(name=>({name,rank:nameRank(name,query)}))
    .filter(({rank})=>Number.isFinite(rank))
    .sort((a,b)=>a.rank-b.rank||a.name.localeCompare(b.name,locale())).slice(0,8);
  if(!matches.length)return closeNameSuggestions(field);
  const list=field.nextElementSibling;
  list.innerHTML=matches.map(({name},index)=>
    `<div role="option" aria-selected="false" id="suggestion-${index}" data-no-i18n>${esc(name)}</div>`).join('');
  field.removeAttribute('aria-activedescendant');
  field.setAttribute('aria-expanded','true');
  list.hidden=false;
}
function chooseName(option){
  const field=root.querySelector('#query');
  q=field.value=option.textContent;
  suggesting=false;
  closeNameSuggestions(field);
  visibleRows=50;
  startIssueSearch();
}
root.addEventListener('focusout',event=>{
  if(event.target.id==='query'){suggesting=false;closeNameSuggestions(event.target);}
});
root.addEventListener('mousedown',event=>{
  if(event.target.closest('#name-suggestions [role=option]'))event.preventDefault();
});
root.addEventListener('click',event=>{
  const option=event.target.closest('#name-suggestions [role=option]');
  if(option)chooseName(option);
});
root.addEventListener('keydown',event=>{
  const field=event.target;
  if(field.id!=='query'||event.isComposing)return;
  const list=field.nextElementSibling;
  const arrow=event.key==='ArrowDown'||event.key==='ArrowUp';
  if(event.key==='Escape')suggesting=false;
  if(list.hidden&&arrow)showNameSuggestions(field);
  if(list.hidden)return;
  const current=list.querySelector('[aria-selected=true]');
  if(event.key==='Escape')closeNameSuggestions(field);
  else if(event.key==='Enter'&&current)chooseName(current);
  else if(arrow){
    const next=event.key==='ArrowDown'?current?.nextElementSibling||list.firstElementChild:current?.previousElementSibling||list.lastElementChild;
    current?.setAttribute('aria-selected','false');
    next.setAttribute('aria-selected','true');
    field.setAttribute('aria-activedescendant',next.id);
    next.scrollIntoView({block:'nearest'});
  }else return;
  event.preventDefault();
});
const resolvedStatuses=['Fixed','Closed'];
const includesResolved=()=>resolvedStatuses.every(status=>filters.status.includes(status));
const onlyResolved=()=>filters.status.length===resolvedStatuses.length&&includesResolved();
const pickerLabels={
  actions:['Filter by action','All actions'],
  assignment:['Filter by assignment','All assignments'],
  reporter:['Created by','Created by'],
  created:['Created date','Created date'],
  status:['Filter by status','All statuses'],
  priority:['Filter by priority','All priorities'],
  area:['Filter by work area','All work areas'],
};
function filterChoices(key){
  if(key==='actions')return workActionFilters.map(value=>
    `<label data-no-i18n><input type="checkbox" value="${value}"><span>${esc(workActionLabel(value))}</span></label>`).join('');
  if(key==='area')return `<div data-area-choices>${workAreaFilterOptions()}</div>`;
  if(key==='reporter'||key==='assignment'){
    const controls=key==='reporter'?`<select id="reporter-mode" aria-label="Created by">
        <option value="include">Include</option><option value="exclude">Exclude</option></select>`:
      '<label><input type="checkbox" value="mine">Assigned to me</label><label><input type="checkbox" value="none">Unassigned</label>';
    return controls+`<div data-people-choices>${peopleChoices(key)}</div>`;
  }
  // A selected status can be retired while it is shown. Keep it here, not in `states`, so charts and cards ignore it.
  return (key==='status'?[...new Set([...states,...filters.status.filter(s=>!resolvedStatuses.includes(s))])]:priorities)
    .map(value=>`<label${key==='status'?' data-no-i18n':''}><input type="checkbox" value="${esc(value)}">${esc(key==='status'?statusLabel(value):value)}</label>`).join('');
}
function filterPicker(key){
  const id=key==='area'?'work-area':key;
  const [label,all]=pickerLabels[key];
  return `<div class="filter-picker" data-filter="${key}">
    <button type="button" class="filter-toggle" id="${id}-filter"${key==='status'?hint('filter'):''} aria-expanded="false" aria-controls="${id}-options"></button>
    <div class="filter-options" id="${id}-options" hidden role="group" aria-label="${label}">
      ${key==='created'?'':`<label><input type="checkbox" value="">${key==='reporter'?'Anyone':all}</label>${filterChoices(key)}`}
      ${key==='status'?`<label><input type="checkbox" value="Resolved">Resolved (${resolutionLabel(activeWorkflow)} and Closed)</label>`:''}
    </div>
  </div>`;
}
function syncPicker(picker){
  const key=picker.dataset.filter, selected=key==='actions'?workFilter.actions:filters[key];
  if(key==='created')return syncCreationPicker(picker);
  if(key==='views')return syncViewsPicker(picker);
  const button=picker.querySelector('.filter-toggle');
  const [label,allLabel]=pickerLabels[key];
  const resolved=key==='status'&&onlyResolved();
  const all=!selected.length||(key==='status'&&states.every(s=>selected.includes(s)))||
    (key==='priority'&&selected.length===priorities.length);
  if(key==='reporter')picker.querySelector('select').value=excludeReporters?'exclude':'include';
  const labels=[];
  for(const box of picker.querySelectorAll('input[type=checkbox]')){
    if(!box.value)box.checked=all;
    else if(key==='status'&&box.value==='Resolved')box.checked=includesResolved();
    else{
      box.checked=selected.includes(box.value);
      if(box.checked)labels.push(box.parentElement.textContent);
    }
  }
  button.value=resolved?'Resolved':selected.join(',');
  button.textContent=all?t(allLabel):resolved?t('Resolved'):(labels.join(', ')||(key==='status'?selected.map(name=>statusLabel(name)).join(', '):''));
  const shortcut=key==='assignment'&&selected.length===1&&['mine','none'].includes(selected[0]);
  if(!all&&!shortcut&&['reporter','assignment'].includes(key)){
    const prefix=t({reporter:excludeReporters?'Exclude':'Created by',assignment:'Assignee'}[key]);
    button.textContent=prefix+' · '+(labels.length>1?labels.length:labels[0]);
    button.title=labels.join(', ');
  }else button.removeAttribute('title');
  button.setAttribute('aria-label',key==='reporter'&&(all||!excludeReporters)?button.textContent:t(label)+' · '+button.textContent);
  if(button.getAttribute('aria-expanded')==='true')setPickerOpen(picker,true);
}
function syncPickers(){
  root.querySelectorAll('.filter-picker').forEach(syncPicker);
}
function setPickerOpen(picker,open){
  const button=picker.querySelector('.filter-toggle'),options=picker.querySelector('.filter-options');
  if(open&&options.hidden&&picker.dataset.filter==='created')creationMenu(picker);
  if(open&&options.hidden&&picker.dataset.filter==='views')viewsMenu(picker);
  button.setAttribute('aria-expanded',String(open));
  options.hidden=!open;
  if(open){
    // Position the menu itself so its unshifted bounds cannot widen the mobile viewport.
    options.style.removeProperty('inset-inline-start');
    // A right-to-left menu can start off screen, and phones widen the page for it even while measuring.
    picker.style.overflow='clip';
    const {left,right}=options.getBoundingClientRect();
    picker.style.removeProperty('overflow');
    const shift=Math.max(8-left,Math.min(0,document.documentElement.clientWidth-8-right));
    if(shift)options.style.insetInlineStart=(document.documentElement.dir==='rtl'?-shift:shift)+'px';
  }
}
root.addEventListener('change',event=>{
  const box=event.target;
  if(!box.matches('.filter-options input[type=checkbox]'))return;
  const picker=box.closest('.filter-picker'),key=picker.dataset.filter;
  if(key==='created'){
    const days=filters.created.days.filter(day=>day!==box.value);
    return applyCreationFilter(picker,days.length?{mode:'specific',days}:null,true);
  }
  const selection=key==='actions'?workFilter:filters;
  if(!box.value)selection[key]=[];
  else if(key==='status'&&box.value==='Resolved'){
    const active=filters.status.filter(s=>!resolvedStatuses.includes(s));
    filters.status=box.checked?[...active,...resolvedStatuses]:active;
  }else{
    selection[key]=[...picker.querySelectorAll('input:checked')].map(input=>input.value)
      .filter(value=>value&&!(key==='status'&&value==='Resolved'));
  }
  syncPicker(picker);
  if(key==='actions')return; // The work panel refreshes independently of My reports.
  visibleRows=50;
  startIssueSearch();
});
document.addEventListener('click',event=>{
  const picker=event.target.closest('.filter-picker');
  const open=root.querySelector('.filter-toggle[aria-expanded="true"]')?.closest('.filter-picker');
  if(open&&open!==picker)setPickerOpen(open,false);
  if(event.target.closest('.filter-toggle'))setPickerOpen(picker,picker.querySelector('.filter-options').hidden);
  const mode=event.target.closest('[data-date-mode]');
  if(mode)selectCreationMode(picker,mode.dataset.dateMode);
  if(event.target.closest('[data-add-date],[data-apply-range]'))submitCreationDates(picker);
  if(event.target.closest('[data-more-areas]'))void moreIssueAreas();
});
root.addEventListener('focusout',event=>{
  const picker=event.target.closest('.filter-picker');
  if(picker&&event.relatedTarget&&!picker.contains(event.relatedTarget))setPickerOpen(picker,false);
});
root.addEventListener('keydown',event=>{
  const picker=event.target.closest('.filter-picker');
  if(!picker||event.isComposing||event.defaultPrevented)return;
  const options=picker.querySelector('.filter-options');
  if(event.key==='Escape'&&!options.hidden){
    event.preventDefault();
    setPickerOpen(picker,false);
    picker.querySelector('.filter-toggle').focus();
  }else if(event.target.matches('input[type=date],select')){
    if(event.target.type==='date'&&event.key==='Enter'){
      event.preventDefault();
      submitCreationDates(picker);
    }
  }else if(event.key==='ArrowDown'||event.key==='ArrowUp'){
    event.preventDefault();
    if(options.hidden)setPickerOpen(picker,true);
    const controls=[...options.querySelectorAll('input,button,select')],index=controls.indexOf(event.target);
    const next=event.key==='ArrowDown'?index+1:index<=0?controls.length-1:index-1;
    controls[next%controls.length].focus();
  }
});
function refreshAreaChoices(){
  const choices=root.querySelector('[data-area-choices]');
  if(!choices)return;
  const focused=choices.contains(document.activeElement)?document.activeElement:null;
  const previous=focused?.matches('button')?new Set([...choices.querySelectorAll('input')].map(box=>box.value)):null;
  choices.innerHTML=workAreaFilterOptions();
  syncPicker(choices.closest('.filter-picker'));
  if(focused){
    const target=[...choices.querySelectorAll('input')].find(box=>previous?!previous.has(box.value):box.value===focused.value);
    (target||root.querySelector('#work-area-filter')).focus();
  }
}
let workFilter={}, workedList=null;
const unsavedWorkFilters=new Map();
const workFilterKey=()=>'tracker:work-filter:'+workspaceCode+':'+(me?.id??'guest');
function readWorkFilter(){
  const key=workFilterKey(), today=localDateValue(Date.now());
  let saved=unsavedWorkFilters.get(key);
  if(!saved){
    try{saved=JSON.parse(window.localStorage.getItem(key));}catch{ /* Unavailable or invalid storage. */ }
  }
  const actions=Array.isArray(saved?.actions)?workActionFilters.filter(action=>saved.actions.includes(action)):[];
  const period=saved&&workPeriod(saved)?saved.period:'1';
  return {period,actions,open:true,from:period==='custom'?saved.from:today,to:period==='custom'?saved.to:today};
}
function rememberWorkFilter(){
  // Keep the last complete range while either custom date is still being edited.
  const {period,from,to}=workPeriod(workFilter)?workFilter:readWorkFilter();
  const saved={period,actions:workFilter.actions};
  if(period==='custom')Object.assign(saved,{from,to});
  const key=workFilterKey();
  try{
    window.localStorage.setItem(key,JSON.stringify(saved));
    unsavedWorkFilters.delete(key);
  }catch{unsavedWorkFilters.set(key,saved);}
}
function workPanel(){
  const {period,from,to,open}=workFilter;
  const choices=[['1','Today'],['yesterday','Yesterday'],...['3','7'].map(days=>[days,tf('Last {days} days',{days})]),
    ['all','All time'],['custom','Custom range']];
  return `<details class="panel work-panel"${open?' open':''}>
    <summary class="panel-head"><h2>Issues I worked on</h2>${ic('down',18)}</summary>
    <div class="work-controls">
      <select id="work-period" aria-label="Activity period">${choices.map(([value,label])=>
        `<option value="${value}"${value===period?' selected':''}>${esc(label)}</option>`).join('')}</select>
      ${filterPicker('actions')}
      <div class="work-dates"${period==='custom'?'':' hidden'}>
        <label>Start date<input type="date" id="work-from" value="${esc(from)}" min="0001-01-01" max="9999-12-31" required></label>
        <label>End date<input type="date" id="work-to" value="${esc(to)}" min="0001-01-01" max="9999-12-31" required></label>
      </div>
      <output class="work-result-count" for="work-period actions-filter work-from work-to"></output>
    </div>
    <div class="work-results"><ul class="due-list"></ul><div class="work-notice"></div></div>
  </details><div class="panel-head reports-heading"><h2>My reports</h2></div>`;
}
const workActionLabels={
  status:'Changed status',report:'Reported the issue',comment:'Added a comment','comment-edit':'Edited a comment',
  'comment-delete':'Deleted a comment',triage:'Updated issue details',deletion:'Deleted the issue',
  evidence:'Added evidence',build:'Changed the fix build',
};
function workActionLabel(kind){
  if(kind==='fixed')return t(usesFixed()?'Fixed the issue':'Completed the issue');
  return t(workActionLabels[kind]??'Updated issue details');
}
function workActionSummary(actions){
  if(!actions?.length)return '';
  const labels=[...actions].sort((a,b)=>b.lastAt-a.lastAt).map(({kind,status,count})=>{
    const label=kind!=='status'?workActionLabel(kind):status==='Fixed'?workActionLabel('fixed'):
      tf('Changed status to {status}',{status:statusLabel(status)});
    return esc(label)+(count>1?' ×'+count.toLocaleString(locale()):'');
  });
  return `<div class="work-actions" data-no-i18n>${labels.join(' · ')}</div>`;
}
function showWorkedIssues(){
  const container=root.querySelector('.work-results');
  if(!container)return;
  const list=container.querySelector('ul'), controls=container.querySelector('.work-notice');
  const focused=controls.contains(document.activeElement)?document.activeElement:null;
  const shown=list.children.length;
  const {items,next,loading,failed,period,total}=workedList;
  const count=root.querySelector('.work-result-count'), value=resultCount(total);
  if(count.textContent!==value)count.textContent=value;
  const notice=!period?'Choose a valid date range.':loading?'Loading…':failed?'Could not load all issues.':
    !items.length?(workedList.actions.length?'No matching activity.':'No activity in this period.'):'';
  const rows=items.slice(shown).map(issue=>`<li class="due-row">
    <div class="work-issue">
      <button type="button" class="issue-link"${openIssueKeys} data-action="issue-${issue.id}">${issueLabel(issue)}</button>
      ${workActionSummary(issue.workActions)}
    </div>
    <div class="due-meta">${status(issue.status)}<span>${esc(t(workedList.actions.length?'Last matching action':'My last activity'))}</span>
      <time data-no-i18n datetime="${new Date(issue.workedAt).toISOString()}">${date(issue.workedAt,{dateStyle:'medium'})} · ${shortTime(issue.workedAt)}</time>
    </div></li>`).join('');
  if(rows)list.insertAdjacentHTML('beforeend',rows);
  controls.innerHTML=`${notice?`<p class="help" role="status" tabindex="-1" data-more-pending>${notice}</p>`:''}
    ${!loading&&(next||failed)?action('more-work',failed?'Retry':'Show more issues','outline'):''}`;
  translateTree(controls);
  keepFocus(controls,focused,list.children[shown]);
}
function refreshWorkedIssues(afterEdit=false){
  const rows=root.querySelector('.work-panel[open] .due-list');
  if(!rows)return;
  const period=workPeriod(workFilter,new Date(Date.now()));
  const target=afterEdit?rows.children.length:0;
  const focused=rows.contains(document.activeElement)?document.activeElement:null;
  workedList={period,actions:workFilter.actions,items:[],next:null,target,scroll:afterEdit?rows.scrollTop:0,focused,load:workspaceLoad};
  rows.replaceChildren();
  if(period)void loadWorkedIssues(workedList);
  else showWorkedIssues();
}
async function loadWorkedIssues(list){
  if(list.loading)return;
  const load=workspaceLoad;
  const isCurrent=()=>list===workedList&&workspaceLoad===load&&page==='mine';
  list.loading=true;list.failed=false;
  if(demo){
    list.items=demoWork(issues,guest.id,list.period,list.actions);
    list.total=list.items.length;
  }else{
    showWorkedIssues();
    const params=new URLSearchParams(list.period);
    for(const action of list.actions)params.append('action',action);
    try{
      // After an edit, keep the reader's place even when they had loaded more than one page.
      const seen=new Set(list.items.map(i=>i.id));
      for(let read=0;read<refreshPageLimit;read++){
        if(list.next)params.set('after',list.next);
        const result=await api('issue-worked?'+params,{isCurrent});
        if(!isCurrent())return;
        if(!list.next)list.total=result.total;
        for(const issue of result.items){
          if(!seen.has(issue.id))list.items.push(issue);
          seen.add(issue.id);
        }
        list.next=result.next;
        rememberSeenIssues(load,result.items);
        if(!list.next||list.items.length>=list.target)break;
      }
    }catch{
      if(!isCurrent())return;
      list.failed=true;
    }
  }
  list.loading=false;
  showWorkedIssues();
  if(list.scroll){
    root.querySelector('.work-results ul').scrollTop=list.scroll;
    list.scroll=0;
  }
  if(list.focused&&document.activeElement===document.body)keepFocus(root.querySelector('.work-results'),list.focused);
  list.focused=null;
}
root.addEventListener('toggle',event=>{
  const panel=event.target;
  if(!panel.matches('.work-panel'))return;
  workFilter.open=panel.open;
  if(panel.open){
    if(workedList?.load===workspaceLoad)showWorkedIssues();
    else refreshWorkedIssues();
  }else{
    workedList=null;
    panel.querySelector('ul').replaceChildren();
    panel.querySelector('.work-notice').replaceChildren();
  }
},true);
root.addEventListener('change',event=>{
  const panel=event.target.closest('.work-panel');
  if(!panel)return;
  workFilter.period=panel.querySelector('#work-period').value;
  const dates=panel.querySelector('.work-dates');
  dates.hidden=workFilter.period!=='custom';
  workFilter.from=dates.querySelector('#work-from').value;
  workFilter.to=dates.querySelector('#work-to').value;
  rememberWorkFilter();
  refreshWorkedIssues();
});

let boardView=false;
const showingBoard=()=>page==='issues'&&boardView;
const issueDescription=()=>showingBoard()&&participant()?'Drag a card to another column to update its status.':issueViews[page][1];
function issueLayout(){
  if(page!=='issues')return '';
  return `<div class="issue-layout" role="group" aria-label="All issues">
    <button type="button" data-action="view-list" aria-pressed="${!boardView}">${ic('rows',16)}List</button>
    <button type="button" data-action="view-board" aria-pressed="${boardView}">${ic('columns',16)}Board</button>
  </div>`;
}
function issueCard(issue){
  const assignee=displayPerson(issue.assignee);
  const person=assignee?`<i class="person c${issue.assignee_id%4}">${esc(initial(assignee))}</i>`:ic('user',15);
  const move=participant()?`<label class="card-move" title="Update status">${ic('move',16)}
    <select aria-label="${esc(t('Update status')+' · '+code(issue.id))}">${statusRule(issue.status,issue).options}</select>
  </label>`:'';
  return `<div class="issue-card" data-card="${issue.id}" data-version="${issue.version}" draggable="${Boolean(participant())}">
    <button type="button" class="issue-link"${openIssueKeys} data-action="issue-${issue.id}">
      ${issueLabel(issue)}
      <span class="card-area" data-no-i18n>${esc(issueText(issue,'area'))}</span>
      ${issue.due_date?`<span class="card-due" data-no-i18n>${ic('calendar',13)}${esc(dueBy(issue))}</span>`:''}
      <span class="card-meta">
        <span class="pri ${esc(slug(issue.priority))}"><i></i>${esc(issue.priority)}</span>
        <span class="card-person" data-no-i18n>${person}<span>${esc(assignee||t('Unassigned'))}</span></span>
      </span>
    </button>${move}
  </div>`;
}
function issueResults(rows){
  if(!showingBoard()||!rows.length)return table(rows);
  const groups=new Map(states.map(s=>[s,[]]));
  for(const issue of rows){
    // A search can finish before the dashboard tells us about a retired status.
    if(!groups.has(issue.status))groups.set(issue.status,[]);
    groups.get(issue.status).push(issue);
  }
  return `<div class="issue-board">${[...groups].map(([name,items],index)=>{
    const active=choicesForStatus.includes(name);
    return `<section class="board-column" data-column="${esc(name)}" aria-labelledby="column-${index}" style="--stage:${statusColor(name)}">
      <h2 id="column-${index}" data-no-i18n><span>${esc(statusLabel(name))}</span><small>${items.length}</small></h2>
      ${active?'':'<p class="help">Retired status</p>'}
      ${items.map(issueCard).join('')||'<div class="board-empty">'+ic('issues',19)+'</div>'}
    </section>`;
  }).join('')}</div>`;
}

let draggedCard=null, refreshHeld=false;
// Replacing the board removes the card in hand, and the browser then drops nothing.
const holdingCard=()=>showingBoard()&&Boolean(draggedCard?.isConnected);
function endCardDrag(){
  draggedCard?.classList.remove('dragging');
  draggedCard=null;
  root.querySelector('.board-column.drag-over')?.classList.remove('drag-over');
}
root.addEventListener('dragstart',event=>{
  // Dragging selected text starts on a text node, which is not part of a card move.
  const card=event.target.closest?.('.issue-card[draggable="true"]');
  if(!card)return;
  if(busy||event.target.closest('.card-move')){event.preventDefault();return;}
  draggedCard=card;
  event.dataTransfer.effectAllowed='move';
  event.dataTransfer.setData('application/x-issue-id',card.dataset.card);
  card.classList.add('dragging');
});
root.addEventListener('dragend',()=>{
  endCardDrag();
  if(root.querySelector('#results'))updateResults();
  if(refreshHeld&&workspaceLoad?.paged)void refreshIssueSearch(workspaceLoad);
  refreshHeld=false;
});
root.addEventListener('dragover',event=>{
  if(!draggedCard?.isConnected)return;
  const column=event.target.closest('.board-column');
  const previous=root.querySelector('.board-column.drag-over');
  if(previous!==column)previous?.classList.remove('drag-over');
  if(!column||column.contains(draggedCard)||!choicesForStatus.includes(column.dataset.column))return;
  event.preventDefault();
  event.dataTransfer.dropEffect='move';
  const disabled=[...draggedCard.querySelector('select').options].some(option=>option.value===column.dataset.column&&option.disabled);
  column.classList.toggle('drag-over',!disabled);
});
root.addEventListener('drop',event=>{
  const card=draggedCard, column=event.target.closest?.('.board-column');
  if(!card?.isConnected||!column)return;
  event.preventDefault();
  endCardDrag();
  void moveCard(card,column.dataset.column);
});
// Outside macOS a closed menu saves every status the keys pass. Open it instead, so only the choice is saved.
root.addEventListener('keydown',event=>{
  const menu=event.target, {key}=event;
  if(!menu.matches('.card-move select')||event.altKey||event.ctrlKey||event.metaKey)return;
  const vertical=key==='ArrowUp'||key==='ArrowDown';
  if(!vertical&&!/^(ArrowLeft|ArrowRight|Page|Home|End)/.test(key)&&(key.length!==1||key===' '))return;
  // Safari has no showPicker(), but Up and Down already open its menu.
  if(vertical&&!menu.showPicker)return;
  event.preventDefault();
  if(!busy)try{menu.showPicker?.();}catch{/* Space still opens the menu. */}
});
root.addEventListener('change',event=>{
  if(!event.target.matches('.card-move select'))return;
  const card=event.target.closest('.issue-card'), target=event.target.value;
  event.target.value=card.closest('.board-column').dataset.column;
  void moveCard(card,target);
});
// The row on screen. Until a new search answers, the list shows matching rows it already read.
function shownIssue(id){
  const list=workspaceLoad?.list;
  return list?.loading&&!list.items.length?list.preview?.find(row=>row.id===id):findIssue(id);
}
async function moveCard(card,target){
  const id=Number(card.dataset.card), version=Number(card.dataset.version);
  if(busy||!participant()||!showingBoard()||!choicesForStatus.includes(target))return;
  const issue=shownIssue(id);
  if(!issue||version!==issue.version){toast('Issue unavailable.','error');return;}
  if(target===issue.status)return;
  const reason=statusRule(issue.status,issue).refusals.get(target);
  if(reason){toast(reason,'error');return;}
  if(target==='Fixed'){
    // A resolution needs the member's own comment. Reuse the editor for evidence and builds too.
    issueListSelector='.issue-board';
    openIssue(id,[],false,null,{status:target,comment:'',files:[],focusComment:true});
    return;
  }
  const epoch=accountEpoch;
  busy=true;
  card.setAttribute('aria-busy','true');
  try{
    if(demo){
      await saveDemo(state=>editDemoIssue(state,{mode:'update',id,version,fields:{status:target}}));
      updateWorkspacePanels();
    }else{
      let result,conflict;
      try{result=await send('issues/'+id,{status:target,version},'PATCH');}
      catch(error){
        if(error.status!==409)throw error;
        conflict=error.message;
      }
      if(epoch!==accountEpoch)return;
      const saved=statusUpdateResult(result,id)??await readStatusUpdate(id,epoch);
      if(epoch!==accountEpoch)return;
      if(!saved)throw Error('Issue unavailable.');
      rememberIssue(saved);
      if(!workspaceLoad?.paged)updateWorkspacePanels();
      void refreshActivity();
      if(conflict){toast(conflict,'error');return;}
    }
    toast('Status saved');
  }catch(error){
    if(epoch===accountEpoch){
      if(workspaceLoad?.paged&&[400,403].includes(error.status))void refreshDashboard(workspaceLoad);
      toast(error.message,'error');
    }
  }finally{
    card.removeAttribute('aria-busy');
    busy=false;
  }
}

// Several issues of the list can be assigned, prioritized or moved together. Each one is saved with its
// own version through the usual requests, so permissions, history and alerts match a single edit.
let selecting=false;
const selected=new Set(), selectionLimit=50;
function selectBox(issue){
  return `<input type="checkbox" data-select="${issue.id}" aria-label="${esc(tf('Select {issue}',{issue:code(issue.id)}))}">`;
}
function endSelection(){
  selecting=false;
  selected.clear();
  root.querySelector('[data-bulk-edit]')?.replaceChildren();
  root.querySelector('[data-action="select-issues"]')?.setAttribute('aria-pressed','false');
}
function bulkEditForm(){
  if(!selecting)return '';
  const keep='<option value="keep">No change</option>';
  return `<form data-form="bulk-edit" class="bulk-edit" aria-label="Edit selected issues">
    <div class="selection"><output data-selected></output>
      <label><input type="checkbox" data-select-all>Select all shown issues</label></div>
    <label>Assigned to<select name="assignee" disabled><option value="keep">Loading…</option></select></label>
    <label>Priority<select name="priority">${keep}${priorities.map(value=>`<option value="${value}">${value}</option>`).join('')}</select></label>
    <label>Status<select name="status">${keep}${choicesForStatus.filter(name=>name!=='Fixed').map(name=>
      `<option value="${esc(name)}" ${defaultStatuses.includes(name)?'':'data-no-i18n'}>${esc(name)}</option>`).join('')}</select></label>
    <button class="primary" disabled>Apply changes</button>${action('cancel-selection','Cancel','outline')}
    <p class="help">${esc(tf('Open an issue to mark it {status}, because that needs a comment.',{status:statusLabel('Fixed')}))}</p>
    <p role="status" data-progress hidden></p>${err}
  </form>`;
}
async function toggleSelection(open){
  endSelection();
  selecting=open;
  root.querySelector('[data-action="select-issues"]').setAttribute('aria-pressed',String(open));
  const region=root.querySelector('[data-bulk-edit]');
  region.innerHTML=bulkEditForm();
  translateTree(region);
  updateResults();
  if(!open){root.querySelector('[data-action="select-issues"]').focus();return;}
  root.querySelector('[data-select-all]')?.focus();
  void loadBulkAssignees();
}
async function loadBulkAssignees(){
  const select=root.querySelector('[data-form="bulk-edit"] [name=assignee]');
  if(!select)return;
  const keep=`<option value="keep">${esc(t('No change'))}</option>`;
  let people=[];
  try{people=await loadIssueMembers({isCurrent:()=>select.isConnected});}
  catch(error){
    if(select.isConnected){select.innerHTML=keep;toast(error.message,'error');}
    return;
  }
  select.innerHTML=keep+assigneeOptions(people);
  select.disabled=false;
}
// Only issues still shown stay selected, so an edit never reaches one the member cannot see.
function syncSelection(){
  if(!selecting)return;
  const boxes=[...root.querySelectorAll('#results [data-select]')], shown=new Set(boxes.map(box=>Number(box.dataset.select)));
  for(const id of selected)if(!shown.has(id))selected.delete(id);
  for(const box of boxes)box.checked=selected.has(Number(box.dataset.select));
  const all=root.querySelector('[data-select-all]');
  if(all){
    all.checked=boxes.length>0&&selected.size===Math.min(boxes.length,selectionLimit);
    all.indeterminate=selected.size>0&&!all.checked;
  }
  const form=root.querySelector('[data-form="bulk-edit"]');
  if(!form)return;
  form.querySelector('[data-selected]').textContent=selected.size>=selectionLimit&&boxes.length>selectionLimit?
    tf('{count} selected, the most at once',{count:selected.size}):tf('{count} selected',{count:selected.size});
  const {assignee,priority,status}=form.elements;
  form.querySelector('button.primary').disabled=busy||!selected.size||[assignee,priority,status].every(field=>field.value==='keep');
}
root.addEventListener('change',event=>{
  const box=event.target;
  if(box.matches('[data-select]')){
    const id=Number(box.dataset.select);
    if(!box.checked)selected.delete(id);
    else if(selected.size<selectionLimit)selected.add(id);
    syncSelection();
  }else if(box.matches('[data-select-all]')){
    const wanted=box.checked;
    selected.clear();
    if(wanted)for(const row of [...root.querySelectorAll('#results [data-select]')].slice(0,selectionLimit))selected.add(Number(row.dataset.select));
    syncSelection();
  }else if(box.closest('[data-form="bulk-edit"]'))syncSelection();
});
async function applyBulkEdit(form,fields){
  const rows=[...selected].map(shownIssue).filter(Boolean), epoch=accountEpoch;
  const edit={};
  if(fields.assignee!==undefined&&fields.assignee!=='keep')edit.assignee_id=fields.assignee?Number(fields.assignee):null;
  if(fields.priority!=='keep')edit.priority=fields.priority;
  const target=fields.status==='keep'?null:fields.status, triage=Object.keys(edit).length>0;
  const saved=[], failures=[], progress=form.querySelector('[data-progress]'), problem=form.querySelector('.form-error');
  problem.hidden=true;progress.hidden=false;
  let done=0, stopped=null;
  for(const [index,row] of rows.entries()){
    progress.textContent=tf('Saving {done} of {total}…',{done:index+1,total:rows.length});
    let current=row;
    try{
      if(demo){
        // Unchanged text keeps a sample issue translated.
        if(triage)current=await saveDemo(state=>editDemoIssue(state,{mode:'triage',id:row.id,version:row.version,
          fields:{title:row.title,description:row.description,area:row.area,priority:row.priority,due_date:row.due_date,due_time:row.due_time,...edit}}));
        if(target&&target!==current.status)current=await saveDemo(state=>editDemoIssue(state,{mode:'update',id:row.id,version:current.version,fields:{status:target}}));
      }else{
        if(triage)current=await send('issues/'+row.id+'/triage',{...edit,version:row.version},'PATCH');
        if(target&&target!==current.status)current=await send('issues/'+row.id,{status:target,version:current.version},'PATCH');
      }
      if(epoch!==accountEpoch)return;
      selected.delete(row.id);
      done++;
    }catch(error){
      if(epoch!==accountEpoch)return;
      failures.push({row,message:error.message});
      // Signing in again or waiting is needed before any further change can succeed.
      if([401,429].includes(error.status))stopped=error;
    }
    if(current!==row&&current.version!==row.version)saved.push(current);
    if(stopped)break;
  }
  progress.hidden=true;
  if(demo)updateWorkspacePanels();
  else if(saved.length){
    rememberIssues(saved.map(issue=>{
      const row=normalizeIssue({...issue});
      delete row.files;
      delete row.historyEntry;
      return row;
    }));
    if(!workspaceLoad?.paged)updateWorkspacePanels();
    void refreshActivity();
  }
  if(done)toast(tf(done===1?'{count} issue updated':'{count} issues updated',{count:done}));
  // An expired session uses the form's own message, which offers sign-in without losing the selection.
  if(stopped)throw stopped;
  if(!failures.length||!form.isConnected)return;
  problem.hidden=false;
  problem.innerHTML=`<b>${esc(tf(failures.length===1?'{count} issue was not fully updated:':'{count} issues were not fully updated:',{count:failures.length}))}</b>
    <ul>${failures.map(({row,message})=>`<li><span data-no-i18n>${esc(code(row.id))}</span> ${esc(t(message))}</li>`).join('')}</ul>`;
}

// Named filters, search text, order and layout for All issues. Each member sees only their own.
let savedViews=null, viewsSupported=false;
const viewsPicker=`<div class="filter-picker" data-filter="views">
    <button type="button" class="filter-toggle" id="views-filter" aria-expanded="false" aria-controls="views-options"></button>
    <div class="filter-options" id="views-options" hidden role="group" aria-label="Saved views"></div>
  </div>`;
const viewItems=()=>demo?demo.state.views??[]:savedViews?.items;
const currentView=()=>savedIssueView({...filters,excludeReporters,q,order:ordering,layout:boardView?'board':'list'});
// Compare without regard to the order in which filters were chosen.
const viewKey=view=>JSON.stringify(view,(key,value)=>Array.isArray(value)?[...value].sort():value);
function currentViewItem(){
  const items=viewItems(), view=currentView();
  if(!items?.length||!view)return null;
  const key=viewKey(view);
  return items.find(item=>viewKey(savedIssueView(item.view))===key)??null;
}
const currentViewName=()=>currentViewItem()?.name;
function syncViewsPicker(picker){
  const button=picker.querySelector('.filter-toggle'), name=currentViewName();
  button.textContent=name??t('Saved views');
  button.title=name??'';
  button.setAttribute('aria-label',name?t('Saved views')+' · '+name:t('Saved views'));
}
function viewsMenu(picker){
  const options=picker.querySelector('.filter-options'), items=viewItems(), current=currentViewItem()?.id;
  if(!items&&!savedViews?.failed){
    options.innerHTML='<p class="help" role="status">Loading…</p>';
    if(!savedViews)void loadViews();
  }else options.innerHTML=(items?items.map(item=>`<div class="saved-view">
      <button type="button" data-action="open-view-${item.id}" aria-pressed="${item.id===current}"><span data-no-i18n>${esc(item.name)}</span>${item.id===current?ic('check',15):''}</button>
      <button type="button" class="iconbtn" data-action="delete-view-${item.id}" aria-label="${esc(tf('Delete view {name}',{name:item.name}))}">${ic('x',14)}</button>
    </div>`).join('')||'<p class="help">Save a combination of filters to use it again.</p>':
      '<p class="help" role="status" data-message="error">Saved views could not be loaded. '+action('retry-views','Retry','text-btn')+'</p>')+
    (items?action('save-view','Save current view…','text-btn save-view'):'');
  translateTree(options);
  // A menu that is already open changes size with its contents.
  if(!options.hidden)setPickerOpen(picker,true);
}
function refreshViewsPicker(){
  const picker=root.querySelector('[data-filter="views"]');
  if(!picker)return;
  syncViewsPicker(picker);
  if(!picker.querySelector('.filter-options').hidden)viewsMenu(picker);
}
async function loadViews(){
  const epoch=accountEpoch, request=savedViews={items:null};
  refreshViewsPicker();
  try{request.items=await api('issue-views',{isCurrent:()=>epoch===accountEpoch});}
  catch{request.failed=true;}
  if(savedViews===request)refreshViewsPicker();
}
function applyView(id){
  const view=savedIssueView(viewItems()?.find(item=>item.id===id)?.view);
  if(!view)throw Error('This saved view is no longer available.');
  const {excludeReporters:exclude,q:text,order,layout,created,...rest}=view;
  filters={...emptyFilters(),...rest,created:created&&!created.from&&!created.days?creationPreset(created.mode):created};
  excludeReporters=exclude;q=text;ordering=order;boardView=layout==='board';visibleRows=50;
  endSelection();
  startIssueSearch();
  render();
  root.querySelector('#views-filter')?.focus();
}
async function saveView(name){
  const view=currentView();
  if(!view)throw Error('This view has a filter that cannot be saved.');
  if(demo)await saveDemo(state=>saveDemoView(state,{name,view}));
  else{
    const epoch=accountEpoch, item=await send('issue-views',{name,view});
    if(epoch!==accountEpoch)return;
    savedViews={items:[...(savedViews?.items??[]).filter(saved=>saved.id!==item.id),item].sort((a,b)=>a.name.localeCompare(b.name,locale()))};
  }
  refreshViewsPicker();
}
async function deleteView(id){
  const item=viewItems()?.find(saved=>saved.id===id);
  if(!item||!window.confirm(tf('Delete the saved view “{name}”?',{name:item.name})))return;
  if(demo)await saveDemo(state=>{state.views=state.views.filter(saved=>saved.id!==id);});
  else{
    const epoch=accountEpoch;
    try{await api('issue-views/'+id,{method:'DELETE'});}
    catch(error){if(error.status!==404)throw error;}
    if(epoch!==accountEpoch)return;
    savedViews={items:savedViews.items.filter(saved=>saved.id!==id)};
  }
  refreshViewsPicker();
  root.querySelector('#views-options button')?.focus();
}

function issueView(){
  const [title]=issueViews[page];
  const {html,total}=results();
  return `<div class="page-heading"><div><h1>${title}</h1><p>${issueDescription()}</p></div>${issueLayout()}${reportButton()}</div>
    ${page==='mine'?workPanel():''}<section class="panel"><div class="toolbar"><div class="search">${ic('search',16)}
    <input id="query"${hint('search')} maxlength="512" aria-label="Search issues" placeholder="Search issues…" value="${esc(q)}"
      role="combobox" autocomplete="off" aria-autocomplete="list" aria-expanded="false" aria-controls="name-suggestions">
    <div id="name-suggestions" role="listbox" aria-label="Name" hidden></div>
  </div>${filterPicker('status')}${filterPicker('priority')}${participant()&&page!=='assigned'?filterPicker('assignment'):''}${filterPicker('area')}
  ${page==='issues'&&participant()&&(demo||viewsSupported)?viewsPicker:''}<select id="issue-order" aria-label="Sort issues">${[['newest','Newest first'],['updated','Recently updated'],['priority','Highest priority']].map(([value,label])=>`<option value="${value}" ${value===ordering?'selected':''}>${label}</option>`).join('')}</select><div class="issue-filter-summary">
    ${page!=='mine'?filterPicker('reporter'):''}${filterPicker('created')}
    <label class="undated-filter"><input id="undated-filter" type="checkbox"${filters.due.length?' checked':''}>No due date</label>
    ${page==='issues'&&participant()?`<button type="button" class="text-btn" data-action="select-issues" aria-pressed="${selecting}"${boardView?' hidden':''}>Select issues</button>`:''}
    <output class="issue-result-count" for="query">${resultCount(total)}</output>
  </div></div><div data-bulk-edit>${bulkEditForm()}</div><div id="results">${html}</div></section>`;
}
function resultCount(total){
  if(showingBoard()&&Number.isSafeInteger(total)){
    const shown=workspaceLoad?.paged?workspaceLoad.list.items.length:Math.min(visibleRows,total);
    if(shown<total)return tf('Showing {shown} of {total}',{shown:shown.toLocaleString(locale()),total:total.toLocaleString(locale())});
  }
  return Number.isSafeInteger(total)?t('Total issues')+' '+total.toLocaleString(locale()):'';
}
async function moreIssueAreas(){
  const load=workspaceLoad, view=page, areas=load?.areas?.[view];
  if(!areas?.next||areas.loading)return;
  const isCurrent=()=>workspaceLoad===load && load.areas?.[view]===areas && page===view;
  areas.loading=true;
  try{
    const params=new URLSearchParams({mine:view==='mine'?'1':'0',after:areas.next});
    const result=await api('issue-areas?'+params,{isCurrent});
    if(isCurrent()){areas.items.push(...result.areas);areas.next=result.nextArea;refreshAreaChoices();}
  }catch(error){if(isCurrent())toast(error.message,'error');}
  finally{areas.loading=false;}
}
function startIssueSearch(delay=0){
  refreshViewsPicker();
  const load=workspaceLoad;
  if(!load?.paged)return updateResults();
  const params=new URLSearchParams({order:ordering});
  if(page==='mine')params.set('mine','1');
  for(const [key,values] of Object.entries(filters)){
    if(key==='status'&&onlyResolved())params.set(key,'Resolved');
    else if(key==='assignment')for(const value of currentAssignment())params.append(key,value);
    else if(key==='created')for(const range of creationRanges(values))params.append(key,range.join(','));
    else for(const value of values)params.append(key==='reporter'&&excludeReporters?'excludeReporter':key,value);
  }
  if(filters.status.some(s=>!defaultStatuses.includes(s)))params.set('retired','1');
  if(q.trim())params.set('q',q.trim());
  const query=q.trim().toLowerCase();
  if(query)for(const area of builtInAreas){
    if(issueText({area},'area').toLowerCase().includes(query))params.append('areaAlias',area);
  }
  clearTimeout(load.list?.timer);
  const list=load.list={params,items:[],next:null,loading:true,view:page,checkedAt:Date.now(),preview:localMatches(load)};
  if(root.querySelector('#results'))updateResults();
  if(delay)list.timer=setTimeout(()=>readSearchPage(load,list),delay);
  else void readSearchPage(load,list);
}
// One read of the next page at a time, shared by the button, scrolling and issue navigation.
function loadMoreIssues(list){
  if(!workspaceLoad||workspaceLoad.list!==list)return Promise.resolve();
  if(!list.loading)list.pending=readSearchPage(workspaceLoad,list).finally(()=>{list.pending=null;});
  return list.pending??Promise.resolve();
}
async function readSearchPage(load,list){
  const isCurrent=()=>workspaceLoad===load && load.list===list && page===list.view;
  if(!isCurrent())return;
  const params=new URLSearchParams(list.params);
  if(list.view!=='overview'&&!load.areas?.[list.view])params.set('areas','1');
  if(list.view!=='overview'&&!load.people)params.set('people','1');
  if(list.next)params.set('after',list.next);
  list.loading=true;list.failed=false;list.refused=null;
  if(root.querySelector('#results'))updateResults();
  try{
    const result=await api('issue-search?'+params,{isCurrent});
    if(!isCurrent())return;
    const seen=new Set(list.items.map(i=>i.id));
    list.items.push(...result.items.filter(i=>!seen.has(i.id)));
    rememberSeenIssues(load,result.items);
    list.next=result.next;
    if(!params.has('after'))rememberIssueChanges(list,result);
    if(Number.isSafeInteger(result.total))list.total=result.total;
    rememberChoices(load,list.view,result);
  }catch(error){
    if(isCurrent()){
      list.failed=true;
      // A rejected search (for example, too many different letters) needs new text, not a retry.
      if(error.status===400||error.status===429)list.refused={message:error.message,retry:error.status===429};
    }
  }
  if(isCurrent()){
    list.loading=false;
    if(root.querySelector('#results'))updateResults();
    refreshIssueNavigation(list);
  }
}
function rememberIssueChanges(list,{latestNumber,issueRevision}){
  list.latestNumber=latestNumber;
  list.issueRevision=issueRevision;
}
function rememberChoices(load,view,result){
  if(result.people){
    load.people=result.people;
    refreshPeopleChoices();
  }
  if(!result.areas)return;
  load.areas??={};load.areas[view]={items:result.areas,next:result.nextArea};
  refreshAreaChoices();
}
// A text search scans every candidate row and counts against the reader's search limit, so while one is
// shown, issue changes are checked for at most every 10 minutes instead of every 30 seconds.
const textSearchCheckMs=10*60_000;
async function checkVisibleIssues(){
  const load=workspaceLoad, list=load?.list;
  const visible=()=>workspaceLoad===load && !document.hidden && !root.querySelector('dialog[open]');
  // All time has no start and chosen dates keep theirs, so only the periods counted from today move on.
  if(workedList?.period&&visible()&&workedList.period.start!==workPeriod(workFilter,new Date(Date.now())).start)refreshWorkedIssues(true);
  if(filters.created?.today&&visible()&&filters.created.today!==localDateValue(Date.now())){
    filters.created=creationPreset(filters.created.mode);
    visibleRows=50;
    return startIssueSearch();
  }
  if(page==='overview' && load?.paged){
    // A status change affects the dashboard even when the latest issue number is unchanged.
    const available=()=>visible() && page==='overview';
    if(!available()||load.checkingOverview||load.summaryPending||load.activity==='loading')return;
    load.checkingOverview=true;
    try{
      await Promise.all([refreshDashboard(load,available),refreshActivity(load,available)]);
    }finally{load.checkingOverview=false;}
    return;
  }
  // Retry a failed total independently, even if a text search is still throttled.
  // "Issues assigned to me" gets the same change markers as All issues. My reports does not.
  const liveView=()=>page==='issues'||page==='assigned';
  const refreshTotal=()=>{
    const available=()=>visible() && liveView();
    if(load?.pendingTotal && !load.summaryPending && available())void refreshDashboard(load,available);
  };
  refreshTotal();
  if(!Number.isSafeInteger(list?.latestNumber)||list.checking)return;
  if(list.params.has('q') && Date.now()-list.checkedAt<textSearchCheckMs)return;
  const available=()=>visible() && liveView() && load.list===list && !list.loading && !list.failed;
  if(!available())return;
  const generation=load.refresh;
  const isCurrent=()=>available() && load.refresh===generation;
  list.checking=true;list.checkedAt=Date.now();
  try{
    const {latestNumber,issueRevision,workflowRevision:savedWorkflow}=await api('issue-latest',{isCurrent,signal:timeoutSignal(10000)});
    if(isCurrent() && Number.isSafeInteger(latestNumber) &&
      (latestNumber!==list.latestNumber || issueRevision!==list.issueRevision)){
      // The sidebar shows the workspace total even when the list is filtered.
      load.pendingTotal={latestNumber,issueRevision};
      refreshTotal();
      await refreshIssueSearch(load,available);
    }else if(isCurrent() && savedWorkflow>(load.workflowRevision??0)){
      // Saving project settings changes no issue. The dashboard brings the new statuses and rule.
      load.pendingTotal={workflowRevision:savedWorkflow};
      refreshTotal();
    }
  }catch{/* Keep the current rows and retry on the next tick. */}
  finally{list.checking=false;}
}
window.setInterval(checkVisibleIssues,30_000);
document.addEventListener('visibilitychange',checkVisibleIssues);
window.addEventListener('focus',checkVisibleIssues);

// After an edit or new report, read again as many results as are on screen without clearing them, so
// the reader keeps their place. A newer search, refresh or page change supersedes this one.
const refreshPageLimit=100;
async function refreshIssueSearch(load,available=()=>true){
  const shown=load.list;
  if(!shown || shown.view!==page || (shown.loading && !shown.items.length))return startIssueSearch();
  const refresh=load.refresh=(load.refresh??0)+1;
  const isCurrent=()=>workspaceLoad===load && load.list===shown && load.refresh===refresh && page===shown.view && available();
  const fresh={params:shown.params,items:[],next:null,loading:false,view:shown.view,total:shown.total,checkedAt:Date.now()};
  try{
    // Re-read as many pages as are shown, so every loaded row is revalidated, up to a ceiling.
    for(let read=0;read<refreshPageLimit;read++){
      const params=new URLSearchParams(shown.params);
      if(!load.areas?.[shown.view])params.set('areas','1');
      if(!read)params.set('people','1');
      if(fresh.next)params.set('after',fresh.next);
      const result=await api('issue-search?'+params,{isCurrent});
      if(!isCurrent())return;
      const seen=new Set(fresh.items.map(i=>i.id));
      fresh.items.push(...result.items.filter(i=>!seen.has(i.id)));
      rememberSeenIssues(load,result.items);
      fresh.next=result.next;
      if(!read)rememberIssueChanges(fresh,result);
      if(Number.isSafeInteger(result.total))fresh.total=result.total;
      rememberChoices(load,shown.view,result);
      if(!fresh.next || fresh.items.length>=shown.items.length)break;
    }
  }catch{return;}
  if(!isCurrent())return;
  // Past the ceiling (5,000 rows), keep the rows already shown and their keyset cursor, so even
  // a very long list keeps the reader's place. Only those rows can be out of date.
  if(fresh.next && fresh.items.length<shown.items.length){
    const ids=new Set(fresh.items.map(i=>i.id));
    let boundary=-1;
    for(let k=fresh.items.length-1;k>=0&&boundary<0;k--)boundary=shown.items.findIndex(i=>i.id===fresh.items[k].id);
    fresh.items.push(...shown.items.slice(boundary+1).filter(i=>!ids.has(i.id)));
    fresh.next=shown.next;
  }
  if(holdingCard()){refreshHeld=true;return;}
  load.list=fresh;
  // An issue opened from this list keeps reading further pages from its replacement.
  if(issueSequenceSource===shown)issueSequenceSource=fresh;
  if(root.querySelector('#results'))updateResults();
  refreshIssueNavigation(fresh);
}
// Whether a row belongs in the current view with its filters and search text.
function issueViewMatcher(){
  const ranges=creationRanges(filters.created);
  const query=q.trim().toLowerCase(), assignmentFilter=currentAssignment(), person=participant()?.id;
  const names=i=>[displayPerson(i.reporter),displayPerson(i.assignee)];
  const contains=i=>[i.title,issueText(i,'title'),i.description,issueText(i,'description'),code(i.id),i.area,issueText(i,'area'),...names(i)]
    .some(s=>s?.toLowerCase().includes(query));
  // As on the server, text that any issue contains is not a misspelled name. Only the server can tell
  // for a paged workspace, so the rows shown until it answers match literally.
  const approximate=query&&!workspaceLoad?.paged&&!issues.some(contains);
  return i=>(page!=='mine'||i.reporter_id===person) &&
    (!filters.status.length||filters.status.includes(i.status)) &&
    (!filters.priority.length||filters.priority.includes(i.priority)) &&
    (!filters.due.length||!i.due_date) &&
    (!filters.area.length||filters.area.includes(i.area)) &&
    (!ranges.length||ranges.some(([start,end])=>i.created>=start&&i.created<end)) &&
    (!filters.reporter.length||filters.reporter.includes(String(i.reporter_id))!==excludeReporters) &&
    (!assignmentFilter.length||assignmentFilter.some(value=>value==='mine'?i.assignee_id===person:
      value==='none'?i.assignee_id==null:String(i.assignee_id)===value)) &&
    (!query||contains(i)||approximate&&names(i).some(name=>nameRank(name,query)===3));
}
const priorityLevels=['High','Medium','Low'];
function compareIssueRows(a,b){
  return (ordering==='priority'?priorityLevels.indexOf(a.priority)-priorityLevels.indexOf(b.priority):0) ||
    (ordering==='updated'?b.updated-a.updated:b.created-a.created) || b.id-a.id;
}
// Rows already read in this workspace view. While a new search or filter is read, the ones that
// match are shown at once, and the server's results replace them. Search rows carry the description,
// so the loaded rows are matched on it too; dashboard rows do not.
const seenIssueLimit=1000, localMatchLimit=50;
function rememberSeenIssues(load,rows){
  const seen=load.seen??=new Map(), versions=load.issueVersions??=new Map();
  for(const row of rows){
    // The highest version any list showed outlives the list, so a saved copy older than it stays hidden.
    if(Number.isSafeInteger(row.version))versions.set(row.id,Math.max(versions.get(row.id)??0,row.version));
    const known=seen.get(row.id);
    if((known?.version??0)>(row.version??0))continue;
    // Rows from My work carry no description. Keep the one a search already read for this version.
    seen.delete(row.id);seen.set(row.id,known&&known.version===row.version?{...known,...row}:row);
  }
  while(seen.size>seenIssueLimit)seen.delete(seen.keys().next().value);
}
function localMatches(load){
  if(!load.seen?.size)return [];
  return [...load.seen.values()].filter(issueViewMatcher()).sort(compareIssueRows).slice(0,localMatchLimit);
}
function results(){
  if(workspaceLoad?.paged){
    const list=workspaceLoad.list;
    // Until the first page arrives, show the matching rows already read.
    const preview=list?.loading&&!list.items.length?list.preview:null;
    const rows=preview??list?.items??[];
    const loading=!list||list.loading;
    const notice=loading?'<p role="status" class="help" tabindex="-1" data-more-pending>Loading…</p>':list.refused?
      '<p role="status" class="help" data-message="error">'+esc(t(list.refused.message))+(list.refused.retry?' '+action('more-issues','Retry','text-btn'):'')+'</p>':list.failed?
      '<p role="status" class="help" data-message="error">Could not load all issues. '+action('more-issues','Retry','text-btn')+'</p>':
      list.next?autoMoreIssues():'';
    return {html:(rows.length||(!loading&&!list.failed)?issueResults(rows):'')+notice,total:list?.total};
  }
  const rows=issues.filter(issueViewMatcher());
  rows.sort(compareIssueRows);
  const incomplete=workspaceLoad&&workspaceLoad.issues!=='ready';
  const html=(incomplete?loadNotice('issues'):'')+((!incomplete||rows.length)?issueResults(rows.slice(0,visibleRows)):'')+(rows.length>visibleRows?autoMoreIssues(): '');
  return {html,total:incomplete?undefined:rows.length};
}
// The button still works by click or keyboard; scrolling near it also loads the next issues.
const autoMoreIssues=()=>action('more-issues','Show more issues','outline').replace('<button ','<button data-auto-more ');
let moreIssuesObserver=null;
function watchMoreIssues(){
  moreIssuesObserver?.disconnect();
  const button=root.querySelector('#results [data-auto-more]');
  if(showingBoard()||!button||typeof IntersectionObserver!=='function')return;
  moreIssuesObserver=new IntersectionObserver(entries=>{
    if(!entries.some(entry=>entry.isIntersecting))return;
    moreIssuesObserver.disconnect();
    if(button.isConnected)button.click();
  },{rootMargin:'0px 0px 300px 0px'});
  moreIssuesObserver.observe(button);
}
function updateResults(){
  if(holdingCard())return;
  const element=document.getElementById('results');
  const focused=element.contains(document.activeElement)?document.activeElement:null;
  const shown=element.querySelectorAll('tbody tr').length;
  const cards=()=>[...element.querySelectorAll('.issue-card')], shownCards=new Set(cards().map(card=>card.dataset.card));
  lastTableRows=null;
  const {html,total}=results(), rows=lastTableRows;
  const count=root.querySelector('.issue-result-count'), value=resultCount(total);
  if(count.textContent!==value)count.textContent=value;
  const board=element.querySelector('.issue-board');
  if(board&&element.boardHtml===html)return;
  const left=board?.scrollLeft;
  const offsets=board&&new Map(Array.from(board.children,col=>[col.dataset.column,col.scrollTop]));
  if(!appendResults(element,html,rows)){element.innerHTML=html;translateTree(element);}
  element.boardHtml=showingBoard()?html:null;
  syncSelection();
  if(board&&showingBoard()){
    const next=element.querySelector('.issue-board');
    if(next)next.scrollLeft=left;
    for(const col of element.querySelectorAll('.board-column'))col.scrollTop=offsets.get(col.dataset.column)??0;
    if(focused?.matches('.card-move select')){
      const id=focused.closest('.issue-card').dataset.card;
      element.querySelector(`[data-card="${id}"] select`)?.focus();
    }
  }
  element.renderedRows=rows;
  // New cards can land in any column. A background refresh that only replaces cards must not move focus.
  const now=cards(), added=now.length>shownCards.size?now.find(card=>!shownCards.has(card.dataset.card)):null;
  keepFocus(element,focused,showingBoard()?added:element.querySelectorAll('tbody tr')[shown]);
  watchMoreIssues();
}
// Reading another page only adds rows at the end. Rebuilding the whole table each time grows
// with the list (about 0.5 ms a row), so when the rows on screen are unchanged the new ones are
// appended and only the controls below the table are replaced.
function appendResults(element,html,rows){
  const previous=element.renderedRows, scroll=element.firstElementChild, tbody=scroll?.querySelector('tbody');
  if(!previous||!rows||!tbody||!scroll.matches('.table-scroll')||!html.startsWith('<div class="table-scroll">')||
    rows.length<previous.length||tbody.rows.length!==previous.length||previous.some((row,k)=>row!==rows[k]))return false;
  const tail=html.slice(html.indexOf(issueTableEnd)+issueTableEnd.length);
  const added=rows.slice(previous.length).join('');
  if(added){
    const first=tbody.rows.length;
    tbody.insertAdjacentHTML('beforeend',added);
    for(const row of [...tbody.rows].slice(first))translateTree(row);
  }
  while(scroll.nextSibling)scroll.nextSibling.remove();
  scroll.insertAdjacentHTML('afterend',tail);
  for(let node=scroll.nextElementSibling;node;node=node.nextElementSibling)translateTree(node);
  return true;
}
// A rebuilt "Show more" region must not drop keyboard focus to the page. Focus moves to
// the first row that was added, or else stays on the same control or the loading notice.
function keepFocus(container,focused,addedRow){
  if(!focused||focused.isConnected)return;
  const control=focused.dataset.action, picked=focused.dataset.select;
  if(picked){container.querySelector(`[data-select="${picked}"]`)?.focus();return;}
  const more=focused.hasAttribute('data-more-pending')||Boolean(control?.startsWith('more-'));
  const same=control?[...container.querySelectorAll('[data-action]')].find(el=>el.dataset.action===control):null;
  const target=(more&&addedRow?.querySelector('button,a,summary'))||same||(more?container.querySelector('[data-more-pending],[data-action^="more-"]'):null);
  target?.focus();
}
function roleLabel(role,project=workspaceCode) {
  if (role === 'admin') return t(isDefaultProject(project) ? 'Site owner' : 'project-admin');
  return t(canonicalRole(role) === 'project-admin' ? 'project-admin' : 'Reporter');
}
const adminSeatSummary = count => tf('{count} of {limit} project administrator slots used.',{count,limit:projectAdminLimit});
const accessLabels={active:'Active',inactive:'Inactive',blocked:'Blocked',deleted:'Deleted'};
const memberAccess=member=>member.accessStatus||(member.blocked?'blocked':'active');
function demoMemberChange(member,label){
  return `<b data-no-i18n>${esc(member.name)}</b> → ${esc(t(label))}<br><span>These settings apply only to your sample workspace.</span>`;
}
function accessControl(member){
  if(memberAccess(member)==='deleted' || member.id===participant().id)return '';
  if(rosterProject && !member.pending)return action('member-access-'+member.id,'Change access','outline');
  if(member.role==='reporter' && memberAccess(member)!=='inactive')
    return action('block-'+member.id,member.blocked?'Unblock':'Block','outline');
  return '';
}
function memberAccessForm(member){
  const previous=memberAccess(member);
  const first=firstAdminId(members.filter(isWorkspaceAdmin));
  const choices=Object.entries(accessLabels).filter(([value])=>value!==previous && (value!=='deleted'||member.id!==first));
  modal('Change access',`<form data-form="member-access" data-id="${member.id}" data-previous="${previous}">
    <p><b data-no-i18n>${esc(member.name)}</b> · <span data-no-i18n>${esc(rosterName())}</span> · <span>${accessLabels[previous]}</span></p>
    <label>Access<select name="accessStatus" required><option value="">Select an account state.</option>
      ${choices.map(([value,label])=>`<option value="${value}">${label}</option>`).join('')}</select></label>
    <p class="help" data-access-help hidden></p>${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}
    <button class="primary" type="submit" disabled>Save changes</button></div></form>`);
}
function updateAccessForm(form){
  const value=form.elements.accessStatus.value;
  const help=form.querySelector('[data-access-help]'), submit=form.querySelector('[type=submit]');
  help.hidden=!value;
  if(value==='active')delete help.dataset.message;
  else help.dataset.message='warning';
  help.textContent=t(value==='deleted'?'Deletion permanently disables this account and keeps its issue history.':
    value==='active'?'This member can sign in and receive assignments again.':'This member will be signed out and cannot sign in or receive new assignments.');
  submit.disabled=!value;
  submit.textContent=t(value==='deleted'?'Delete member':'Save changes');
}
function reporterDirectoryView(){
  return `<div class="page-heading"><div><h1>User management</h1><p data-no-i18n>${esc(rosterName())}</p></div>
    <div class="actions">${action('invite-reporters','Invite team members','outline')}${action('add-member','Add user','primary','plus')}</div></div>
    <section class="panel table-scroll member-list"><table role="table"><thead><tr><th>Name</th><th>Role</th><th>Actions</th></tr></thead>
    <tbody>${members.map(u=>`<tr><td class="member-name" data-no-i18n>${esc(u.name)}</td>
      <td data-label="${esc(t('Role'))}">${esc(roleLabel(u.role,rosterCode()))}</td>
      <td class="member-actions">${u.id===me.id?action('account-security','Change password','outline'):''}
        ${isDefaultProject(rosterCode()) && u.role==='admin'?'':action('email-reset-'+u.id,'Send password reset email','outline')}</td></tr>`).join('')}</tbody></table></section>`;
}
function usersView(){
  if(!projectEditor())return reporterDirectoryView();
  const admins = members.filter(u=>isWorkspaceAdmin(u) && memberAccess(u)!=='deleted');
  const managesRoles = isDefaultProject(rosterCode()) ? demo||owner() : me?.id === firstAdminId(admins);
  const firstId = firstAdminId(admins);
  // A handover replaces the first administrator only once the invited member accepts it.
  const canHandOver = !demo && !isDefaultProject(rosterCode()) && (rosterProject ? owner() : me?.id === firstId);
  const handoverPending = members.some(u=>u.handoverExpires>Date.now());
  const canPromote = managesRoles && admins.length < projectAdminLimit;
  // The first administrator uses a handover instead, which the other person must accept.
  // In the built-in workspace only the site owner assigns project-admin roles.
  const canTransfer = !rosterProject && isWorkspaceAdmin(me) && !owner() && !isDefaultProject(rosterCode()) && me.id!==firstAdminId(admins);
  const back=rosterProject?action('back-to-site-management','Back to Site management','outline'):'';
  return `${back}<div class="page-heading"><div><h1>${rosterProject?'Manage members':'User management'}</h1><p>${demo?'Try adding a teammate or changing access. No emails are sent.':`${esc(tf('Approve access and manage reporters for {workspace}.',{workspace:rosterName()}))} ${signInLink(rosterCode(),'/login','Reporter sign-in link')}`}</p></div><div class="actions">${rosterProject?'':action('export-stats','Export statistics','outline','download')}${demo?'':action('invite-reporters','Invite team members','outline')}${action('add-member','Add user','primary','plus')}</div></div><section class="panel table-scroll member-list">
  <p class="admin-seat-count">${adminSeatSummary(admins.length)}</p>
  <table role="table"><thead role="rowgroup"><tr role="row">
    ${['Name','Email','Role','Assignment roles','Access','Actions'].map(label=>`<th scope="col" role="columnheader">${label}</th>`).join('')}
  </tr></thead><tbody role="rowgroup">${members.map(u=>`<tr role="row">
    <td role="cell" class="member-name" data-no-i18n>${esc(u.name)}</td>
    <td role="cell" class="member-email" data-no-i18n>${esc(u.email)}</td>
    <td role="cell" data-label="${esc(t('Role'))}">${esc(roleLabel(u.role,rosterCode()))}${u.firstAdmin&&!isDefaultProject(rosterCode())?'<small class="first-admin">First project administrator</small>':''}</td>
    <td role="cell" data-label="${esc(t('Assignment roles'))}" data-member-roles="${u.id}" data-no-i18n>${esc((u.assignment_roles||[]).map(displayAssignmentRole).join(', ')||'—')}</td>
    <td role="cell" data-label="${esc(t('Access'))}">${u.blocked?accessLabels[memberAccess(u)]:u.awaitingVerification?'Awaiting email verification':u.pending?'Pending approval':'Active'}${u.handoverExpires>Date.now()?'<small class="first-admin">Awaiting handover acceptance</small>':''}</td>
    <td role="cell" class="member-actions">
    ${u.awaitingVerification?(u.blocked?'':action('approve-invitation-'+u.id,'Approve without email','outline')+' ')+action('cancel-invitation-'+u.id,'Cancel invitation','outline'):u.pending&&!u.blocked?action('approve-'+u.id,'Approve','outline')+' '+action('reject-'+u.id,'Reject','outline'):''}
    ${canHandOver && u.handoverExpires>Date.now() ? action('cancel-handover-'+u.id,'Cancel handover','outline') : ''}
    ${canHandOver && !handoverPending && u.id!==firstId && !u.pending && !u.blocked ? action('handover-'+u.id,'Hand over first admin role','outline') : ''}
    ${canTransfer && u.role==='reporter' && !u.pending && !u.blocked ? action('transfer-'+u.id,'Transfer my admin role','outline') : ''}
    ${canPromote && u.role==='reporter' && !u.pending && !u.blocked ? action('promote-'+u.id,'Make project-admin','outline') : ''}
    ${(owner() || (demo && u.id!==guest.id)) && memberAccess(u)!=='deleted' && canonicalRole(u.role)==='project-admin' ? action('demote-'+u.id,'Return to reporter','outline') : ''}
    ${!demo && memberAccess(u)!=='deleted' && !u.awaitingVerification && u.id!==me.id && (owner() || (isDefaultProject(rosterCode()) ? u.role!=='admin' : u.id!==firstAdminId(admins))) ? action('member-password-'+u.id,'Reset password','outline') : ''}
    ${owner()&&!u.pending&&!u.blocked?action('member-sessions-'+u.id,'Sessions','outline'):''}
    ${accessControl(u)}</td></tr>`).join('')}</tbody></table></section>`;
}
function sessionRow(session,index){
  const channel=session.kind==='browser'?'Web':'API';
  const icon=['Android','iOS'].includes(session.os)?'phone':channel==='API'?'code':'monitor';
  const seen=session.lastSeen==null?'—':new Date(session.lastSeen).toLocaleString(locale(),{dateStyle:'medium',timeStyle:'short'});
  return `<li><span class="session-device">${ic(icon,20)}</span><div>
    <div class="session-heading"><b data-no-i18n>${esc(session.client||channel)}</b>
      ${session.online?'<span class="token-state active">Online</span>':''}</div>
    <span data-no-i18n>${esc([session.client&&channel,session.os].filter(Boolean).join(' · '))}</span>
    <div><span>Sign-in IP</span> · <bdi data-no-i18n>${esc(session.loginIp||'—')}</bdi></div>
    <div><span>Last seen</span> · <span data-no-i18n>${esc(seen)}</span></div>
  </div>${session.current?'<strong>This session</strong>':index==null?'':`<button type="button" class="outline" data-terminate="${index}">Terminate</button>`}</li>`;
}
function confirmTermination(view,identity,session,bulk){
  const {path,returnAction}=view;
  const label=session?'Terminate session':bulk;
  modal(label,`<div class="details member-sessions">${identity}
    ${session?`<ul>${sessionRow(session)}</ul>`:''}
    <p>${session?'This session will end immediately.':'Affected devices will need to sign in again.'}</p>
    <p>Named API tokens remain active.</p>${err}
    <div class="modal-actions">${action(returnAction,'Cancel','outline')}
      <button class="primary danger" data-confirm-termination>${label}</button></div></div>`,'session-dialog');
  const current=currentDialog();
  const confirm=document.querySelector('[data-confirm-termination]');
  confirm.onclick=async()=>{
    confirm.disabled=true;
    try{
      await api(path+'/'+(session?session.id:'all'),{method:'DELETE',isCurrent:current});
      if(current())await showSessions(view);
    }catch(error){
      if(!current())return;
      const message=document.querySelector('#modal .form-error');
      message.textContent=t(error.message);
      message.hidden=false;
      confirm.disabled=false;
    }
  };
}
async function showSessions(view){
  const {member,path,returnAction}=view;
  const title='Active sessions';
  modal(title,'<div class="details"><p role="status">Loading…</p></div>');
  const isCurrent=currentDialog();
  try{
    const sessions=await api(path,{isCurrent});
    if(!isCurrent())return;
    const identity=`<b data-no-i18n>${esc(member.name)}</b><div data-no-i18n>${esc(member.email)}</div>`;
    sessions.sort((a,b)=>Number(b.current)-Number(a.current));
    const bulk=sessions.some(s=>s.current)?'Terminate all other sessions':'Terminate all sessions';
    modal(title,`<div class="details member-sessions">${identity}
      ${sessions.length?`<ul>${sessions.map(sessionRow).join('')}</ul><small>Online means active in the last 5 minutes.</small>`:'<p>No active sessions</p>'}
      ${sessions.some(s=>!s.current)?`<button class="outline end-all" data-terminate="all">${bulk}</button>`:''}
      </div>`,'session-dialog',true);
    for(const button of document.querySelectorAll('#modal [data-terminate]')){
      const target=button.dataset.terminate;
      const session=target==='all'?null:sessions[target];
      if(session===undefined || session?.current)continue;
      button.onclick=()=>confirmTermination(view,identity,session,bulk);
    }
  }catch(error){
    if(isCurrent())modal(title,`<div class="details"><p role="alert" class="error">${esc(error.message)}</p>
      ${action(returnAction,'Retry','outline')}</div>`,'',true);
  }
}
function tokenList(){
  const now=Date.now();
  return apiTokens.length?`<div class="token-list">${apiTokens.map(token=>{
    const expired=token.expires<=now;
    const format={month:'short',day:'numeric',year:'numeric'};
    const created=date(token.created,format), expires=date(token.expires,format);
    const lastUsed=token.last_used==null?t('Last used: Not recorded'):tf('Last used {date}',{date:date(token.last_used,format)});
    return `<div class="token-row"><div class="token-name"><b data-no-i18n>${esc(token.name)}</b><small>${esc(tf('Created {date}',{date:created}))}</small><small>${esc(lastUsed)}</small></div><div class="token-expiry"><span class="token-state ${expired?'expired':'active'}">${expired?'Expired':'Active'}</span><small>${esc(tf(expired?'Expired {date}':'Expires {date}',{date:expires}))}</small></div>${action('revoke-token-'+token.id,expired?'Remove':'Revoke','outline')}</div>`;
  }).join('')}</div>`:`<div class="empty token-empty">${ic('code',28)}<h3>No API access tokens</h3>${workspaceDeleteAt?'':'<p>Create a named token for an AI assistant, script, or development tool.</p>'}</div>`;
}
const demoTokenNotice='Demo tokens only. These examples cannot access the live API.';
const demoEndpoints={issues:'GET /api/issues?status=Open&limit=3',assignees:'GET /api/assignees'};
function demoRequestForm(){
  const active=apiTokens.filter(token=>token.expires>Date.now());
  if(!active.length)return '';
  return `<form data-form="demo-request">
    <h3>Try a request</h3>
    <label>Access token<select name="token" data-no-i18n>${active.map(token=>`<option value="${token.id}">${esc(token.name)}</option>`).join('')}</select></label>
    <label>API request<select name="endpoint" data-no-i18n>${Object.entries(demoEndpoints).map(([id,label])=>`<option value="${id}">${esc(label)}</option>`).join('')}</select></label>
    ${err}<button class="outline">Run sample request</button>
  </form>`;
}
function apiTokenManager(){
  const workspace='<span data-no-i18n>'+esc(displayWorkspaceName())+'</span>';
  return participant()?`<section class="panel token-manager"><div class="panel-head"><div><h2>Your API access tokens</h2><p>${demo?demoTokenNotice:tf('Tokens belong to your {workspace} account. A secret is shown only once when created.',{workspace})}</p></div>${action('create-api-token','Create token','primary','plus')}</div>${tokenList()}${demo?demoRequestForm():''}</section>`:
    `<section class="panel token-manager signed-out-token"><div><h2>Create an API access token</h2><p>Sign in with an approved workspace account to create and manage named tokens.</p></div>${action('login','Sign in','primary','arrow')}</section>`;
}
async function archivedTokens(){
  modal('Your API access tokens','<div class="details"><p class="loading-note" role="status">Loading…</p></div>');
  const isCurrent=currentDialog();
  try{
    const tokens=await api('tokens',{isCurrent});
    if(!isCurrent())return;
    apiTokens=tokens;
    modal('Your API access tokens',tokenList(),'',true);
  }catch(error){
    if(isCurrent())modal('Your API access tokens',`<div class="details"><p class="error" role="alert" data-message="error">${esc(error.message)}</p>${action('archived-tokens','Retry','outline')}</div>`,'',true);
  }
}
function apiView(){
  const authorization='<code>Authorization: Bearer &lt;access_token&gt;</code>';
  return `<div class="page-heading"><div><h1>API access</h1><p>Connect an AI assistant or development tool to your issue tracker.</p></div></div><div class="api-layout">${navigationPanel()}<section class="panel docs"><h2>Authenticate your tool</h2><p>${tf('Send {authorization} with each request. Read the issue before updating its status. The version field protects changes made by another tester.',{authorization})}</p>
  ${knowledgeApiReference}
  <h2>Track and update issues</h2><dl><dt>GET /api/issues?status=Open</dt><dd>List open tickets, newest first, up to 500 a page.</dd><dt>GET /api/issues?limit=100&before={nextBefore}</dt><dd>Choose a page size from 1 to 500. Pass nextBefore from the previous page as before, and stop when it is null.</dd><dt>GET /api/issues/{id}</dt><dd>Retrieve the description, evidence, and status history.</dd><dt>POST /api/issues</dt><dd>Create a ticket with title, description, priority, and area. Optionally include status, assignee_id, due_date (YYYY-MM-DD), and due_time (HH:MM).</dd><dt>GET /api/assignees</dt><dd>List active workspace members by ID and name. <code>{"id":12,"name":"Alex","assignment_roles":["Tester","iOS developer"]}</code></dd><dt>PATCH /api/issues/{id}</dt><dd>Submit a status and the version you retrieved. Changing to Fixed also requires a comment explaining the fix or its cause.</dd><dt>POST /api/issues/{id}/comments</dt><dd>Send the current version and a comment of up to 4,000 characters. <code>multipart/form-data: version, comment, files</code></dd><dt>PATCH /api/issues/{id}/comments/{commentVersion}</dt><dd>Authors can send the current issue version and replacement comment. Use the original comment’s version in the URL.</dd><dt>DELETE /api/issues/{id}/comments/{commentVersion}</dt><dd>Send the current issue version. Authors have 15 minutes after posting. Administrators can also delete comments with a reason visible to members.</dd><dt>POST /api/issues/{id}/delete</dt><dd>Send the current version. The issue is closed with an automatic comment that it does not need a fix because it was deleted. Only its reporter or an administrator may do this.</dd><dt>PATCH /api/issues/{id}/triage</dt><dd>Send the current version and any fields to update: title, description, priority, area, assignee_id, due_date, or due_time. Use null to clear the assignee, date, or time. To add attachments, send multipart form data with files.</dd><dt>POST /api/logout</dt><dd>Revoke the current token.</dd></dl><h2>Record a verified fix</h2><p>Your coding agent needs separate access to the software repository and its tests. After it applies and verifies a repair, it can mark the ticket fixed.</p><pre>{
  "status": "Fixed",
  "version": 1,
  "comment": "Restored the missing checkout button handler."
}</pre><details><summary>Compatibility: 24-hour sign-in tokens</summary><p>${esc(tf('Use an approved reporter account for {workspace}. The token is valid only in this workspace. Send its name or email and password to receive a bearer token valid for 24 hours.',{workspace:displayWorkspaceName()}))}</p><code>POST ${esc(workspaceUrl('/api/v2/login'))}</code><pre>{"identity":"YOUR_NAME","password":"YOUR_PASSWORD","api":true}</pre><p>An administrator with two-step verification also sends factor with a current authenticator or recovery code.</p></details></section></div>`;
}


let destination=null,detail=null,busy=false,submittingForm=false,sessionLapsed=false;
// After a session lapsed during a submission, bring the page in line with the account the browser
// now has: the same one, another one signed in from a new tab, or none.
async function resumeAfterLapse(){
  // A due-issue editor on the page can still hold a draft after a dialog closes. Leaving the page asks again.
  if(!sessionLapsed||dueDraftChanged())return;
  sessionLapsed=false;
  const previous=me?.id;
  // Ask who the browser is signed in as before changing anything on the page.
  let current;
  try{current=(await api('session')).user?.id;}catch{current=undefined;}
  if(current!==undefined && current===previous)return;
  // Another account, or none: start from a clean slate as a sign-in does, so nothing cached for the
  // previous account (its roster, projects or page) is shown to the next one.
  clearAccount();render();
  let fixes;
  try{fixes=await refresh(true);}catch{/* The sign-in form below lets the person retry. */}
  if(!me){auth(workspaceDeleteAt?'admin':'login');return;}
  render();
  if(workspaceDeleteAt)return;
  try{await navigate('overview',null,true);}finally{startLoginReminders(fixes);}
}
function handoverDialog(id){
  const member=members.find(u=>u.id===id);
  if(!member) throw Error('Refresh User management and choose a member.');
  modal('Hand over first admin role',`<form data-form="handover" data-id="${member.id}">
    <p data-no-i18n><b>${esc(tf('Ask {name} to become the first project administrator of {project}?',{name:member.name,project:rosterName()}))}</b></p>
    <p data-message="info">Nothing changes until they accept. They then become the first project administrator and the current one becomes a reporter, in a single step. The request expires after 7 days.</p>
    ${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary">Send request</button></div></form>`);
}
function handoverReview(){
  if(!adminHandover)return;
  modal('Review request',`<form data-form="accept-handover">
    <p data-no-i18n><b>${esc(tf('You have been asked to take over from {name} as the first project administrator.',{name:adminHandover.name}))}</b></p>
    <p class="help" data-no-i18n>${esc(displayWorkspaceName())}</p>
    <p data-message="warning" data-no-i18n>${esc(tf('If you accept, {name} becomes a reporter and you take their place in a single step. You keep the role until someone accepts it from you.',{name:adminHandover.name}))}${
      isWorkspaceAdmin(me)?'':' '+esc(t('You will need to sign in again.'))}</p>
    ${err}<div class="modal-actions">${action('decline-handover','Decline','outline')}<button class="primary">Accept role</button></div></form>`);
}
function leaveDialog(){
  if(isFirstAdmin){
    modal('Leave project',`<div class="details"><p data-message="info">To leave, first hand over the first admin role in User management.</p>
      <div class="modal-actions">${action('dismiss','Cancel','outline')}${action('nav-users','User management','primary')}</div></div>`);
    return;
  }
  modal('Leave project',`<form data-form="leave">
    <p data-no-i18n><b>${esc(tf('Leave {project}?',{project:displayWorkspaceName()}))}</b></p>
    <p data-message="warning">You will be signed out everywhere and lose access. Your name stays on your issues and comments. You cannot rejoin with this email address.</p>
    ${inp('Current password','currentPassword','password','maxlength="256" autocomplete="current-password"')}
    ${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary danger">Leave project</button></div></form>`);
}
function transferDialog(id,final=false){
  const member=members.find(u=>u.id===id);
  if(!member) throw Error('Refresh User management and choose a reporter.');
  const question=tf('Transfer your administrator role in {project} to {name}?',{project:rosterName(),name:member.name});
  modal(final?'Confirm admin transfer':'Transfer my admin role',`<form data-form="${final?'transfer':'review-transfer'}" data-id="${member.id}">
    <p data-no-i18n><b>${esc(question)}</b></p>
    <p data-message="warning">${final
      ? esc(tf('Clicking “{action}” will log you out immediately. When you sign in again, you will still have access to User management, but you will no longer have administrator privileges for this project.',{action:t('Transfer my admin role')}))
      : 'You will become a reporter. Both of you will need to sign in again.'}</p>
    ${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="${final?'primary danger':'primary'}">${final?'Transfer my admin role':'Continue'}</button></div></form>`);
}

function modal(title,body,dialogClass='',keepOpen=false){if(dialogClass!=='issue-detail-modal')releaseIssueResources();modalRevision++;const d=document.getElementById('modal'),alreadyOpen=d.open,scrollTop=d.scrollTop;if(alreadyOpen&&!keepOpen)d.close();d.className=dialogClass;d.innerHTML=`<div class="dialog-head"><h2 id="dialog-title">${title}</h2><button class="iconbtn" aria-label="Close" data-action="dismiss"${hint('dismiss')}>${ic('x')}</button></div>${body}`;d.setAttribute('aria-labelledby','dialog-title');translateTree(d);if(!alreadyOpen||!keepOpen){d.showModal();d.scrollTop=0;}else d.scrollTop=scrollTop;}
function syncExportControls(feedback, preparing, preserveResult=false){
  if(!feedback)return;
  for(const button of feedback.closest('dialog').querySelectorAll('.export-options button'))button.disabled=preparing;
  if(!preserveResult)setMessage(feedback,null,preparing?t('Preparing your report…'):'');
}
const messageIcons={success:'check',error:'xCircle',info:'info',warning:'warning'};
// Use the same SVG paths for toasts and text-only live regions. CSS masks
// survive textContent updates without changing the announced message.
for(const [kind,name] of Object.entries(messageIcons)){
  root.style.setProperty('--icon-'+kind,iconMask(name));
}
function setMessage(element,kind,text){
  if(kind)element.dataset.message=kind;
  else delete element.dataset.message;
  element.textContent=text;
}
let toastTimer, toastObserver;
function toast(msg,kind='success'){
  clearTimeout(toastTimer);
  toastObserver?.disconnect();
  // A native modal sits above every page z-index. Nested dialogs are appended
  // after their parent, so keep the message in the last open dialog.
  let el=root.querySelector('.toast');
  if(!el){
    el=document.createElement('div');
    el.className='toast';
    el.setAttribute('role','status');
  }
  function positionToast(){
    const host=Array.from(root.querySelectorAll('dialog[open]')).at(-1)??root;
    if(el.parentElement!==host)host.append(el);
  }
  positionToast();
  el.dataset.kind=kind;
  el.textContent=t(msg);
  el.insertAdjacentHTML('afterbegin',ic(messageIcons[kind],20));
  el.classList.add('visible');
  // Keep the toast across dialog changes and in-place issue navigation,
  // but never restore an old notification after a full page render.
  const modal=root.querySelector('#modal');
  toastObserver=new window.MutationObserver(records=>{
    if(!modal?.isConnected)return;
    if(!el.isConnected||records.some(record=>record.type==='attributes'))positionToast();
  });
  toastObserver.observe(root,{subtree:true,childList:true,attributeFilter:['open']});
  toastTimer=setTimeout(()=>{
    toastObserver.disconnect();
    el.classList.remove('visible');
  },3200);
}
const inp=(label,name,type='text',attrs='')=>{
  const input=`<input name="${name}" type="${type}" required ${attrs}>`;
  if(type!=='password'||name==='setupKey') return `<label>${label}${input}</label>`;
  return `<label>${label}<span class="password-input">${input}<button type="button" class="password-toggle" data-action="toggle-password" aria-label="Show ${label.toLowerCase()}" aria-pressed="false">${ic('eye')}</button></span></label>`;
};
const minimumPasswordLength=policy=>Math.max(defaultPasswordPolicy.minLength,policy?.minLength??0);
const passwordHint=policy=>{
  const length=tf('At least {count} characters',{count:minimumPasswordLength(policy)});
  const rules=[length,policy.requireUpper&&t('uppercase'),policy.requireLower&&t('lowercase'),policy.requireNumber&&t('number'),policy.requireSymbol&&t('symbol')].filter(Boolean);
  return rules.join(', ');
};
const passwordHelp=policy=>esc(tf('Password rules: {rules}',{rules:passwordHint(policy)}));
const newPasswordAttrs=(policy=passwordPolicy)=>`minlength="${minimumPasswordLength(policy)}" maxlength="256" autocomplete="new-password" placeholder="${esc(passwordHint(policy))}"`;
// Keep the browser's constraint rules and localized messages, and show
// errors next to their fields, including when submitting with the keyboard.
let validationId=0;
const fieldErrors=new WeakMap();
function clearFieldError(field){
  const error=fieldErrors.get(field);
  if(!error)return;
  const ids=field.getAttribute('aria-describedby')?.split(/\s+/).filter(id=>id!==error.id);
  if(ids?.length)field.setAttribute('aria-describedby',ids.join(' '));
  else field.removeAttribute('aria-describedby');
  field.removeAttribute('aria-invalid');
  error.remove();
  fieldErrors.delete(field);
}
root.addEventListener('invalid',event=>{
  const field=event.target;
  if(!field.closest('dialog')||!field.validationMessage||!field.form)return;
  event.preventDefault();
  field.closest('.markdown-editor')?.querySelector('#write-tab').click();
  let error=fieldErrors.get(field);
  if(!error){
    error=document.createElement('span');
    error.id='field-error-'+(++validationId);
    error.className='field-error';
    (field.closest('.password-input')||field).after(error);
    field.setAttribute('aria-invalid','true');
    field.setAttribute('aria-describedby',[field.getAttribute('aria-describedby'),error.id].filter(Boolean).join(' '));
    fieldErrors.set(field,error);
  }
  setMessage(error,'error',field.validationMessage);
  const first=Array.from(field.form.elements).find(control=>control.willValidate&&!control.validity.valid);
  if(field===first)field.focus();
},true);
for(const event of ['input','change'])root.addEventListener(event,e=>{
  clearFieldError(e.target);
  // A change can also disable a dependent field, such as a custom work area.
  if(event==='change'&&e.target.form){
    for(const control of e.target.form.elements){
      if(!control.willValidate||control.validity.valid)clearFieldError(control);
    }
  }
});

const err='<p class="form-error" role="alert" data-message="error" hidden></p>';
const localDateValue=value=>{const d=new Date(value);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);};
function syncTokenExpiryForm(form){
  const byDate=form.elements.expiryMode.value==='date';
  const validity=form.querySelector('[data-token-validity]'), expiryDate=form.querySelector('[data-token-date]');
  validity.classList.toggle('is-disabled',byDate);
  validity.setAttribute('aria-disabled',String(byDate));
  form.elements.validity_days.disabled=byDate;
  expiryDate.classList.toggle('is-disabled',!byDate);
  expiryDate.setAttribute('aria-disabled',String(!byDate));
  form.elements.expiry_date.disabled=!byDate;
  form.elements.expiry_date.required=byDate;
}
function createApiTokenForm(){
  const tomorrow=localDateValue(Date.now()+86400000),
    // The server counts whole UTC days, which can be a day behind the member's own calendar.
    maximum=new Date(Date.now()+365*86400000).toISOString().slice(0,10);
  // The server keeps at most 20 active tokens an account; say so before the form is filled in.
  const active=apiTokens.filter(token=>token.expires>Date.now()).length;
  const limit=active>=20?`<p class="error" role="status" data-message="warning">${esc(tf('You already have {count} active API access tokens, the most you can keep. Revoke one before creating another.',{count:active}))}</p>`:'';
  modal('Create an API access token',`<form data-form="api-token"><p class="form-intro">${demo?demoTokenNotice:'Name this token for the AI assistant, script, or device that will use it. The secret is shown only once.'}</p>${limit}
    ${inp('Token name','name','text','maxlength="80" placeholder="Example: Release assistant" autocomplete="off"')}
    <label>Expiration method<select name="expiryMode" id="token-expiry-mode"><option value="period">Validity period</option><option value="date">Expiry date</option></select></label>
    <label class="token-expiry-option" data-token-validity aria-disabled="false">Validity period <span class="token-disabled-note">Unavailable</span><select name="validity_days">${[1,7,30,90,180,365].map(value=>`<option value="${value}" ${value===30?'selected':''}>${esc(tf(value===1?'{count} day':'{count} days',{count:value}))}</option>`).join('')}</select></label>
    <label class="token-expiry-option is-disabled" data-token-date aria-disabled="true">Expiry date <span class="token-disabled-note">Unavailable</span><input name="expiry_date" type="date" min="${tomorrow}" max="${maximum}" value="${tomorrow}" disabled></label>
    ${demo?'':'<p class="help">You can revoke the token at any time. Account blocking, password changes, and “Sign out everywhere” also revoke it.</p>'}${err}
    <div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary">Create token</button></div></form>`);
}
function showCreatedApiToken(token){
  const name='<b data-no-i18n>'+esc(token.name)+'</b>';
  modal('API access token created',`<div class="details token-created"><p data-message="success">${tf('{name} is ready. Copy it now—this secret will not be shown again.',{name})}</p><div class="share-link-row"><label>Access token<input readonly spellcheck="false" aria-label="New API access token" value="${esc(token.access_token)}"></label>
      ${copyButton('copy-api-token','Copy token')}</div><div class="copy-status" role="status"></div>
    <div class="token-warning" data-message="warning">${demo?demoTokenNotice:'Store this token in your tool’s secret manager. Anyone with the token can use your workspace access until it expires or is revoked.'}</div>
    <div class="modal-actions">${action('dismiss','Done','primary')}</div></div>`,'token-modal');
}
function auth(mode='login'){const recover=mode==='recover',admin=mode==='admin'||mode==='setup'||recover,signup=mode==='register',setup=mode==='setup',creating=signup||setup;
const adding=mode==='login' && accounts.choices.length>0;
modal(creating?(setup?'Set up administrator':'Request reporter access'):recover?'Recover administrator access':admin?'Administrator sign in':adding?'Sign in with another account':'Reporter sign in',`<form data-form="${mode}"><p class="form-intro">${setup?'Use your private setup key to create the first administrator.':recover?'Use your private setup key to choose a new password for the site owner. Every session of that account is signed out.':signup?'Request reporter access. This project’s administrator must approve your account before you can sign in.':admin?'Manage users and monitor workspace testing statistics.':'Sign in to report issues and update their status.'}</p>
  <div class="auth-workspace" role="group" aria-labelledby="workspace-label">
    <span id="workspace-label">Workspace</span>
    <div class="auth-workspace-value">
      <div data-no-i18n><b>${esc(displayWorkspaceName())}</b>${displayWorkspaceName()===workspaceCode?'':'<small>'+esc(workspaceCode)+'</small>'}</div>
      ${action('switch-workspace','Change','text-btn')}
    </div>
  </div>
${creating?inp('Name','name','text','maxlength="60" autocomplete="username"')+inp('Email','email','email','maxlength="254" autocomplete="email"'):inp('Name or email','identity','text','autocomplete="username" maxlength="254"')}${signup&&requestEmailVerification?'':inp(recover?'New password':'Password','password','password',creating||recover?newPasswordAttrs():'autocomplete="current-password" maxlength="256"')+(creating||recover?`<p class="password-help">${passwordHelp(passwordPolicy)}</p>`:'')}${setup||recover?inp('Administrator setup key','setupKey','password','autocomplete="off"'):''}${!creating&&!recover?'<div hidden data-login-factor><label>Authenticator or recovery code<input name="factor" disabled autocomplete="one-time-code" spellcheck="false" maxlength="64"></label></div>':''}${err}<button type="submit" class="primary large">${setup?'Create account':recover?'Reset password':signup?'Request access':'Sign in'} ${ic('arrow',16)}</button><div class="form-links">${adding?action('choose-account','Choose an account','text-btn'):''}${admin?(isDefaultProject(workspaceCode)?(mode==='admin'?action('setup','First-time administrator setup','text-btn')+action('recover','Forgot the administrator password?','text-btn'):action('admin','Back to sign in','text-btn')):''):action(signup?'login':'register',signup?'Already have an account? Sign in':'Request reporter access','text-btn')}${action(admin?'login':'admin',admin?'Reporter sign in':'Administrator sign in','text-btn')}${isDefaultProject(workspaceCode)?action('free-signup','Create free workspace','text-btn'):''}</div></form>`);}
function signInLink(code,path,label) {
  const copyLabel=esc([t('Copy link'),t(label),code].join(' · '));
  return `<span class="sign-in-link">
    <a href="${esc(workspaceUrl(path,code))}">${esc(t(label))}</a>
    <button type="button" class="iconbtn copy-button" data-action="copy-sign-in-link" aria-label="${copyLabel}" title="Copy link">${ic('copy',16)}</button>
  </span>`;
}
function workspacesView() {
  return `<div class="page-heading"><div><h1>Site management</h1><p>Manage workspace access, attachment storage and upload limits.</p></div>
    <div class="actions">${action('restore-workspace','Restore workspace','outline')}
      ${action('create-workspace','Create workspace','primary','plus')}</div></div>
    <section class="panel workspaces-panel"><div class="panel-head"><div class="title-row"><h2>Workspaces</h2><span class="count">${projects.length}</span></div></div>
      ${projects.map(project => `<div class="owner-workspace">
        <div><h3 data-no-i18n>${esc(displayWorkspaceName(project.name,project.code))}</h3><small data-no-i18n>${esc(project.code)}</small> ${project.deleteAt?'<small>Archived project</small>':''}
          <div class="workspace-links">
            ${signInLink(project.code,'/login','Reporter sign-in')}
            ${signInLink(project.code,'/admin','Admin sign-in')}
          </div></div>
        <div class="actions">${action('workspace-issues:'+project.code+':0','Issues <span class="count">'+project.issueCount+'</span>','outline')}
          ${action('settings-'+project.code,'Project settings','outline')}
          ${action('cleanup-'+project.code,'Clean up files','outline')}
          ${action('members-'+project.code,'Manage members','outline')}
          ${action('admins-'+project.code,'Manage project-admins','outline')}
          ${project.lifecycleId && (!project.deleteAt || project.deleteAt>Date.now())?action('housekeep:'+project.code,'Delete workspace','primary danger'):''}</div>
      </div>`).join('')}</section>
    ${owner()?trafficPanel():''}
    <div data-site-storage>${storagePanel(storageUsage,storageState)}</div>`;
}
async function showWorkspaceIssues(projectCode,offset,trigger) {
  const project=projects.find(item=>item.code===projectCode);
  if(!project)return;
  const epoch=accountEpoch, navigation=navigationRequest, revision=modalRevision;
  const dialog=trigger.closest('dialog');
  const isCurrent=()=>epoch===accountEpoch&&navigation===navigationRequest&&revision===modalRevision&&
    trigger.isConnected&&(!dialog||dialog.open);
  trigger.disabled=true;
  try {
    const list=await api('workspaces/'+encodeURIComponent(projectCode)+'/issues?offset='+offset,{isCurrent});
    if(!isCurrent())return;
    const pageAction='workspace-issues:'+projectCode+':';
    modal('Issues',`<div class="details"><p><b data-no-i18n>${esc(displayWorkspaceName(project.name,projectCode))}</b></p>
      ${list.items.length?list.items.map(issue=>`<div class="cleanup-row workspace-issue"><div>
        <small data-no-i18n>${esc(code(issue.number,projectCode))}</small><b data-no-i18n>${esc(issue.title)}</b>
        </div>${status(issue.status,list.workflow??null)}</div>`).join(''):'<p>No issues found.</p>'}
      <div class="modal-actions page-navigation">${offset?pageButton(pageAction+Math.max(0,offset-20),false):''}
        ${list.hasMore?pageButton(pageAction+(offset+20),true):''}</div></div>`);
  }catch(error){
    if(isCurrent())throw error;
  }finally{
    trigger.disabled=false;
  }
}
const displayAssignmentRole = role => assignmentRoleChoices.includes(role) ? t(role) : role;
function assigneeLabel(member) {
  return [member.name,...(member.assignment_roles||[]).map(displayAssignmentRole)].join(' · ');
}
function memberRolesForm(project,roster) {
  if (!roster?.length) return '';
  return `<details class="assignment-settings"><summary>Assignment roles</summary>
    <form data-form="member-roles" data-project="${esc(project)}">
      <label>Project member<select name="member" required><option value="">Choose a member</option>
        ${roster.map(u=>`<option value="${esc(u.id)}" data-roles="${esc(JSON.stringify(u.assignment_roles))}" data-no-i18n>${esc(u.name)}</option>`).join('')}
      </select></label>
      <fieldset class="password-rules" data-role-fields disabled><legend>Assignment roles</legend>
        <div class="rule-options">${assignmentRoleChoices.map(role=>`<label><input type="checkbox" name="roles" value="${esc(role)}">${esc(role)}</label>`).join('')}</div>
        <label>Custom roles (one per line)<textarea name="custom_roles" rows="2"></textarea></label>
      </fieldset>
      ${err}<div class="modal-actions"><button class="primary" disabled>Save roles</button></div>
    </form></details>`;
}
function selectRoleMember(form) {
  const selected=form.elements.member.selectedOptions[0];
  const roles=JSON.parse(selected.dataset.roles||'[]');
  form.querySelector('[data-role-fields]').disabled=!selected.value;
  form.querySelector('button').disabled=!selected.value;
  for(const checkbox of form.querySelectorAll('[name=roles]')) checkbox.checked=roles.includes(checkbox.value);
  form.elements.custom_roles.value=roles.filter(role=>!assignmentRoleChoices.includes(role)).join('\n');
  form.querySelector('.form-error').hidden=true;
}
function projectTypeFields(projectType=defaultProjectType) {
  const custom=!projectTemplates.has(projectType);
  return `<label>Project type<select name="typePreset">
    ${[...projectTemplates.keys()].map(type=>option(type,projectType)).join('')}
    <option value="" ${custom?'selected':''}>Custom project type</option></select></label>
    <label data-custom-type ${custom?'':'hidden'}>Custom project type<input name="customType" maxlength="60" required
      ${custom?'':'disabled'} value="${esc(custom?projectType:'')}"></label>`;
}
function workAreaForm(project,settings) {
  if(!settings) return '';
  return `<details class="assignment-settings"><summary>Project type and work areas</summary>
    <form data-form="work-areas" data-project="${esc(project)}" data-revision="${settings.revision}">
      ${projectTypeFields(settings.projectType)}
      <label>Work areas (one per line)<textarea name="workAreas" rows="6" data-no-i18n></textarea></label>
      <p class="help">General and Other are always available.</p>
      ${err}<div class="modal-actions">${action('reset-areas','Use template areas','outline')}<button class="primary">Save work areas</button></div>
    </form></details>`;
}
const statusLines=(list,workflow)=>list.map(s=>statusName(s,workflow)).join('\n');
const draftWorkflow=form=>({projectType:form.dataset.type,resolutionLabel:form.elements.resolutionLabel.value||null});
function previewWorkflow(form,relabel){
  const workflow=draftWorkflow(form);
  const field=form.elements.statuses;
  if(relabel)field.value=field.value.split('\n').map(line=>
    resolutionLabels.includes(line.trim())?resolutionLabel(workflow):line).join('\n');
  for(const node of form.querySelectorAll('[data-workflow-text]')){
    node.textContent=t(workflowText(node.dataset.workflowText,workflow));
  }
}
// Editing the resolution line directly is equivalent to choosing the other label.
function syncTypedLabel(form){
  const names=form.elements.statuses.value.split('\n').map(s=>s.trim()).filter(s=>resolutionLabels.includes(s));
  if(names.length===1&&names[0]!==resolutionLabel(draftWorkflow(form))){
    form.elements.resolutionLabel.value=names[0];
    previewWorkflow(form,false);
  }
}
root.addEventListener('input',({target})=>{
  if(target.matches('form[data-form="issue-workflow"] textarea[name="statuses"]'))syncTypedLabel(target.form);
});
root.addEventListener('change',({target})=>{
  if(target.matches('form[data-form="issue-workflow"] select[name="resolutionLabel"]'))previewWorkflow(target.form,true);
});
const limitHelp=settings=>`${resolutionLabel(settings)} and closed issues count toward the limit.`;
function refreshLimitHelp(dialog,saved){
  for(const node of dialog.querySelectorAll('[data-limit-help]')){
    node.textContent=t(limitHelp(saved));
  }
}
// Preserve unsaved workflow edits while saving project type in the adjacent form.
function refreshWorkflowType(dialog,type){
  const form=dialog.querySelector('[data-form="issue-workflow"]');
  if(!form||!type)return;
  syncTypedLabel(form);
  form.dataset.type=type;
  const field=form.elements.statuses;
  const saved={projectType:type,resolutionLabel:form.dataset.savedLabel||null};
  refreshLimitHelp(dialog,saved);
  previewWorkflow(form,true);
  field.defaultValue=statusLines(field.defaultValue.split('\n').map(statusKey),saved);
}
function showSavedWorkflow(form,saved){
  refreshLimitHelp(form.closest('dialog'),saved);
  form.dataset.savedLabel=form.elements.resolutionLabel.value=saved.resolutionLabel??'';
  form.elements.statuses.defaultValue=form.elements.statuses.value=statusLines(saved.statuses??defaultStatuses,saved);
  previewWorkflow(form,false);
}
function workflowForm(project,settings) {
  if(!settings) return '';
  const rules=statusRules(settings);
  const label=text=>`<span data-workflow-text="${esc(text)}">${esc(workflowText(text,settings))}</span>`;
  return `<details class="assignment-settings"><summary>Issue workflow</summary>
    <form data-form="issue-workflow" data-project="${esc(project)}" data-revision="${settings.revision}"
      data-type="${esc(settings.projectType??defaultProjectType)}" data-saved-label="${esc(settings.resolutionLabel??'')}">
      <label>Resolution label<select name="resolutionLabel">
        <option value="">Project default</option>
        ${resolutionLabels.map(name=>option(name,settings.resolutionLabel)).join('')}
      </select></label>
      <label>Issue statuses (one per line)<textarea name="statuses" rows="5" required data-no-i18n>${esc(statusLines(settings.statuses??defaultStatuses,settings))}</textarea></label>
      <p class="help">${label('Add or remove lines to change the choices. The first status is the default for new issues. Only Fixed and Closed count as resolved. Removing a status keeps it on existing issues until someone changes it.')}</p>
      <fieldset class="password-rules"><legend>Status changes</legend>
        <div class="rule-options"><label><input type="checkbox" name="assigneeRule" aria-describedby="assignee-rule-help" ${rules.assigneeRule?'checked':''}>${label(handoffMessages.assigneeOnly)}</label></div>
        <p class="help" id="assignee-rule-help">${label('Keep Open first. Custom statuses follow the same rules as In progress.')}</p>
        <div class="rule-options"><label><input type="checkbox" name="reporterRule" aria-describedby="handoff-rule-help" ${rules.reporterRule?'checked':''}>${label(handoffMessages.reporterOnly)}</label></div>
        <p class="help" id="handoff-rule-help">${label('An issue must be Fixed before it can be closed. Keep Open first, plus Fixed and Closed.')}</p>
      </fieldset>
      ${err}<div class="modal-actions"><button class="primary">Save workflow</button></div>
    </form></details>`;
}
// Work areas and the workflow rule are saved with one revision, so a save in either form updates both.
function syncAreaRevision(dialog,revision) {
  for(const form of dialog.querySelectorAll('form[data-form="work-areas"],form[data-form="issue-workflow"]'))form.dataset.revision=String(revision);
}
function configureProjectType(form) {
  const preset=form.elements.typePreset;
  preset.addEventListener('change',()=>{
    form.querySelector('[data-custom-type]').hidden=Boolean(preset.value);
    form.elements.customType.disabled=Boolean(preset.value);
  });
}
// Each work-area form gets its listeners once. A save then shows the saved list through the same
// controller, so the per-type drafts its listeners keep stay consistent.
const workAreaControllers=new WeakMap();
function configureWorkAreas(form,initialAreas) {
  configureProjectType(form);
  const {typePreset,workAreas}=form.elements;
  const drafts=new Map();
  let selected=typePreset.value, keysByLabel;
  function display(areas) {
    keysByLabel=new Map();
    workAreas.value=areas.map(area=>{
      const label=workAreaLabel(area,areas);
      if(label!==area) keysByLabel.set(label,area);
      return label;
    }).join('\n');
  }
  display(initialAreas.filter(area=>area!=='General'));
  typePreset.addEventListener('change',()=>{
    drafts.set(selected,{text:workAreas.value,keysByLabel});
    selected=typePreset.value;
    const draft=drafts.get(selected);
    if(draft){
      workAreas.value=draft.text;
      keysByLabel=draft.keysByLabel;
    }else display(projectTemplates.get(selected)||[]);
  });
  form.querySelector('[data-action="reset-areas"]').addEventListener('click',()=>{
    display(projectTemplates.get(selected)||[]);
  });
  form.addEventListener('formdata',event=>{
    const lines=workAreas.value.split('\n').map(line=>keysByLabel.get(line.trim())??line);
    event.formData.set('workAreas',lines.join('\n'));
  });
  workAreaControllers.set(form,saved=>{
    drafts.clear();selected=typePreset.value;
    display(saved.filter(area=>area!=='General'));
  });
}
function currentDialog(dialog=document.getElementById('modal')){
  const epoch=accountEpoch, revision=modalRevision;
  return ()=>epoch===accountEpoch&&revision===modalRevision&&dialog.isConnected&&dialog.open;
}
function workspaceSettings(project) {
  if(demo){
    const {areaSettings,deadline,unresolvedDays}=demo.state;
    modal('Project settings',`<div class="details"><p class="demo-note">These settings apply only to your sample workspace.</p></div>
      ${memberRolesForm(project,members)}${workAreaForm(project,areaSettings)}${workflowForm(project,areaSettings)}
      <form data-form="workspace-settings" data-project="${esc(project)}">
        ${inp('Project name','name','text',`maxlength="80" value="${esc(projectLabel())}"`)}
        ${inp('Unresolved issue warning (days)','unresolvedDays','number',`min="1" max="36500" step="1" value="${unresolvedDays}"`)}
        <label>Project deadline (UTC, optional)<input type="date" name="deadline" value="${esc(deadline)}"></label>
        ${err}<div class="modal-actions">${action('reset-demo','Reset demo','text-btn')}${action('dismiss','Cancel','outline')}<button class="primary">Save settings</button></div>
      </form>`,'project-settings-modal');
    configureWorkAreas(root.querySelector('[data-form="work-areas"]'),areaSettings.workAreas);
    return;
  }
  modal('Project settings',`<div class="details"><p class="loading-note" role="status">Loading project settings…</p></div>`);
  void loadProjectSettings(project,currentDialog());
}
async function loadProjectSettings(project,isCurrent){
  let settings;
  try {
    settings=await api('workspaces/'+encodeURIComponent(project)+'/settings?view=editor',{isCurrent});
    if(typeof settings?.name!=='string')throw Error();
  } catch {
    if(isCurrent())modal('Project settings',`<div class="details"><p role="alert" data-message="error">Project settings could not be loaded.</p>
      ${action('retry-project-settings:'+esc(project),'Retry','outline')}</div>`,'',true);
    return;
  }
  if(!isCurrent())return;
  showWorkspaceSettings(project,settings);
  // Replacing the loading dialog removes its focused close button.
  if(!root.querySelector('.shortcut-help[open]')){
    root.querySelector('#modal .dialog-head button').focus({preventScroll:true});
  }
}
function usageMeter(used,limit,label){
  return `<meter min="0" max="${limit}" high="${Math.floor(limit*0.9)}" value="${Math.min(used,limit)}" aria-label="${esc(t(label))}"></meter>`;
}
function issueUsageMarkup({issueCount,issueLimit}){
  // Older Workers send the limit alone. Never imply that an unknown count is zero.
  if(!Number.isSafeInteger(issueCount))return `<strong>${esc(issueLimit??t('Unlimited'))}</strong>`;
  const capped=Number.isSafeInteger(issueLimit)&&issueLimit>0;
  const count=issueCount.toLocaleString(locale());
  const total=capped?tf('{count} issues',{count:count+' / '+issueLimit.toLocaleString(locale())}):t('Total issues')+' '+count;
  const percent=capped?(issueCount/issueLimit).toLocaleString(locale(),{style:'percent',maximumFractionDigits:0,roundingMode:'floor'}):t('Unlimited');
  return `<span class="usage-row"><strong dir="auto">${esc(total)}</strong> <span>${esc(percent)}</span></span>
    ${capped?usageMeter(issueCount,issueLimit,'Issue limit'):''}`;
}
function projectUsageMarkup(usage){
  const total=`<strong>${size(usage.usedBytes)}</strong> · ${esc(tf(usage.fileCount===1?'{count} attachment':'{count} attachments',{count:usage.fileCount}))}`;
  // Older Workers return only the total.
  if(!['imageBytes','videoBytes','otherBytes'].every(key=>Number.isSafeInteger(usage[key])))return total;
  const quotaBytes=Number.isSafeInteger(usage.storageMiB)?usage.storageMiB*1024*1024:null;
  const quota=quotaBytes===null?esc(tf('Quota: {quota}',{quota:t('Unlimited')})):
    esc(tf('Quota: {quota} ({percent}% used)',{quota:size(quotaBytes),percent:Math.floor(usage.usedBytes/quotaBytes*100)}));
  const meter=quotaBytes===null?'':usageMeter(usage.usedBytes,quotaBytes,'Attachment storage used');
  const types=[['Screenshots and images',usage.imageBytes],['Videos',usage.videoBytes],['Other files',usage.otherBytes]]
    .map(([label,bytes])=>`<span class="usage-row"><span>${esc(t(label))}</span> <span>${size(bytes)}</span></span>`).join('');
  return `<span class="usage-row"><span>${total}</span> <span>${quota}</span></span>
    ${meter}<span class="usage-types">${types}</span>`;
}
async function loadProjectUsage(project,element,active){
  const isCurrent=()=>active()&&element.isConnected;
  setMessage(element,null,t('Loading attachment usage…'));
  try {
    const usage=await api('workspaces/'+encodeURIComponent(project)+'/settings?view=usage',{isCurrent});
    if(!Number.isSafeInteger(usage?.usedBytes)||!Number.isSafeInteger(usage?.fileCount))throw Error();
    if(isCurrent()){delete element.dataset.message;element.innerHTML=projectUsageMarkup(usage);}
  } catch {
    if(!isCurrent())return;
    element.dataset.message='error';
    element.innerHTML=esc(t('Usage could not be loaded.'))+' '+action('retry-project-usage:'+esc(project),'Retry','text-btn');
  }
  if(isCurrent())translateTree(element);
}
function restoreWorkspaceForm(){
  modal('Restore workspace',`<form data-form="restore-workspace">
    <p>Choose a trusted project export from this site. Existing workspaces cannot be overwritten.</p>
    <label>Downloaded project archive<input type="file" name="archive" accept=".tar" required></label>
    <p class="help">Up to 100 MiB total, including up to 12 MiB of project records.</p>
    ${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary">Continue</button></div></form>`);
}

async function previewRestore(file){
  const isCurrent=currentDialog();
  if(file.size>100*1024*1024)throw Error('The project archive exceeds 100 MiB.');
  // Read the small metadata entry locally before the owner confirms the upload.
  const header=await file.slice(0,512).text();
  let project;
  try{
    const length=parseInt(header.slice(124,136),8);
    if(header.startsWith('project.json\0') && length>0 && length<=4096)
      project=JSON.parse(await file.slice(512,512+length).text());
  }catch{/* The selection is not a project export. */}
  if(!isCurrent())return;
  if(typeof project?.code!=='string' || typeof project.name!=='string' || !(project.formatVersion>=2))
    throw Error('The project archive is invalid, incomplete or unsupported.');
  modal('Restore workspace',`<form data-form="confirm-restore">
    <p><b data-no-i18n>${esc(project.name)} (${esc(project.code)})</b> · ${size(file.size)}</p>
    <p data-message="warning">The workspace will be active. Reset administrator and member passwords and reissue pending invitations after restoration.</p>
    <p class="loading-note" role="status"></p>${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary">Restore workspace</button></div></form>`);
  root.querySelector('[data-form="confirm-restore"]').archiveFile=file;
}

function confirmHousekeeping(project,step){
  const heading=['Delete this workspace?','Release the workspace code?','Confirm workspace deletion'][step-1];
  const explanation=['All members will lose access. Cleanup permanently removes the issues, attachments and project settings.',
    'After cleanup, another project can use this workspace code and its sign-in links.',
    'Type the workspace code below. The workspace is archived first, so members lose access and nothing changes while its project archive downloads. If you stop before deletion, reactivate it in Project settings.'][step-1];
  modal(heading,`<form data-form="housekeeping-confirm" data-project="${esc(project.code)}" data-step="${step}">
    <p>${esc(tf('Confirmation {step} of 3',{step}))}</p><p><b data-no-i18n>${esc(project.name)} (${esc(project.code)})</b></p><p data-message="warning">${explanation}</p>
    ${step===3?inp('Workspace code','code','text','autocomplete="off" spellcheck="false"'):''}
    ${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary danger">${step===3?'Confirm and download archive':'Continue'}</button></div></form>`);
}

async function downloadHousekeepingArchive(project){
  const isCurrent=currentDialog();
  if(!Number.isSafeInteger(project.lifecycleId))throw Error('The workspace changed. Reload Site management.');
  const filename=project.code+'-project.tar';
  const handle=window.showSaveFilePicker?await window.showSaveFilePicker({suggestedName:filename}):null;
  if(!isCurrent())return;
  // Archive first. Members can no longer sign in or make changes, so the download matches the
  // workspace when deletion is confirmed, and their activity cannot invalidate it.
  if(!project.deleteAt && !project.archivedForDeletion){
    await send('workspaces/'+project.code+'/lifecycle',{status:'Archive',lifecycleId:project.lifecycleId},'PATCH');
    project.archivedForDeletion=true;
    if(!isCurrent())return;
  }
  const response=await requestApi('workspaces/'+project.code+'/export?housekeeping='+project.lifecycleId,{isCurrent});
  if(response.headers.get('Content-Type')!=='application/x-tar')throw Error('Project export failed. Try again.');
  if(handle){
    await response.body.pipeTo(await handle.createWritable());
    return deleteAfterBackup(project.code,await handle.getFile(),isCurrent);
  }
  const archive=await response.blob();
  if(!isCurrent())return;
  const url=URL.createObjectURL(archive), link=document.createElement('a');
  link.href=url;link.download=filename;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
  modal('Verify the downloaded archive',`<form data-form="housekeeping-delete" data-project="${esc(project.code)}">
    <p data-message="warning">${esc(tf('Select the archive you saved for {code} to finish deletion.',{code:project.code}))}</p>
    <label>Downloaded project archive<input type="file" name="archive" required></label>
    ${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary danger">Verify archive and delete workspace</button></div></form>`);
}

async function housekeepingReceipt(file){
  // The TAR ends with the integrity header, one JSON block and two zero blocks.
  const tail=new Uint8Array(await file.slice(-2048).arrayBuffer());
  if(tail.length===2048 && !tail.subarray(1024).some(Boolean)){
    const decode=bytes=>new TextDecoder().decode(bytes).split('\0')[0];
    if(decode(tail.subarray(0,100))==='integrity.json'){
      const record=JSON.parse(decode(tail.subarray(512,1024)));
      if(record.length===file.size-2048 && record.housekeepingReceipt){
        const hash=sha256.create(), chunkSize=1024*1024;
        for(let offset=0;offset<record.length;offset+=chunkSize){
          const chunk=file.slice(offset,Math.min(offset+chunkSize,record.length));
          hash.update(new Uint8Array(await chunk.arrayBuffer()));
        }
        const digest=Array.from(hash.digest(),byte=>byte.toString(16).padStart(2,'0')).join('');
        if(digest!==record.sha256)throw Error('The saved archive is damaged. Download a fresh copy before deleting this workspace.');
        return record.housekeepingReceipt;
      }
    }
  }
  throw Error('Select the complete archive downloaded for workspace deletion.');
}

async function deleteAfterBackup(code,file,isCurrent){
  const receipt=await housekeepingReceipt(file);
  if(!isCurrent())return;
  await send('workspaces/'+code+'/housekeeping',{receipt});
  if(isCurrent())await navigate('workspaces');
  toast('Workspace deletion started. Its code becomes available when cleanup finishes.','info');
}

function archiveDeadline(timestamp){
  return `<p data-message="warning">Scheduled for permanent deletion <time datetime="${new Date(timestamp).toISOString()}">${esc(new Date(timestamp).toLocaleString(locale(),{timeZone:'UTC'}))} UTC</time>.</p>`;
}
function projectLifecycleControls(project,lifecycle){
  const path=workspaceUrl('/api/v2/workspaces/'+encodeURIComponent(project)+'/export');
  const button=lifecycle.protected?'':lifecycle.status==='Archive'?action('activate-project:'+project,'Reactivate project','primary'):
    action('archive-project:'+project,'Archive project','outline');
  return `<a class="outline" download href="${esc(path)}">Export project</a> ${button}`;
}
function pageButton(actionName,forward){
  const keys=forward?'l ArrowRight':'h ArrowLeft';
  return `<button type="button" class="outline" data-action="${esc(actionName)}" aria-keyshortcuts="${keys}">${forward?'Next':'Previous'}</button>`;
}
function showWorkspaceSettings(project,settings){
  const policy={...defaultPasswordPolicy,minLength:minimumPasswordLength(settings),
    requireUpper:Boolean(settings.requireUpper),requireLower:Boolean(settings.requireLower),
    requireNumber:Boolean(settings.requireNumber),requireSymbol:Boolean(settings.requireSymbol)};
  const fullAccess=owner();
  // The Vercel frontend can go live before the Worker that supports editable codes.
  const canRenameProject=settings.code || (fullAccess && !isDefaultProject(project));
  const lifecycle=settings.lifecycle;
  const archiveControls=lifecycle?`<section class="details"><h3>Project status</h3><p>${esc(lifecycle.status)}</p>
    ${lifecycle.deleteAt?archiveDeadline(lifecycle.deleteAt):''}<div class="actions" data-lifecycle-id="${esc(lifecycle.id??'')}">${projectLifecycleControls(project,lifecycle)}</div></section>`:'';
  if(lifecycle?.status==='Archive'){modal('Project settings',archiveControls,'project-settings-modal',true);return;}
  if(project===workspaceCode&&applyWorkflow(settings.areaSettings))updateWorkspacePanels();
  // The site owner sees usage beside the quota field. A project administrator sees it read-only here.
  const usageSection=fullAccess?'':`<section class="details"><h3>Storage usage</h3>
    <p class="usage-summary" data-project-usage role="status">${esc(t('Loading attachment usage…'))}</p></section>`;
  const limitText=`<span data-limit-help>${limitHelp(settings.areaSettings)}</span>`;
  const limitSection=fullAccess || settings.issueLimit===undefined?'':`<section class="details issue-limit">
    <h3>Issue limit</h3>
    <p class="usage-summary">
      ${issueUsageMarkup(settings)}
      <span class="limit-actions">${limitText}
        ${action('request-issue-limit','Request change','outline')}
      </span>
    </p>
    <p data-limit-result role="status" hidden></p>
  </section>`;
  modal('Project settings',`${archiveControls}${usageSection}${limitSection}${memberRolesForm(project,settings.members)}${workAreaForm(project,settings.areaSettings)}${workflowForm(project,settings.areaSettings)}${project===workspaceCode?repositorySettings+workflowSettings:''}<form data-form="workspace-settings" data-project="${esc(project)}" data-settings-version="${esc(settings.settingsVersion??1)}">
    ${canRenameProject?inp('Project name','name','text',`maxlength="80" value="${esc(settings.name)}"`):''}
    ${settings.code?`${workspaceCodeInput(settings.code)}
      <p class="help">The code appears in sign-in links and issue numbers. Use lowercase letters, digits or hyphens.</p>`:
      `<p class="form-intro" data-no-i18n>${esc(settings.name)} · ${esc(project)}</p>`}
    ${fullAccess && settings.issueLimit!==undefined?`${Number.isSafeInteger(settings.issueCount)?`<p class="usage-summary issue-limit">${issueUsageMarkup(settings)}</p>`:''}
      <label>Issue limit<input name="issueLimit" type="number" min="1" step="1" placeholder="Unlimited" value="${settings.issueLimit??''}"></label>
      <p class="help"><span>Leave blank for unlimited issues.</span> ${limitText}</p>`:''}
    ${fullAccess?`<p class="usage-summary" data-project-usage role="status">${Object.hasOwn(settings,'usedBytes')?projectUsageMarkup(settings):esc(t('Loading attachment usage…'))}</p>
      <label>Attachment storage quota (MiB)<input name="storageMiB" type="number" min="1" step="1" placeholder="Unlimited" value="${settings.storageMiB??''}"></label>
      <p class="help">Leave blank for unlimited storage. A quota below current usage pauses new uploads until space is available.</p>
      ${inp('Maximum size per video (MiB)','videoMiB','number',`min="1" max="${maxVideoMiB}" step="1" value="${settings.videoMiB}"`)}
      <p class="help">MP4 and WebM videos can use up to ${maxVideoMiB} MiB each. Other files have a 5 MiB limit.</p>`:''}
    ${settings.reporterDigestHour!==undefined?`<label>Daily digest emails<select name="reporterDigestHour">
      <option value="-1" ${(settings.reporterDigestHour??-1)===-1?'selected':''}>Off</option>${Array.from({length:24},(_,h)=>`<option value="${h}" ${h===settings.reporterDigestHour?'selected':''}>${String(h).padStart(2,'0')}:00</option>`).join('')}</select></label>
      <p class="help">Off stops daily emails for everyone in this project. Choose a UTC hour for reporter fix counts. Personal digests use each member’s own schedule.</p>`:''}
    ${settings.unresolvedDays!==undefined?inp('Unresolved issue warning (days)','unresolvedDays','number',`min="1" max="36500" step="1" value="${esc(settings.unresolvedDays)}"`):''}
    <label>Project deadline (UTC, optional)<input type="date" name="deadline" value="${esc(settings.deadline??'')}"></label>
    <fieldset class="password-rules"><legend>Email verification</legend>
      <div class="rule-options"><label><input type="checkbox" name="requireReporterVerification" ${settings.requireReporterVerification!==false?'checked':''}>Require email verification for new reporters</label></div>
      <p class="help">Invited reporters receive a single-use link by email to choose their password.</p>
    </fieldset>
    <fieldset class="password-rules"><legend>Password rules</legend>
      ${inp('Minimum password length','minLength','number',`min="${defaultPasswordPolicy.minLength}" max="128" step="1" value="${policy.minLength}"`)}
      <div class="rule-options">
        ${[['requireUpper','Require an uppercase letter'],['requireLower','Require a lowercase letter'],['requireNumber','Require a number'],['requireSymbol','Require a symbol']].map(([name,label])=>`<label><input type="checkbox" name="${name}" ${policy[name]?'checked':''}>${label}</label>`).join('')}
      </div>
      <p class="help">Changes apply when a password is created, reset, or changed. Existing passwords continue to work.</p>
    </fieldset>
    ${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary">Save settings</button></div></form>`,'project-settings-modal',true);
  const form=root.querySelector('[data-form="work-areas"]');
  if(form) configureWorkAreas(form,settings.areaSettings.workAreas);
  bindRepositories(root.querySelector('#modal .scm-settings'),api,esc,currentDialog());
  bindWorkflowSettings(root.querySelector('#modal .wf-settings'),api,esc,currentDialog(),statusLabel,code);
  const usage=root.querySelector('[data-project-usage]');
  if(usage&&!Object.hasOwn(settings,'usedBytes'))void loadProjectUsage(project,usage,currentDialog());
}
function requestIssueLimit(){
  const dialog=document.createElement('dialog');
  dialog.className='limit-request';
  dialog.setAttribute('aria-labelledby','limit-request-title');
  dialog.innerHTML=`<div class="dialog-head"><h2 id="limit-request-title">Request issue limit change</h2>
    <button type="button" class="iconbtn" aria-label="Close" data-action="cancel-limit-request">${ic('x')}</button></div>
    <form data-form="limit-request">
      <p class="form-intro" data-message="info">Your request and contact details will appear in the Issue tracker workspace and be emailed to the site owner.</p>
      ${inp('Requested issue limit','issueLimit','number','min="1" step="1"')}
      <label>Reason<textarea name="reason" required maxlength="4000" rows="4"></textarea></label>
      ${inp('Contact for follow-up','contact','text',`maxlength="200" value="${esc(me.email??'')}"`)}
      ${err}<div class="modal-actions">${action('cancel-limit-request','Cancel','outline')}<button class="primary">Submit</button></div>
    </form>`;
  translateTree(dialog);
  document.getElementById('modal').append(dialog);
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.showModal();
  dialog.querySelector('input').focus();
}
let cleanup=null;
async function showCleanup(project,offset=0) {
  const list=await api('workspaces/'+project+'/attachments?offset='+offset);
  cleanup={project,offset,items:list.items};
  modal('Clean up files',`<div class="details"><p><b data-no-i18n>${esc(project)}</b> · Attachments by size, largest first</p>
    ${list.items.length?list.items.map(f=>`<div class="cleanup-row"><div><b data-no-i18n>${esc(f.name)}</b>
      <small>${f.number===null?t('Knowledge'):esc(project.toUpperCase())+'-'+String(f.number).padStart(3,'0')} · ${esc(f.title)}</small></div>
      <span>${size(f.size)}</span>${action('remove-file-'+f.id,'Remove','outline')}</div>`).join(''):'<p>No attachments on this page.</p>'}
    <div class="modal-actions page-navigation">${offset?pageButton('files-page-prev',false):''}${list.hasMore?pageButton('files-page-next',true):''}</div></div>`);
}
function confirmCleanup(id) {
  const file=cleanup.items.find(item=>item.id===id);
  if(!file) throw Error('Choose an attachment from the current list.');
  modal('Remove attachment?',`<form data-form="remove-file" data-id="${esc(id)}" data-project="${esc(cleanup.project)}">
    <p data-message="warning">Permanently delete <b data-no-i18n>${esc(file.name)}</b> (${size(file.size)}) from ${file.number===null?esc(file.title):esc(cleanup.project.toUpperCase())+'-'+String(file.number).padStart(3,'0')}?</p>
    <p class="help">${file.number===null?'The file will be removed from all page versions.':'The issue and its activity history will remain available.'}</p>
    ${err}<div class="modal-actions">${action('files-page-back','Cancel','outline')}<button class="primary danger">Delete attachment</button></div></form>`);
}
let managingProject, projectAdministrators=[], managingPasswordPolicy={...defaultPasswordPolicy};
async function showProjectAdmins(code) {
  const project=projects.find(p=>p.code===code);
  if(!owner()||!project)throw Error('Site owner access required.');
  managingProject=code;
  const [administrators,settings]=await Promise.all([api('workspaces/'+code+'/admins'),api('workspaces/'+code+'/settings?view=policy')]);
  projectAdministrators=administrators;
  managingPasswordPolicy={...defaultPasswordPolicy,minLength:settings.minLength??defaultPasswordPolicy.minLength,
    requireUpper:Boolean(settings.requireUpper),requireLower:Boolean(settings.requireLower),
    requireNumber:Boolean(settings.requireNumber),requireSymbol:Boolean(settings.requireSymbol)};
  const firstId = isDefaultProject(code)?me.id:firstAdminId(projectAdministrators);
  const footer=isDefaultProject(code) ? action('nav-users','User management','primary') :
    projectAdministrators.length < projectAdminLimit ? action('add-project-admin','Add project-admin','primary') : '';
  modal('Project administrators · '+esc(project.name),`<div class="details admin-roster">
    <div class="admin-roster-summary">
      <strong>${adminSeatSummary(projectAdministrators.length+(isDefaultProject(code)?1:0))}</strong>
      <p>Blocked administrators also use a slot.</p>
    </div>
    ${projectAdministrators.length ? `<ul class="admin-roster-list" role="list">${projectAdministrators.map(u=>{
      const access=memberAccess(u);
      return `<li class="admin-roster-card">
        <div class="admin-roster-identity">
          <strong data-no-i18n>${esc(u.name)}</strong>
          <span class="admin-roster-status" data-access="${esc(access)}">${accessLabels[access]}</span>
          <span class="admin-roster-email" data-no-i18n>${esc(u.email)}</span>
        </div>
        <div class="admin-roster-actions">
          ${access==='inactive'?action('members-'+code,'Manage members','outline'):action('admin-access-'+u.id,u.blocked?'Unblock':'Block',access==='active'?'outline admin-roster-danger':'outline')}
          ${action('admin-password-'+u.id,'Reset password','outline')}
          ${u.id === firstId ? '' : action('admin-demote-'+u.id,'Return to reporter','outline admin-roster-demote')}
        </div>
      </li>`;
    }).join('')}</ul>` : ''}
    ${footer ? `<div class="admin-roster-footer">${footer}</div>` : ''}</div>`,'project-admins-modal');
}
function adminAccountForm(operation,id){
  const account=projectAdministrators.find(u=>u.id===Number(id));
  const adding=operation==='add';
  if(!owner()||(!adding&&!account))throw Error('Select a project administrator.');
  const title=adding?'Add project-admin':operation==='demote'?'Return to reporter':operation==='password'?'Reset password':account.blocked?'Unblock project-admin':'Block project-admin';
  modal(title,`<form data-form="project-admin" data-operation="${operation}" data-id="${account?.id||''}">
    <p>${esc(managingProject)}${account?' · '+esc(account.name):''}</p>
    ${adding?inp('Name','name','text','maxlength="60"')+inp('Email','email','email','maxlength="254"'):''}
    ${operation==='demote'?'<p data-message="warning">This account will lose project administrator access and must sign in again. This frees one slot.</p>':''}
    ${adding || operation==='password' ? inp('New password','password','password',newPasswordAttrs(managingPasswordPolicy))+`<p class="password-help">${passwordHelp(managingPasswordPolicy)}</p>` : ''}
    ${err}<div class="modal-actions">${action('admins-'+managingProject,'Back','outline')}<button class="primary">${title}</button></div></form>`);
}
async function startWorkspaceCreation() {
  if(!owner()){destination='create-workspace';auth('admin');return;}
  await navigate('workspaces',null,true);createWorkspaceForm();
}
function workspaceCodeInput(code='') {
  return inp('Workspace code','code','text',`maxlength="32" pattern="[a-z][a-z0-9]*(-[a-z0-9]+)*" value="${esc(code)}" placeholder="orchard-store"`);
}
function projectCreationFields(code='') {
  return `${inp('Project name','name','text','maxlength="80" placeholder="Orchard Road Store Opening"')}
    <p class="help">Your team sees this name in the tracker.</p>
    ${workspaceCodeInput(code)}
    <p class="help">The code appears in sign-in links and issue numbers. Use lowercase letters, digits or hyphens.</p>
    <p class="help" data-link-preview hidden>
      <span>Sign-in link</span>
      <output dir="ltr" data-no-i18n></output>
      ${copyButton()}
      <span role="status"></span>
    </p>
    ${projectTypeFields()}`;
}
function setupCreationForm(form) {
  configureProjectType(form);
  const code=form.elements.code, preview=form.querySelector('[data-link-preview]');
  const output=preview.querySelector('output'), notice=preview.querySelector('[role=status]');
  const button=preview.querySelector('button');
  button.addEventListener('click',async()=>{
    resetCopy(button);
    notice.textContent='';
    const url=output.textContent;
    if(!url)return;
    try{
      await navigator.clipboard.writeText(url);
      if(output.textContent===url)confirmCopy(button,notice,'Project link copied');
    }catch{
      if(!preview.isConnected||output.textContent!==url)return;
      window.getSelection().selectAllChildren(output);
      setMessage(notice,'warning',t('Link selected. Copy it to share.'));
    }
  });
  let suggestion='';
  function updateLink() {
    const error=form.querySelector('.form-error');
    if(error.querySelector('[data-code-choice]') && error.dataset.takenCode!==code.value) error.hidden=true;
    const valid=code.validity.valid && !defaultWorkspaceAliases.has(code.value);
    preview.hidden=!valid;
    resetCopy(button);
    notice.textContent='';
    output.textContent=valid?new URL(workspaceUrl('/login',code.value),location.origin).href:'';
  }
  form.elements.namedItem('name').addEventListener('input',event=>{
    if(code.value && code.value!==suggestion){updateLink();return;}
    const name=event.target.value.trim();
    let slug=name.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
    if(name && !slug) slug='project-'+Array.from(name).slice(0,5).map(c=>c.codePointAt(0).toString(36)).join('');
    if(/^\d/.test(slug) || defaultWorkspaceAliases.has(slug)) slug='project-'+slug;
    suggestion=slug.slice(0,32).replace(/-$/,'');
    code.value=suggestion;
    if(code.validity.valid)clearFieldError(code);
    updateLink();
  });
  code.addEventListener('input',updateLink);
  updateLink();
}
function freeWorkspaceForm(verify, code=isDefaultProject(workspaceCode)?'':workspaceCode) {
  if (verify) {
    modal('Verify email',`<form data-form="verify-workspace">
      <p>${t('Enter the code from your email and choose your administrator credentials.')}</p>
      ${workspaceCodeInput(code)}
      ${inp('Verification code','verificationCode','text','maxlength="16" autocomplete="one-time-code" spellcheck="false"')}
      ${inp('Administrator name','adminName','text','maxlength="60" autocomplete="username"')}
      ${inp('Administrator password','password','password','minlength="10" maxlength="256" autocomplete="new-password"')}
      ${err}<div class="modal-actions">${action('free-signup','Back','outline')}<button class="primary">Create free workspace</button></div></form>`);
    return;
  }
  modal('Create free workspace',`<form data-form="free-signup">
    <p>${esc(tf('Includes {storage} MiB of attachment storage and {issues} total issues, including fixed and closed issues.',{storage:freeStorageMiB,issues:freeIssueLimit}))}</p>
    ${projectCreationFields(code)}
    ${inp('Administrator email','email','email','maxlength="254" autocomplete="email"')}
    ${err}<div class="modal-actions">${action('enter-verification','I have a verification code','text-btn')}<button class="primary">Send verification code</button></div></form>`);
  setupCreationForm(root.querySelector('[data-form="free-signup"]'));
}
function createWorkspaceForm() {
  modal('Create workspace', `<form data-form="create-workspace">
    ${projectCreationFields()}
    <h3>First project administrator</h3>
    <p class="help">This administrator manages reporter accounts and approves requests to join.</p>
    ${inp('Administrator name','adminName','text','maxlength="60"')}
    ${inp('Administrator email','adminEmail','email','maxlength="254"')}
    ${inp('Administrator password','adminPassword','password',newPasswordAttrs(defaultPasswordPolicy))}
    ${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary">Create workspace</button></div></form>`);
  setupCreationForm(root.querySelector('[data-form="create-workspace"]'));
}
// The report form's work areas and assignees are cached per account so the dialog opens
// without waiting for the network. Each open still refreshes them in the background.
let issueChoices=null;
function cachedIssueChoices(){return issueChoices?.epoch===accountEpoch?issueChoices.value:null;}
function forgetIssueChoices(){issueChoices=null;}
function loadWorkAreas(){
  if(demo)return loadIssueChoices();
  return api('work-areas').catch(error=>{
    if(error.status===404) return {workAreas:moduleChoices};
    throw error;
  });
}
function loadIssueChoices(){
  if(demo)return Promise.resolve({assignees:members.filter(u=>!u.blocked),workAreas:demo.state.areaSettings.workAreas});
  if(issueChoices?.epoch!==accountEpoch) issueChoices={epoch:accountEpoch,value:null,request:null};
  const cache=issueChoices;
  if(cache.request) return cache.request;
  const request=Promise.all([api('assignees'),loadWorkAreas()]).then(([assignees,settings])=>{
    const {workAreas}=settings;
    if(issueChoices===cache){
      cache.value={assignees,workAreas};
      if(applyWorkflow(settings))updateWorkspacePanels();
    }
    return {assignees,workAreas};
  }).finally(()=>{if(cache.request===request) cache.request=null;});
  cache.request=request;
  return request;
}
function prefetchIssueChoices(){if(me&&!cachedIssueChoices())loadIssueChoices().catch(()=>{});}
const workAreaOptions=workAreas=>workAreas.map(area=>`<option value="${esc(area)}" data-no-i18n>${esc(workAreaLabel(area,workAreas))}</option>`).join('')+`<option value="">${esc(t('Other…'))}</option>`;
const assigneeOptions=(assignees,selected)=>`<option value="">${esc(t('Not assigned'))}</option>`+assignees.map(u=>`<option value="${esc(u.id)}"${u.id===selected?' selected':''} data-no-i18n>${esc(assigneeLabel(u))}</option>`).join('');
const loadingOption=()=>`<option value="">${esc(t('Loading…'))}</option>`;
function syncCustomWorkArea(form){
  const custom=form.elements.area.value==='';
  form.querySelector('[data-custom-module]').hidden=!custom;
  form.elements.custom_area.disabled=!custom;
  if(custom) form.elements.custom_area.focus();
}
function enableMentions(field,loadPeople){
  const list=document.createElement('div');
  list.id='mention-options';
  list.dataset.noI18n='';
  list.setAttribute('role','listbox');
  list.setAttribute('aria-label',t('Name'));
  list.hidden=true;
  (field.closest('label')||field).after(list);
  field.setAttribute('aria-autocomplete','list');
  field.setAttribute('aria-controls',list.id);
  let people,loading=false,active=0,start=null,end;
  const inserted=new window.Event('input',{bubbles:true});

  function close(){
    start=null;
    list.hidden=true;
    field.removeAttribute('aria-activedescendant');
  }
  function highlight(index){
    list.children[active]?.setAttribute('aria-selected','false');
    active=index;
    const option=list.children[index];
    option.setAttribute('aria-selected','true');
    field.setAttribute('aria-activedescendant',option.id);
    option.scrollIntoView({block:'nearest'});
  }
  function separator(){
    return /^[\s.,!?;:)]/u.test(field.value.slice(end))?'':' ';
  }
  function choose(index){
    if(start==null || field.selectionStart!==end || field.selectionEnd!==end)return close();
    const name=list.children[index].dataset.name;
    const mention='@'+name+separator();
    field.setRangeText(mention,start,end,'end');
    close();
    field.focus();
    field.dispatchEvent(inserted);
  }
  async function update(event){
    if(event===inserted)return;
    const caret=field.selectionStart;
    const prefix=field.value.slice(0,caret);
    const at=prefix.lastIndexOf('@');
    if(event?.isComposing || caret!==field.selectionEnd || at<0 ||
       (at>0 && !/[\s([{]/u.test(prefix[at-1])))return close();
    const query=prefix.slice(at+1).toLowerCase();
    if(/^\s|[\r\n]|\s$/u.test(query))return close();
    start=at;
    end=caret;
    if(!people){
      if(loading)return;
      loading=true;
      try{people=await loadPeople();}
      catch{close();return;}
      finally{loading=false;}
      if(start!=null && field.isConnected)update();
      return;
    }
    const available=field.maxLength-field.value.length+end-start-1-separator().length;
    const matches=people.filter(person=>person.name.toLowerCase().includes(query) && person.name.length<=available);
    if(!matches.length)return close();
    list.innerHTML=matches.map((person,i)=>
      `<div role="option" id="mention-${i}" data-name="${esc(person.name)}">@${esc(assigneeLabel(person))}</div>`
    ).join('');
    list.style.visibility='';
    list.hidden=false;
    highlight(0);
  }
  field.addEventListener('input',update);
  field.addEventListener('compositionend',update);
  // Closing the list moves the form up. While a mouse button or finger is down, keep the space, so
  // the button under it still gets the click.
  let pressing=false;
  field.form?.addEventListener('mousedown',()=>{
    pressing=true;
    window.addEventListener('mouseup',()=>setTimeout(()=>{
      pressing=false;
      if(list.style.visibility==='hidden'){list.style.visibility='';close();}
    }),{once:true});
  },true);
  field.addEventListener('blur',()=>{
    if(!pressing||list.hidden)return close();
    start=null;
    field.removeAttribute('aria-activedescendant');
    list.style.visibility='hidden';
  });
  field.addEventListener('click',close);
  field.addEventListener('selectionchange',()=>{
    if(field.selectionStart!==end || field.selectionEnd!==end)close();
  });
  list.addEventListener('mousedown',event=>event.preventDefault());
  list.addEventListener('click',event=>{
    if(event.target.matches('[role=option]'))choose([...list.children].indexOf(event.target));
  });
  field.addEventListener('keydown',event=>{
    if(start==null || event.isComposing || event.keyCode===229 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)return;
    if(event.key==='Escape'){
      event.preventDefault();
      close();
    }else if(!list.hidden && (event.key==='ArrowDown'||event.key==='ArrowUp')){
      event.preventDefault();
      const count=list.children.length;
      highlight((active+count+(event.key==='ArrowDown'?1:-1))%count);
    }else if(!list.hidden && event.key==='Enter'){
      event.preventDefault();
      choose(active);
    }
  });
}
function newIssue(previous=null,reference=''){
  if(!participant()){destination='new';auth();return;}
  const cached=cachedIssueChoices(), request=loadIssueChoices();
  let workAreas=cached?.workAreas||[];
  modal('Report an issue',`<form data-form="new">
    ${demo?'<p class="demo-note">Use sample data. Brief or inappropriate reports are removed after 3 days.</p>':''}
    ${inp('Issue title','title','text','maxlength="160" placeholder="Summarize the issue"')}
    ${markdownField('description')}
    ${demo?'':`<div><button type="button" class="outline" data-analyze>${ic('sparkles',16)}Use AI to analyze the issue and select its work area and priority...</button>
      <p class="help" role="status" data-analysis-status></p></div>`}
    <div class="form-grid">
      <label>Work area<select name="area" ${cached?'':'disabled'}>${cached?workAreaOptions(workAreas):loadingOption()}</select></label>
      <label>Priority<select name="priority">${[...priorities].reverse().map(s=>option(s,'Medium')).join('')}</select></label>
    </div>
    <div hidden data-custom-module><label>Custom work area<input name="custom_area" maxlength="60" required disabled></label></div>
    <label>Reported in build version <small>Optional</small><input type="text" name="build_version" maxlength="100" placeholder="2.4.1 (123)"></label>
    <label>Status<select name="status" required ${cached?'':'disabled'}></select></label>
    <label>Assigned to <small>Optional</small><select name="assignee_id" ${cached?'':'disabled'}>${cached?assigneeOptions(cached.assignees,previous?.assignee_id):loadingOption()}</select></label>
    <div class="form-grid">
      <label>Due by date <small>Optional</small><input type="date" name="due_date" max="9999-12-31"></label>
      <label>Due by time <small>Optional</small><input type="time" name="due_time"></label>
    </div>
    ${attachmentField(videoMiB)}${err}<div class="modal-actions">
      <label class="report-another"><input type="checkbox" data-report-another ${previous?'checked':''}>Create another issue</label>
      ${action('dismiss','Cancel','outline')}<button class="primary"${hint('submit')} ${cached?'':'disabled'}>${ic('plus',16)}Report issue</button></div></form>`,'report-issue-modal');
  const form=document.querySelector('form[data-form="new"]');
  if(reference)form.dataset.fromPage=knowledgePage;
  const fields=form.elements;
  let statusChosen=false;
  function refreshStatuses(){
    const selected=fields.status.value;
    const choices=initialStatuses(choicesForStatus,activeWorkflow.assigneeRule,projectEditor()||Number(fields.assignee_id.value)===participant().id);
    fields.status.innerHTML=choices.map(s=>`<option data-no-i18n value="${esc(s)}">${esc(statusLabel(s))}</option>`).join('');
    if(statusChosen&&choices.includes(selected))fields.status.value=selected;
    else statusChosen=false;
  }
  fields.status.addEventListener('change',()=>{statusChosen=true;});
  fields.assignee_id.addEventListener('change',refreshStatuses);
  refreshStatuses();
  if(previous)fields.title.focus();
  issueEditor(fields.description,reference||undefined);
  enableMentions(fields.description,async()=>(await request).assignees);
  // Swap in fresh choices, keeping any selection the reporter already made that still exists.
  // Track the first load separately: an attachment upload also disables the controls.
  let shown=cached&&JSON.stringify(cached), loading=!cached;
  function applyChoices(choices){
    const next=JSON.stringify(choices);
    if(next===shown) return refreshStatuses();
    shown=next;workAreas=choices.workAreas;
    for(const [select,html] of [[fields.area,workAreaOptions(workAreas)],[fields.assignee_id,assigneeOptions(choices.assignees,loading?previous?.assignee_id:null)]]){
      const selection=select.value;
      select.innerHTML=html;
      if(loading) select.disabled=false;
      else if([...select.options].some(o=>o.value===selection)) select.value=selection;
    }
    refreshStatuses();
    if(loading){
      fields.status.disabled=false;
      form.querySelector('button:not([type=button])').disabled=false;
    }
    loading=false;
  }
  // The project's statuses, rule or people can change while the report is written. After a refusal,
  // offer the current ones and keep the draft.
  form.refreshChoices=async()=>{
    let choices;
    try{choices=await loadIssueChoices();}catch{return;}
    // The submitted status stays selected if the project still offers it.
    if(form.isConnected){statusChosen=true;applyChoices(choices);}
  };
  request.then(choices=>{if(form.isConnected)applyChoices(choices);},error=>{
    if(!form.isConnected || cached) return;
    const el=form.querySelector('.form-error');
    el.hidden=false;el.textContent=t(error.message);
  });
  fields.area.addEventListener('change',()=>syncCustomWorkArea(form));
  enableAttachments(form,videoMiB);
  if(demo)return;
  const analyze=form.querySelector('[data-analyze]'), status=form.querySelector('[data-analysis-status]');
  let revision=0;
  function draftChanged(event){
    if(['title','description','area','priority','custom_area'].includes(event.target.name)){
      revision++;
      status.textContent='';
    }
  }
  form.addEventListener('input',draftChanged);
  form.addEventListener('change',draftChanged);
  analyze.addEventListener('click',async()=>{
    const title=fields.title.value.trim(), description=fields.description.value.trim();
    if(!title || !description){
      setMessage(status,'warning',t('Enter a title and description first.'));
      if(title)form.querySelector('#write-tab').click();
      (title?fields.description:fields.title).focus();
      return;
    }
    const requestedRevision=revision;
    analyze.disabled=true;
    setMessage(status,null,t('Analyzing…'));
    try{
      const result=await send('issues/analyze',{title,description});
      if(loading) await request;
      if(!form.isConnected || !form.closest('dialog').open || requestedRevision!==revision) return;
      if(!workAreas.includes(result?.area) || !priorities.includes(result?.priority)) throw Error();
      fields.area.value=result.area;
      fields.priority.value=result.priority;
      syncCustomWorkArea(form);
      setMessage(status,'success',t('Work area and priority updated.'));
    }catch(error){
      if(form.isConnected && requestedRevision===revision)
        setMessage(status,'error',t(error.status?error.message:'AI analysis is unavailable. Please try again later.'));
    }finally{
      analyze.disabled=false;
    }
  });
}
// These belong to the open issue, including when its dialog is reused.
const demoFileUrls=[];
let commentObserver,stopDevelopment,stopDocumentPreviews;
function releaseIssueResources(){
  stopDocumentPreviews?.();
  stopDocumentPreviews=null;
  stopDevelopment?.();
  stopDevelopment=null;
  commentObserver?.disconnect();
  commentObserver=null;
  for(const url of demoFileUrls)URL.revokeObjectURL(url);
  demoFileUrls.length=0;
}
function demoFileUrl(file,preview){
  if(!file.blob)return Object.values(sampleMedia).some(names=>names.includes(file.name))?'/demo/'+file.name:'';
  const blob=preview?file.blob:file.blob.slice(0,file.blob.size,'application/octet-stream');
  const url=URL.createObjectURL(blob);
  demoFileUrls.push(url);
  return url;
}
function attachmentView(file) {
  const image=['image/png','image/jpeg','image/webp'].includes(file.type);
  const video=['video/mp4','video/webm'].includes(file.type);
  const source=demo?demoFileUrl(file,image||video):workspaceUrl('/api/v2/files/'+file.id);
  if(image||video){
    const name=esc(file.name),url=esc(source);
    const identity=`data-file-id="${esc(file.id)}" data-event-version="${esc(file.event_version)}"`;
    const poster=demo&&!file.blob&&video?Object.values(sampleMedia).find(names=>names.includes(file.name))?.[0]:null;
    const thumbnail=image?`<img alt="" data-original="${url}" src="${demo?url:esc(workspaceUrl('/api/v2/files/'+file.id+'/thumbnail'))}" loading="lazy" width="220" height="160">`:`<video muted playsinline ${poster?'preload="none" poster="/demo/'+poster+'"':'preload="metadata"'} src="${url}"></video>`;
    return `<button type="button" class="attachment-preview" ${identity} data-action="preview-attachment" aria-haspopup="dialog">${demo&&video?'<span class="demo-video">'+thumbnail+ic('play',24)+'</span>':thumbnail}<span data-no-i18n>${name}</span></button>`;
  }
  return documentCard(file.name,file.id,file.event_version,source);
}
function fileIcon(format){
  if(['jpg','jpeg','png','webp','bmp',...previewImageFormats].includes(format))return 'images';
  if([...archiveFormats,'gz','bz2','xz'].includes(format))return 'archive';
  if(videoFormats.includes(format))return 'play';
  if(audioFormats.includes(format)||['wma','aif','aiff','amr','mid','midi'].includes(format))return 'audio';
  if(['xls','xlsx','csv','tsv','ods'].includes(format))return 'table';
  if(['ppt','pptx','odp','key'].includes(format))return 'monitor';
  if(['js','ts','html','css','xml','json','py','sql','yml','yaml'].includes(format))return 'code';
  if(['pdf','doc','docx','txt','rtf','md','log','odt'].includes(format))return 'mine';
  return 'file';
}
function documentCard(filename,id,version,source,allowPreview=true,direct=false){
  const format=/\.(tar\.gz|[a-z0-9]{1,10})$/i.exec(filename)?.[1].toLowerCase()??'';
  const icon=fileIcon(format),name=esc(filename);
  const preview=direct||allowPreview&&[...archiveFormats,...videoFormats,...previewImageFormats,'pdf','docx','xlsx','ppt','pptx'].includes(format);
  return `<div class="document-card" data-file-id="${esc(id)}" data-event-version="${esc(version)}" data-format="${format}" data-icon="${icon}" data-no-i18n>
    ${allowPreview&&audioFormats.includes(format)?`<audio controls muted tabindex="0" preload="metadata" aria-label="${name}"></audio>`:''}
    ${preview?`<button type="button" data-action="preview-attachment" aria-label="${esc(t('Preview'))} · ${name}" aria-haspopup="dialog" disabled>${esc(t('Loading…'))}</button>`:''}
    <a href="${esc(source)}" download="${name}" title="${name}" aria-label="${esc(t('Download'))} · ${name}">
      <i class="file-placeholder" aria-hidden="true">${ic(icon,40)}</i>
      <span class="file-caption">${format?`<strong>${format.toUpperCase()}</strong>`:''}<bdi>${name}</bdi>${ic('download',14)}</span>
    </a>
  </div>`;
}
function showHistoryAttachments(trigger){
  const gallery=trigger.closest('.details').querySelector('[data-issue-files]');
  for(const item of gallery.querySelectorAll('[data-event-version]')){
    item.classList.toggle('history-match',item.dataset.eventVersion===trigger.dataset.eventVersion);
  }
  const first=gallery.querySelector('.history-match');
  (first?.querySelector('button:enabled,audio,a')??first)?.focus({preventScroll:true});
  first?.scrollIntoView({block:'start',inline:'nearest'});
}
function openAttachmentPreview(trigger){
  const card=trigger.closest('.document-card');
  const thumbnail=trigger.querySelector('[data-video],img,video,.document-excerpt');
  const video=thumbnail.dataset.video||(thumbnail.localName==='video'?thumbnail.src:null);
  const filename=button=>button.getAttribute('aria-label')??button.querySelector('span[data-no-i18n]').textContent;
  const name=card?card.querySelector('a').download:filename(trigger);
  const viewer=document.createElement('dialog');
  viewer.className='attachment-viewer';
  viewer.setAttribute('aria-labelledby','attachment-viewer-title');
  viewer.innerHTML=`<div class="dialog-head"><h2 id="attachment-viewer-title" aria-live="polite" data-no-i18n>${esc(name)}</h2>
    <button type="button" class="iconbtn"${hint('dismiss')} autofocus aria-label="${esc(t('Close'))}">${ic('x')}</button></div>`;
  const closeButton=viewer.querySelector('[autofocus]');
  if(card||video){
    const download=card?card.querySelector('a').cloneNode(false):document.createElement('a');
    if(!card){download.href=video;download.download=name;}
    if(thumbnail.dataset.converted)viewer.querySelector('h2').textContent=t('Preview')+' · '+name;
    download.removeAttribute('title');
    download.className='text-btn';
    download.textContent=t('Download');
    closeButton.before(download);
    if(thumbnail.classList.contains('archive-summary')){
      viewer.append(archiveViewer(thumbnail));
    }else if(thumbnail.classList.contains('document-excerpt')){
      const excerpt=thumbnail.cloneNode(true);
      excerpt.tabIndex=0;
      excerpt.dataset.noI18n='';
      viewer.append(excerpt);
    }
  }
  const media=document.createElement(video?'video':thumbnail.localName);
  if(demo && trigger.closest('[data-issue-files]'))media.setAttribute('aria-describedby','demo-description');
  if(media.localName==='video'){
    media.src=video;
    media.controls=true;
    media.playsInline=true;
    viewer.append(media);
  }
  const saved=trigger.closest('[data-issue-files]');
  const group=saved||trigger.closest('.attachment-list');
  let current=trigger;
  const imageButtons=()=>card?[trigger]:[...group.querySelectorAll('.attachment-preview')].filter(button=>button.querySelector('img'));
  let refreshImages;
  if(!video&&thumbnail.localName==='img'){
    const viewport=document.createElement('div');
    viewport.className='attachment-scroll';
    viewer.append(viewport);
    const resetZoom=enableImageZoom(viewer,viewport);
    const rotate=document.createElement('button');
    rotate.type='button';
    rotate.className='iconbtn';
    const rotateLabel=t('Rotate 90° clockwise');
    rotate.title=rotateLabel+' (R)';
    rotate.setAttribute('aria-label',rotateLabel);
    rotate.setAttribute('aria-keyshortcuts','r');
    rotate.innerHTML=ic('rotate',20);
    closeButton.before(rotate);
    let images=imageButtons(),index=images.indexOf(current);
    const title=viewer.querySelector('h2');
    function showImage(){
      // Each request owns its status so a late load or error cannot affect a newer selection.
      const source=current.querySelector('img');
      const image=media.cloneNode();
      image.draggable=false;
      resetZoom(image);
      viewport.classList.remove('sideways');
      let angle=0;
      rotate.onclick=()=>{
        angle=(angle+90)%360;
        viewport.classList.toggle('sideways',angle%180!==0);
        resetZoom(image);
        image.style.transform=angle ? `rotate(${angle}deg)` : '';
        viewport.scrollTop=0;
      };
      image.alt=card?name:filename(current);
      title.textContent=image.alt;
      image.hidden=true;
      const status=document.createElement('div');
      status.className='attachment-status loading';
      status.setAttribute('role','status');
      status.textContent=t('Loading…');
      image.addEventListener('load',()=>{
        status.remove();
        image.hidden=false;
      });
      image.addEventListener('error',()=>{
        status.classList.remove('loading');
        status.textContent=t('File unavailable.');
      });
      viewport.replaceChildren(status,image);
      viewport.scrollTop=0;
      image.src=source.dataset.original || source.src;
    }
    showImage();
    const controls=document.createElement('div');
    controls.className='attachment-navigation';
    controls.innerHTML=`<button type="button" class="outline" title="H / ←" aria-keyshortcuts="h ArrowLeft">← ${esc(t('Previous'))}</button>
      <span class="attachment-position" data-no-i18n></span>
      <button type="button" class="outline" title="L / →" aria-keyshortcuts="l ArrowRight">${esc(t('Next'))} →</button>`;
    const [previous,position,next]=controls.children;
    // Navigation stops at the first and last image instead of wrapping around.
    function sync(){
      if(images.length<2){
        if(controls.contains(document.activeElement))closeButton.focus();
        controls.remove();
        return;
      }
      if(!controls.parentNode)viewer.append(controls);
      position.textContent=`${index+1} / ${images.length}`;
      const focused=controls.contains(document.activeElement)&&document.activeElement;
      previous.disabled=index===0;
      next.disabled=index===images.length-1;
      // A button disabled while focused would drop focus out of the dialog, so hand it to the other one.
      if(focused?.disabled)(focused===previous?next:previous).focus();
    }
    function move(step){
      const target=index+step;
      if(target<0||target>=images.length)return;
      index=target;
      current=images[index];
      showImage();
      sync();
    }
    previous.addEventListener('click',()=>move(-1));
    next.addEventListener('click',()=>move(1));
    sync();
    refreshImages=()=>{
      images=imageButtons();
      index=images.indexOf(current);
      sync();
    };
  }
  // Saved thumbnails can be replaced while the viewer stays open. Rebind
  // the displayed thumbnail and the opener as a fallback if it disappears.
  function refresh(){
    if(card){
      if(card.isConnected)return;
      const replacement=Array.from(saved.querySelectorAll('.document-card')).find(item=>item.dataset.fileId===card.dataset.fileId);
      trigger=replacement?.querySelector('a')??saved.closest('dialog').querySelector('.iconbtn');
      return close();
    }
    const buttons=[...saved.querySelectorAll('.attachment-preview')];
    const replacement=button=>buttons.find(item=>item.dataset.fileId===button.dataset.fileId);
    const updated=replacement(current);
    const fallback=Array.from(saved.querySelectorAll('.document-card')).find(item=>item.dataset.fileId===current.dataset.fileId);
    trigger=replacement(trigger)??updated??fallback?.querySelector('a')??buttons[0]??saved.closest('dialog').querySelector('.iconbtn');
    if(!updated)return close();
    current=updated;
    refreshImages?.();
  }
  saved?.addEventListener('attachments-refreshed',refresh);
  function close(){
    saved?.removeEventListener('attachments-refreshed',refresh);
    viewer.close();
    viewer.remove();
    const target=current.isConnected?current:trigger;
    target.focus({preventScroll:true});
    if(target!==trigger)target.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  closeButton.addEventListener('click',close);
  viewer.addEventListener('cancel',event=>{event.preventDefault();close();});
  (trigger.closest('dialog')||root).append(viewer);
  viewer.showModal();
  if(demo&&media.localName==='video')void media.play()?.catch(()=>{});
}
// Deleting closes the issue with an automatic comment. Whoever reported it, or an administrator, may delete it once.
const isDeleted=issue=>issue.status==='Closed' && issue.history?.find(e=>e.kind==='status'||e.kind==='deletion')?.kind==='deletion';
const canDelete=issue=>canEditText(issue)&&!isDeleted(issue);
// Only the reporter or an administrator may change an issue's title and description. The server enforces this.
const canEditText=issue=>projectEditor() || (me && me.id===issue.reporter_id);
async function loadIssueMembers(options){
  return demo?(await loadIssueChoices()).assignees:api('assignees',options);
}
async function highlightHistoryMentions(note,loadNames){
  if(!participant()||!note.textContent.includes('@'))return;
  // Work on rendered text only. Keep Markdown structure, literal code and link labels intact.
  const walker=document.createTreeWalker(note,window.NodeFilter.SHOW_TEXT);
  const nodes=[];
  for(let node=walker.nextNode();node;node=walker.nextNode()){
    if(/(?:^|[\s([{])@/u.test(node.data)&&!node.parentElement.closest('a,code,pre'))nodes.push(node);
  }
  if(!nodes.length)return;
  let names;
  try{names=await loadNames();}
  catch{return;}
  if(!note.isConnected)return;
  for(const node of nodes){
    const text=node.data, parts=[];
    let end=0;
    for(const match of text.matchAll(/(?:^|[\s([{])@/gu)){
      const start=match.index+match[0].length;
      if(start-1<end)continue;
      const name=names.find(name=>text.startsWith(name,start) &&
        /^(?:$|[\s,!?;:。！？、，；：\p{Pe}\p{Pf}]|\.(?![\p{L}\p{N}]))/u.test(text.slice(start+name.length)));
      if(!name)continue;
      const span=document.createElement('span');
      span.className='history-mention';
      span.textContent=name;
      parts.push(text.slice(end,start-1),span);
      end=start+name.length;
    }
    if(parts.length)node.replaceWith(...parts,text.slice(end));
  }
}
const commentOutcome=fields=>fields.remove?'Comment deleted':fields.target?'Comment updated':'Comment posted';
const historyTime=time=>date(time)+' · '+shortTime(time);
function discussion(post){
  if(post.deleted){
    const {actor,created,reason}=post.deleted;
    return `<div class="comment-removed" data-no-i18n>${esc(tf('Deleted by {actor}',{actor:displayPerson(actor)}))} · ${historyTime(created)}
      ${reason?`<p class="fix-note" dir="auto">${esc(reason)}</p>`:''}</div>`;
  }
  const access=commentAccess(post,participant());
  const revisions=post.revisions?.length?`<details class="revisions">
    <summary>${esc(t('View history'))}</summary>
    ${post.revisions.map(r=>`<div><small>${historyTime(r.created)}</small><p class="fix-note" dir="auto">${esc(r.comment)}</p></div>`).join('')}
    </details>`:'';
  return `<div class="fix-note" dir="auto" data-history-comment data-discussion>${esc(post.comment)}</div>
    ${post.edited_at?`<small class="comment-edited">${esc(t('Edited'))} · ${historyTime(post.edited_at)}</small>`:''}
    ${revisions}
    ${access.edit||access.remove?`<div class="comment-actions" data-version="${esc(post.version)}">
      ${access.edit?action('edit-comment',esc(t('Edit comment')),'text-btn'):''}
      ${access.remove?action('delete-comment',esc(t('Delete comment')),'text-btn'):''}
    </div>`:''}`;
}
function historyEntry(event,files,change) {
  const message = event.kind === 'build' ? t(event.fixed_in_build_version?'updated the fix build':'cleared the fix build') : event.kind === 'comment' ? t('commented') : event.kind === 'deletion' ? t('deleted the issue') : event.kind === 'triage' ? t('updated triage') : event.kind === 'evidence' ? t('added resolution evidence') : event.version === 1 ? t('reported the issue') : tf('set status to {status}',{status:statusLabel(event.status)});
  const attached=files.filter(file=>file.event_version===event.version);
  const text=change?change.note:event.comment;
  const note=event.kind==='comment'?discussion(event):text?`<p class="fix-note" data-history-comment>${esc(text)}</p>`:'';
  const comparison=change?`<details class="description-changes"><summary>${esc(t('View changes'))} · ${esc(t('Description'))}</summary></details>`:'';
  const attachments=attached.length?`<button type="button" class="history-attachments" data-action="show-attachments"
    data-event-version="${esc(event.version)}" title="${esc(attached.map(file=>file.name).join('\n'))}">${esc(tf(attached.length===1?'{count} attachment':'{count} attachments',{count:attached.length}))}</button>`:'';
  return `<div class="history-entry"><i class="dot" style="--c:${statusColor(event.status)}"></i>
    <span class="history-action"><b data-no-i18n>${esc(displayPerson(event.actor))}</b> ${esc(message)}</span>
    <small class="history-time">${date(event.created)} · ${shortTime(event.created)}</small>
    ${event.fixed_in_build_version?`<p class="fix-note">${esc(t('Fixed in build version'))} <span class="issue-build-version" data-no-i18n>${esc(event.fixed_in_build_version)}</span></p>`:''}
    ${note}${comparison}${attachments}</div>`;
}
function renderHistory(region,issue,roster){
  stopDocumentPreviews?.();
  renderPosts(region,issue,roster);
  stopDocumentPreviews=bindDocumentPreviews(region.closest('.details'),issue.files);
}
function renderPosts(region,{history,files,description,historyPending,historyFailed},roster){
  commentObserver?.disconnect();
  commentObserver=null;
  // A concurrent update can leave the old posts paired with a newer summary.
  // Wait for matching history before showing superseded text or edit controls.
  if(historyPending||historyFailed){region.replaceChildren();return;}
  const changes=descriptionChanges(history,description);
  region.innerHTML=history.map(event=>historyEntry(event,files,changes.get(event))).join('');
  const comparisons=region.querySelectorAll('.description-changes');
  let index=0;
  for(const {before,after} of changes.values()){
    const panel=comparisons[index++];
    // Defer the comparison until the reader opens this specific revision.
    panel.addEventListener('toggle',()=>{
      if(!panel.open||panel.querySelector('.description-diff'))return;
      const lines=descriptionDiff(before,after).map(([mark,line])=>{
        const tag=mark==='-'?'del':mark==='+'?'ins':'span';
        return `<${tag}>${mark} ${esc(line)}</${tag}>`;
      });
      panel.insertAdjacentHTML('beforeend',`<div class="description-diff" data-no-i18n dir="ltr">${lines.join('')}</div>`);
    });
  }
  // Share one directory lookup across immediate and scroll-triggered rendering.
  let names;
  const loadNames=()=>names??=(roster??loadIssueMembers({isCurrent:()=>region.isConnected}))
    .then(people=>people.map(person=>person.name).sort((a,b)=>b.length-a.length));
  const posts=[];
  for(const note of region.querySelectorAll('[data-history-comment]')){
    if(note.hasAttribute('data-discussion'))posts.push(note);
    else void highlightHistoryMentions(note,loadNames);
  }
  const format=post=>{
    renderMarkdown(post,post.textContent,commentLimit,canUseKnowledge()?knowledge.link:null);
    void highlightHistoryMentions(post,loadNames);
  };
  // Histories have no page limit. Leave older comments readable as text until
  // they approach the visible portion of the 320px history pane.
  const immediate=4;
  if(posts.length>immediate && typeof window.IntersectionObserver==='function'){
    commentObserver=new window.IntersectionObserver((entries,observer)=>{
      if(observer!==commentObserver)return;
      for(const {target,isIntersecting} of entries){
        if(!isIntersecting)continue;
        observer.unobserve(target);
        if(target.isConnected)format(target);
      }
    },{root:region,rootMargin:'320px 0px'});
    for(const post of posts.splice(immediate))commentObserver.observe(post);
  }
  posts.forEach(format);
}
// With the project's handoff rule on, a status the member may not set stays listed but disabled, and
// the reasons are shown under the control. The server enforces the same rule.
function statusRule(currentStatus,subject) {
  const refusals=new Map();
  if((activeWorkflow.assigneeRule||activeWorkflow.reporterRule)&&subject&&participant()){
    for(const s of choicesForStatus){
      const reason=handoffRefusal(statusRestrictions({...subject,status:currentStatus},s,{id:participant().id,admin:projectEditor()}),activeWorkflow);
      if(reason)refusals.set(s,workflowText(reason,activeWorkflow));
    }
  }
  return {
    refusals,
    options:[...new Set([...choicesForStatus,currentStatus])].map(s=>`<option ${defaultStatuses.includes(s)?'':'data-no-i18n'} value="${esc(s)}" ${s===currentStatus?'selected':''} ${refusals.has(s)?'disabled':''}>${esc(statusName(s,activeWorkflow))}</option>`).join(''),
    help:[...new Set(refusals.values())].map(reason=>`<p class="help">${esc(reason)}</p>`).join(''),
  };
}
// Under the assignee rule, only the assignee or an administrator changes the fix build.
const buildLocked=(currentStatus,subject)=>currentStatus==='Fixed' && activeWorkflow.assigneeRule && Boolean(subject) && Boolean(participant()) &&
  subject.assignee_id!==participant().id && !isWorkspaceAdmin(participant());
function statusForm(currentStatus,issue=null,subject=issue) {
  const rule=statusRule(currentStatus,subject), helpId=rule.help&&`status-rule-${issue?'due-':''}${subject.id}`;
  return `<form data-form="${issue?'due-update':'update'}" data-workflow-revision="${workflowRevision()}" data-current-status="${esc(currentStatus)}"${issue?` data-id="${issue.id}" data-version="${issue.version}"`:` class="issue-updates" data-current-assignee="${esc(subject.assignee_id??'')}"`}>
    ${issue?'':assignmentField(subject)}
    <div class="field-with-help">
      <label>Update status<select name="status"${issue?'':hint('status')}${helpId?` aria-describedby="${helpId}"`:''}>${rule.options}</select></label>
      <div data-status-rule${helpId?` id="${helpId}"`:' hidden'}>${rule.help}</div>
    </div>
    ${issue?'':'<p class="error" data-assignment-error role="alert" hidden></p>'}
    <div data-fix-build ${software()&&currentStatus==='Fixed'?'':'hidden'}><label>Fixed in build version <small>Optional</small>
      <input type="text" name="fixed_in_build_version" maxlength="100" placeholder="2.4.1 (123)" ${software()&&currentStatus==='Fixed'?`value="${esc(subject.fixed_in_build_version??'')}"${buildLocked(currentStatus,subject)?' readonly aria-describedby="fix-build-rule"':''}`:'disabled'}>
    </label>${buildLocked(currentStatus,subject)?'<p class="help" id="fix-build-rule">Only the assignee or an administrator can change the fix build.</p>':''}</div>
    <div data-fix-comment hidden><label><span data-comment-label>Fix comment (required)</span>
      <textarea name="comment" rows="3" maxlength="4000" disabled placeholder="Explain how the issue was fixed or what caused it."></textarea>
    </label></div>
    <div data-evidence ${['Fixed','Closed'].includes(currentStatus)?'':'hidden'}>${attachmentField(videoMiB,issue?`due-attachment-help-${issue.id}`:'attachment-help')}</div>
    ${err}<button class="primary"${hint('submit')} disabled>${issue?'Save status':'Save changes'}</button>
  </form>`;
}
// After a conflict the issue may have a new status, assignee or reporter-side state.
function refreshStatusRule(form,issue) {
  const build=form.elements.fixed_in_build_version, edited=fixBuildChanged(form);
  build.defaultValue=issue.status==='Fixed'?issue.fixed_in_build_version??'':'';
  if(!edited)build.value=build.defaultValue;
  build.readOnly=buildLocked(issue.status,issue);
  const buildHelp=form.querySelector('#fix-build-rule');
  if(buildHelp)buildHelp.hidden=!build.readOnly;
  if(!build.readOnly)build.removeAttribute('aria-describedby');
  else if(buildHelp)build.setAttribute('aria-describedby',buildHelp.id);
  const select=form.elements.status, chosen=select.value, rule=statusRule(issue.status,issue);
  select.innerHTML=rule.options;
  if([...select.options].some(o=>o.value===chosen&&!o.disabled))select.value=chosen;
  const help=form.querySelector('[data-status-rule]');
  const helpId='status-rule-'+(form.dataset.form==='due-update'?'due-':'')+issue.id;
  help.innerHTML=rule.help;help.hidden=!rule.help;
  if(rule.help){help.id=helpId;select.setAttribute('aria-describedby',helpId);}else{help.removeAttribute('id');select.removeAttribute('aria-describedby');}
  translateTree(select);translateTree(help);
}
function fixBuildChanged(form){
  const build=form.elements.fixed_in_build_version;
  return software() && build.value.trim()!==build.defaultValue;
}
function hasStatusEdit(form){
  const status=form.elements.status.value;
  return status!==form.dataset.currentStatus || (status==='Fixed'&&fixBuildChanged(form)) ||
    (!form.querySelector('[data-evidence]').hidden&&Number(form.dataset.attachmentCount)>0);
}
function syncStatusSubmit(form,attachmentCount=Number(form.dataset.attachmentCount||0)) {
  form.dataset.attachmentCount=attachmentCount;
  form.querySelector('button:not([type=button])').disabled=!assignmentChanged(form)&&!hasStatusEdit(form);
}
const issueDialogTitle=id=>esc(code(id))+' · '+esc(projectLabel());
function assignmentField(issue){
  return `<label>Assigned to<select name="assignee_id"${hint('assignee_id')} disabled>
      <option value="${esc(issue.assignee_id??'')}" data-no-i18n>${esc(displayPerson(issue.assignee)||t('Not assigned'))}</option>
    </select></label>`;
}
function assignmentChanged(form){
  return Boolean(form?.elements.assignee_id&&form.elements.assignee_id.value!==form.dataset.currentAssignee);
}
async function loadAssignmentOptions(form,issue,roster){
  const isCurrent=()=>form.isConnected&&form.closest('dialog').open;
  const select=form.elements.assignee_id, error=form.querySelector('[data-assignment-error]');
  error.hidden=true;
  try{
    const people=await (roster??loadIssueMembers({isCurrent}));
    if(!isCurrent())return;
    // Keep an inactive assignee visible until the user chooses a replacement.
    const inactive=issue.assignee_id!=null&&!people.some(person=>person.id===issue.assignee_id);
    const selected=select.selectedOptions[0];
    select.innerHTML=assigneeOptions(people)+(inactive?
      `<option value="${esc(issue.assignee_id)}" data-no-i18n>${esc(displayPerson(issue.assignee))}</option>`:'');
    // Keep a recovered selection visible even if the member has since left.
    if(![...select.options].some(option=>option.value===selected.value))select.add(selected);
    select.value=selected.value;
    select.disabled=false;
  }catch(reason){
    if(!isCurrent())return;
    error.hidden=false;
    error.innerHTML=esc(t(reason.message))+' <button type="button" class="text-btn">'+esc(t('Retry'))+'</button>';
    error.querySelector('button').onclick=()=>loadAssignmentOptions(form,issue);
  }
}
function issueSummary(i){
  return `<h3 data-no-i18n>${esc(issueText(i,'title'))}</h3>
    <div class="detail-tags">${status(i.status)} <span class="pri ${esc(slug(i.priority))}"><i></i>${esc(tf('{priority} priority',{priority:t(i.priority)}))}</span></div>
    <div class="body-copy" dir="auto"${demo?' id="demo-description"':''}></div>
    <div class="properties">
      <div><small>Reporter</small><span data-no-i18n>${esc(displayPerson(i.reporter))}</span></div>
      <div><small>Assignee</small><span ${i.assignee?'data-no-i18n':''}>${esc(displayPerson(i.assignee)||'Unassigned')}</span></div>
      <div><small>Work area</small><span data-no-i18n>${esc(issueText(i,'area'))}</span></div>
      ${i.due_date||i.due_time?`<div><small>Due by</small><span data-no-i18n>${esc(dueBy(i))}</span></div>`:''}
      <div><small>Reported</small><span data-no-i18n>${date(i.created)}</span></div>
      ${i.fixed_in_build_version?`<div><small>${['Fixed','Closed'].includes(i.status)?'Fixed in build version':'Previously fixed in build version'}</small><span class="issue-build-version" data-no-i18n>${esc(i.fixed_in_build_version)}</span></div>`:''}
      ${i.build_version?`<div><small>Reported in build version</small><span class="issue-build-version" data-no-i18n>${esc(i.build_version)}</span></div>`:''}
      ${i.feedback_contact?`<div><small>Contact for follow-up</small><span class="feedback-contact" data-no-i18n>${esc(i.feedback_contact)}</span></div>`:''}
    </div>`;
}
// Recent issues is the first five rows of the newest-first search. Continue from
// the last preview row only when navigation reaches the end of the preview.
function openRecentIssue(id){
  if(!workspaceLoad?.paged)return openIssue(id,issues.map(i=>i.id));
  const items=[...workspaceLoad.overview.recent], total=issueCount(), last=items.at(-1);
  const next=items.length<total?JSON.stringify([last.created,last.id]):null;
  const source=workspaceLoad.list={params:new URLSearchParams({order:'newest'}),items,total,next,view:'overview'};
  return openIssue(id,items.map(i=>i.id),false,source);
}
// Opened from the paged issue list, the sequence can grow past the loaded rows: its source list
// holds the total number of matches and the cursor for the next page.
let issueSequence=[], issueSequenceSource=null, issueListSelector=null;
// Rows that reach the source list after the issue opened (a page read that was still running,
// the next page, or a refresh after an edit) continue the sequence. The captured order is kept,
// so the open issue keeps its place even when an edit took it out of the filtered results.
function syncIssueSequence(){
  const source=issueSequenceSource;
  if(!source||source!==workspaceLoad?.list)return issueSequence;
  const seen=new Set(issueSequence), added=source.items.map(i=>i.id).filter(id=>!seen.has(id));
  if(added.length)issueSequence=[...issueSequence,...added];
  return issueSequence;
}
function issueNavigation(id){
  const index=syncIssueSequence().indexOf(id);
  if(index<0)return '';
  const source=issueSequenceSource, total=Math.max(issueSequence.length,source?.total??0);
  const last=index===issueSequence.length-1&&!source?.next;
  const control=(step,label,shortcut,keys,disabled)=>`<div class="issue-nav-control">
    <button type="button" class="outline" data-action="${step}" title="${shortcut}" aria-keyshortcuts="${keys}" ${disabled?'disabled':''}>${label}</button>
    <kbd aria-hidden="true" dir="ltr">${shortcut}</kbd>
  </div>`;
  return `<nav class="issue-navigation" data-current="${id}" aria-label="${esc(t('All issues'))}">
    ${control('previous-issue','&lt; '+esc(t('Previous')),'H / ←','h ArrowLeft',index===0)}
    <span aria-live="polite">${index+1} / ${total}</span>
    ${control('next-issue',esc(t('Next'))+' &gt;','L / →','l ArrowRight',last)}
  </nav>`;
}
// Previous and Next follow rows the open issue's list receives after it opened, such as the first
// page of a search whose matching loaded rows were shown while it was read.
function refreshIssueNavigation(list){
  const nav=root.querySelector('#modal[open] .issue-navigation');
  if(!nav||issueSequenceSource!==list)return;
  const html=issueNavigation(Number(nav.dataset.current));
  if(!html)return;
  const focused=nav.contains(document.activeElement)?document.activeElement.dataset.action:null;
  nav.insertAdjacentHTML('afterend',html);
  const replacement=nav.nextElementSibling;
  nav.remove();
  if(focused)(replacement.querySelector(`[data-action="${focused}"]:enabled`)||replacement.querySelector('button:enabled'))?.focus();
}
// Notes and files can still be staged even after changing the status back.
function issueDraftChanged(container){
  return [...container?.querySelectorAll('[data-wf-apply] textarea')||[]].some(field=>field.value)||
    statusDraftChanged(container?.querySelector('form[data-form="update"]'));
}
function statusDraftChanged(form){
  return Boolean(form&&(assignmentChanged(form)||form.elements.status.value!==form.dataset.currentStatus||
    fixBuildChanged(form)||form.elements.comment.value!==''||Number(form.dataset.attachmentCount)>0));
}
// Ask before closing or replacing a status editor, including after a failed save.
function mayLeaveIssue(dialog){
  return !issueDraftChanged(dialog)||window.confirm(t('Discard unsaved changes and close this issue?'));
}
// Forms whose typed text, chosen options or files are lost when their dialog closes.
const draftForms='form[data-form="new"],form[data-form="feedback"],form[data-form="comment"],form[data-form="triage"],form[data-form="knowledge"],form[data-form="knowledge-comment"]';
function formDraftChanged(container){
  if(container?.querySelector('form[data-form="knowledge-import"][data-changed]'))return true;
  const form=container?.querySelector(draftForms);
  if(!form)return false;
  return Boolean(form.querySelector('.attachment-list li'))||
    [...form.querySelectorAll('textarea,input:not([type=hidden]):not([type=file]):not([type=checkbox]):not([type=radio])')]
      .some(field=>!field.disabled&&!field.closest('.knowledge-picker')&&field.value!==field.defaultValue)||
    // Lists are filled and preselected by code after the form opens, so each one counts from the value it held when first focused.
    [...form.querySelectorAll('select[data-initial-value]')].some(field=>!field.disabled&&field.value!==field.dataset.initialValue);
}
const dialogDraftChanged=dialog=>issueDraftChanged(dialog)||formDraftChanged(dialog);
const dueDraftChanged=()=>[...root.querySelectorAll('[data-due-issues] [data-due-editor] form')].some(statusDraftChanged);
const unsentDraft=()=>dialogDraftChanged(root.querySelector('#modal[open]'))||dueDraftChanged();
window.addEventListener('beforeunload',event=>{if(unsentDraft())event.preventDefault();});
root.addEventListener('focusin',event=>{
  const field=event.target;
  if(field.matches('select')&&!field.hasAttribute('data-initial-value')&&field.closest(draftForms))field.dataset.initialValue=field.value;
});
async function moveIssue(direction){
  const nav=root.querySelector('#modal[open] .issue-navigation');
  const button=nav?.querySelector(`[data-action="${direction}"]`);
  if(!button||button.disabled)return;
  const discard=t('Discard unsaved changes and open another issue?');
  const confirmed=issueDraftChanged(nav.parentElement);
  if(confirmed&&!window.confirm(discard))return;
  const current=Number(nav.dataset.current), source=issueSequenceSource;
  let sequence=syncIssueSequence(), index=sequence.indexOf(current);
  if(direction==='next-issue'&&index===sequence.length-1){
    // Read the next page of the list, then continue from the same issue.
    if(!source?.next||source!==workspaceLoad?.list)return;
    button.disabled=true;
    await loadMoreIssues(source);
    if(!root.querySelector(`#modal[open] .issue-navigation[data-current="${current}"]`))return;
    sequence=syncIssueSequence();index=sequence.indexOf(current);
    if(index<0||index===sequence.length-1){button.disabled=!source.next;return;}
    // The form stayed editable while the page loaded, so ask again about a draft started meanwhile.
    if(!confirmed&&issueDraftChanged(root.querySelector('#modal[open]'))&&!window.confirm(discard)){button.disabled=false;return;}
  }
  openIssue(sequence[index+(direction==='previous-issue'?-1:1)],sequence,true,source);
  const dialog=root.querySelector('#modal');
  dialog.scrollTop=0;
  (dialog.querySelector(`[data-action="${direction}"]:enabled`)||dialog.querySelector('.issue-navigation button:enabled'))?.focus();
}
// Issue details already read in this workspace view, so Previous, Next and reopening an issue show
// at once. The copies live only in memory and go with the view, an account change or a refresh.
// A shown copy is always read again in the background, and a copy is never shown when a list
// already holds a newer version of the issue.
const savedDetailLimit=60;
function knownIssueVersion(load,id){
  const summary=load===workspaceLoad?findIssue(id):null;
  return Math.max(load?.issueVersions?.get(id)??0,summary?.version??0);
}
function saveDetail(load,issue){
  if(!load||workspaceLoad!==load||!Number.isSafeInteger(issue?.version)||!Array.isArray(issue.history)||!Array.isArray(issue.files))return;
  // A read that started before an edit must not bring back the earlier version.
  if(knownIssueVersion(load,issue.id)>issue.version)return;
  // A detail read is a version seen too, so a slower, older read cannot replace it later.
  const versions=load.issueVersions??=new Map();
  versions.set(issue.id,Math.max(versions.get(issue.id)??0,issue.version));
  const details=load.details??=new Map();
  details.delete(issue.id);
  details.set(issue.id,structuredClone(issue));
  while(details.size>savedDetailLimit)details.delete(details.keys().next().value);
}
function savedDetail(id){
  const load=workspaceLoad, saved=load?.details?.get(id);
  if(!saved)return null;
  if(knownIssueVersion(load,id)>saved.version){load.details.delete(id);return null;}
  return saved;
}
// Each issue has at most one detail read in flight, shared by prefetching, rechecks and opening it.
function readDetail(load,id){
  const reads=load.detailReads??=new Map();
  if(reads.has(id))return reads.get(id);
  // A background read never signs the account out. The next request the reader makes does.
  const read=api('issues/'+id+'?workflow=1',{isCurrent:()=>false}).then(fresh=>{
    const issue=normalizeIssue(fresh);
    if(issue.id!==id)throw Error('Issue unavailable.');
    saveDetail(load,issue);
    return issue;
  }).finally(()=>{if(reads.get(id)===read)reads.delete(id);});
  reads.set(id,read);
  return read;
}
// A read that was already running may predate a newer version a list has seen since. Read again then.
async function currentDetail(load,id){
  const issue=await readDetail(load,id);
  return issue.version<knownIssueVersion(load,id)?readDetail(load,id):issue;
}
// Opening an issue reads it again anyway, so only issues without a saved copy are read ahead.
function prefetchDetail(id){
  const load=workspaceLoad;
  if(!me||demo||!load||!Number.isSafeInteger(id)||savedDetail(id))return;
  readDetail(load,id).catch(()=>{});
}
// Read the issues on either side of the open one, so moving to them needs no wait.
function prefetchNeighbors(id){
  const sequence=syncIssueSequence(), index=sequence.indexOf(id);
  if(index<0)return;
  prefetchDetail(sequence[index+1]);
  if(index>0)prefetchDetail(sequence[index-1]);
}
// reload reads the issue again even when a saved copy is current: Retry and Reload issue ask for that.
function openIssue(id,sequence=[],keepOpen=false,source=null,draft=null,reload=false){
  issueSequence=sequence;issueSequenceSource=source;
  const summary=findIssue(id);
  if(!me){
    if(!summary)throw Error('Issue unavailable.');
    showIssueDetail(summary,keepOpen,draft);
    return;
  }
  if(reload)workspaceLoad?.details?.delete(id);
  // A draft starts from the current version, or saving it would be refused as out of date.
  const saved=reload||draft?null:savedDetail(id);
  if(saved){
    showIssueDetail(structuredClone(saved),keepOpen,draft);
    void recheckIssueDetail(id,currentDialog());
    prefetchNeighbors(id);
    return;
  }
  detail=null;
  modal(issueDialogTitle(id),`${issueNavigation(id)}<div class="details">${summary?issueSummary(summary):''}<p class="help" role="status">Loading…</p></div>`,'issue-detail-modal',keepOpen);
  if(summary)renderMarkdown(root.querySelector('#modal .body-copy'),issueText(summary,'description'),undefined,canUseKnowledge()?knowledge.link:null);
  void loadIssueDetail(id,currentDialog(),draft,reload);
}
async function loadIssueDetail(id,isCurrent,draft,reload=false){
  const load=workspaceLoad;
  let issue;
  try{
    // Wait for a prefetch already reading this issue rather than reading it twice.
    // A reload must not take a read that started before the reason to reload.
    const pending=reload?null:load?.detailReads?.get(id);
    if(pending)issue=await pending.catch(()=>null);
    if(issue&&issue.version<knownIssueVersion(load,id))issue=null;
    if(!issue){
      issue=normalizeIssue(await api('issues/'+id+'?workflow=1',{isCurrent}));
      saveDetail(load,issue);
    }
  }catch(error){
    if(isCurrent()){
      const notice=root.querySelector('#modal [role="status"]');
      notice.dataset.message='error';
      notice.innerHTML=esc(t(error.message))+' '+reloadIssueButton(id,'Retry');
      translateTree(notice);
    }
    return;
  }
  if(!isCurrent())return;
  const body=root.querySelector('#modal .details');
  body.innerHTML=issueDetailContents(issue);
  translateTree(body);
  bindIssueDetail(issue,draft);
  prefetchNeighbors(id);
}
// Preserve staged notes and evidence if the user switched back to the original
// status and saved just the assignment, or removed a link while editing.
function pendingStatusDraft(form){
  if(form.dataset.form==='update'&&assignmentChanged(form)&&!hasStatusEdit(form)){
    const draft=statusDraft(form);
    return draft.comment||draft.build!=null||draft.files.length?{...draft,assignee:null}:null;
  }
  if(!form.matches('.unlink'))return null;
  const editor=form.closest('dialog').querySelector('[data-form="update"]');
  return statusDraftChanged(editor)?statusDraft(editor):null;
}
function updateOpenIssue(form,previous,updated,epoch){
  const {id,version}=previous;
  const {historyEntry,addedFiles=[],...fields}=updated??{};
  const hasSummary=fields.id===id&&typeof fields.status==='string'&&Number.isSafeInteger(fields.version);
  if(hasSummary)rememberIssue(normalizeIssue(fields));
  const visible=form.isConnected&&form.closest('dialog')?.open&&detail===previous;
  const complete=hasSummary&&!previous.historyPending&&!previous.historyFailed&&(historyEntry===null&&fields.version===version||
    historyEntry?.version===version+1&&fields.version===historyEntry.version);
  if(visible){
    const display={...previous,...(hasSummary?fields:{}),historyFailed:false,historyPending:false,awaitingVersion:false};
    if(complete&&historyEntry){
      display.history=normalizeIssue({history:commentHistory([historyEntry,...previous.history])}).history;
      display.files=fields.files??[...previous.files,...addedFiles];
    }
    if(!complete){display.historyPending=true;display.awaitingVersion=!hasSummary;}
    const draft=pendingStatusDraft(form);
    showSavedDetail(display,draft);
    if(!complete)void reconcileIssueDetail(display,epoch,hasSummary,draft);
  }else if(!hasSummary){
    // An older Worker returned only an acknowledgement. Update the list from
    // the authoritative detail without reopening an issue the user closed.
    void reconcileIssueDetail({id},epoch,false);
  }
  if(hasSummary)updateWorkspacePanels();
}
// A saved copy is shown at once and then read again. A newer version replaces it unless the reader
// has started a status change, comment or file; saving that reports the newer version as a conflict.
// The same version can still differ: removing an attachment in project settings keeps the version.
async function recheckIssueDetail(id,isCurrent){
  const shown=detail, shownText=JSON.stringify(shown);
  let fresh;
  try{fresh=await currentDetail(workspaceLoad,id);}catch{return;}
  if(!isCurrent()||detail!==shown||fresh.version<shown.version||
    (fresh.version===shown.version&&JSON.stringify(fresh)===shownText))return;
  const dialog=root.querySelector('#modal');
  // An open image viewer keeps the attachments it was opened from.
  if(issueDraftChanged(dialog)||formDraftChanged(dialog)||document.querySelector('.attachment-viewer[open]'))return;
  const body=dialog.querySelector('.details');
  body.innerHTML=issueDetailContents(fresh);
  translateTree(body);
  bindIssueDetail(fresh,null);
}
function showIssueDetail(i,keepOpen=false,draft=null){
  releaseIssueResources();
  modal(issueDialogTitle(i.id),`${issueNavigation(i.id)}<div class="details">${issueDetailContents(i)}</div>`,'issue-detail-modal',keepOpen);
  bindIssueDetail(i,draft);
}
// The saved form is replaced, which would leave keyboard focus outside the open dialog. Move it to the
// activity the save just added to.
function showSavedDetail(i,draft){
  showIssueDetail(i,true,draft);
  const dialog=root.querySelector('#modal');
  if(!dialog.contains(document.activeElement))dialog.querySelector('#activity-history-title')?.focus({preventScroll:true});
}
function issueFiles(files){
  return files.length?'<h4>Attachments</h4><div class="media">'+files.map(attachmentView).join('')+'</div>':'';
}
// An older Worker does not return links, and the plain sample has none. Leave the section out then.
function issueLinks(i){
  const editable=Boolean(participant())&&!i.awaitingVersion;
  if(!Array.isArray(i.links)||(!i.links.length&&!editable))return '';
  const blockers=resolvedStatuses.includes(i.status)?0:
    i.links.filter(link=>link.relation==='blocked_by'&&!resolvedStatuses.includes(link.status)).length;
  return `<section class="issue-links" aria-labelledby="issue-links-title"><h4 id="issue-links-title">Related issues</h4>
    ${blockers?`<p data-message="warning">${esc(tf(blockers===1?'Waiting for {count} unresolved issue.':'Waiting for {count} unresolved issues.',{count:blockers}))}</p>`:''}
    ${i.links.length?`<ul>${i.links.map(link=>`<li><span class="link-relation">${linkRelations[link.relation]?.label??'Related to'}</span>
      <button type="button" class="issue-link" data-action="issue-${link.id}"><small>${esc(code(link.id))}</small><b>${esc(issueText(link,'title'))}</b></button>
      ${status(link.status)}${editable?`<button type="button" class="iconbtn unlink" data-action="unlink-${link.id}" aria-label="${esc(tf('Remove link to {issue}',{issue:code(link.id)}))}">${ic('x',14)}</button>`:''}</li>`).join('')}</ul>`:''}
    ${editable?action('link-issue','Link issue','outline'):''}</section>`;
}
function linkForm(){
  modal(esc(t('Link issue'))+' · '+esc(code(detail.id)),`<form data-form="link-issue">
    <label>This issue<select name="relation">${Object.entries(linkRelations).map(([value,{label}])=>`<option value="${value}">${label}</option>`).join('')}</select></label>
    <div class="field-with-help"><label>Issue<input name="issue" required maxlength="2048" list="link-choices" autocomplete="off" spellcheck="false" placeholder="${esc(code(12))}" aria-describedby="link-help"></label>
      <p class="help" id="link-help">Enter an issue key or number, or type part of its title and choose a match.</p></div>
    <datalist id="link-choices" data-no-i18n></datalist>
    ${err}<div class="modal-actions">${action('issue-'+detail.id,'Back','outline')}<button class="primary"${hint('submit')}>Link issue</button></div></form>`);
  const field=root.querySelector('[data-form="link-issue"] [name=issue]');
  let timer, latest=0;
  field.addEventListener('input',()=>{
    clearTimeout(timer);
    const text=field.value.trim(), request=++latest;
    // A key or number needs no search, and choosing a match fills one in.
    if(text.length<2||issueReference(text,workspaceCode))return;
    timer=setTimeout(async()=>{
      let rows=[];
      try{rows=await linkCandidates(text,()=>field.isConnected);}
      catch{/* The member can still type a key. */}
      if(request!==latest||!field.isConnected)return;
      const taken=new Set([detail?.id,...(detail?.links??[]).map(link=>link.id)]);
      root.querySelector('#link-choices').innerHTML=rows.filter(row=>!taken.has(row.id)).slice(0,10).map(row=>
        `<option value="${esc(code(row.id))}">${esc(issueText(row,'title'))}</option>`).join('');
    },demo?0:250);
  });
  field.focus();
}
function referenceUrl(type,id){
  return workspaceUrl('/?'+type+'='+encodeURIComponent(id)+(demo?'&demo=1':''));
}
function openKnowledge(id,fromIssue){
  if(fromIssue){
    // Restoring the previous entry should bring the reader back to that exact issue.
    window.history.replaceState({...window.history.state,trackerView:visiblePage('issue-'+fromIssue)},'');
  }
  return navigate('knowledge',null,false,{},id);
}
function issueEditor(field,value){
  if(!canUseKnowledge())return enableMarkdown(field,value);
  knowledge.editField(field,value);
}
function noticeUrl(pageId,id){
  return referenceUrl('knowledge',pageId)+'&notification='+id;
}
const knowledgeInbox=createKnowledgeInbox({root,api,send,modal,currentDialog,esc,toast,href:noticeUrl,
  open:(pageId,id)=>navigate('knowledge',null,false,{},pageId,id)});
const knowledge=createKnowledge({
  inbox:knowledgeInbox,
  root,esc,modal,toast,hint,code,issueText,statusLabel,displayPerson,newIssue,urlFor:referenceUrl,
  canShare:()=>!demo&&knowledgeSharing,share:(path,fields)=>send(path,fields,'PATCH'),
  resolveShare:token=>send('knowledge/resolve-share',{token}),
  fileOptions:id=>demo||knowledgeAttachments?{
    videoMiB,documentCard,fileUrl:ref=>workspaceUrl('/api/v2/knowledge/'+id+'/files/'+ref),
  }:null,
  canImport:()=>Boolean(demo||knowledgeImport),
  writeImport:batch=>demo?saveDemo(state=>({ids:batch.pages.map(fields=>saveDemoPage(state,null,fields,guest).id)})):
    send('knowledge/import',batch),
  user:participant,demo:()=>Boolean(demo),workspace:()=>workspaceCode,
  // An older Worker would ignore the choice and save the page for everyone.
  canRestrict:()=>Boolean(demo)||(knowledgeVisibility&&isWorkspaceAdmin(me)),
  go:openKnowledge,
  read:async(path,isCurrent)=>demo?readDemoKnowledge(demo.state,issues,path,markdownLinks):api(path,{isCurrent}),
  write(id,fields,files=[]){
    if(demo)return saveDemo(state=>saveDemoPage(state,id,fields,guest,Date.now(),files));
    const path=id?'knowledge/'+id:'knowledge', method=id?'PATCH':'POST';
    if(!files.length)return send(path,fields,method);
    const body=new FormData();
    body.append('page',JSON.stringify({...fields,uploads:files.map(file=>file.ref)}));
    for(const file of files)body.append('files',file.blob,file.name);
    return api(path,{method,body});
  },
  writeActivity:(id,action,fields,method)=>demo?saveDemo(state=>saveDemoActivity(state,id,action,fields,guest,pageText)):
    send('knowledge/'+id+'/'+action,fields,method),
  async findIssues(text,isCurrent){
    const number=issueReference(text,workspaceCode);
    if(number&&!workspaceLoad?.paged)return issues.filter(issue=>issue.id===number);
    const matches=await linkCandidates(number?code(number):text,isCurrent);
    return number?matches.filter(issue=>issue.id===number):matches;
  },
});
async function linkCandidates(text,isCurrent){
  if(workspaceLoad?.paged)return (await api('issue-search?'+new URLSearchParams({q:text,order:'updated'}),{isCurrent})).items;
  const query=text.toLowerCase();
  return issues.filter(issue=>[issue.title,issueText(issue,'title')].some(title=>title.toLowerCase().includes(query)));
}
function linkedNumber(form){
  const number=issueReference(form.elements.issue.value,workspaceCode);
  if(!number)throw Error('Enter an issue key or number from this project.');
  return number;
}
async function changeLink(id,version,{other,relation,remove=false}){
  if(demo){
    const saved=await saveDemo(state=>linkDemoIssue(state,{id,version,other,relation,remove,issueKey:number=>code(number)}));
    updateWorkspacePanels();
    return saved;
  }
  const path='issues/'+id+'/links', epoch=accountEpoch;
  const saved=await send(remove?path+'/'+other:path,remove?{version}:{version,issue:other,relation},remove?'DELETE':'POST');
  // The other issue has a new version too, so a copy read before this change is out of date.
  if(epoch===accountEpoch)workspaceLoad?.details?.delete(other);
  return saved;
}
async function removeLink(other,button){
  const previous=detail, epoch=accountEpoch, draft=pendingStatusDraft(button);
  try{
    const updated=await changeLink(previous.id,previous.version,{other,remove:true});
    if(epoch!==accountEpoch)return;
    if(!demo)updateOpenIssue(button,previous,updated,epoch);
    else if(button.closest('dialog')?.open)showSavedDetail(updated,draft);
    toast('Link removed');
  }catch(error){
    if(epoch===accountEpoch&&!demo&&[404,409].includes(error.status)&&detail===previous)void recheckIssueDetail(previous.id,currentDialog());
    throw error;
  }
}
function issueDetailContents(i){
  if(applyWorkflow(i.workflow))updateWorkspacePanels();
  return `${issueSummary(i)}
    <div data-issue-files>${issueFiles(i.files)}</div>
    ${demo&&i.expiresAt?'<p class="demo-note">'+esc(tf('Temporary demo report. Removed on {date}.',{date:new Date(i.expiresAt).toLocaleString(locale(),{dateStyle:'medium',timeStyle:'short'})}))+'</p>':''}
    ${participant()&&!i.awaitingVersion?`<div class="actions issue-actions">
      ${me?action('share-issue','Share issue','outline')+action('copy-key','Copy issue key','outline')+'<small role="status"></small>':''}${action('comment','Add comment','outline')}
      ${action('triage','Edit issue','outline')}${canDelete(i)?action('delete-issue','Delete issue','outline'):''}
    </div>`:''}
    <div data-issue-links>${issueLinks(i)}</div>
    ${canUseKnowledge()&&!i.awaitingVersion?'<section class="kb-issue-panel"></section>':''}
    ${me?'<section class="development"></section>':''}
    <h4 id="activity-history-title" tabindex="-1">Activity history</h4>
    ${i.historyPending||i.historyFailed?`<p class="help" role="status" ${i.historyFailed?'data-message="error"':''} data-history-pending>`+historyLoadNotice(i)+'</p>':''}
    <div class="history" role="region" aria-labelledby="activity-history-title" tabindex="0"></div>
    ${participant()&&!i.awaitingVersion?statusForm(i.status,null,i):''}
    ${me?'':'<p class="help sample-workspace-note">This issue is part of the sample workspace.</p>'}`;
}
async function decideWorkflow(i,epoch,decision){
  const dialog=root.querySelector('#modal');
  // Comment and triage reuse the dialog and issue. A late response may
  // update the cached issue, but only the original view can be replaced.
  const sameView=currentDialog(dialog),current=()=>sameView()&&detail===i;
  const hasOtherDraft=()=>[...dialog.querySelectorAll('[data-wf-apply] textarea')].some(field=>
    field.value&&field.closest('[data-wf-key]').dataset.wfKey!==decision.token)||
    statusDraftChanged(dialog.querySelector('form[data-form="update"]'));
  if(decision.operation!=='dismiss'&&hasOtherDraft())throw Error('Save or discard the other issue edits first.');
  if(i.version!==decision.version)throw Error('This issue changed. Reopen it to get the latest version.');
  const result=await send('issues/'+i.id+'/workflows',decision);
  if(epoch!==accountEpoch||decision.operation==='dismiss')return;
  workspaceLoad?.details?.delete(i.id);
  const updated=normalizeIssue(await api('issues/'+i.id+'?workflow=1',{isCurrent:current}));
  if(epoch!==accountEpoch||updated.version<result.version)return;
  await applyIssueChange(updated);
  if(current()&&!hasOtherDraft())showSavedDetail(updated);
  updateWorkspacePanels();
  void refreshVisibleHealth();
}
function bindIssueDetail(i,draft){
  renderMarkdown(root.querySelector('#modal .body-copy'),issueText(i,'description'),undefined,canUseKnowledge()?knowledge.link:null);
  const references=root.querySelector('#modal .kb-issue-panel');
  if(references)knowledge.issuePanel(references,i);
  const form=root.querySelector('#modal form[data-form="update"]');
  const roster=form?loadIssueMembers({isCurrent:()=>form.isConnected&&form.closest('dialog').open}):null;
  renderHistory(root.querySelector('#modal .history'),i,roster);
  detail=i;
  const epoch=accountEpoch;
  stopDevelopment?.();
  if(me)stopDevelopment=watchDevelopment(root.querySelector('#modal .development'),
    (_active,cursor,signal)=>api('issues/'+i.id+'/pull-requests'+(cursor?'?cursor='+encodeURIComponent(cursor):''),
      {isCurrent:()=>false,signal}),esc,translateTree,()=>epoch===accountEpoch&&detail===i,code(i.id),
      {
        label:statusLabel,decide:decision=>decideWorkflow(i,epoch,decision),
        sync:({id,revision},signal)=>api('scm/connections/'+encodeURIComponent(id)+'/sync-issue',
          {method:'POST',body:JSON.stringify({revision,issue:i.id}),signal,isCurrent:()=>false}),
      });
  if(participant()&&!i.awaitingVersion){
    const picker=form.elements.assignee_id;
    picker.onchange=()=>{
      if(activeWorkflow.assigneeRule)refreshStatusRule(form,handoffSubject(i,Number(picker.value)||null,participant().id));
      syncStatusFields(form);
    };
    if(draft?.assignee&&draft.assignee.value!==picker.value){
      const option=new window.Option(draft.assignee.label,draft.assignee.value,false,true);
      option.dataset.noI18n='';
      picker.add(option);
      picker.disabled=false;
      picker.onchange();
    }
    void loadAssignmentOptions(form,i,roster);
    const addFiles=enableAttachments(form,videoMiB,count=>syncStatusSubmit(form,count),i.files);
    if(draft){
      // Saving a recovered draft from the issue removes its copy from the overview.
      if(draft.recovered)recoveredDrafts.set(form,draft.recovered);
      if(draft.statusChanged!==false&&[...form.elements.status.options].some(option=>option.value===draft.status&&!option.disabled))
        form.elements.status.value=draft.status;
      form.elements.comment.value=draft.comment;
      if(draft.build!=null)form.elements.fixed_in_build_version.value=draft.build;
      syncStatusFields(form);
      addFiles(draft.files);
      if(draft.focusComment)form.elements.comment.focus();
    }
  }
}
async function reconcileIssueDetail(display,epoch,hasSummary,draft=null){
  let fresh;
  try{fresh=normalizeIssue(await api('issues/'+display.id));}
  catch{
    if(epoch!==accountEpoch||detail!==display)return;
    display.historyPending=false;display.historyFailed=true;
    const pending=root.querySelector('[data-history-pending]');
    if(pending){pending.dataset.message='error';pending.innerHTML=historyLoadNotice(display);translateTree(pending);}
    return;
  }
  if(epoch!==accountEpoch)return;
  rememberIssue(fresh);
  updateWorkspacePanels();
  if(detail!==display)return;
  const pending=root.querySelector('[data-history-pending]');
  if(!hasSummary&&pending&&pending.closest('dialog').open){
    // With an acknowledgement-only Worker, editing stays disabled until the
    // authoritative version arrives. No editable draft is replaced here.
    showIssueDetail(fresh,true,draft);
  }else if(fresh.version===display.version){
    display.history=fresh.history;
    display.files=fresh.files;
    display.historyPending=false;
    const history=root.querySelector('.history');
    if(history&&pending){
      pending.remove();
      const files=root.querySelector('[data-issue-files]');
      files.innerHTML=issueFiles(display.files);
      translateTree(files);
      files.dispatchEvent(new window.Event('attachments-refreshed'));
      renderHistory(history,display);
      const actions=root.querySelector('.issue-actions'), remove=actions?.querySelector('[data-action="delete-issue"]');
      if(!canDelete(display))remove?.remove();
      else if(actions&&!remove)actions.insertAdjacentHTML('beforeend',action('delete-issue',t('Delete issue'),'outline'));
    }
  }else{
    display.historyPending=false;display.historyFailed=true;
    if(pending){pending.dataset.message='error';pending.innerHTML=historyLoadNotice(display);translateTree(pending);}
  }
}
const reloadIssueButton=(id,label)=>action('issue-'+id,label,'text-btn').replace('<button ','<button data-reload ');
function historyLoadNotice(i){
  return i.historyFailed
    ? esc(t('Could not load the latest issue history.'))+' '+reloadIssueButton(i.id,'Reload issue')
    : esc(t('Loading latest issue history…'));
}
const menuDialogs=new Set(['feedback','workspace-settings','settings','account-security','switch-workspace']);
function savedTrackerView(){
  const view=window.history.state?.trackerView;
  if(!view)return null;
  // Older entries were written only for the site owner and the member roster.
  if(view.ownerId!==undefined)return owner() && view.ownerId===me.id ? view : null;
  return view.workspace===workspaceCode && view.accountId===(me?.id??null) ? view : null;
}
function trackerView(target,project,dialog=null,pageId=null,notification=null){
  return {workspace:workspaceCode,accountId:me?.id??null,target,...(target==='knowledge'&&pageId?{pageId}:{}),
    ...(notification?{notification}:{}),
    project:project?{code:project.code,name:project.name}:null,dialog};
}
function visiblePage(dialog=null){
  return trackerView(rosterProject?'users':page,rosterProject,dialog,knowledgePage,knowledgeInbox.selection(knowledgePage)?.id);
}
function recordNavigation(view){
  const history=window.history;
  let previous=savedTrackerView();
  if(!previous){
    previous=visiblePage();
    history.replaceState({...history.state,trackerView:previous},'');
  }
  if(previous.target===view.target && previous.pageId===view.pageId && previous.project?.code===view.project?.code &&
      (previous.notification??null)===(view.notification??null)&&(previous.dialog??null)===view.dialog)return;
  if(view.project && previous.target==='workspaces' && !previous.dialog)view.fromDirectory=true;
  history.pushState({...history.state,trackerView:view},'',viewUrl(view));
}
function viewUrl(view){
  if(view.target==='knowledge'&&view.notification)return noticeUrl(view.pageId,view.notification);
  if(view.target==='knowledge')return referenceUrl('knowledge',view.pageId||'all');
  const params=new URLSearchParams(location.search);
  if(params.has('knowledge')||params.has('issue'))return workspaceUrl('/');
  return location.href;
}
// Escape and native cancellation restore the editor first. Close always means close.
function cancelDialog(dialog){
  if(dialog.classList.contains('kb-fullscreen'))return dialog.querySelector('.kb-resize').click();
  dismissDialog(dialog);
}
function dismissDialog(dialog){
  if(dialog.matches('.issue-detail-modal')){
    if(!mayLeaveIssue(dialog))return;
  }else if(formDraftChanged(dialog)&&!window.confirm(t('Discard unsaved changes and close this form?')))return;
  recordDialogDismissal();
  releaseIssueResources();
  if(demo)detail=null;
  modalRevision++;
  const current=dialog.querySelector('.issue-navigation')?.dataset.current;
  dialog.close();
  if(workspaceLoad?.list?.view==='overview')workspaceLoad.list=null;
  // Override the browser's return to the opener only after a confirmed dismissal.
  if(current&&issueListSelector){
    const selector=`main ${issueListSelector} [data-action="issue-${current}"]`;
    const collapsed=root.querySelector(selector)?.closest('.due-row[hidden]')?.closest('[data-due-issues]');
    if(collapsed){
      dueExpanded=true;
      refreshDueSection(collapsed);
    }
    root.querySelector(selector)?.focus();
  }
  destination=null;
  void resumeAfterLapse();
}
function recordDialogDismissal(){
  if(savedTrackerView()?.dialog)recordNavigation(visiblePage());
}
async function restoreTrackerView(view){
  const loaded=await navigate(view.target,view.project,true,{},view.pageId);
  if(loaded && menuDialogs.has(view.dialog))openMenuDialog(view.dialog);
  if(loaded&&participant()&&/^issue-[1-9]\d*$/.test(view.dialog))openIssue(Number(view.dialog.slice(6)));
}
window.addEventListener('popstate',()=>{
  // Back closes the open dialog and leaves the page, so it asks first like the close button does.
  if(unsentDraft()&&!window.confirm(t('Discard unsaved changes and close this form?'))){
    const menu=root.querySelector('#modal[open] form[data-form="feedback"]')?'feedback':null;
    const view=visiblePage(menu);
    window.history.pushState({...window.history.state,trackerView:view},'',viewUrl(view));
    if(accounts.enabled&&accounts.id)accounts.remember(workspaceCode,accounts.id);
    return;
  }
  // Back can revisit an entry written before signing out or changing accounts
  // in this tab. A reload of that entry must keep the tab's current identity.
  const saved=window.history.state?.trackerAccount;
  if(accounts.enabled && (accounts.id || saved?.id) && saved?.id!==accounts.id)accounts.remember(workspaceCode,accounts.id);
  const view=savedTrackerView()||trackerView('overview',null);
  restoreTrackerView(view).catch(error=>toast(error.message,'error'));
});
// A document in the browser's back/forward cache can miss a sign-out broadcast.
// Check the original member before showing cached work, including open drafts.
window.addEventListener('pagehide',event=>{
  if(event.persisted && (accounts.id || accounts.choices.length))root.hidden=true;
});
window.addEventListener('pageshow',async event=>{
  if(!event.persisted || !root.hidden)return;
  const previous=me;
  try{
    if(!previous){await boot();return;}
    const {user}=await api('session');
    if(me===previous && (user?.id!==previous.id || user.role!==previous.role)){
      clearAccount();render();auth(workspaceDeleteAt?'admin':'login');
    }
  }catch{
    if(me===previous){clearAccount();sessionError='Workspace connection unavailable. Retry to load this workspace.';render();}
  }finally{root.hidden=false;}
});
function navigationContent(){
  if(pageLoad){
    const title=rosterProject?'Manage members':{home:'Home',reviews:'AI project reviews',users:'User management',
      health:'Project health',workspaces:'Site management',api:'Your API access tokens'}[page];
    const heading=page==='api'?`<h2>${title}</h2>`:`<div class="page-heading"><h1>${title}</h1></div>`;
    const feedback=pageLoad.error
      ? esc(t(pageLoad.error))+' '+action('retry-navigation','Retry','outline')
      : t('Loading…');
    return `${heading}<p class="help" role="status" ${pageLoad.error?'data-message="error"':''}>${feedback}</p>`;
  }
  if(page==='home')return homeView();
  if(page==='health')return healthView();
  if(rosterProject||page==='users')return usersView();
  if(page==='reviews')return reviewsView();
  if(page==='api')return apiTokenManager();
  return workspacesView();
}
function navigationPanel(){
  return `<div data-navigation-content>${navigationContent()}</div>`;
}
function updateNavigationPanel(){
  const panel=root.querySelector('[data-navigation-content]');
  panel.innerHTML=navigationContent();
  translateTree(panel);
  bindTrafficPanel();
}
function bindTrafficPanel(){
  if(page!=='workspaces'||!owner()||rosterProject||demo)return;
  const panel=root.querySelector('section.traffic');
  if(!panel)return;
  const epoch=accountEpoch;
  bindTraffic(panel,api,()=>epoch===accountEpoch&&owner()&&page==='workspaces'&&!rosterProject,async isCurrent=>{
    const {user}=await api('session',{isCurrent,cache:'no-store'});
    return isCurrent()&&isSiteOwner(user)&&user.id===me.id;
  });
}
function navigate(target,project=null,restoringHistory=false,initialFilters={},pageId=null,notification=null){
  // A saved history entry can outlive a sign-out, or a Worker that has the home page.
  if(target==='home'&&!homeSupported)target='overview';
  if(target==='health'&&!participant()){destination='health';auth();return;}
  if(target==='reviews'&&!publicSample()&&!me){destination='reviews';auth();return;}
  if((target==='workspaces'||project)&&!owner())throw Error('Site owner access required.');
  if(target==='users'&&!participant()){destination='users';auth('admin');return;}
  if((target==='mine'||target==='assigned')&&!participant()){destination=target;auth();return;}

  if(target==='knowledge'&&pageId==='all'){
    knowledge.reset();
    pageId=null;
  }
  if(target==='knowledge'&&!canUseKnowledge()){
    if(!participant()){destination=pageId?'knowledge-page-'+pageId:'knowledge';auth();return;}
    toast('Knowledge is unavailable.','error');return;
  }
  if(!restoringHistory)recordNavigation(trackerView(target,project,null,pageId,notification));
  knowledgePage=target==='knowledge'&&isPageId(pageId)?pageId:null;
  navigationRequest++;
  rosterProject=project;
  filters={...emptyFilters(),...initialFilters};
  workedList=null;
  if(target==='mine')workFilter=readWorkFilter();
  endSelection();
  page=project?'workspaces':target;q='';excludeReporters=false;ordering='newest';visibleRows=50;
  if(target!=='workspaces'){
    storageRequest++;storageUsage=null;storageState='loading';
  }
  if(target==='reviews'&&publicSample())loadSampleReviews();
  if(target==='health'&&demo)healthReport=demoHealth(demo.state,issues);
  pageLoad=me&&['home','health','reviews','users','workspaces','api'].includes(target)?{target,project}:null;
  if(workspaceLoad?.paged){
    clearTimeout(workspaceLoad.list?.timer);
    workspaceLoad.list=null;
    workspaceLoad.people=null;
    if(Object.hasOwn(issueViews,target))startIssueSearch();
    if(target==='overview' && workspaceLoad.overview && workspaceLoad.overview.today!==localDateValue(Date.now()))void refreshDashboard(workspaceLoad);
  }
  render();
  window.scrollTo(0,0);
  if(pageLoad)void loadNavigationContent(pageLoad);
  // Leaving the page dropped any draft that was holding back the account check.
  void resumeAfterLapse();
  return true;
}
async function loadNavigationContent(load){
  const {target,project}=load, epoch=accountEpoch;
  const isCurrent=()=>pageLoad===load&&epoch===accountEpoch;
  try{
    if(target==='home'){
      const home=await api('home?today='+localDateValue(Date.now()),{isCurrent});
      if(!isCurrent())return;
      personalHome=home;
    }else if(target==='health'){
      const report=await api('project-health',{isCurrent});
      if(!isCurrent())return;
      healthReport=report;
      healthReminder?.acknowledge(report);
    }else if(target==='reviews'){
      const log=await api('project-reviews',{isCurrent});
      if(!isCurrent())return;
      reviews=log.items;nextReview=log.nextBefore;expandedReview=reviews[0]?.id;
    }else if(target==='workspaces'){
      const workspaces=await api('workspaces?includeIssueCounts=1',{isCurrent});
      if(!isCurrent())return;
      projects=workspaces;
    }else if(target==='users'){
      const [roster,policy]=project?await Promise.all([
        api('workspaces/'+project.code+'/members',{isCurrent}),
        api('workspaces/'+project.code+'/settings?view=invitation',{isCurrent}),
      ]):[await api('users',{isCurrent})];
      if(!isCurrent())return;
      members=roster;
      if(project)rosterProject={...project,policy};
    }else{
      const tokens=await api('tokens',{isCurrent});
      if(!isCurrent())return;
      apiTokens=tokens;
    }
    pageLoad=null;
  }catch(error){
    if(!isCurrent())return;
    load.error=error.message||'Request failed.';
  }
  updateNavigationPanel();
  if(!load.error&&target==='workspaces')void refreshStorageSummary();
}
function updateStorageSummary(){
  const host=root.querySelector('[data-site-storage]');
  if(!host)return;
  const html=storagePanel(storageUsage,storageState);
  if(storageUsage&&host.querySelector('.storage-inputs')){
    const next=document.createElement('div');
    next.innerHTML=html;
    // Keep the estimate inputs, focus and disclosure in place between refreshes.
    for(const selector of ['.storage-heading','[data-storage-refresh-state]','[data-storage-measured]','.storage-cards','[data-storage-period]'])
      host.querySelector(selector).replaceWith(next.querySelector(selector));
  }else host.innerHTML=html;
  translateTree(host);
  updateEstimate(storageUsage);
}
async function refreshStorageSummary(){
  const epoch=accountEpoch, request=++storageRequest;
  const isCurrent=()=>epoch===accountEpoch&&request===storageRequest&&page==='workspaces'&&!rosterProject&&owner();
  storageState='loading';updateStorageSummary();
  try {
    const usage=await api('admin/site-storage',{isCurrent});
    if(!isCurrent())return;
    if(!usage)throw Error();
    storageUsage=usage;storageState='ready';
  } catch {
    if(!isCurrent())return;
    storageState='failed';
  }
  updateStorageSummary();
}
function openMenuDialog(a,sourceMode){
  if(a==='feedback' && me){
    const limit=feedbackVideoMiB??videoMiB;
    modal('Improve Issue-tracker',`<form data-form="feedback">
      <p class="form-intro">Submit a feature request or bug report to the Issue tracker workspace.</p>
      <label>Feedback type<select name="type">${option('Feature request')}${option('Bug report')}</select></label>
      ${inp('Issue title','title','text','maxlength="160"')}
      ${markdownField('description')}
      <div class="field-with-help">
        <label>Contact for follow-up <small>Optional</small><input type="text" name="contact" maxlength="200" aria-describedby="feedback-contact-help"></label>
        <p class="help" id="feedback-contact-help">Enter your email for an automatic update when the work is done. You can also leave a handle for questions.</p>
      </div>
      ${attachmentField(limit)}${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary"${hint('submit')}>Submit</button></div></form>`);
    const form=root.querySelector('form[data-form="feedback"]');
    enableMarkdown(form.elements.description);
    enableAttachments(form,limit);
    return true;
  }
  if(a==='workspace-settings' && projectEditor()){workspaceSettings(workspaceCode);return true;}
  if(a==='switch-workspace'){
    const target=sourceMode==='register'?'register':['admin','setup','recover'].includes(sourceMode)?'admin':'login';
    modal('Open workspace',`<form data-form="switch-workspace" data-target="${target}">
      ${inp('Workspace code or link','code','text','maxlength="2048" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="mobile-app"')}
      ${err}<button class="primary">Open workspace</button></form>`);
    return true;
  }
  if(a==='settings'&&me){
    const browser=languages.find(([code])=>code===browserLocale())?.[1]||'English';
    const mail=me.issueMail??{mode:'hybrid',hour:9,zone:'UTC'};
    const zones=new Set(['UTC',mail.zone,...(Intl.supportedValuesOf?.('timeZone')??[])]);
    modal('Settings',`<form data-form="settings"><p class="form-intro"><b>Language preference</b><br>Choose the language used for this issue tracker.</p>
      <label>Display language<select name="locale"><option value="auto" ${me.locale?'':'selected'}>Browser default</option>${languages.map(([code,name])=>`<option value="${code}" ${me.locale===code?'selected':''}>${esc(name)}</option>`).join('')}</select></label>
      <p class="help">Use browser language: ${esc(browser)}</p>
      ${typeof me.knowledgeMail==='boolean'?`<label class="kb-mail-choice"><input type="checkbox" name="knowledgeMail" ${me.knowledgeMail?'checked':''}>Knowledge emails</label>
        <p class="help">Email me when someone comments on my articles or replies to my comments.</p>`:''}
      ${dailyDigestsEnabled?'':'<p class="help">Daily digest emails are disabled by your project administrator.</p>'}
      <label>Issue emails<select name="issueMail">${[['hybrid','Daily digest + urgent alerts'],['daily','Daily digest only'],['instant','Immediate assignments and reopens only'],['off','Off']].map(([value,label])=>`<option value="${value}" ${mail.mode===value?'selected':''} ${!dailyDigestsEnabled&&['hybrid','daily'].includes(value)?'disabled':''}>${label}</option>`).join('')}</select></label>
      <p class="help">Urgent alerts cover High priority assignments and reopened issues assigned to you. Empty digests are skipped. Saving settings replaces any separate project fix-count email.</p>
      <label>Daily digest hour<select name="digestHour" ${dailyDigestsEnabled?"":"disabled"}>${Array.from({length:24},(_,h)=>`<option value="${h}" ${mail.hour===h?'selected':''}>${String(h).padStart(2,'0')}:00</option>`).join('')}</select></label>
      <label>Time zone<select name="digestZone" ${dailyDigestsEnabled?"":"disabled"}>${[...zones].map(z=>`<option value="${esc(z)}" ${mail.zone===z?'selected':''}>${esc(z)}</option>`).join('')}</select></label>${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary">Save settings</button></div></form>${updateSettings}`);
    bindSubscription(root.querySelector('#modal .wf-updates'),api,esc,currentDialog(),enabled=>{
      developmentUpdates=enabled;startDashboardUpdates();
    });
    return true;
  }
  if(a==='account-security'&&me){
    modal('Account security',`<form data-form="password"><p>${esc(me.email)} · ${esc(displayWorkspaceName())}</p>
      ${action('account-sessions','Active sessions','outline','monitor')}
      ${inp('Current password','currentPassword','password','maxlength="256" autocomplete="current-password"')}
      ${inp('New password','password','password',newPasswordAttrs())}
      <p class="password-help">${passwordHelp(passwordPolicy)}</p>
      <p class="help">Changing your password signs out all browsers and API clients for this workspace account.</p>
      ${err}<button class="primary">Change password</button></form>
      <div class="details account-actions">${isWorkspaceAdmin(me)?action('account-mfa','Two-step verification','outline'):''}${action('confirm-logout-all','Sign out everywhere','outline')}${owner()||workspaceDeleteAt?'':action('leave-project','Leave project','outline')}</div>`);return true;
  }
  return false;
}
async function demoDownload(format,includeDetails){
  // Take a snapshot before the asynchronous import. A sign-in may replace the workspace.
  const rows=issues, workflow=activeWorkflow, name=projectLabel(), now=Date.now(), attempts=sampleAttempts(demoAttempts,now);
  const counts=Object.fromEntries(states.map(s=>[s,Object.fromEntries(priorities.map(p=>[p,0]))]));
  for(const issue of rows)counts[issue.status][issue.priority]++;
  const records=includeDetails?{
    issues:rows.map(i=>({number:i.id,title:issueText(i,'title'),status:i.status,priority:i.priority,
      area:issueText(i,'area'),description:issueText(i,'description')})),
    reviews:sampleReviewLog(rows,attempts,now,locale()),
  }:undefined;
  const {statisticsDownload}=await import('./vendor/demo-export.js');
  const response=await statisticsDownload(format,{name,code:'sample',...workflow},new Date(now),counts,priorities,{records,statuses:states});
  if(!response.ok)throw Error((await response.json()).error);
  return response;
}
async function click(a,trigger,shortcut){
if(a.startsWith('knowledge-')&&canUseKnowledge()){
  const name=a.slice('knowledge-'.length);
  if(name.startsWith('page-')){
    if(unsentDraft()&&!window.confirm(t('Discard unsaved changes and close this form?')))return;
    return openKnowledge(name.slice(5),trigger.closest('.issue-detail-modal')&&detail?.id);
  }
  if(name==='link'||name==='from-issue'){
    if(!detail)return;
    if(name==='link'){
      await click('comment',trigger);
      root.querySelector('[data-form="comment"] [data-insert="knowledge"]')?.click();
      return;
    }
    if(!mayLeaveIssue(root.querySelector('#modal')))return;
  }
  return knowledge.action(name,detail);
}
if(a==='watch-demo'&&demo){
  modal('Interactive demo',`<video controls playsinline aria-describedby="tour-description" src="/demo/report-issue.mp4"></video>
    <p id="tour-description">Report an issue, assign it to Guest user and attach a screenshot. Change its status in Issues assigned to me, then find it in My work.</p>`,'tour-modal');
  const video=root.querySelector('.tour-modal video');
  video.closest('dialog').addEventListener('close',()=>video.remove(),{once:true});
  void video.play()?.catch(()=>{});
  return;
}
if(a==='reset-demo'&&demo){
  modal('Reset demo',`<form data-form="reset-demo"><p data-message="warning">Remove all your demo changes and attachments from this browser and restore the original samples?</p>
    ${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary danger">Reset demo</button></div></form>`);
  return;
}
if(a==='request-issue-limit')return requestIssueLimit();
if(a==='cancel-limit-request')return trigger.closest('dialog').close();
if(a==='shortcuts')return help();
if(a==='preview-attachment')return openAttachmentPreview(trigger);
if(a==='show-attachments')return showHistoryAttachments(trigger);
if(a==='accounts' && me && accounts.id===me.id)return accountMenu();
if(a.startsWith('open-project-') && me){
  const project=otherWorkspaces.find(item=>a==='open-project-'+item.id);
  if(project){
    accounts.selectWorkspace(project.code,project.id);
    location.assign(workspaceUrl('/',project.code));
  }
  return;
}
if(a==='choose-account')return chooseAccount();
if(a.startsWith('choose-account-')){
  const chosen=accounts.choices.find(u=>a==='choose-account-'+u.id);
  if(!chosen)return;
  accounts.remember(workspaceCode,chosen.id);
  clearAccount();
  return boot();
}
if(a==='add-account'){
  const params=new URLSearchParams(location.search), linked=params.get('issue');
  if(isKnowledgeTarget(params.get('knowledge')))destination='knowledge-page-'+params.get('knowledge');
  if(/^[1-9]\d*$/.test(linked) && Number.isSafeInteger(Number(linked)))destination='issue-'+linked;
  return auth(currentRoute()==='/admin'||workspaceDeleteAt?'admin':'login');
}
if(a==='confirm-logout-browser' && me){
  modal('Sign out all accounts on this browser',`<form data-form="logout-browser">
    <p>This signs out every Issue tracker workspace in this browser. Other browsers and API tokens stay active.</p>
    ${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary danger">Sign out all accounts</button></div></form>`);
  return;
}
if(a==='retry-navigation'&&pageLoad?.error){
  pageLoad={target:pageLoad.target,project:pageLoad.project};
  updateNavigationPanel();
  void loadNavigationContent(pageLoad);
  return;
}
if(a.startsWith('archive-project:') || a.startsWith('activate-project:')){
  const [operation,project]=a.split(':');
  const archive=operation==='archive-project';
  const lifecycleId=trigger.closest('[data-lifecycle-id]')?.dataset.lifecycleId;
  modal(archive?'Archive project?':'Reactivate project?',`<form data-form="project-lifecycle" data-lifecycle-id="${esc(lifecycleId??'')}" data-project="${esc(project)}" data-status="${archive?'Archive':'Active'}">
    <b data-no-i18n>${esc(project)}</b><p data-message="${archive?'warning':'info'}">${archive?'Only project administrators can sign in after archiving. The project, its issues and its files will be permanently deleted in three months unless you reactivate it.':'Members can sign in again. Reactivating cancels scheduled deletion.'}</p>
    ${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary">${archive?'Archive project':'Reactivate project'}</button></div></form>`);
  return;
}
if(a==='go-to-due-issues'&&me){
  root.querySelector('#modal').close();
  if(page!=='overview')await navigate('overview');
  const heading=root.querySelector('#due-issues-title');
  heading.focus();
  heading.scrollIntoView({block:'start'});
  maybeShowLoginAlert();
  return;
}
if(a==='refresh-storage'&&page==='workspaces'&&!rosterProject&&owner()){void refreshStorageSummary();return;}
if(a.startsWith('retry-project-settings:')&&isWorkspaceAdmin(me))return workspaceSettings(a.slice('retry-project-settings:'.length));
if(a.startsWith('retry-project-usage:')&&isWorkspaceAdmin(me)){
  void loadProjectUsage(a.slice('retry-project-usage:'.length),trigger.closest('[data-project-usage]'),currentDialog());return;
}
if(a==='retry-issues'&&workspaceLoad?.issues==='failed'){
  workspaceLoad.issues='loading';updateWorkspacePanels();
  if(workspaceLoad.paged)void refreshDashboard(workspaceLoad);else void finishIssues(workspaceLoad);return;
}
if(a==='retry-activity'&&workspaceLoad?.activity==='failed'){
  workspaceLoad.activity='loading';updateActivityPanel();void refreshActivity();return;
}
if(a==='toggle-password'){
  const input=trigger.closest('.password-input').querySelector('input');
  const showing=input.type==='text';
  input.type=showing?'password':'text';
  trigger.setAttribute('aria-pressed',String(!showing));
  trigger.setAttribute('aria-label',(showing?'Show ':'Hide ')+trigger.closest('label').firstChild.textContent.toLowerCase());
  trigger.innerHTML=ic(showing?'eye':'eye-off');
  input.focus();
  return;
}
if(a==='back-to-site-management'){
  if(savedTrackerView()?.fromDirectory && window.history.length>1){window.history.back();return;}
  return navigate('workspaces');
}
// These rebuild the page, and with it any due-issue editor on Overview.
if(/^(nav|metric|filter)-/.test(a)&&dueDraftChanged()&&!window.confirm(t('Discard unsaved changes and close this form?')))return;
if(a.startsWith('nav-'))return navigate(a.slice(4));
if(a.startsWith('home-') && homeSupported){
  const [,kind,id,number]=a.match(/^home-(project|invite|issue)-(\d+)(?:-(\d+))?$/)??[];
  const current=Number(id)===me.id;
  if(kind==='project')return current?navigate('overview'):openHomeProject(Number(id),'/');
  if(kind==='invite')return current?navigate('users'):openHomeProject(Number(id),'/admin');
  if(kind==='issue'){
    if(!current)return openHomeProject(Number(id),'/','&issue='+number);
    await navigate('issues');
    return openIssue(Number(number));
  }
  if(a==='home-new-project'){
    freeWorkspaceForm(false,'');
    root.querySelector('[data-form="free-signup"]').elements.email.value=me.email;
    return;
  }
  if(a==='home-project-links'){
    trigger.disabled=true;
    try{
      const {deliveryUncertain}=await send('home/project-links',{});
      if(deliveryUncertain)toast('Email delivery is uncertain.','warning');
      else toast(tf('Project links sent to {email}',{email:me.email}));
    }finally{trigger.disabled=false;}
    return;
  }
}
if(a==='metric-open')return navigate('issues',null,false,{status:openStatuses()});
if(a==='metric-progress')return navigate('issues',null,false,{status:activeStatuses().length?activeStatuses():['In progress']});
if(a.startsWith('filter-'))return navigate('issues',null,false,{status:[states[Number(a.slice(7))]]});
if(a==='metric-all')return navigate('issues');
if(a==='metric-resolved')return navigate('issues',null,false,{status:resolvedStatuses});
if(a==='metric-undated')return navigate('issues',null,false,{status:states.filter(s=>!resolvedStatuses.includes(s)),due:['none']});
if(a.startsWith('metric-priority-'))return navigate('issues',null,false,{priority:[a.slice('metric-priority-'.length)]});
if(a==='more-due'){void moreDueIssues();return;}
if(a==='more-due-shown'||a==='due-show-less'){
  dueExpanded=a==='more-due-shown';
  const section=root.querySelector('[data-due-issues]');
  if(section)refreshDueSection(section);
  if(!dueExpanded)section?.querySelector('#due-issues-title')?.focus();
  return;
}
if(a==='more-work'){if(workedList)void loadWorkedIssues(workedList);return;}

if(a==='view-board'||a==='view-list'){
  boardView=a==='view-board';
  if(boardView)endSelection();
  const select=root.querySelector('[data-action="select-issues"]');
  if(select)select.hidden=boardView;
  refreshViewsPicker();
  root.querySelector('.page-heading p').textContent=t(issueDescription());
  for(const button of trigger.parentElement.children)button.setAttribute('aria-pressed',String(button===trigger));
  updateResults();
  return;
}
if(a==='select-issues'||a==='cancel-selection')return toggleSelection(a==='select-issues'&&!selecting);
if(a==='retry-views')return loadViews();
if(a.startsWith('open-view-'))return applyView(Number(a.slice('open-view-'.length)));
if(a.startsWith('delete-view-'))return deleteView(Number(a.slice('delete-view-'.length)));
if(a==='save-view'){
  modal('Save current view',`<form data-form="save-view">
    ${inp('View name','name','text',`maxlength="${viewNameLimit}"`)}
    <p class="help">Saves the current filters, search text, sort order and layout for your account. A view with the same name is replaced.</p>
    ${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary"${hint('submit')}>Save view</button></div></form>`);
  root.querySelector('[data-form="save-view"] input').value=currentViewName()??'';
  return;
}
if(a==='more-issues'){
  if(workspaceLoad?.paged){if(workspaceLoad.list)void loadMoreIssues(workspaceLoad.list);}
  else{visibleRows+=50;updateResults();}
  return;
}
if(a==='previous-issue'||a==='next-issue')return moveIssue(a);
const previewSample=demo&&a.startsWith('preview-sample-');
if(previewSample||a.startsWith('issue-')){
  // Back from Add comment or Edit issue returns to the issue, so it asks first like closing does.
  const dialog=trigger.closest('#modal'), reload=trigger.hasAttribute('data-reload');
  // Reloading after a conflict keeps the unsent assignment, status, note and files.
  const editor=dialog?.querySelector('form[data-form="update"]');
  const kept=reload&&statusDraftChanged(editor)?statusDraft(editor):null;
  if(!kept&&!mayLeaveIssue(dialog))return;
  if(dialog&&formDraftChanged(dialog)&&!window.confirm(t('Discard unsaved changes and close this form?')))return;
  const list=trigger.closest('.issue-table,.issue-board,.due-list,.example-list');
  // An issue can appear in both Due and Recent. The list may be rebuilt while the dialog is open.
  if(list)issueListSelector=['.issue-board','.issue-table','.due-list','.example-list'].find(selector=>list.matches(selector));
  if(!previewSample&&list?.closest('[data-recent-issues]'))return openRecentIssue(Number(a.slice(6)));
  const sequence=list?Array.from(list.querySelectorAll('.issue-link,.example-title'),link=>Number(link.dataset.action.slice(6))):
    trigger.closest('#modal')?issueSequence:[];
  const source=list&&workspaceLoad?.paged&&list.closest('#results')?workspaceLoad.list:trigger.closest('#modal')?issueSequenceSource:null;
  if(previewSample){
    const id=Number(a.slice('preview-sample-'.length));
    openIssue(id,sequence,false,source);
    const names=sampleMedia[id], file=names.find(name=>name.endsWith('.mp4'))??names[0];
    const button=root.querySelector('[data-issue-files] [data-file-id="'+file+'"]');
    if(button)openAttachmentPreview(button);
    return;
  }
  return openIssue(Number(a.slice(6)),sequence,false,source,kept,reload);
}
if(menuDialogs.has(a)){
  if(openMenuDialog(a,trigger?.closest('form')?.dataset.form) && trigger?.closest('.sidebar')){
    navigationRequest++;
    recordNavigation(visiblePage(a));
  }
  return;
}
if(a==='restore-workspace'&&owner())return restoreWorkspaceForm();
if(a==='create-workspace'&&owner())return createWorkspaceForm();
if(owner()&&a.startsWith('workspace-issues:')){
  const [,project,offset]=a.split(':');
  return showWorkspaceIssues(project,Number(offset),trigger);
}
if(owner() && a.startsWith('settings-'))return workspaceSettings(a.slice(9));
if(owner() && a==='files-page-prev')return showCleanup(cleanup.project,Math.max(0,cleanup.offset-20));
if(owner() && a==='files-page-next')return showCleanup(cleanup.project,cleanup.offset+20);
if(owner() && a==='files-page-back')return showCleanup(cleanup.project,cleanup.offset);
if(owner() && a.startsWith('housekeep:')){
  const project=projects.find(item=>item.code===a.slice('housekeep:'.length));
  if(project?.lifecycleId)confirmHousekeeping(project,1);
  return;
}
if(owner() && a.startsWith('cleanup-'))return showCleanup(a.slice(8));
if(owner() && a.startsWith('remove-file-'))return confirmCleanup(a.slice(12));
if(owner() && a.startsWith('members-')){
  const code=a.slice('members-'.length);
  const project=projects.find(item=>item.code===code);
  if(project)return navigate('users',project);
}
if(a.startsWith('admins-'))return showProjectAdmins(a.slice(7));
if(a==='add-project-admin')return adminAccountForm('add');
if(a.startsWith('admin-access-'))return adminAccountForm('access',a.slice(13));
if(a.startsWith('admin-demote-'))return adminAccountForm('demote',a.slice('admin-demote-'.length));
if(a.startsWith('admin-password-'))return adminAccountForm('password',a.slice(15));
if(a.startsWith('email-reset-') && me){
  const member=members.find(u=>u.id===Number(a.slice('email-reset-'.length)));
  if(!member)throw Error('Refresh User management and choose a project member.');
  modal('Send password reset email',`<form data-form="email-reset" data-id="${member.id}">
    <p data-no-i18n>${esc(member.name)} · ${esc(rosterName())}</p>
    <p>The link goes to the member’s registered email address and expires in 30 minutes.</p>
    ${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary">Send password reset email</button></div></form>`);
  return;
}
if(a==='invite-reporters'&&me){
  const url=new URL(workspaceUrl('/login',rosterCode()),location.origin).href;
  modal('Invite team members',`<div class="details share-dialog"><p class="share-intro">${esc(tf('Share this link with your team so they can sign in to {workspace} or request access.',{workspace:rosterName()}))}</p><div class="share-link-row"><label>Project sign-in link<input readonly spellcheck="false" value="${esc(url)}" aria-label="Project sign-in link"></label>
    ${action('copy-project-link','Copy link','primary','copy')}</div><div class="copy-status" role="status"></div>${isWorkspaceAdmin(me)?'':action('add-member','Add user','outline')}</div>`,'share-modal');return;
}
if(a==='copy-sign-in-link'){
  resetCopy(trigger);
  const link=trigger.closest('.sign-in-link').querySelector('a');
  try{
    await navigator.clipboard.writeText(link.href);
    confirmCopy(trigger);
    toast('Project link copied');
  }catch{
    if(!trigger.isConnected||root.querySelector('dialog[open]'))return;
    modal('Copy link',`<div class="share-dialog">
      <p class="share-intro" data-message="warning">Link selected. Copy it to share.</p>
      <div class="share-link-row"><label>${esc(link.textContent)}<input readonly dir="ltr" value="${esc(link.href)}"></label></div>
    </div>`);
    root.querySelector('dialog input').select();
  }
  return;
}
if(a==='copy-project-link'||a==='copy-issue-link'||a==='copy-api-token'){
  const row=trigger.closest('.share-link-row'), input=row.querySelector('input');
  const notice=row.nextElementSibling, token=a==='copy-api-token';
  resetCopy(trigger);
  notice.textContent='';
  try{
    await navigator.clipboard.writeText(input.value);
  }catch{
    input.select();
    setMessage(notice,'warning',t(token?'Token selected. Copy it before closing this window.':'Link selected. Copy it to share.'));
    return;
  }
  confirmCopy(trigger,notice,token?'API access token copied':a==='copy-issue-link'?'Issue link copied':'Project link copied');
  return;
}
if(a==='archived-tokens'&&me&&workspaceDeleteAt)return archivedTokens();
if(a==='create-api-token'&&participant())return createApiTokenForm();
if(a.startsWith('revoke-token-')&&participant()){
  const token=apiTokens.find(item=>item.id===Number(a.slice('revoke-token-'.length)));
  if(!token)throw Error('Refresh API access and choose a token.');
  const name='<b data-no-i18n>'+esc(token.name)+'</b>';
  modal(token.expires<=Date.now()?'Remove API access token?':'Revoke API access token?',`<form data-form="revoke-api-token" data-id="${token.id}"><p data-message="warning">${demo?name+' · '+t(demoTokenNotice):tf('{name} will stop working immediately. This cannot be undone.',{name})}</p>${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary danger">${token.expires<=Date.now()?'Remove token':'Revoke token'}</button></div></form>`);return;
}
if(a==='free-signup')return freeWorkspaceForm(false,document.querySelector('dialog [name=code]')?.value);
if(a==='enter-verification')return freeWorkspaceForm(true,document.querySelector('dialog [name=code]').value);

if(a.startsWith('handover-')){handoverDialog(Number(a.slice('handover-'.length)));return;}
if(a.startsWith('cancel-handover-')){
  const request=navigationRequest;
  await api(rosterPath('/'+Number(a.slice('cancel-handover-'.length))+'/handover'),{method:'DELETE'});
  await refreshRoster(request);toast('Handover cancelled');return;
}
if(a==='review-handover'&&me){handoverReview();return;}
if(a==='decline-handover'&&me){
  await send('admin-handover/decline',{});
  adminHandover=null;render();toast('Handover declined');return;
}
if(a==='leave-project'&&me){leaveDialog();return;}
if(a.startsWith('transfer-')){
  transferDialog(Number(a.slice('transfer-'.length)));
  return;
}
if(a.startsWith('promote-')){
  const member=members.find(u=>u.id===Number(a.slice('promote-'.length)));
  if(!member) throw Error('Refresh User management and choose a reporter.');
  modal('Make project-admin',`<form data-form="promote" data-id="${member.id}">
    <p data-message="warning">${demo?demoMemberChange(member,'project-admin'):`Give <b data-no-i18n>${esc(member.name)}</b> administrator access to <b data-no-i18n>${esc(rosterName())}</b>? They can manage reporters and issues in this project. They must sign in again to use this access.`}</p>
    ${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary">Make project-admin</button></div></form>`);
  return;
}
if(a.startsWith('demote-') && (owner()||demo)){
  const member=members.find(u=>u.id===Number(a.slice('demote-'.length)) && canonicalRole(u.role)==='project-admin');
  if(!member) throw Error('Refresh User management and choose a project-admin.');
  modal('Return to reporter',`<form data-form="demote" data-id="${member.id}">
    <p data-message="warning">${demo?demoMemberChange(member,'Reporter'):`Return <b data-no-i18n>${esc(member.name)}</b> to reporter in <b data-no-i18n>${esc(rosterName())}</b>? This frees an administrator slot and signs them out.`}</p>
    ${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary">Return to reporter</button></div></form>`);
  return;
}
if(a.startsWith('member-access-') && rosterProject && owner()){
  const member=members.find(u=>u.id===Number(a.slice('member-access-'.length)));
  if(member && member.id!==me.id && !member.pending && memberAccess(member)!=='deleted')memberAccessForm(member);
  return;
}
if(a==='account-sessions' && me){
  return showSessions({member:me,path:'account/sessions',returnAction:a});
}
if(a.startsWith('member-sessions-') && owner()){
  const member=members.find(u=>u.id===Number(a.slice('member-sessions-'.length)));
  if(member)return showSessions({member,path:rosterPath('/'+member.id+'/sessions'),returnAction:a});
  return;
}
if(a.startsWith('member-password-') && isWorkspaceAdmin(me)){
  const member=members.find(u=>u.id===Number(a.slice('member-password-'.length)));
  const protectedOwner=isDefaultProject(rosterCode()) && member?.role==='admin' && !owner();
  if(!member || member.id===me.id || protectedOwner) throw Error('Refresh User management and choose a project member.');
  modal('Reset password',`<form data-form="member-password" data-id="${member.id}">
    <p>${tf('Set a new password for {name} ({email}) in {workspace}.',{name:'<b data-no-i18n>'+esc(member.name)+'</b>',email:esc(member.email),workspace:'<b data-no-i18n>'+esc(rosterName())+'</b>'})}</p>
    ${inp('New password','password','password',newPasswordAttrs(rosterPolicy()))}
    <p class="password-help">${passwordHelp(rosterPolicy())}</p>
    <p class="help" data-message="warning">Resetting the password signs this account out of all browsers and API clients.</p>
    ${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary">Reset password</button></div></form>`);
  return;
}
if(a.startsWith('approve-invitation-')){
  const id=Number(a.slice('approve-invitation-'.length));
  const u=members.find(u=>u.id===id && u.awaitingVerification && !u.blocked);
  if(!u) throw Error('Pending invitation not found.');
  modal('Approve without email',`<form data-form="approve-invitation" data-id="${id}">
    <p>${tf('Activate {name} ({email}) without waiting for email verification.',{name:'<b data-no-i18n>'+esc(u.name)+'</b>',email:esc(u.email)})}</p>
    ${inp('New password','password','password',newPasswordAttrs(rosterPolicy()))}
    <p class="password-help">${passwordHelp(rosterPolicy())}</p>
    <p class="help" data-message="warning">Share this password with the reporter. The verification link in their email stops working.</p>
    ${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary">Approve without email</button></div></form>`);
  return;
}
if(a.startsWith('cancel-invitation-')){
  const id=Number(a.slice('cancel-invitation-'.length));
  const u=members.find(u=>u.id===id && u.awaitingVerification);
  if(!u) throw Error('Pending invitation not found.');
  modal('Cancel invitation',`<form data-form="cancel-invitation" data-id="${id}"><p data-no-i18n>${esc(u.email)}</p><p data-message="warning">You can add this reporter again to send a new invitation.</p>${err}<div class="modal-actions">${action('dismiss','Back','outline')}<button class="primary">Cancel invitation</button></div></form>`);
  return;
}
if(a.startsWith('reject-')){
  const u=members.find(u=>u.id===Number(a.slice('reject-'.length)) && u.pending && !u.blocked);
  if(!u) throw Error('Refresh User management and choose a pending request.');
  modal('Reject request',`<form data-form="reject" data-id="${u.id}"><p data-message="warning">Reject the request from <b data-no-i18n>${esc(u.name)}</b> (${esc(u.email)})? The request is deleted, so this name and email can be used again.</p>${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary">Reject request</button></div></form>`);
  return;
}
if(a.startsWith('approve-')){const request=navigationRequest;await send(rosterPath('/'+Number(a.slice(8))),{approve:true},'PATCH');forgetIssueChoices();await refreshRoster(request);toast('Reporter approved');return;}
if(a.startsWith('block-')){const u=members.find(u=>u.id===Number(a.slice(6)));modal(u.blocked?'Unblock account':'Block account',`<form data-form="block"><input type="hidden" name="id" value="${u.id}"><p data-message="warning">${demo?demoMemberChange(u,u.blocked?'Active':'Blocked'):`<b data-no-i18n>${esc(u.name)}</b> ${u.blocked?'will be able to sign in again.':'will lose access to the workspace, including active sessions.'}`}</p>${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary${u.blocked?'':' danger'}">${u.blocked?'Unblock':'Block'} account</button></div></form>`);return;}
if(['login','admin','register','setup','recover'].includes(a)){if(a==='login'&&page==='api')destination='api';return auth(a);}
if(a==='dismiss')return dismissDialog(document.getElementById('modal'));
if(a==='menu'){setMobileMenu(trigger.getAttribute('aria-expanded')!=='true');return;}
if(a==='new')return page==='knowledge'&&knowledgePage?knowledge.action('report'):newIssue();
if(a==='logout'){await send('logout',{});clearAccount();await enterDemo();render();toast('Signed out');return;}
if(a==='account-mfa' && isWorkspaceAdmin(me)){
  modal('Two-step verification','<div class="details loading-note" role="status">Loading…</div>');
  const isCurrent=currentDialog();
  try{
    const {enabled,available}=await api('account/mfa',{isCurrent});
    if(!isCurrent())return;
    if(!enabled && !available){
      modal('Two-step verification','<div class="details" data-message="error">Authenticator setup is unavailable. Contact your site owner.</div>','',true);return;
    }
    modal('Two-step verification',`<form data-form="${enabled?'mfa-remove':'mfa-begin'}">
      <p class="help" data-message="warning">${enabled?'Removing the authenticator signs this account out everywhere, including here, and revokes its API access tokens.':
        'Turning on two-step verification signs this account out everywhere, including here, and revokes its API access tokens.'}</p>
      ${inp('Current password','currentPassword','password','autocomplete="current-password" maxlength="256"')}
      ${enabled?inp('Authenticator or recovery code','factor','text','autocomplete="one-time-code" maxlength="64" spellcheck="false"'):''}
      ${err}<button class="primary">${enabled?'Remove authenticator':'Set up authenticator'}</button></form>`,'',true);
  }catch(error){
    if(isCurrent())modal('Two-step verification',`<div class="details"><p class="error" role="alert" data-message="error">${esc(error.message)}</p>${action('account-mfa','Retry','outline')}</div>`,'',true);
  }
  return;
}
if(a==='confirm-logout-all'&&me){
  modal('Sign out everywhere',`<form data-form="logout-all"><p data-message="warning">Revoke all browser sessions and API tokens for ${esc(me.email)} in ${esc(displayWorkspaceName())}?</p>
    ${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary">Sign out everywhere</button></div></form>`);return;
}
if(a==='copy-key'&&detail&&me){
  const key=code(detail.id);
  const notice=trigger.closest('.issue-actions')?.querySelector('[role="status"]');
  try{
    await window.navigator.clipboard.writeText(key);
    if(notice?.isConnected)setMessage(notice,'success',t('Issue key copied'));
  }catch{
    if(!notice?.closest('dialog[open]'))return;
    const field=document.createElement('input');
    field.readOnly=true;
    field.setAttribute('aria-label',t('Copy issue key'));
    field.value=key;
    notice.replaceChildren(field);
    field.focus();
    field.select();
  }
  return;
}
if(a==='share-issue'&&detail&&me&&shortcut==='copy'){
  const {id}=detail, url=new URL(workspaceUrl('/?issue='+id),location.origin).href;
  // A newer copy can replace the dialog's contents, and this button, while the link is copied.
  const actions=()=>detail?.id===id?root.querySelector('#modal[open] .issue-actions'):null;
  try{
    await window.navigator.clipboard.writeText(url);
    const notice=actions()?.querySelector('[role="status"]');
    if(notice){
      setMessage(notice,'success',t('Issue link copied'));
      setTimeout(()=>{notice.textContent='';},3200);
    }
    return;
  }catch{
    // Offer a selectable link only if the original issue is still open.
    if(!actions())return;
  }
}
if(['share-issue','delete-issue','comment','edit-comment','delete-comment','link-issue'].includes(a)&&!mayLeaveIssue(root.querySelector('#modal')))return;
if(a==='share-issue' && detail && me){
  const url=new URL(workspaceUrl('/?issue='+detail.id),location.origin).href;
  modal(esc(tf('Share {issue}',{issue:code(detail.id)})),`<div class="details share-dialog"><p class="share-intro">Anyone with access to ${esc(displayWorkspaceName())} can open this issue from the link below.</p><div class="share-link-row"><label>Issue link<input readonly spellcheck="false" aria-label="Issue link" value="${esc(url)}"></label>
    ${action('copy-issue-link','Copy link','primary','copy')}</div><div class="copy-status" role="status"></div></div>`,'share-modal');return;
}
if(a==='link-issue' && detail && participant())return linkForm();
if(a.startsWith('unlink-') && detail && participant())return removeLink(Number(a.slice('unlink-'.length)),trigger);
if(a==='delete-issue' && detail && canDelete(detail)){
  const title='<b data-no-i18n>'+esc(issueText(detail,'title'))+'</b>', actor='<b data-no-i18n>'+esc(displayPerson(participant().name))+'</b>';
  modal(esc(tf('Delete {issue}',{issue:code(detail.id)})),`<form data-form="delete-issue"><p data-message="warning">${tf('Delete {title}? It is closed with an automatic comment saying it does not need a fix because it was deleted by {actor}. Its history and attachments are kept, and the activity history records who deleted it.',{title,actor})}</p>
    ${err}<div class="modal-actions">${action('issue-'+detail.id,'Back','outline')}<button class="primary danger">Delete issue</button></div></form>`);return;
}
if(['comment','edit-comment','delete-comment'].includes(a) && detail && participant()){
  const version=Number(trigger.closest('[data-version]')?.dataset.version);
  const post=detail.history.find(event=>event.version===version);
  const access=commentAccess(post,participant());
  const removing=a==='delete-comment', editing=a==='edit-comment';
  if(editing&&!access.edit)return;
  if(removing&&!access.remove){
    trigger.remove();
    toast('Authors can delete their comments for 15 minutes. Ask an administrator for help.','warning');
    return;
  }
  const title=removing?'Delete comment':editing?'Edit comment':'Add comment';
  const submit=removing?'Delete comment':editing?'Save changes':'Post comment';
  modal(esc(t(title))+' · '+esc(code(detail.id)),`<form data-form="comment">
    ${editing||removing?`<input type="hidden" name="target" value="${version}">`:''}
    ${removing?`<input type="hidden" name="remove" value="1">
      <p data-message="warning">The comment and its revisions will be hidden. The deletion stays in activity history.
        ${detail.files.some(file=>file.event_version===version)?'<span>Attachments will remain visible on the issue.</span>':''}</p>
      <blockquote class="comment-preview" dir="auto" data-no-i18n>${esc(post.comment)}</blockquote>
      ${access.reason?'<label>Deletion reason (visible to members)<textarea name="reason" rows="3" maxlength="500" required></textarea></label>':''}`:markdownField('comment')}
    ${!editing&&!removing?attachmentField(videoMiB):''}
    ${err}<div class="modal-actions">${action('issue-'+detail.id,'Back','outline')}<button class="primary${removing?' danger':''}"${hint('submit')}>${submit}</button></div></form>`,'comment-modal');
  if(!removing){
    const comment=root.querySelector('[data-form="comment"] textarea');
    if(!editing)enableAttachments(comment.form,videoMiB,undefined,detail.files);
    issueEditor(comment,editing?post.comment:undefined);
    enableMentions(comment,loadIssueMembers);
    if(editing||shortcut==='comment')comment.focus();
  }
  return;
}
if(a==='triage' && detail && participant() && !detail.awaitingVersion){
  const epoch=accountEpoch, revision=modalRevision, {id}=detail;
  const {workAreas}=await loadWorkAreas();
  if(epoch!==accountEpoch||revision!==modalRevision||detail?.id!==id)return;
  // A newer copy can replace the dialog's contents, and this button, while the work areas load.
  const selected=detail;
  if(!mayLeaveIssue(root.querySelector('#modal')))return;
  const areas=workAreas.includes(selected.area)?workAreas:[...workAreas,selected.area];
  modal(esc(t('Edit issue'))+' · '+esc(code(selected.id)),`<form data-form="triage">
    ${canEditText(selected)?`<label>Issue title<input name="title" required maxlength="160" value="${esc(issueText(selected,'title'))}"></label>
    ${markdownField('description')}`:''}
    <div class="form-grid">
      <label>Work area<select name="area">${workAreaOptions(areas)}</select></label>
      <label>Priority<select name="priority">${[...priorities].reverse().map(s=>option(s,selected.priority)).join('')}</select></label>
    </div>
    <div hidden data-custom-module><label>Custom work area<input name="custom_area" maxlength="60" required disabled></label></div>
    <div class="form-grid">
      <label>Due by date <small>Optional</small><input type="date" name="due_date" max="9999-12-31" value="${esc(selected.due_date??'')}"></label>
      <label>Due by time <small>Optional</small><input type="time" name="due_time" value="${esc(selected.due_time??'')}"></label>
    </div>
    ${attachmentField(videoMiB)}${err}<div class="modal-actions">${action('issue-'+selected.id,'Back','outline')}<button class="primary"${hint('submit')}>Save changes</button></div></form>`);
  const form=root.querySelector('[data-form="triage"]');
  issueEditor(form.elements.description,issueText(selected,'description'));
  form.elements.area.value=selected.area;
  form.elements.area.addEventListener('change',()=>syncCustomWorkArea(form));
  enableAttachments(form,videoMiB,undefined,selected.files);
  if(shortcut)form.elements[shortcut].focus();
  return;
}
if(a==='retry')return boot();
if(a==='clear-filters'){
  q='';filters=emptyFilters();excludeReporters=false;visibleRows=50;
  syncPickers();
  const undated=root.querySelector('#undated-filter');
  if(undated)undated.checked=false;
  const field=root.querySelector('#query');
  field.value='';
  closeNameSuggestions(field);
  startIssueSearch();
  field.focus();
  return;
}
if(a==='new-review' && publicSample()){
  loadSampleReviews();
  if(demoAttempts.length) {openReview(reviews[0]);return;}
  modal('Generate sample review',`<form data-form="sample-review">
    <label>Project scenario<select name="scenario">${sampleScenarios.map((s,i)=>`<option value="${i}">${esc(s.context)}</option>`).join('')}</select></label>
    <p class="help">This demo uses example recommendations and fictional issues. It does not call the AI service.</p>
    ${err}<div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary">Generate review</button></div></form>`);
  return;
}
if(a==='new-review' && me){
  const today=await api('project-reviews/daily');
  if(today.review) {openReview(today.review);return;}
  if(today.pending) {waitForDailyReview(today.day);return;}
  modal('Generate project review',`<form data-form="project-review">
    <label>Project context (optional)<textarea name="context" data-no-i18n rows="3" maxlength="800" placeholder="Industry, project type, current milestone or review focus">${esc(reviews[0]?.context||'')}</textarea></label>
    <p class="help">The AI uses this context, issue counts, priority issue titles and the previous review.</p>
    <p class="help">One review per project per UTC day. Everyone in the project sees the same review.</p>
    ${err}<p class="help" role="status" data-review-status></p><div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary">Generate review</button></div></form>`);
  return;
}
if(a==='more-health' && page==='health' && healthReport?.nextBefore){
  const previous=healthReport, request=navigationRequest;
  const isCurrent=()=>page==='health' && healthReport===previous && request===navigationRequest;
  const next=await api('project-health?before='+previous.nextBefore,{isCurrent});
  if(isCurrent()){
    updateHealthView({...next,items:[...previous.items,...next.items]});
  }
  return;
}
if(a==='more-reviews' && nextReview){
  const log=await api('project-reviews?before='+nextReview);
  const known=new Set(reviews.map(r=>r.id));
  reviews.push(...log.items.filter(r=>!known.has(r.id)));nextReview=log.nextBefore;render();return;
}
if(a==='export-stats' && canExport()){
  const formats=[
    ['xlsx','Download Excel','Formatted workbook with separate worksheets.'],
    ['csv','Download CSV','A ZIP archive with one CSV file per table.'],
  ];
  modal('Export statistics',`<div class="export-body">
    <div class="export-intro"><h3 data-no-i18n>${esc(publicSample()?t('Sample workspace'):displayWorkspaceName())}</h3>
      <p>All issues in this project as of download time, grouped by current status and priority.</p>
      ${publicSample()?'':`<p>Includes project duration, daily rates, ${resolutionLabel(activeWorkflow).toLowerCase()} and closed totals, and a deadline forecast.</p>`}</div>
    <div class="export-inclusions">
      ${publicSample()?'':'<label><input id="export-ai" type="checkbox"><span>Include AI comments using project statistics sent to OpenAI</span></label>'}
      <label><input type="checkbox" id="include-reviews" checked><span>Include issue list and saved AI project reviews</span></label>
    </div>
    <div class="export-options">${formats.map(([format,label,note])=>`<button type="button" data-action="download-${format}"
      aria-labelledby="export-${format}-label" aria-describedby="export-${format}-note">
      <strong id="export-${format}-label">${label}</strong><span id="export-${format}-note">${note}</span>${ic('download',18)}</button>`).join('')}</div>
    <p role="status" id="export-status"></p><button type="button" class="outline" data-action="export-sign-in" hidden>Sign in</button></div>`,'export-modal');
  syncExportControls(document.getElementById('export-status'),exportingStatistics);
  return;
}
if(a==='export-sign-in'){
  clearAccount();render();return auth('admin');
}
if((a==='download-csv'||a==='download-xlsx') && canExport()){
  const feedback=document.getElementById('export-status');
  if(!feedback || exportingStatistics)return;
  const format=a.slice('download-'.length), csv=format==='csv';
  const revision=modalRevision, epoch=accountEpoch, project=workspaceCode;
  const dialog=feedback.closest('dialog');
  const current=()=>revision===modalRevision && epoch===accountEpoch && project===workspaceCode && dialog.open && feedback.isConnected;
  const signIn=dialog.querySelector('[data-action="export-sign-in"]');
  exportingStatistics=true;
  signIn.hidden=true;
  syncExportControls(feedback,true);
  try {
    const endpoint=publicSample()?'sample/statistics?language='+encodeURIComponent(locale())+'&attempts='+encodeURIComponent(JSON.stringify(demoAttempts))+'&':'statistics?';
    const path=endpoint+'format='+format+(document.getElementById('include-reviews').checked?'&includeReviews=1':'');
    const ai=Boolean(document.getElementById('export-ai')?.checked);
    // CSV offers sign-in in the export dialog rather than replacing it on 401.
    const response=demo&&(demo.state.changes.length||demo.state.name||demo.state.areaSettings.revision>1)
      ? await demoDownload(format,document.getElementById('include-reviews').checked)
      : await requestApi(path,{method:ai?'POST':'GET',isCurrent:()=>!csv && current()});
    const expected=csv?'application/zip':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    if (!current() || !response.headers.get('Content-Type')?.startsWith(expected)){
      await response.body?.cancel();
      throw Error('The report is unavailable. Please try again shortly.');
    }
    const file=csv ? await exportFile(response) : {blob:await response.blob()};
    if(!current()){await file.cleanup?.();return;}
    let href;
    try{
      const link=document.createElement('a');
      link.download=response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] || workspaceCode+'-statistics.'+(csv?'zip':format);
      href=URL.createObjectURL(file.blob);link.href=href;
      document.body.append(link);
      try{link.click();}finally{link.remove();}
      setMessage(feedback,'success',t('Download started.'));
    } finally{
      if(href)setTimeout(()=>{URL.revokeObjectURL(href);void file.cleanup?.();},1000);
      else await file.cleanup?.();
    }
  } catch(error) {
    if(current()){
      setMessage(feedback,'error',t(error.message));
      signIn.hidden=!(csv && error.status===401 && me);
    }
  } finally {
    exportingStatistics=false;
    const visible=document.getElementById('export-status');
    syncExportControls(visible,false,visible===feedback);
  }
  return;
}
if(a==='add-member'){
  if(demo)return modal('Add user',`<form data-form="add-member" autocomplete="off">
    <p class="demo-note">Use a fictional name and email. No emails are sent.</p>
    ${inp('Name','name','text','maxlength="60"')}
    <label>Email <small>Optional</small><input type="email" name="email" maxlength="254" placeholder="sam@example.test"></label>${err}
    <div class="modal-actions">${action('dismiss','Cancel','outline')}<button class="primary">Add user</button></div></form>`);
  const verify=!isWorkspaceAdmin(me) || (rosterProject?rosterProject.policy?.requireReporterVerification:requireReporterVerification);
  if(verify && !reporterPasswordSetup){toast('Reporter invitations are temporarily unavailable. Reload and try again shortly.','error');return;}
  const credentials=verify?`<p class="help">Invited reporters receive a single-use link by email to choose their password.</p>`:
    inp('Initial password','password','password',newPasswordAttrs(rosterPolicy()))+`<p class="password-help">${passwordHelp(rosterPolicy())}</p>`;
  modal('Add reporter',`<form data-form="add-member">${inp('Name','name','text','maxlength="60"')}${inp('Email','email','email')}${credentials}${err}<button class="primary">Create account</button></form>`);
}}
function placeGraphTooltip(wrap,tooltip,clientX,clientY) {
  const bounds=wrap.getBoundingClientRect(),preferredX=clientX-bounds.left;
  tooltip.style.left=(bounds.width<140?bounds.width/2:Math.min(bounds.width-70,Math.max(70,preferredX)))+'px';
  tooltip.style.top=Math.max(24,clientY-bounds.top-8)+'px';
}
function showActivityTooltip(zone,clientX,clientY) {
  const wrap=zone.closest('.chart-wrap'),tooltip=wrap.querySelector('.graph-tooltip');
  tooltip.innerHTML=`<b data-no-i18n>${esc(zone.dataset.date)}</b><span><i class="dot" style="--c:#9863c3"></i>${esc(t('Reported'))} <strong>${zone.dataset.reported}</strong></span><span><i class="dot" style="--c:#69b69d"></i>${esc(t('Resolved'))} <strong>${zone.dataset.resolved}</strong></span>`;
  tooltip.hidden=false;
  if(clientX===undefined){const zoneBounds=zone.getBoundingClientRect();clientX=zoneBounds.left+zoneBounds.width/2;clientY=zoneBounds.top+zoneBounds.height/2;}
  placeGraphTooltip(wrap,tooltip,clientX,clientY);
}
function showDonutTooltip(donut,event) {
  const wrap=donut.closest('.donut-wrap'),tooltip=wrap.querySelector('.graph-tooltip'),bounds=donut.getBoundingClientRect();
  const values=donut.dataset.values.split(',').map(Number),total=values.reduce((sum,value)=>sum+value,0);
  const clientX=event?.clientX??bounds.left+bounds.width/2,clientY=event?.clientY??bounds.top+bounds.height/2;
  const dx=clientX-(bounds.left+bounds.width/2),dy=clientY-(bounds.top+bounds.height/2),distance=Math.hypot(dx,dy);
  const padding=Number.parseFloat(donut.ownerDocument.defaultView.getComputedStyle(donut).paddingLeft)||15;
  let label='Total issues',value=total,color='#8656b5',index=-1;
  if(total&&distance>bounds.width/2-padding) {
    const angle=(Math.atan2(dy,dx)*180/Math.PI+450)%360;
    let end=0;
    index=values.findIndex(count=>{end+=360*count/total;return count>0&&angle<end;});
    if(index<0)index=values.length-1;
    label=states[index];value=values[index];color=statusColor(label);
  }
  tooltip.innerHTML=`<b data-no-i18n>${esc(index<0?t(label):statusLabel(label))}</b><span><i class="dot" style="--c:${color}"></i>${esc(t('Issues'))} <strong>${value}</strong></span>`;
  tooltip.hidden=false;
  placeGraphTooltip(wrap,tooltip,clientX,clientY);
  wrap.closest('.donut-area').querySelectorAll('.break-legend button').forEach((button,i)=>button.classList.toggle('graph-active',i===index));
}
function hideGraphTooltip(wrap) {
  const tooltip=wrap.querySelector('.graph-tooltip');
  if(tooltip)tooltip.hidden=true;
  wrap.closest('.donut-area')?.querySelectorAll('.graph-active').forEach(item=>item.classList.remove('graph-active'));
}
// Start loading the report form's choices as soon as the pointer or focus reaches a Report issue button.
for(const type of ['pointerover','focusin'])root.addEventListener(type,e=>{if(e.target.closest?.('[data-action="new"]'))prefetchIssueChoices();});
// Focus returns to the toggle when the menu itself is dismissed, including by a tap on the
// backdrop. A keyboard focus move elsewhere, such as into a search field, closes the menu and
// leaves focus where it went.
function setMobileMenu(open,returnFocus=true) {
  const toggle=root.querySelector('[data-action="menu"]');
  const sidebar=root.querySelector('#workspace-navigation');
  sidebar.classList.toggle('shown',open);
  toggle.setAttribute('aria-expanded',String(open));
  if(open)sidebar.querySelector('nav button')?.focus();
  else if(returnFocus)toggle.focus();
}
root.addEventListener('focusout',event=>{
  const sidebar=root.querySelector('#workspace-navigation.shown'), next=event.relatedTarget;
  if(sidebar?.contains(event.target) && next && !sidebar.contains(next) && !next.closest?.('[data-action="menu"]'))setMobileMenu(false,false);
});

root.addEventListener('click',async e=>{
  const btn=e.target.closest('[data-action]');
  // Project references are real links, so modified clicks and the browser's
  // context menu can still open them in another tab.
  if(btn?.matches('a[data-action^="knowledge-page-"],a[data-action^="issue-"]')){
    if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.button!==0)return;
    e.preventDefault();
  }
  const menuOpen=root.querySelector('#workspace-navigation.shown');
  if(menuOpen && !e.target.closest('#workspace-navigation,[data-action="menu"],dialog')){
    // On a phone the backdrop takes every tap outside the open menu, so the tap
    // only closes the menu and focus goes back to the toggle.
    const tappedBackdrop=e.target.matches('.menu-backdrop');
    setMobileMenu(false,tappedBackdrop);
    if(tappedBackdrop)return;
  }
  if(!btn||busy)return;
  const fromMenu=menuOpen?.contains(btn);
  if(fromMenu)setMobileMenu(false);
  await runAction(btn);
  if(fromMenu && document.activeElement===document.body)root.querySelector('[data-action="menu"]')?.focus();
});
async function runAction(btn,shortcut){
  // Downloads have their own in-flight lock. Let Close, Escape, and
  // navigation remain available while a report is being prepared.
  const locksUi=!['download-csv','download-xlsx'].includes(btn.dataset.action);
  if(locksUi)busy=true;
  try{
    await click(btn.dataset.action,btn,shortcut);
  }catch(error){toast(error.message,'error');}finally{if(locksUi)busy=false;}
}
root.addEventListener('cancel',event=>{
  if(event.defaultPrevented||!event.target.matches('#modal[open]'))return;
  event.preventDefault();
  cancelDialog(event.target);
},true);
root.addEventListener('pointermove',event=>{
  const zone=event.target.closest('.chart-hover');
  if(zone){showActivityTooltip(zone,event.clientX,event.clientY);return;}
  const donut=event.target.closest('.donut');
  if(donut)showDonutTooltip(donut,event);
});
root.addEventListener('pointerout',event=>{
  const wrap=event.target.closest('.chart-wrap,.donut-wrap');
  if(wrap&&!wrap.contains(event.relatedTarget))hideGraphTooltip(wrap);
});
root.addEventListener('focusin',event=>{
  if(event.target.matches('.chart-hover'))showActivityTooltip(event.target);
  if(event.target.matches('.donut'))showDonutTooltip(event.target);
});
root.addEventListener('focusout',event=>{
  const wrap=event.target.closest('.chart-wrap,.donut-wrap');
  if(wrap&&!wrap.contains(event.relatedTarget))hideGraphTooltip(wrap);
});
// Focus can fall back to the document when a dialog replaces its contents.
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||event.defaultPrevented||event.isComposing||event.keyCode===229)return;
  const dialog=root.querySelector('.shortcut-help[open]')||root.querySelector('.limit-request[open]')||root.querySelector('.attachment-viewer[open]')||root.querySelector('#modal[open]');
  if(!dialog)return;
  event.preventDefault();
  if(event.repeat)return;
  if(dialog.id==='modal')cancelDialog(dialog);
  else if(dialog.matches('.attachment-viewer'))dialog.querySelector('[autofocus]').click();
  else dialog.querySelector('.dialog-head button').click();
});
root.addEventListener('keydown', event => {
  if(event.key==='Escape' && root.querySelector('#workspace-navigation.shown') && !root.querySelector('dialog[open]')){
    event.preventDefault();
    setMobileMenu(false);
    return;
  }
  if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
  const form = event.target.form;
  if (!event.target.matches('input[name="identity"], input[name="password"]') ||
      !form?.matches('[data-form="login"], [data-form="admin"]')) return;
  event.preventDefault();
  if (!event.repeat && !busy) form.requestSubmit(form.querySelector('button[type="submit"]'));
});
root.addEventListener('input',e=>{if(e.target.id.startsWith('storage-')) updateEstimate(storageUsage);if(e.target.id==='query'){visibleRows=50;q=e.target.value;showNameSuggestions(e.target);startIssueSearch(180);}});
root.addEventListener('change', e => {
  if(e.target.matches('form[data-form="member-access"] select')){updateAccessForm(e.target.form);return;}
  if(e.target.matches('form[data-form="member-roles"] select[name="member"]')){selectRoleMember(e.target.form);return;}
  if(e.target.id==='token-expiry-mode'){syncTokenExpiryForm(e.target.form);return;}
  if (!e.target.matches('form[data-form="update"] select[name="status"], form[data-form="due-update"] select[name="status"]')) return;
  syncStatusFields(e.target.form);
});
root.addEventListener('input',e=>{
  if(e.target.name==='fixed_in_build_version')syncStatusSubmit(e.target.form);
});
function syncStatusFields(form) {
  const selected=form.elements.status.value;
  form.querySelector('[data-fix-build]').hidden=form.elements.fixed_in_build_version.disabled=!software()||selected!=='Fixed';
  const fixing=selected==='Fixed' && form.dataset.currentStatus!=='Fixed';
  form.querySelector('[data-evidence]').hidden = !['Fixed','Closed'].includes(selected);
  const closing=selected==='Closed' && form.dataset.currentStatus!=='Closed';
  form.querySelector('[data-comment-label]').textContent=t(fixing?(usesFixed()?'Fix comment (required)':'Completion comment (required)'):'Comment');
  form.elements.comment.placeholder=fixing?t(completionPrompt()):'';
  form.querySelector('[data-fix-comment]').hidden = !fixing&&!closing;
  form.elements.comment.disabled = !fixing&&!closing;
  form.elements.comment.required = fixing;
  syncStatusSubmit(form);
}
root.addEventListener('change',e=>{
  const {id,value}=e.target;
  switch(id){
    case 'range': range=Number(value);updateActivityPanel();return;
    case 'undated-filter': filters.due=e.target.checked?['none']:[];break;
    case 'reporter-mode':
      excludeReporters=value==='exclude';
      syncPicker(e.target.closest('.filter-picker'));
      if(!filters.reporter.length)return;
      break;
    case 'issue-order': ordering=value;break;
    default: return;
  }
  visibleRows=50;
  startIssueSearch();
});
async function saveDemo(change){
  const active=demo;
  let result;
  try{result=await active.run(change);}
  catch(error){
    if(active===demo && [404,409].includes(error.status))await refreshDemo();
    throw error;
  }
  if(demo!==active)throw Error('Your account changed. Sign in again.');
  syncDemo();
  return result;
}

function showReportedIssue(form,issue){
  const another=form.querySelector('[data-report-another]').checked;
  if(!another&&knowledgePage&&form.dataset.fromPage===knowledgePage){
    // Keep the source page open behind the issue that was just reported from it.
    if(demo)knowledge.refreshIssues();
    openIssue(issue.id);
    return;
  }
  navigate('issues');
  if(another)newIssue(issue);
}

// Reuse the workspace forms, but complete guest submissions entirely in the private store.
async function submitDemo(form,data,fields,mode){
  if(mode==='link-issue'){
    const saved=await changeLink(Number(detail.id),detail.version,{other:linkedNumber(form),relation:fields.relation});
    if(form.closest('dialog')?.open)showSavedDetail(saved,null);
    toast('Issues linked');
    return;
  }
  if(['new','triage','assignment','comment','delete-issue','update','due-update'].includes(mode)){
    const due=mode==='due-update', source=due?form.dataset:detail;
    const edit={mode,id:Number(source?.id),version:Number(source?.version),fields,files:data.getAll('files')};
    if(mode==='triage'&&source.sample&&fields.title===issueText(source,'title')&&
       fields.description===issueText(source,'description')&&fields.area===source.area){
      fields.title=source.title;fields.description=source.description;
    }
    let issue;
    try{issue=await saveDemo(state=>editDemoIssue(state,edit));}
    catch(error){
      const latest=due&&findIssue(edit.id);
      if(latest&&form.isConnected&&error.status===409)return finishDueUpdate(form,latest,error.message);
      throw error;
    }
    if(!form.isConnected)return;
    if(mode==='new'){
      showReportedIssue(form,issue);
      if(issue.expiresAt)toast('This demo report will be removed after 3 days.','info');
      else if(issue.status!=='Open')toast(tf('{code} reported as {status}',{code:code(issue.id),status:statusLabel(issue.status)}));
      else toast(tf('{code} reported as Open',{code:code(issue.id)}));
    }else if(due){
      finishDueUpdate(form,issue);
    }else if(mode==='update'){
      detail=null;render();toast(Object.hasOwn(fields,'assignee_id')?'Issue updated':'Status saved');
    }else{
      updateWorkspacePanels();
      if(knowledgePage)knowledge.refreshIssues();
      if(page==='health')updateNavigationPanel();
      // Never reopen an issue the visitor closed while the save was running.
      if(form.closest('dialog')?.open)showSavedDetail(issue,pendingStatusDraft(form));
      toast(mode==='comment'?commentOutcome(fields):mode==='delete-issue'?'Issue deleted and closed':'Issue updated');
    }
    return;
  }
  if(['add-member','block','promote','demote'].includes(mode)){
    if(mode==='block')fields.blocked=!members.find(u=>u.id===Number(fields.id)).blocked;
    await saveDemo(state=>editDemoMember(state,mode,Number(form.dataset.id??fields.id),fields));
    render();
    toast({'add-member':'Reporter created',block:'Account access updated',promote:'Reporter promoted to project-admin',demote:'Administrator returned to reporter'}[mode]);
    return;
  }
  if(mode==='demo-request'){
    const result=await saveDemo(state=>demoRequest(state,fields));
    if(!form.isConnected)return;
    updateNavigationPanel();
    modal('Simulated response',`<div class="details demo-response"><p class="demo-note">${demoTokenNotice}</p>
      <code>${esc(demoEndpoints[fields.endpoint])}</code><pre tabindex="0">${esc(JSON.stringify(result,null,2))}</pre>
      ${action('dismiss','Done','outline')}</div>`);
    return;
  }
  if(mode==='api-token'){
    const token=await saveDemo(state=>createDemoToken(state,fields));
    render();showCreatedApiToken(token);return;
  }
  if(mode==='revoke-api-token'){
    await saveDemo(state=>{state.tokens=state.tokens.filter(token=>token.id!==Number(form.dataset.id));});
    render();toast('API access token revoked');return;
  }
  if(mode==='reset-demo'){
    await saveDemo(state=>Object.assign(state,newDemo(),{generation:state.generation+1}));
    detail=null;
    recordDialogDismissal();navigate('overview');return;
  }
  if(['workspace-settings','work-areas','issue-workflow','member-roles'].includes(mode)){
    fields.revision=form.dataset.revision;
    const saved=await saveDemo(state=>editDemoSettings(state,mode,fields,data.getAll('roles')));
    if(mode==='workspace-settings'){
      recordDialogDismissal();render();toast('Workspace settings saved');
    }else if(mode==='member-roles'){
      form.elements.member.selectedOptions[0].dataset.roles=JSON.stringify(saved.assignment_roles);
      selectRoleMember(form);
      const cell=root.querySelector('[data-member-roles="'+saved.id+'"]');
      if(cell)cell.textContent=saved.assignment_roles.map(displayAssignmentRole).join(', ')||'—';
      toast('Assignment roles saved');
    }else{
      syncAreaRevision(form.closest('dialog'),saved.revision);
      if(mode==='work-areas'){
        workAreaControllers.get(form)?.(saved.workAreas);
        refreshWorkflowType(form.closest('dialog'),saved.projectType);
      }
      const changed=mode==='issue-workflow'&&(form.elements.statuses.defaultValue!==form.elements.statuses.value||
        form.dataset.savedLabel!==form.elements.resolutionLabel.value);
      if(changed)showSavedWorkflow(form,saved);
      updateWorkspacePanels();
      toast(changed?'Issue statuses saved':mode==='work-areas'?'Work areas saved':'Workflow saved');
    }
    return;
  }
  throw Error('Unsupported operation.');
}
// Project settings has several forms, and saving the main one closes them all.
for(const type of ['input','change','click'])root.addEventListener(type,event=>{
  const form=event.target.closest?.('form[data-form="work-areas"],form[data-form="issue-workflow"],form[data-form="member-roles"]');
  if(!form||(type==='click'&&!event.target.closest('[data-action="reset-areas"]')))return;
  // Choosing another member loads that member's saved roles.
  if(event.target.name==='member')delete form.dataset.edited;
  else form.dataset.edited='';
});
const publicForms=new Set(['login','admin','setup','recover','register','switch-workspace','free-signup','verify-workspace','sample-review']);
root.addEventListener('submit',async e=>{const form=e.target;if(!form.dataset.form)return;e.preventDefault();if(busy)return;busy=true;const submit=form.querySelector('button:not([type=button])');submit.disabled=true;const data=new FormData(form),b=Object.fromEntries(data);
const reassign=form.dataset.form==='update'&&assignmentChanged(form);
const assignmentOnly=reassign&&!hasStatusEdit(form);
const mode=assignmentOnly?'assignment':form.dataset.form;
const request=navigationRequest;
submittingForm=true;
let submissionFailed=false;
try{
 if(mode==='issue-workflow'){
   syncTypedLabel(form);
   b.resolutionLabel=form.elements.resolutionLabel.value;
 }
 if(form.dataset.form==='update'){
   // Uploads disable the controls themselves and keep the progress indicator accessible.
   if(!data.has('files'))form.inert=true;
   if(!reassign){data.delete('assignee_id');delete b.assignee_id;}
 }
 if(mode==='workspace-settings'&&form.closest('dialog').querySelector('form[data-edited]')&&
   !window.confirm(t('Other sections have changes that are not saved. Save these settings and discard them?')))return;
 if(mode==='knowledge'){
   await knowledge.save(form,b);
 }else if(mode==='knowledge-comment'){
   await form.postComment();
 }else if(mode==='knowledge-import'){
   await knowledge.saveImport(form);
 }else if(mode==='bulk-edit'){
   await applyBulkEdit(form,b);
 }else if(mode==='save-view'){
   await saveView(b.name);
   if(form.isConnected){recordDialogDismissal();form.closest('dialog').close();}
   toast('View saved');
 }else if(demo&&!publicForms.has(mode)){
   await submitDemo(form,data,b,mode);
 }else if(mode==='email-reset'){
   const result=await send('users/'+form.dataset.id+'/password-reset',{});
   if(form.isConnected){form.closest('dialog').close();if(result.deliveryUncertain)toast('Email delivery is uncertain.','warning');else toast('Password reset email sent.');}
 }else if(mode==='reset-password'){
   if(verificationLink?.kind!=='reset-password')throw Error('This password reset link is invalid or expired.');
   const result=await send('password-reset',{token:verificationLink.token,password:b.password});
   // The reset ended every session of that account, including ones open in other tabs.
   accounts.ended(workspaceCode,Number(verificationLink.token.split('.')[0]));
   verificationLink=null;
   clearAccount();render();auth(result.admin?'admin':'login');
   setMessage(document.querySelector('.form-intro'),'success',t('Password reset. Sign in with the new password.'));
 }else if(mode==='verify-request'){
   if(verificationLink?.kind!=='verify-request')throw Error('This verification link is invalid or expired. Request access again.');
   await send('register/verify',{request:verificationLink.token,password:b.password});
   verificationLink=null;
   window.history.replaceState(null,'',location.pathname+location.search);
   auth();
   setMessage(document.querySelector('.form-intro'),'success',t('Email verified. Your workspace administrator must approve access before you can sign in.'));
 }else if(mode==='verify-reporter'){
   const invitation=verificationLink?.kind==='verify-reporter'?verificationLink.token:null;
   if(reporterPasswordSetup) await send('reporter-verification/set-password',{invitation,password:b.password});
   else {
     if(invitation?.startsWith('v2.')) throw Error('Password setup is temporarily unavailable. Reload this link and try again shortly.');
     await send('reporter-verification',{invitation});
   }
   verificationLink=null;
   window.history.replaceState(null,'',location.pathname+location.search);
   auth();
   setMessage(document.querySelector('.form-intro'),'success',t(reporterPasswordSetup?'Email verified. Sign in with your new password.':'Email verified. Sign in with the password you received.'));
 }else if(mode==='sample-review' && publicSample()){
   const now=Date.now(), scenario=Number(b.scenario);
   demoAttempts=sampleAttempts(demoAttempts,now);
   const existing=demoAttempts.length>0;
   if(demo){
     await saveDemo(state=>{if(!state.attempts.length)state.attempts=[[scenario,now]];});
   }else{
     if(!existing)demoAttempts.push([scenario,now]);
     try {window.sessionStorage.setItem('sample-project-reviews',JSON.stringify(demoAttempts));} catch { /* Keep the in-memory log. */ }
   }
   loadSampleReviews();
   openReview(reviews[0],existing?null:'Sample review saved.');
 }else if(mode==='project-review'){
   const feedback=form.querySelector('[data-review-status]');
   feedback.textContent=t('Reviewing project issues…');
   form.querySelector('.form-error').hidden=true;
   let result;
   try {result=await send('project-reviews',{context:b.context.trim(),language:locale()});}
   finally {feedback.textContent='';}
   if(result.pending) waitForDailyReview(result.day);
   else openReview(result.review,result.reused?null:'Project review saved.');
 }else if(mode==='free-signup'){
   await send('workspace-signup',{name:b.name,code:b.code,email:b.email,projectType:b.typePreset||b.customType});
   freeWorkspaceForm(true,b.code);
   root.querySelector('[data-form="verify-workspace"]').signupDetails=b;
 }else if(mode==='verify-workspace'){
   const workspace=await send('workspace-signup/verify',b);
   location.assign(workspaceUrl('/admin',workspace.code));
 }else if(mode==='register'){
   const request=await send('register',b);auth('login');setMessage(document.querySelector('.form-intro'),'success',t(request.verifyEmail
     ?'Request received. Open the verification link we emailed you within 24 hours. Your workspace administrator then reviews your request. If this name or email is already registered here, no new request is created, so ask your administrator.'
     :'Request received. Your workspace administrator must approve access before you can sign in. If this name or email is already registered here, no new request is created, so ask your administrator.'));
 }else if(mode==='recover'){
   await send('admin/recover',b);
   auth('admin');setMessage(document.querySelector('.form-intro'),'success',t('Password reset. Sign in with the new password.'));
 }else if(['login','admin','setup'].includes(mode)){
   const signedIn=await send(mode==='setup'?'admin/setup':'login',{...b,admin:mode==='admin'});
   accounts.remember(workspaceCode,signedIn.user?.id);
   let next=destination||(mode==='setup'?'users':null);
   clearAccount();render();
   const fixes=await refresh(true);
   if(accounts.enabled && !me){render();auth(mode==='admin'?'admin':'login');toast('Your account changed. Sign in again.','warning');return;}
   if(workspaceDeleteAt){render();return;}
   next??=homeSupported?'home':mode==='admin'?'users':'overview';
   try{
     if(next==='create-workspace'){await startWorkspaceCreation();return;}
     if(next.startsWith('knowledge-page-')){navigate('knowledge',null,true,{},next.slice('knowledge-page-'.length));return;}
     if(next.startsWith('issue-')){await navigate('issues',null,true);openIssue(Number(next.slice(6)));return;}
     await navigate(next==='new'?'overview':next,null,true);
     // A reload of the sign-in address stays on the page this sign-in opened.
     if(next==='home')window.history.replaceState({...window.history.state,trackerView:visiblePage()},'');
     if(next==='new')await newIssue();else toast('Signed in');
   }finally{
     startLoginReminders(fixes);
   }
 }else if(mode==='link-issue'){
   const previous=detail, epoch=accountEpoch;
   const updated=await changeLink(previous.id,previous.version,{other:linkedNumber(form),relation:b.relation});
   if(epoch!==accountEpoch)return;
   updateOpenIssue(form,previous,updated,epoch);
   toast('Issues linked');
 }else if(mode==='comment'||mode==='triage'||mode==='assignment'){
   const previous=detail, epoch=accountEpoch, {id,version}=previous;
   let updated;
   if(mode==='comment'){
     const path='issues/'+id+'/comments';
     // A new comment replaces nothing, so it follows a change this page already knows about.
     const post=current=>{
       if(!data.has('files'))return send(path,{comment:b.comment,version:current});
       data.set('version',String(current));
       return api(path,{method:'POST',body:data,uploadForm:form});
     };
     if(b.target)updated=await send(path+'/'+b.target,b.remove?{version,reason:b.reason}:{comment:b.comment,version},b.remove?'DELETE':'PATCH');
     else try{updated=await post(Math.max(version,knownIssueVersion(workspaceLoad,id)));}
     catch(error){
       if(error.status!==409)throw error;
       // A teammate changed the issue since it was opened. Add the comment after their change.
       const latest=await api('issues/'+id);
       if(epoch!==accountEpoch)return;
       updated=await post(latest.version);
     }
   }
   else if(mode==='assignment'){
     updated=await send('issues/'+id+'/triage',{version,assignee_id:b.assignee_id?Number(b.assignee_id):null},'PATCH');
   }else {
     const payload={priority:b.priority,
       area:b.custom_area??b.area,due_date:b.due_date,due_time:b.due_time,version};
     for(const name of ['title','description']){
       const field=form.elements.namedItem(name);
       if(field&&field.value!==field.defaultValue)payload[name]=b[name];
       else data.delete(name);
     }
     if(data.has('files')){
       data.set('area',payload.area);
       data.delete('custom_area');
       data.set('version',String(version));
       updated=await api('issues/'+id+'/triage',{method:'PATCH',body:data,uploadForm:form});
     }else updated=await send('issues/'+id+'/triage',payload,'PATCH');
   }
   if(epoch!==accountEpoch)return;
   updateOpenIssue(form,previous,updated,epoch);
   if(mode!=='comment')void refreshVisibleHealth();
   toast(mode==='comment'?commentOutcome(b):'Issue updated');
 }else if(mode==='settings'){
   const preference=b.locale==='auto'?null:b.locale;
   // Leave a paused preference intact when saving unrelated settings.
   const issueMail=form.elements.issueMail.selectedOptions[0]?.disabled?undefined:{mode:b.issueMail,hour:Number(form.elements.digestHour.value),zone:form.elements.digestZone.value};
   const response=await send('account/settings',{locale:preference,issueMail,knowledgeMail:form.elements.knowledgeMail?.checked},'PATCH');
   const language=locale();
   me=response.user;setLocale(me.locale);
   if(request===navigationRequest && form.isConnected){
     recordDialogDismissal();
     // Only another language needs the page rebuilt.
     if(locale()===language)form.closest('dialog').close();else render();
   }
   toast('Settings saved');
 }else if(mode==='mfa-begin'){
   const isCurrent=currentDialog();
   const {setupKey,proof}=await send('account/mfa/begin',b);
   if(!isCurrent())return;
   modal('Set up authenticator',`<form data-form="mfa-confirm"><p>Add an account in your authenticator using this setup key, then enter its six-digit code.</p>
     <label>Setup key<input readonly spellcheck="false" value="${esc(setupKey)}"></label>
     <input type="hidden" name="proof" value="${esc(proof)}">
     ${inp('Authenticator code','factor','text','autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{3} ?[0-9]{3}" maxlength="7"')}
     <p class="help" data-message="warning">Turning on two-step verification signs this account out everywhere, including here, and revokes its API access tokens.</p>
     ${err}<button class="primary">Enable two-step verification</button></form>`);
 }else if(mode==='mfa-confirm'){
   const {recoveryCodes}=await send('account/mfa/confirm',b);
   clearAccount();render();
   modal('Save your recovery codes',`<p data-message="warning">Store these codes in a safe place. Each code can replace your authenticator once when signing in.</p>
     <pre data-no-i18n>${recoveryCodes.map(esc).join('\n')}</pre>${action('admin','Sign in','primary')}`);
 }else if(mode==='mfa-remove'){
   await send('account/mfa/remove',b);clearAccount();render();auth('admin');
   toast('Two-step verification removed. Sign in again.');
 }else if(mode==='logout-browser'){
   await send('logout-browser',{});
   await signedOutHere();
 }else if(mode==='password'||mode==='logout-all'){
   await send('account/'+mode,b);clearAccount();render();auth(workspaceDeleteAt?'admin':'login');
   toast(mode==='password'?'Password changed. Sign in again.':'Signed out everywhere.');
 }else if(mode==='api-token'){
   const payload={name:b.name};
   if(b.expiryMode==='date')payload.expiry_date=b.expiry_date;else payload.validity_days=Number(b.validity_days);
   const created=await send('tokens',payload);
   const metadata={...created};delete metadata.access_token;apiTokens.unshift(metadata);
   render();showCreatedApiToken(created);
 }else if(mode==='revoke-api-token'){
   await api('tokens/'+form.dataset.id,{method:'DELETE'});
   if(workspaceDeleteAt)await archivedTokens();else await navigate('api');
   toast('API access token revoked');
 }else if(mode==='member-roles'){
   const selected=form.elements.member.selectedOptions[0];
   const custom=b.custom_roles.split(/\r?\n/).map(role=>role.trim()).filter(Boolean);
   const saved=await send('workspaces/'+form.dataset.project+'/member-roles',{
     id:Number(selected.value),previous_roles:JSON.parse(selected.dataset.roles),
     assignment_roles:[...data.getAll('roles'),...custom],
   },'PATCH');
   forgetIssueChoices();
   selected.dataset.roles=JSON.stringify(saved.assignment_roles);
   selectRoleMember(form);
   if(form.dataset.project===workspaceCode){
     if(me.id===saved.id)me.assignment_roles=saved.assignment_roles;
     const member=members.find(u=>u.id===saved.id);
     if(member) member.assignment_roles=saved.assignment_roles;
     const cell=root.querySelector('[data-member-roles="'+saved.id+'"]');
     if(cell) cell.textContent=saved.assignment_roles.map(displayAssignmentRole).join(', ')||'—';
   }
   toast('Assignment roles saved');
 }else if(mode==='work-areas'){
   const workAreas=b.workAreas.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
   const saved=await send('workspaces/'+form.dataset.project+'/work-areas',{
     projectType:b.typePreset||b.customType,workAreas,revision:Number(form.dataset.revision),
   },'PATCH');
   forgetIssueChoices();
   // Project settings stays open, so edits in its other sections are kept. The form takes the saved
   // list and revision, so it can be saved again.
   if(form.dataset.project===workspaceCode&&applyWorkflow({...saved,statuses:choicesForStatus}))updateWorkspacePanels();
   if(form.isConnected){
     syncAreaRevision(form.closest('dialog'),saved.revision);
     workAreaControllers.get(form)?.(saved.workAreas);
     refreshWorkflowType(form.closest('dialog'),saved.projectType);
   }
   toast('Work areas saved');
 }else if(mode==='issue-workflow'){
   const statuses=b.statuses.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
   const labelChanged=b.resolutionLabel!==form.dataset.savedLabel;
   const changed=labelChanged||statuses.join('\n')!==form.elements.statuses.defaultValue;
   const saved=await send('workspaces/'+form.dataset.project+'/workflow',{
     ...(changed?{statuses}:{}),
     ...(labelChanged?{resolutionLabel:b.resolutionLabel||null}:{}),
     assigneeRule:data.has('assigneeRule'),reporterRule:data.has('reporterRule'),revision:Number(form.dataset.revision),
   },'PATCH');
   if(form.dataset.project===workspaceCode&&applyWorkflow(saved))updateWorkspacePanels();
   if(form.isConnected){
     syncAreaRevision(form.closest('dialog'),saved.revision);
     const rules=statusRules(saved);
     form.elements.assigneeRule.checked=rules.assigneeRule;
     form.elements.reporterRule.checked=rules.reporterRule;
     showSavedWorkflow(form,saved);
   }
   toast(changed?'Issue statuses saved':'Workflow saved');
 }else if(mode==='housekeeping-confirm'){
   const project=projects.find(item=>item.code===form.dataset.project), step=Number(form.dataset.step);
   if(step<3)confirmHousekeeping(project,step+1);
   else{
     if(b.code!==project.code)throw Error('Enter the exact workspace code.');
     await downloadHousekeepingArchive(project);
   }
 }else if(mode==='housekeeping-delete'){
   await deleteAfterBackup(form.dataset.project,b.archive,currentDialog());
 }else if(mode==='project-lifecycle'){
   const {project,status,lifecycleId}=form.dataset;
   await send('workspaces/'+project+'/lifecycle',{status,lifecycleId:lifecycleId?Number(lifecycleId):undefined},'PATCH');
   // Reactivating the open project restores what a sign-in shows, including its reminders.
   if(project===workspaceCode){const fixes=await refresh(true);render();startLoginReminders(fixes);}
   else {await navigate('workspaces');workspaceSettings(project);}
 }else if(mode==='limit-request'){
   const result=await send('issue-limit-requests',{...b,issueLimit:Number(b.issueLimit)});
   const message=result.emailed?t('Request submitted and site owner notified.'):t('Request submitted.')+' '+t('Email delivery is uncertain.');
   const status=form.closest('#modal')?.querySelector('[data-limit-result]');
   if(status){
     form.closest('dialog').close();
     status.hidden=false;setMessage(status,result.emailed?'success':'warning',message);
   }else toast(message,result.emailed?'success':'warning');
 }else if(mode==='workspace-settings'){
   const project=form.dataset.project;
   const settings={requireReporterVerification:data.has('requireReporterVerification'),deadline:b.deadline||null,storageMiB:b.storageMiB===undefined?undefined:b.storageMiB===''?null:Number(b.storageMiB),
     videoMiB:b.videoMiB===undefined?undefined:Number(b.videoMiB),minLength:Number(b.minLength),
     requireUpper:data.has('requireUpper'),requireLower:data.has('requireLower'),
     requireNumber:data.has('requireNumber'),requireSymbol:data.has('requireSymbol')};
   if(b.reporterDigestHour!==undefined && !form.elements.reporterDigestHour.selectedOptions[0].defaultSelected)settings.reporterDigestHour=Number(b.reporterDigestHour);
   if(b.unresolvedDays!==undefined && b.unresolvedDays!==form.elements.unresolvedDays.defaultValue)settings.unresolvedDays=Number(b.unresolvedDays);
   if(b.name!==undefined && (!form.elements.code || b.name!==form.elements.namedItem('name').defaultValue))settings.name=b.name;
   if(b.code!==undefined && b.code!==form.elements.code.defaultValue)settings.code=b.code;
   let payload=settings;
   if(Number(form.dataset.settingsVersion)>=2){
     const previous={};
     payload={previous};
     for(const input of form.elements){
       if(!input.name)continue;
       const original=input.type==='checkbox'?input.defaultChecked:input.tagName==='SELECT'?
         Array.from(input.options).find(option=>option.defaultSelected)?.value:input.defaultValue;
       const current=input.type==='checkbox'?input.checked:input.value;
       if(current===original)continue;
       const value=v=>v===''?null:input.type==='number'||input.name==='reporterDigestHour'?Number(v):v;
       payload[input.name]=value(current);
       previous[input.name]=value(original);
     }
     if(!Object.keys(previous).length){
       recordDialogDismissal();form.closest('dialog').close();toast('Workspace settings saved');return;
     }
   }
   const saved=await send('workspaces/'+project+'/settings',payload,'PATCH');
   if(project===workspaceCode){
     if(b.deadline!==form.elements.deadline.defaultValue)healthReminder?.recheck();
     workspaceName=saved.name??workspaceName;
     dailyDigestsEnabled=saved.dailyDigestsEnabled;
     requireReporterVerification=saved.requireReporterVerification??settings.requireReporterVerification;
     if(saved.code && saved.code!==workspaceCode){
       if(isDefaultProject(project)){defaultWorkspaceCode=saved.code;me.isDefaultWorkspace=true;}
       me.workspace=saved.code;
       setWorkspaceCode(saved.code);
       accounts.remember(saved.code,me.id);
     }
     videoMiB=saved.videoMiB??settings.videoMiB??videoMiB;
     passwordPolicy=saved.passwordPolicy??{minLength:settings.minLength,requireUpper:settings.requireUpper,requireLower:settings.requireLower,
       requireNumber:settings.requireNumber,requireSymbol:settings.requireSymbol};
   }
   if(request===navigationRequest && form.isConnected){
     if(owner())await navigate('workspaces');
     else {recordDialogDismissal();form.closest('dialog').close();render();void refreshVisibleHealth();}
   }
   toast('Workspace settings saved');
 }else if(mode==='remove-file'){
   const project=form.dataset.project;
   await api('workspaces/'+project+'/attachments/'+form.dataset.id,{method:'DELETE'});
   if(project===workspaceCode&&workspaceLoad?.paged)void refreshDashboard(workspaceLoad);
   await showCleanup(project,cleanup.items.length===1?Math.max(0,cleanup.offset-20):cleanup.offset);
   toast('Attachment deleted');
 }else if(mode==='project-admin'){
   const operation=form.dataset.operation, id=form.dataset.id;
   const base='workspaces/'+managingProject+'/admins';
   if(operation==='add')await send(base,b);
   else {
     const account=projectAdministrators.find(u=>u.id===Number(id));
     const change=operation==='demote'?{role:'reporter'}:operation==='access'?{blocked:!account.blocked}:{password:b.password};
     await send(base+'/'+id,change,'PATCH');
   }
   await showProjectAdmins(managingProject);toast('Project administrator updated');
 }else if(mode==='restore-workspace'&&owner()){
   await previewRestore(form.elements.archive.files[0]);
 }else if(mode==='confirm-restore'&&owner()){
   const isCurrent=currentDialog(),status=form.querySelector('[role=status]');
   status.textContent=t('Restoring workspace…');
   try{
     await api('workspaces/restore',{method:'POST',headers:{'Content-Type':'application/x-tar'},body:form.archiveFile,isCurrent});
   }finally{status.textContent='';}
   if(isCurrent()){await navigate('workspaces');toast('Workspace restored');}
 }else if(mode==='create-workspace'){
   await send('workspaces',{name:b.name,code:b.code,projectType:b.typePreset||b.customType,admin:{name:b.adminName,email:b.adminEmail,password:b.adminPassword}});
   await navigate('workspaces');toast('Workspace created');
 }else if(mode==='switch-workspace'){
   let code=b.code.trim();
   if(/^https?:\/\//i.test(code)||code.startsWith('/')){
     let url;
     try{url=new URL(code,location.origin);}catch{throw Error('Enter a valid workspace code.');}
     // Issue links and project home pages name the project in the query, as the page itself reads it.
     code=url.origin===location.origin ? url.pathname.match(projectPath)?.[1] || url.searchParams.get('workspace')?.trim() || '' : '';
   }
   code=code.toLowerCase();
   if(code.length>32||!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(code))throw Error('Enter a valid workspace code.');
   const target=form.dataset.target;
   location.assign(workspaceUrl(target==='admin'?'/admin':'/login',code)+(target==='register'?'?request=access':''));
 }else if(mode==='feedback'){
   const isCurrent=currentDialog(), epoch=accountEpoch;
   if(frontendBuild.commit)data.set('web_commit',frontendBuild.commit);
   const result=data.has('files')
     ? await api('feedback',{method:'POST',body:data,uploadForm:form})
     : await send('feedback',Object.fromEntries(data));
   if(epoch!==accountEpoch)return;
   if(isDefaultProject(workspaceCode)){
     rememberIssue(normalizeIssue(result));
     updateWorkspacePanels();
   }
   if(!isCurrent())return;
   modal('Thank you for improving the Issue-tracker.',`<div class="details modal-actions">${action('dismiss','Close','primary')}</div>`);
   root.querySelector('#dialog-title').dataset.message='success';
   const confirmationOpen=currentDialog();
   window.setTimeout(()=>{if(confirmationOpen())click('dismiss');},4000);
 }else if(mode==='new'){
  // Keep the same submission identity when a connection drops after commit.
  form.dataset.submissionKey??=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  data.set('idempotency_key',form.dataset.submissionKey);
  // Records which page build the report came from; the API adds its own.
  if(frontendBuild.commit)data.set('web_commit',frontendBuild.commit);
  if(data.has('custom_area')){
    data.set('area',b.custom_area);
    data.delete('custom_area');
  }
  const issue = normalizeIssue(await api('issues', {method:'POST', body:data, uploadForm:form}));
  rememberIssue(issue);
  if(!events.some(e=>e.issue_id===issue.id && e.version===issue.version))
    events.unshift({issue_id:issue.id, status:issue.status, created:issue.created, version:issue.version});
  showReportedIssue(form,issue);
  toast(tf('{code} reported as {status}',{code:code(issue.id),status:statusLabel(issue.status)}));
 }else if(mode==='update'||mode==='due-update'){
  const onHome=mode==='due-update', previous=detail;
  const {id,version,status:currentStatus}=onHome
    ? {id:Number(form.dataset.id),version:Number(form.dataset.version),status:form.dataset.currentStatus}
    : previous;
  const epoch=accountEpoch;
  const saveBuild=software() && b.status==='Fixed' && fixBuildChanged(form);
  if(b.status===currentStatus&&!data.has('files')&&!saveBuild)return;
  const path='issues/'+id+(reassign?'/update':'');
  const update = {status:b.status, version};
  if(reassign)update.assignee_id=b.assignee_id?Number(b.assignee_id):null;
  if(saveBuild)update.fixed_in_build_version=b.fixed_in_build_version.trim();
  else data.delete('fixed_in_build_version');
  const comment=b.comment?.trim();
  if(b.status==='Fixed' && currentStatus!=='Fixed' && !comment)throw Error(completionPrompt());
  if(comment){update.comment=comment;data.set('comment',comment);}else data.delete('comment');
  let updated,conflict;
  try {
    if (data.has('files')) {
      data.set('version', String(version));
      updated=await api(path,{method:'PATCH',body:data,uploadForm:form});
    } else updated=await send(path,update,'PATCH');
  }catch(error){
    // A stale editor learns only the restriction that caused the refusal.
    if(epoch===accountEpoch&&error.status===403){
      const matches=message=>workflowText(message,activeWorkflow)===error.message;
      if([handoffMessages.assigneeOnly,handoffMessages.unassigned].some(matches))activeWorkflow.assigneeRule=true;
      if([handoffMessages.reporterOnly,handoffMessages.reopenFirst,handoffMessages.closeWithoutFix].some(matches))activeWorkflow.reporterRule=true;
    }
    if(!onHome||error.status!==409)throw error;
    conflict=error.message;
  }
  if(epoch!==accountEpoch)return;
  if(onHome){
    // A successful save may return only an acknowledgement on an older Worker.
    // A conflict likewise needs the latest row, but never another write.
    const issue=statusUpdateResult(updated,id)??await readStatusUpdate(id,epoch);
    if(epoch!==accountEpoch)return;
    if(!issue)throw Error('Issue unavailable.');
    rememberIssue(issue);
    finishDueUpdate(form,issue,conflict);
    void refreshActivity();
  }else{
    recoveredDrafts.get(form)?.remove();
    if(me.assignment_roles?.some(role=>/\bdeveloper$/i.test(role))){
      updateOpenIssue(form,previous,updated,epoch);
      void refreshActivity();
    }else{
      await applyIssueChange(updated);closeSavedIssue();
    }
    void refreshVisibleHealth();toast(reassign?'Issue updated':'Status saved');
  }
 }
 else if(mode==='demote'){
   await send(rosterPath('/'+form.dataset.id),{role:'reporter'},'PATCH');
   await refreshRoster(request);toast('Administrator returned to reporter');
 }
 else if(mode==='delete-issue'){
   const id=detail.id,updated=await send('issues/'+id+'/delete',{version:detail.version});
   await applyIssueChange(updated);closeSavedIssue();void refreshVisibleHealth();openIssue(id);toast('Issue deleted and closed');
 }
 else if(mode==='approve-invitation'){
   await send(rosterPath('/'+form.dataset.id+'/approve-invitation'),{password:b.password});
   forgetIssueChoices();await refreshRoster(request);toast('Invitation approved');
 }
 else if(mode==='cancel-invitation'){
   await api(rosterPath('/'+form.dataset.id+'/invitation'),{method:'DELETE'});
   await refreshRoster(request);
 }
 else if(mode==='reject'){
   await api(rosterPath('/'+form.dataset.id),{method:'DELETE'});
   await refreshRoster(request);toast('Request rejected');
 }
 else if(mode==='handover'){
   await send(rosterPath('/'+form.dataset.id+'/handover'),{});
   await refreshRoster(request);toast('Handover request sent');
 }
 else if(mode==='accept-handover'){
   const {signInRequired}=await send('admin-handover/accept',{});
   if(signInRequired){
     accounts.signOut(workspaceCode);clearAccount();render();auth('admin');
     toast('You are now the first project administrator. Sign in again.');
   }else{
     await refresh();await navigate('users');toast('You are now the first project administrator.');
   }
 }
 else if(mode==='leave'){
   await send('account/leave',b);clearAccount();render();auth('login');toast('You have left the project.');
 }
 else if(mode==='review-transfer'){
   transferDialog(Number(form.dataset.id),true);
 }
 else if(mode==='transfer'){
   await send(rosterPath('/'+form.dataset.id+'/transfer'),{});
   accounts.signOut(workspaceCode);clearAccount();render();auth('login');toast('Role transferred. Sign in as a reporter.');
 }
 else if(mode==='promote'){
   await send(rosterPath('/'+form.dataset.id+'/promote'),{});
   await refreshRoster(request);toast('Reporter promoted to project-admin');
 }
 else if(mode==='member-password'){
   await send(rosterPath('/'+form.dataset.id),{password:b.password},'PATCH');
   await refreshRoster(request);toast('Password reset. The user must sign in again.');
 }
 else if(mode==='add-member'){const reporter=await send(rosterPath(),b);forgetIssueChoices();await refreshRoster(request);if(reporter.deliveryUncertain)toast('The invitation email may not have been sent. If it does not arrive, cancel the invitation and add the reporter again.','warning');
   else toast(reporter.verifyEmail?t('Invitation sent. An administrator approves access after the email is confirmed.')+' '+t('If no email arrives, the name or address may already be registered. Ask your administrator.'):reporter.pending?'Verification email sent':'Reporter created');}
 else if(mode==='member-access'){
   await send(rosterPath('/'+form.dataset.id),{accessStatus:b.accessStatus,previousAccessStatus:form.dataset.previous},'PATCH');
   forgetIssueChoices();await refreshRoster(request);toast('Account access updated');
 }
 else if(mode==='block'){const u=members.find(u=>u.id===Number(b.id));await send(rosterPath('/'+u.id),{blocked:!u.blocked},'PATCH');forgetIssueChoices();await refreshRoster(request);toast('Account access updated');}
}catch(error){
  submissionFailed=true;
  // A dialog closed while its form was being sent can no longer show the error.
  if(!form.isConnected||form.closest('dialog')?.open===false){toast(error.message,'error');return;}
  const el=form.querySelector('.form-error');
  el.hidden=false;el.textContent=t(error.message);
  if((mode==='login'||mode==='admin') && error.message==='Check your credentials and workspace access.'){
    el.textContent=t('Check your workspace, name or email, and password.');
  }
  if(error.status===401 && sessionLapsed){
    el.textContent=t('Your session has expired. Sign in again in a new tab to keep this form, then submit it again.');
    const link=document.createElement('a');
    link.className='text-btn';link.target='_blank';link.rel='noopener';
    link.href=workspaceUrl(isWorkspaceAdmin(me)?'/admin':'/login')+(accounts.enabled?'?account=new':'');link.textContent=t('Sign in in a new tab');
    el.append(' ',link);
  }
  if((mode==='knowledge'||mode==='knowledge-comment')&&error.status===409&&form.dataset.id){
    const link=document.createElement('a');
    link.href=referenceUrl('knowledge',form.dataset.id);
    link.target='_blank';link.rel='noopener';link.className='text-btn';
    link.textContent=t('Open latest version');
    el.append(' ',link);
  }
  if(mode==='new'&&[400,403,409].includes(error.status))void form.refreshChoices?.();
  if(mode==='new'&&error.status===409&&error.message==='This submission key was used for a different issue. Start a new report.'){
    el.textContent=t('An earlier attempt to send this report was saved before your last changes. Check My work, then add your changes there or send this as another report.');
    const again=document.createElement('button');
    again.type='button';again.className='text-btn';again.textContent=t('Send as another report');
    again.onclick=()=>{delete form.dataset.submissionKey;form.requestSubmit();};
    el.append(' ',again);
  }
  if(error.secondFactorRequired && (mode==='login'||mode==='admin')){
    const label=form.querySelector('[data-login-factor]'),input=label.querySelector('input');
    label.hidden=false;input.disabled=false;input.required=true;input.focus();
  }
  if(['workspace-settings','free-signup','create-workspace','verify-workspace'].includes(mode) && error.status===409 && Array.isArray(error.suggestions)){
    el.dataset.takenCode=form.elements.code.value;
    for(const code of error.suggestions){
      const choice=document.createElement('button');
      choice.type='button';choice.className='text-btn';choice.textContent=code;choice.dataset.codeChoice='';
      choice.addEventListener('click',()=>{
        // Verification proofs are bound to the original code. Request a fresh one after a conflict.
        if(mode==='verify-workspace'){
          freeWorkspaceForm(false,code);
          const fields=root.querySelector('[data-form="free-signup"]').elements;
          const draft=form.signupDetails;
          if(draft){
            fields.namedItem('name').value=draft.name;
            fields.email.value=draft.email;
            fields.typePreset.value=draft.typePreset;
            fields.typePreset.dispatchEvent(new window.Event('change'));
            fields.customType.value=draft.customType||'';
          }
          fields.code.focus();
          return;
        }
        form.elements.code.value=code;
        form.elements.code.dispatchEvent(new window.Event('input',{bubbles:true}));
        el.hidden=true;form.elements.code.focus();
      });
      el.append(' ',choice);
    }
  }
  if(mode==='workspace-settings' && error.status===409 && !Array.isArray(error.suggestions)){
    const reload=document.createElement('button');
    reload.type='button';reload.className='text-btn';reload.textContent=t('Reload project settings');
    reload.dataset.action='retry-project-settings:'+form.dataset.project;
    el.append(' ',reload);
  }
  if(error.status===409 && detail && ['update','comment','triage','assignment','delete-issue','link-issue'].includes(mode)){
    // The saved copy is out of date, so going back to the issue reads it again too.
    workspaceLoad?.details?.delete(detail.id);
    const reload=document.createElement('button');
    reload.type='button';reload.className='text-btn';reload.textContent=t('Reload issue');
    reload.dataset.action='issue-'+detail.id;
    reload.dataset.reload='';
    el.append(' ',reload);
  }
}finally{
  submittingForm=false;busy=false;
  if(!submissionFailed)delete form.dataset.edited;
  if(form.dataset.form==='update')form.inert=false;
  if(form.isConnected&&['update','due-update'].includes(form.dataset.form))syncStatusSubmit(form);
  else if(mode==='bulk-edit')syncSelection();
  else submit.disabled=false;
  maybeShowLoginAlert();
  // A submission that succeeded after signing in again elsewhere settles the page's account. Its
  // own outcome decides this: an error shown by an earlier attempt may still be on the form.
  if(sessionLapsed && !submissionFailed)void resumeAfterLapse();
}});
// A verification link carries a single-use secret in its fragment. Read it once and take it out of the
// address bar, so navigation does not copy it into later history entries. The form submits the kept value.
let verificationLink=null;
const currentRoute=()=>projectRoute?'/'+projectRoute[2]:location.pathname;
function readVerificationLink(){
  const params=new URLSearchParams(location.hash.slice(1));
  const kind=['verify-request','verify-reporter','reset-password'].find(name=>params.has(name));
  return kind?{kind,token:params.get(kind)}:null;
}
function showVerificationLink(link){
  if(link.kind==='verify-reporter' && !reporterPasswordSetup && link.token.startsWith('v2.')){
    // Keep the link in the address bar so a reload can redeem it once the backend is ready.
    modal('Verify email',`<p data-message="error">${esc(t('Password setup is temporarily unavailable. Reload this link and try again shortly.'))}</p>`);
    return;
  }
  verificationLink=link;
  window.history.replaceState(null,'',location.pathname+location.search);
  const password=inp('New password','password','password',newPasswordAttrs())+`<p class="password-help">${passwordHelp(passwordPolicy)}</p>`;
  if(link.kind==='reset-password'){
    modal('Reset password',`<form data-form="reset-password"><p data-no-i18n>${esc(displayWorkspaceName())}</p>${password}
      <p>Changing your password signs out all browsers and API clients for this workspace account.</p>
      ${err}<button class="primary">Reset password</button></form>`);
  }else if(link.kind==='verify-request'){
    // Confirm only on a click, so a mail scanner that opens the link cannot confirm the request.
    modal('Verify email',`<form data-form="verify-request"><p data-no-i18n>${esc(displayWorkspaceName())}</p><p>Confirm your email address to request access to this project.</p>${password}${err}<button class="primary">Verify email</button></form>`);
  }else{
    modal('Verify email',`<form data-form="verify-reporter"><p data-no-i18n>${esc(displayWorkspaceName())}</p><p>Confirm your email address to sign in to this project.</p>${reporterPasswordSetup?password:''}${err}<button class="primary">Verify email</button></form>`);
  }
}
// A link pasted into a tab that already shows the sign-in page changes only the fragment.
window.addEventListener('hashchange',()=>{
  const link=currentRoute()==='/login'?readVerificationLink():null;
  if(link)showVerificationLink(link);
});
async function boot(){let fixes;try{fixes=await refresh(true);}catch(error){
  clearAccount();
  // The server refuses a code that no workspace could have, so retrying cannot help.
  if(error.status===400)workspaceMissing=true;
  else sessionError='Workspace connection unavailable. Retry to load this workspace.';}
render();
if(workspaceMissing || sessionError)return;
try{
  const route=currentRoute();
  // A verification link takes precedence over a view saved in this history entry.
  const link=route==='/login'?readVerificationLink():null;
  if(link){showVerificationLink(link);return;}
  if(!me && accounts.choices.length && !accounts.newLogin){chooseAccount();return;}
  if(workspaceDeleteAt){
    if(!me && (accounts.id || accounts.newLogin))auth('admin');
    return;
  }
  const view=savedTrackerView();
  if(view){await restoreTrackerView(view);return;}
  const params=new URLSearchParams(location.search), linked=params.get('issue'), pageId=params.get('knowledge');
  // A demo URL must never open an issue or page in a signed-in workspace.
  if(params.has('demo')&&!demo)return;
  if(route==='/'&&isKnowledgeTarget(pageId)){
    navigate('knowledge',null,true,{},pageId);
  }else if(route==='/' && /^[1-9]\d*$/.test(linked) && Number.isSafeInteger(Number(linked))){
    if(participant()){await navigate('issues',null,true);openIssue(Number(linked));}
    else{destination='issue-'+linked;auth();}
  }else if(route==='/admin'&&isDefaultProject(workspaceCode)&&new URLSearchParams(location.search).get('create')==='workspace'){await startWorkspaceCreation();}else if(route==='/admin'){await navigate('users',null,true);}else if(me&&homeSupported&&route==='/login'){await navigate('home',null,true);}else if(!me&&(accounts.id||route==='/login'||!isDefaultProject(workspaceCode))){auth(new URLSearchParams(location.search).get('request')==='access'?'register':'login');}
}finally{
  startLoginReminders(fixes);
}
}
boot().catch(e=>toast(e.message,'error'));
}

if(typeof document!=='undefined')mountTracker();
