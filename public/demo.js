import {attachmentNames} from './attachment-names.js';
import {samplePageReference,samplePages} from './knowledge-demo.js';
import {commentEditTimes} from './issue-work.js';
import {commentAccess,commentHistory,descriptionMarker} from './issue-history.js';
import {people, sample, states} from './sample.js';
import {defaultProjectType, priorities, templateAreas} from './issue-options.js';
import {initialStatuses,statusRules,statusRestrictions,handoffRefusal,handoffSubject,assignmentEvent,statusListError,statusKey,workflowText,resolutionLabels} from './issue-workflow.js';
import {isRelation,linkNote,maxLinks,relationFrom,sortLinks,storedLink} from './issue-links.js';
import {issueView,maxViews,viewNameLimit} from './issue-views.js';
import {projectAdminLimit} from './project-admins.js';
import {selectionError} from './attachments.js';
import {sampleAttempts} from './sample-reviews.js';

const day=86400000;
export const guest={id:people.length+1,name:'Guest user',email:'guest@example.test',role:'project-admin'};
export const demoAreas=['Checkout','Authentication','Dashboard','Reporting','User profile','Calendar','Search'];
const roles=['Tester','Backend developer','Web developer','PM (Project Manager)','Mobile developer','Developer'];

// Only these shipped files can be addressed by a sample ticket. Visitor files are local Blobs.
export const sampleMedia={
  61:['mobile-checkout.webp','checkout-taps.mp4'],
  60:['reset-email.webp'],
  59:['dashboard-filters.webp','filters-reset.mp4'],
  58:['report-total.webp','corrected-total.webp'],
};
export function newDemo(now=Date.now()){
  const state={
    name:'',deadline:'',unresolvedDays:7,revision:0,generation:0,lastToken:1,
    areaSettings:{revision:1,projectType:defaultProjectType,
      workAreas:[...templateAreas(defaultProjectType),...demoAreas],handoffRule:false},
    members:[{...guest,assignment_roles:['Tester']},...people.map((name,i)=>({
      id:i+1,name,email:name.toLowerCase().replace(' ','.')+'@example.test',role:'reporter',assignment_roles:[roles[i]],
    }))],
    tokens:[{id:1,name:'Release assistant',created:now-2*day,expires:now+28*day,last_used:now-day}],
    attempts:[], changes:[], lastNumber:sample(now).issues[0].id,
    links:[{source:54,target:59,kind:'blocks'},{source:55,target:59,kind:'relates_to'}], views:[], lastView:0,
  };
  state.pages=samplePages(state.members,now);
  return state;
}

// Keep rolling dates for untouched fixtures and stable issue numbers and histories for saved changes.
export function demoIssues(state,now=Date.now()){
  const {issues}=sample(now);
  const changed=new Map(state.changes.map(i=>[i.id,i]));
  for(const [index,issue] of issues.entries()){
    if(changed.has(issue.id))continue;
    samplePageReference(issue);
    if(index%7===1){
      for(const event of issue.history)if(event.actor===issue.reporter)event.actor=guest.name;
      issue.reporter=guest.name;issue.reporter_id=guest.id;
    }
    const assignee=index%5===0?guest:index%4===3?null:state.members.find(m=>m.id===(index+2)%people.length+1);
    issue.assignee_id=assignee?.id??null;
    issue.assignee=assignee?.name??null;
    issue.files=(sampleMedia[issue.id]??[]).map((name,n)=>({
      id:name,name,type:name.endsWith('.mp4')?'video/mp4':'image/webp',event_version:issue.id===58&&n===1?2:1,
    }));
    changed.set(issue.id,issue);
  }
  const rows=[...changed.values()].sort((a,b)=>b.created-a.created||b.id-a.id);
  // Older local posts and sample discussions only stored the display name.
  for(const issue of rows)for(const post of issue.history){
    if(post.actor===guest.name)post.actor_id=guest.id;
  }
  const byNumber=new Map(rows.map(issue=>[issue.id,issue]));
  for(const issue of rows)issue.links=[];
  // Demos saved before links were added have none. A link to an expired report disappears with it.
  for(const link of state.links??[]){
    const pair=[byNumber.get(link.source),byNumber.get(link.target)];
    if(!pair[0]||!pair[1])continue;
    for(const [issue,other] of [pair,[...pair].reverse()])
      issue.links.push({id:other.id,title:other.title,status:other.status,relation:relationFrom(issue.id,link),
        sample:other.sample,sample_title:other.sample_title,sample_platform:other.sample_platform});
  }
  for(const issue of rows)sortLinks(issue.links);
  return {issues:rows,events:rows.flatMap(i=>i.history)};
}

// This is a local retention heuristic, never a decision to publish a visitor's writing.
// Count letters and digits rather than words so languages without spaces work too.
const placeholder=/^(?:test(?:ing)?|demo|example|sample|hello|hi|asdf|qwerty|foo|bar|blah|lorem|ipsum|xxx|abc|bug|issue|title|description|测试|測試|テスト|테스트|prueba|essai|teste|ujian|اختبار|परीक्षण|[0-9])+$/i;
// Match whole insults, so ordinary words such as "shiitake" or a "Buy now" button and
// phrases such as 进去死机 ("enters and freezes") are not mistaken for abuse.
// No lookbehind: Safari before 16.4 rejects the whole module, so the page would stay empty.
const abuse=/\b(?:f+u+c+k+\w*|shit(?:s|ty|head|hole)?|bullshit|assholes?|bitches|bitch|idiot[as]?|morons?|dumbass|porn|kill yourself|go die|viagra|free money|arschloch|connard|imbécil|bodoh)\b|傻[逼比]|(?:^|[^进進出过過回])去死(?![机機循])|操你|他妈的|他媽的|死ね|씨발|اخرس|कमीने/iu;
function meaningful(text,minimum){
  const words=text.replace(/https?:\/\/\S+/gi,'').match(/[\p{L}\p{N}]+/gu)??[];
  // Repeating the same word or pasting the same fragment many times doesn't add detail.
  const content=[...new Set(words)].filter(word=>!placeholder.test(word)).join('').replace(/(.{1,12}?)\1{2,}/gu,'$1');
  return [...content].length>=minimum && new Set(content).size>=Math.min(4,minimum);
}
export function temporaryReport(issue){
  const clean=value=>String(value??'').normalize('NFKC').replace(/\p{Cf}/gu,'').trim().toLowerCase();
  const title=clean(issue.title), description=clean(issue.description);
  const dense=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(title+description);
  const combined=[title,description,issue.area,issue.build_version,issue.fixed_in_build_version].map(clean).join(' ');
  const informative=meaningful(title,dense?3:5)&&meaningful(description,dense?8:15);
  const detailed=meaningful(title,3)&&meaningful(description,dense?14:35);
  return !(informative||detailed) || title===description ||
    abuse.test(combined) || (combined.match(/https?:\/\//g)??[]).length>2 ||
    issue.history?.some(event=>abuse.test(clean(event.comment)))===true;
}

export function cleanDemo(state,now){
  const addPages=!state.pages;
  if(addPages)state.pages=samplePages(state.members,now);
  // Removing an expired edit to a fixture restores the original. Its uploaded files and history
  // disappear with the edit. Never recycle an expired report's number.
  const changes=state.changes.filter(i=>!i.expiresAt||i.expiresAt>now);
  const attempts=sampleAttempts(state.attempts,now);
  if(changes.length===state.changes.length && attempts.length===state.attempts.length)return addPages;
  state.changes=changes;state.attempts=attempts;
  return true;
}

function required(value,message){
  if(!value?.trim())throw Error(message);
  return value.trim();
}

export function editDemoIssue(state,{mode,id,version,fields,files=[]},now=Date.now()){
  const creating=mode==='new';
  const previous=creating?null:demoIssues(state,now).issues.find(i=>i.id===id);
  if(!creating&&!previous)throw Object.assign(Error('Issue unavailable.'),{status:404});
  if(previous&&previous.version!==version)
    throw Object.assign(Error('This issue changed. Reopen it to get the latest version.'),{status:409});
  const choices=state.areaSettings.statuses??states;
  const status=fields.status===undefined?choices[0]:fields.status;
  if(creating&&!initialStatuses(choices).includes(status))
    throw Error('Choose an active project status.');
  const issue=creating?{
    id:state.lastNumber+1,reporter:guest.name,reporter_id:guest.id,status,created:now,
    build_version:fields.build_version?.trim()||null,files:[],history:[],version:0,
  }:{...previous};
  let kind='status', comment='', target=null;
  if(creating||mode==='assignment'||(['triage','update'].includes(mode)&&Object.hasOwn(fields,'assignee_id'))){
    const assigned=fields.assignee_id?Number(fields.assignee_id):null;
    const member=state.members.find(u=>u.id===assigned);
    if(assigned!=null && (!member || (member.blocked && issue.assignee_id!==assigned)))throw Error('Choose an active workspace member.');
    issue.assignee_id=assigned;
    issue.assignee=member?.name??null;
  }
  if(mode==='assignment'){
    kind='triage';
    comment='Assignee: '+(previous.assignee||'Unassigned')+' → '+(issue.assignee||'Unassigned');
  }else if(creating||mode==='triage'){
    const title=required(fields.title,'Enter a valid title (up to 160 characters).');
    const description=required(fields.description,'Enter a valid description (up to 12000 characters).');
    const area=required(fields.custom_area??fields.area,'Enter a valid work area (up to 60 characters).');
    if(!priorities.includes(fields.priority))throw Error('Choose a listed priority.');
    if(issue.sample && (title!==issue.title||description!==issue.description||area!==issue.area))issue.sample=false;
    Object.assign(issue,{title,description,area,priority:fields.priority,
      due_date:fields.due_date||null,due_time:fields.due_time||null});
    if(!creating){
      kind='triage';
      // The same lines the server records, with the replaced description last.
      const changes=[], due=row=>[row.due_date,row.due_time].filter(Boolean).join(' ')||'None';
      const record=(name,before,after)=>{if(before!==after)changes.push(name+': '+before+' → '+after);};
      record('Title',previous.title,title);
      record('Priority',previous.priority,issue.priority);
      record('Assignee',previous.assignee||'Unassigned',issue.assignee||'Unassigned');
      record('Work area',previous.area,area);
      record('Due by',due(previous),due(issue));
      if(description!==previous.description)changes.push(descriptionMarker+previous.description);
      if(!changes.length&&!files.length)return previous;
      comment=changes.join('\n');
    }
  }else if(mode==='comment'){
    target=fields.target?Number(fields.target):null;
    const post=target===null?null:issue.history.find(event=>event.version===target);
    if(target!==null){
      const access=commentAccess(post,guest,now);
      if(!(fields.remove?access.remove:access.edit))
        throw Error(fields.remove?'Authors can delete their comments for 15 minutes. Ask an administrator for help.':'Issue unavailable.');
      kind=fields.remove?'comment-delete':'comment-edit';
      if(fields.remove)comment=access.reason?required(fields.reason,'Enter a valid deletion reason (up to 500 characters).'):null;
    }else kind='comment';
    if(kind!=='comment-delete'){
      comment=required(fields.comment,'Enter a valid comment (up to 4000 characters).');
      if(post?.comment===comment)return previous;
    }
  }else if(mode==='delete-issue'){
    kind='deletion';issue.status='Closed';
    comment='This issue does not need a fix because it was deleted by '+guest.name+'.';
  }else if(mode==='update'||mode==='due-update'){
    if(fields.status!==issue.status&&!choices.includes(fields.status))throw Error('Unknown status.');
    const restrictions=statusRestrictions(handoffSubject(previous,issue.assignee_id,guest.id),fields.status,{id:guest.id,admin:true});
    const refusal=handoffRefusal(restrictions,statusRules(state.areaSettings));
    if(refusal)throw Error(workflowText(refusal,state.areaSettings));
    comment=fields.comment?.trim()||'';
    const previousBuild=issue.fixed_in_build_version??null;
    if(fields.status==='Fixed'){
      if(issue.status!=='Fixed'&&!comment)throw Error('Explain how the issue was fixed or what caused it.');
      // As on the server, an update without the build field keeps the current build.
      if(issue.status!=='Fixed'||Object.hasOwn(fields,'fixed_in_build_version'))
        issue.fixed_in_build_version=fields.fixed_in_build_version?.trim()||null;
    }
    if(issue.status===fields.status)kind=(issue.fixed_in_build_version??null)!==previousBuild?'build':'evidence';
    if(['Fixed','Closed'].includes(issue.status)&&!['Fixed','Closed'].includes(fields.status))issue.reopened=now;
    issue.status=fields.status;
  }else throw Error('Unsupported issue operation.');
  const problem=selectionError(files);
  if(problem)throw Error(problem);
  const handoff=mode==='update'&&issue.assignee_id!==previous.assignee_id
    ? assignmentEvent(previous,guest.id,issue.assignee,issue.status):null;
  issue.version+=handoff?2:1;issue.updated=now;
  const eventVersion=handoff?.version===issue.version?issue.version-1:issue.version;
  const reserveName=attachmentNames(issue.files);
  issue.files=[...issue.files,...files.map((blob,n)=>({
    id:eventVersion+'-'+n,name:reserveName(blob.name),type:blob.type,blob,event_version:eventVersion,
  }))];
  const actor={issue_id:issue.id,actor:guest.name,actor_id:guest.id,created:now};
  const entries=[{...actor,version:eventVersion,status:issue.status,
    ...(target?{comment_version:target}:{}),
    kind,comment,fixed_in_build_version:fields.status==='Fixed'&&kind!=='evidence'?issue.fixed_in_build_version:null}];
  if(handoff)entries.push({...actor,...handoff});
  issue.history=commentHistory([...entries.sort((a,b)=>b.version-a.version),...issue.history]);
  if(kind==='comment-delete'){
    const post=previous.history.find(event=>event.version===target);
    issue.history.find(event=>event.version===target).editTimes=commentEditTimes(post);
  }
  if(creating)state.lastNumber=issue.id;
  return keep(state,issue,now);
}
function keep(state,issue,now){
  // Reassess edited text, but don't extend the deadline for another low-quality edit or status change.
  issue.expiresAt=temporaryReport(issue)?issue.expiresAt??now+3*day:null;
  state.changes=[issue,...state.changes.filter(i=>i.id!==issue.id)];
  return issue;
}

// Link two demo issues, or remove their link, and record it in both histories like the server.
export function linkDemoIssue(state,{id,version,other,relation,remove=false,issueKey},now=Date.now()){
  const find=number=>demoIssues(state,now).issues.find(i=>i.id===number);
  const issue=find(id), linked=find(other);
  if(!issue)throw Object.assign(Error('Issue unavailable.'),{status:404});
  if(issue.version!==version)throw Object.assign(Error('This issue changed. Reopen it to get the latest version.'),{status:409});
  if(!linked)throw Error('Choose an issue in this project.');
  if(id===other)throw Error('An issue cannot be linked to itself.');
  state.links??=[];
  const at=state.links.findIndex(link=>link.source===Math.min(id,other)&&link.target===Math.max(id,other));
  let link;
  if(remove){
    if(at<0)throw Error('These issues are not linked.');
    [link]=state.links.splice(at,1);
  }else{
    if(!isRelation(relation))throw Error('Choose how the issues are related.');
    if(at>=0)throw Error('These issues are already linked. Remove that link first.');
    if(Math.max(issue.links.length,linked.links.length)>=maxLinks)throw Error('An issue can have up to 50 linked issues.');
    link=storedLink(id,other,relation);
    state.links.push(link);
  }
  for(const [row,related] of [[linked,id],[issue,other]]){
    const saved={...row,version:row.version+1,updated:now};
    saved.history=commentHistory([{issue_id:row.id,version:saved.version,actor:guest.name,actor_id:guest.id,status:row.status,
      created:now,kind:'triage',comment:linkNote(relationFrom(row.id,link),issueKey(related),remove),fixed_in_build_version:null},...row.history]);
    keep(state,saved,now);
  }
  return find(id);
}

export function saveDemoView(state,fields){
  const name=required(fields.name,'Enter a valid view name (up to 60 characters).'), view=issueView(fields.view);
  if(name.length>viewNameLimit)throw Error('Enter a valid view name (up to 60 characters).');
  if(!view)throw Error('This view has a filter that cannot be saved.');
  const views=state.views??=[], same=views.find(saved=>saved.name.toLowerCase()===name.toLowerCase());
  if(same)return Object.assign(same,{name,view});
  if(views.length>=maxViews)throw Error('You can keep up to 30 saved views. Delete one before saving another.');
  const saved={id:state.lastView=(state.lastView??0)+1,name,view};
  views.push(saved);
  views.sort((a,b)=>a.name.localeCompare(b.name));
  return saved;
}

export function demoHealth(state,issues,now=Date.now()){
  const blocked=new Set(state.members.filter(m=>m.blocked).map(m=>m.id));
  const items=[];
  for(const i of issues){
    if(i.status==='Closed')continue;
    const age=Math.floor((now-(i.reopened??i.created))/day);
    const unresolvedAgeDays=i.status!=='Fixed'&&age>=state.unresolvedDays?age:null;
    const inactiveAssignee=blocked.has(i.assignee_id),inactiveReporter=blocked.has(i.reporter_id);
    if(inactiveAssignee||inactiveReporter||unresolvedAgeDays!==null)
      items.push({...i,inactiveAssignee,inactiveReporter,unresolvedAgeDays});
  }
  const days=Math.floor(Date.parse(state.deadline)/day)-Math.floor(now/day);
  return {items,unresolvedDays:state.unresolvedDays,deadlineNotice:days>0?{days,deadline:state.deadline}:null};
}

export function editDemoMember(state,mode,id,fields){
  if(mode==='add-member'){
    const name=required(fields.name,'Enter a valid name (up to 60 characters).');
    const nextId=Math.max(...state.members.map(m=>m.id))+1;
    let email=fields.email?.trim().toLowerCase();
    if(!email){
      let number=nextId;
      do{email='member'+number+++'@example.test';}while(state.members.some(m=>m.email===email));
    }
    if(state.members.some(m=>m.email===email||m.name.toLowerCase()===name.toLowerCase()))throw Error('This name or email is already in use.');
    state.members.push({id:nextId,name,email,role:'reporter',assignment_roles:[]});
    return;
  }
  const member=state.members.find(m=>m.id===id);
  if(!member||id===guest.id)throw Error('Choose a project member.');
  if(mode==='block' && member.role==='reporter')member.blocked=fields.blocked??!member.blocked;
  else if(mode==='promote'){
    if(member.blocked||member.role!=='reporter'||state.members.filter(m=>m.role==='project-admin').length>=projectAdminLimit)throw Error('Choose an approved, active reporter.');
    member.role='project-admin';
  }else if(mode==='demote')member.role='reporter';
  else throw Error('Choose an approved, active reporter.');
}

export function createDemoToken(state,fields,now=Date.now()){
  const name=required(fields.name,'Enter a valid token name (up to 80 characters).');
  if(state.tokens.filter(t=>t.expires>now).length>=20)throw Error('You can keep up to 20 active API access tokens. Revoke one or wait for it to expire.');
  const expires=fields.expiryMode==='date'?Date.parse(fields.expiry_date+'T23:59:59.999Z'):now+Number(fields.validity_days)*day;
  if(!(expires>now&&expires<now+366*day))throw Error('Choose a valid expiry date.');
  const token={id:++state.lastToken,name,created:now,expires,last_used:null};
  state.tokens.unshift(token);
  // Deliberately incompatible with the live API's bearer format. The example value isn't saved.
  return {...token,access_token:'demo_only_'+crypto.randomUUID()};
}

// Mirror the two documented reads using only public response fields. Leave out local File
// objects, retention metadata, email addresses and any other data the live API omits.
export function demoRequest(state,{token,endpoint},now=Date.now()){
  const current=state.tokens.find(item=>item.id===Number(token)&&item.expires>now);
  if(!current)throw Error('Refresh API access and choose a token.');
  current.last_used=now;
  if(endpoint==='assignees')return state.members.filter(m=>!m.blocked)
    .map(({id,name,assignment_roles})=>({id,name,assignment_roles}))
    .sort((a,b)=>a.name.localeCompare(b.name));
  const open=demoIssues(state,now).issues.filter(i=>i.status==='Open').sort((a,b)=>b.id-a.id);
  const columns=['id','title','description','priority','area','status','reporter_id','created','updated',
    'version','reporter','assignee_id','assignee','due_date','due_time','build_version','fixed_in_build_version','web_commit','api_commit'];
  return {items:open.slice(0,3).map(i=>({...Object.fromEntries(columns.map(key=>[key,i[key]??null])),attachment_count:i.files.length})),
    nextBefore:open.length>3?open[2].id:null};
}

export function editDemoSettings(state,mode,fields,roles=[]){
  const settings=state.areaSettings;
  if(mode==='member-roles'){
    const member=state.members.find(u=>u.id===Number(fields.member));
    if(!member)throw Error('Choose a project member.');
    const custom=fields.custom_roles.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    const names=[...new Set([...roles,...custom])];
    if(names.length>24)throw Error('Choose up to 24 assignment roles.');
    if(names.some(s=>s.length>60))throw Error('Enter a valid assignment role (up to 60 characters).');
    member.assignment_roles=names;
    return member;
  }
  if(mode==='workspace-settings'){
    state.name=required(fields.name,'Enter a valid project name (up to 80 characters).');
    state.unresolvedDays=Number(fields.unresolvedDays);
    state.deadline=fields.deadline;
    return;
  }
  if(fields.revision!=null&&Number(fields.revision)!==settings.revision)
    throw Object.assign(Error('Work areas changed. Reopen Project settings to load the latest list.'),{status:409});
  if(mode==='work-areas'){
    const lines=fields.workAreas.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    if(lines.length>100)throw Error('Choose up to 100 work areas.');
    if(lines.some(s=>s.length>60))throw Error('Enter a valid work area (up to 60 characters).');
    settings.projectType=required(fields.typePreset||fields.customType,'Enter a valid project type (up to 60 characters).');
    settings.workAreas=[...new Set(['General',...lines])];
  }else if(mode==='issue-workflow'){
    const list=fields.statuses?.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)??settings.statuses??states;
    const label=fields.resolutionLabel===undefined?settings.resolutionLabel:fields.resolutionLabel;
    if(label&&!resolutionLabels.includes(label))throw Error('Choose Fixed, Completed or the project default.');
    const canonical=list.map(statusKey);
    const rules={assigneeRule:Boolean(fields.assigneeRule),reporterRule:Boolean(fields.reporterRule)};
    const error=statusListError(canonical,rules);
    if(error)throw Error(workflowText(error,{...settings,resolutionLabel:label||null}));
    settings.resolutionLabel=label||null;
    settings.statuses=canonical;
    Object.assign(settings,rules,{handoffRule:rules.assigneeRule||rules.reporterRule});
  }
  settings.revision++;
  return settings;
}
