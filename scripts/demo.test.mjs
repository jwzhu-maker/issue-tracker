import assert from 'node:assert/strict';
import {demoWork} from '../public/issue-work.js';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {
  cleanDemo, createDemoToken, demoHealth, demoIssues, demoRequest, editDemoIssue, editDemoMember,
  editDemoSettings, guest, newDemo, sampleMedia, temporaryReport,
} from '../public/demo.js';

const now=Date.UTC(2026,10,25,12), day=86400000;
const fields={title:'Checkout total omits tax',area:'Checkout',priority:'High',assignee_id:String(guest.id),
  description:'Add an item in California. The subtotal and total match even though the receipt shows $5 in tax.'};
const submit=(state,values={},at=now,files=[])=>editDemoIssue(state,{mode:'new',fields:{...fields,...values},files},at);
const change=(state,issue,mode,fields,at=now)=>editDemoIssue(state,{mode,id:issue.id,version:issue.version,fields},at);

test('demo reports keep the selected initial status and reject resolved stages',()=>{
  const state=newDemo(now),status='Needs clarification';
  const issue=submit(state,{status,assignee_id:'4'});
  assert.equal(issue.status,status);
  assert.equal(issue.assignee_id,4);
  assert.equal(issue.history[0].status,status);
  assert.throws(()=>submit(state,{status:'Fixed'}),/active project status/);
});

test('the demo saves a handoff with its status or keeps both unchanged',()=>{
  const state=newDemo(now);
  state.areaSettings.handoffRule=true;
  const issue=submit(state,{assignee_id:''});
  const taken=change(state,issue,'update',{status:'In progress',assignee_id:String(guest.id)});
  assert.equal(taken.assignee_id,guest.id);
  assert.equal(taken.version,3);
  const fix={status:'Fixed',assignee_id:'4'};
  assert.throws(()=>change(state,taken,'update',fix),/Explain/);
  assert.equal(state.changes[0].assignee_id,guest.id);
  const fixed=change(state,taken,'update',{...fix,comment:'Corrected the total'});
  assert.equal(fixed.assignee_id,4);
  assert.deepEqual(fixed.history.map(e=>[e.version,e.kind,e.status]),[
    [5,'triage','Fixed'],[4,'status','Fixed'],[3,'status','In progress'],[2,'triage','Open'],[1,'status','Open']]);
});

test('fictional team, guest lists, media and histories cover the initial sample',()=>{
  const state=newDemo(now),{issues,events}=demoIssues(state,now);
  assert.equal(issues.length,61);
  assert.ok(issues.some(i=>i.assignee_id===guest.id));
  assert.ok(issues.some(i=>i.reporter_id===guest.id));
  assert.equal(state.members.length,new Set(state.members.map(u=>u.id)).size);
  for(const issue of issues){
    assert.equal(state.members.find(m=>m.id===issue.reporter_id).name,issue.reporter);
    if(issue.assignee_id)assert.equal(state.members.find(m=>m.id===issue.assignee_id).name,issue.assignee);
    assert.equal(events.filter(e=>e.issue_id===issue.id).length,issue.version);
    assert.deepEqual(issue.files.map(f=>f.name),sampleMedia[issue.id]??[]);
    assert.ok(issue.files.every(f=>issue.history.some(e=>e.version===f.event_version)));
    assert.equal(temporaryReport(issue),false,issue.title);
  }
  assert.equal(state.changes.length,0);
});

test('temporary demo reports expire at 72 hours with evidence and comments, without reusing numbers',()=>{
  const state=newDemo(now);
  const image=new File(['data'],'proof.png',{type:'image/png'});
  const brief=submit(state,{title:'test',description:'aaa'},now,[image]);
  assert.equal(brief.files[0].blob,image);
  assert.equal(brief.files[0].event_version,1);
  assert.equal(brief.expiresAt,now+3*day);
  const updated=change(state,brief,'comment',{comment:'Another test'},now+2*day);
  assert.equal(updated.expiresAt,brief.expiresAt);
  const abusive=submit(state,{description:'The error says you are an idiot and to go die.'});
  assert.equal(abusive.expiresAt,brief.expiresAt);
  const good=submit(state,{},now+day,[image]);
  assert.equal(good.expiresAt,null);
  assert.equal(cleanDemo(state,now+3*day-1),false);
  assert.equal(cleanDemo(state,now+3*day),true);
  assert.deepEqual(state.changes,[good]);
  assert.equal(cleanDemo(state,now+3650*day),false);
  const {issues,events}=demoIssues(state,now+3650*day);
  assert.equal(issues.length,62);
  assert.ok(issues.find(i=>i.id===good.id).files[0].blob);
  assert.ok(!events.some(e=>[brief.id,abusive.id].includes(e.issue_id)));
  const last=submit(state,{title:'demo'},now+3650*day);
  cleanDemo(state,last.expiresAt);
  assert.equal(submit(state,{},last.expiresAt).id,last.id+1);
});

test('reviewing the report again after an edit can clear or set its expiry',()=>{
  const state=newDemo(now);
  const brief=submit(state,{description:'test'});
  const corrected=change(state,brief,'triage',fields,now+day);
  assert.equal(corrected.expiresAt,null);
  const abusive=change(state,corrected,'comment',{comment:'You are a MORON.'},now+2*day);
  assert.equal(abusive.expiresAt,now+5*day);
  const seed=demoIssues(state,now).issues.find(i=>i.id===61);
  const edited=change(state,seed,'triage',{...fields,title:'...'},now+2*day);
  assert.equal(edited.expiresAt,abusive.expiresAt);
  assert.equal(cleanDemo(state,edited.expiresAt),true);
  const all=demoIssues(state,edited.expiresAt).issues;
  assert.equal(all.length,61);
  assert.equal(all[0].title,seed.title);
  assert.deepEqual(all[0].files,seed.files);
});

test('report quality checks catch placeholders and spam and accept detailed reports in multiple scripts',()=>{
  for(const [title,description] of [
    ['TEST TEST 123','Foo bar foo bar foo bar'],
    ['1234567890','There is a problem with the latest receipt'],
    ['     ',fields.description],
    ['Something is broken','Something is broken'],
    ['Button fails','aaaaaaaaaaaaaaaaaaaaaaa'],
    ['Button fails','sample123 test test test123'],
    ['Button fails','broken broken broken broken broken'],
    ['Button fails','qazwsxedcqazwsxedcqazwsxedc'],
    ['Download broken','More info at https://example.test/broken-link'],
    ['Limited time offer','Buy now and get free money at https://example.test'],
    ['按钮不可用','请去死，购物车页面的按钮无法提交订单。'],
  ])assert.ok(temporaryReport({title,description}),title);
  for(const [title,description] of [
    ['按钮不可用','登录后，点击购物车中的付款按钮无响应。'],
    ['決済に失敗','再読み込みするとクレジットカード決済に失敗する。'],
    ['فشل الدفع','تتوقف الصفحة عند الضغط على زر إتمام الدفع.'],
    ['Sign-in fails','Using the reset link on Android returns HTTP 500.'],
    ['Tax','The price includes sales tax on the invoice twice after checkout.'],
    ['Preis fehlt','Nach dem Laden verschwindet der Preis im Warenkorb.'],
    // Ordinary words that merely contain an insult are not abuse.
    ['Shiitake image fails to load','Open the recipe page on mobile and the hero image never loads.'],
    ['Buy now button does nothing','Tapping Buy now on the product page leaves the cart empty.'],
    ['点进去死机','点击购物车后进入页面，应用立即死机并退出。'],
  ])assert.equal(temporaryReport({title,description}),false,title);
});

test('issue actions respect version, assignment, workflow, comments and health settings',()=>{
  const state=newDemo(now);
  editDemoSettings(state,'issue-workflow',{reporterRule:'on'});
  assert.equal(state.areaSettings.assigneeRule,false);
  assert.equal(state.areaSettings.reporterRule,true);
  editDemoSettings(state,'workspace-settings',{name:'Sales',deadline:'2026-12-01',unresolvedDays:'2'});
  const open=submit(state,{assignee_id:'1'});
  assert.throws(()=>change(state,open,'update',{status:'Closed'}),/must be Fixed/);
  editDemoMember(state,'block',1,{});
  assert.throws(()=>submit(state,{assignee_id:'1'}),/active workspace member/);
  const health=demoHealth(state,[open],now+2*day);
  assert.equal(health.items[0].inactiveAssignee,true);
  assert.equal(health.items[0].unresolvedAgeDays,2);
  assert.equal(health.deadlineNotice.days,4);
  const mine=change(state,open,'triage',fields);
  assert.throws(()=>change(state,open,'comment',{comment:'Stale'}),/issue changed/i);
  assert.throws(()=>change(state,mine,'update',{status:'Fixed'}),/Explain/);
  const fixed=change(state,mine,'due-update',{status:'Fixed',comment:'Added tax to the total.',fixed_in_build_version:'v2'});
  assert.equal(fixed.history[0].fixed_in_build_version,'v2');
  // As on the server, changing a Fixed issue's build is recorded as a build change.
  const rebuilt=change(state,fixed,'update',{status:'Fixed',fixed_in_build_version:'v3'});
  assert.deepEqual([rebuilt.history[0].kind,rebuilt.history[0].fixed_in_build_version],['build','v3']);
  const closed=change(state,rebuilt,'update',{status:'Closed'});
  assert.deepEqual(demoHealth(state,[closed],now+10*day).items,[]);
  const reopened=change(state,closed,'update',{status:'Open'},now+10*day);
  assert.deepEqual(demoHealth(state,[reopened],now+10*day).items,[]);
  const deleted=change(state,reopened,'delete-issue',{},now+11*day);
  assert.equal(deleted.status,'Closed');
  assert.equal(deleted.history[0].kind,'deletion');
  assert.equal(deleted.version,7);
  assert.equal(state.changes.length,1);
});

test('a demo report without a build stores null, as the server does',()=>{
  assert.equal(submit(newDemo(now),{build_version:'  '}).build_version,null);
});

test('demo administration stays within each copy and never stores a working bearer token',()=>{
  const a=newDemo(now),b=newDemo(now);
  editDemoMember(a,'add-member',null,{name:'New colleague',email:'Example@example.test'});
  const member=a.members.at(-1);
  assert.equal(member.email,'example@example.test');
  assert.notEqual(member.id,guest.id);
  editDemoMember(a,'promote',member.id,{});
  assert.equal(member.role,'project-admin');
  editDemoSettings(a,'member-roles',{member:String(member.id),custom_roles:'Mobile\nMobile'},['Developer']);
  assert.deepEqual(member.assignment_roles,['Developer','Mobile']);
  editDemoSettings(a,'work-areas',{typePreset:'Construction',workAreas:'Floor 1\nFloor 2'});
  assert.deepEqual(a.areaSettings.workAreas,['General','Floor 1','Floor 2']);
  const token=createDemoToken(a,{name:'Build log',validity_days:'7'},now);
  assert.match(token.access_token,/^demo_only_/);
  assert.equal(token.expires,now+7*day);
  assert.equal(a.tokens[0].access_token,undefined);
  assert.deepEqual(b,newDemo(now));
});

test('the API simulator reflects edits and exposes only the documented sample data',()=>{
  const state=newDemo(now);
  const issue=submit(state,{},now,[new File(['local only'],'proof.txt')]);
  const request={endpoint:'issues',token:'1'};
  const result=demoRequest(state,request,now);
  assert.equal(state.tokens[0].last_used,now);
  assert.equal(result.items[0].id,issue.id);
  assert.equal(result.items[0].attachment_count,1);
  assert.equal(result.items.length,3);
  assert.equal(result.nextBefore,result.items[2].id);
  assert.ok(result.items.every(i=>i.status==='Open'));
  assert.doesNotMatch(JSON.stringify(result),/proof|expiresAt|history|files/);
  change(state,issue,'update',{status:'In progress'});
  assert.ok(!demoRequest(state,request,now).items.some(i=>i.id===issue.id));
  editDemoMember(state,'block',1,{blocked:true});
  const active=demoRequest(state,{...request,endpoint:'assignees'},now);
  assert.ok(active.length>0 && active.every(u=>u.id!==1 && !u.email));
  assert.throws(()=>demoRequest(state,request,now+28*day),/choose a token/);
  state.tokens=[];
  createDemoToken(state,{name:'Replacement',validity_days:'7'},now);
  assert.throws(()=>demoRequest(state,request,now),/choose a token/);
});

test('every example attachment and the walkthrough are packaged as browser media',async()=>{
  for(const name of [...Object.values(sampleMedia).flat(),'report-issue.mp4']){
    const data=await readFile(new URL('../public/demo/'+name,import.meta.url));
    const isClip=name.endsWith('.mp4');
    assert.equal(isClip?data.toString('ascii',4,8):data.toString('ascii',8,12),isClip?'ftyp':'WEBP',name);
    if(isClip)assert.ok(data.indexOf('moov')<data.indexOf('mdat'),name+' must start playing before it finishes downloading');
  }
});

test('demo saves continue in memory after the browser closes the database',async()=>{
  let closed=false;
  const store={value:undefined};
  const db={close(){closed=true;},transaction(){
    if(closed)throw new DOMException('The database connection is closing.','InvalidStateError');
    const tx={objectStore:()=>({
      get(){const request={};queueMicrotask(()=>{request.result=store.value;request.onsuccess();queueMicrotask(()=>tx.oncomplete());});return request;},
      put(value){store.value=value;},
    })};
    return tx;
  }};
  globalThis.window={indexedDB:{open(){const request={result:db};queueMicrotask(()=>request.onsuccess());return request;}}};
  try{
    const {openDemo}=await import('../public/demo-storage.js');
    const demo=await openDemo();
    assert.equal(demo.persistent,true);
    // The browser closes the connection without telling the page (for example cleared site data).
    closed=true;
    await demo.run(state=>{state.marker=1;});
    assert.equal(demo.state.marker,1);
    assert.equal(demo.persistent,false);
    await demo.run(state=>{state.marker=2;});
    assert.equal(demo.state.marker,2);
  }finally{delete globalThis.window;}
});

test('demo revisions keep the original post and track description changes',()=>{
  const state=newDemo(now), created=submit(state);
  const initial=change(state,created,'comment',{comment:'Initial'});
  const updated=change(state,initial,'comment',{target:'2',comment:'Update'},now+day);
  assert.equal(updated.history[0].comment,'Update');
  assert.equal(updated.history[0].revisions[0].comment,'Initial');
  const removed=change(state,updated,'comment',{target:'2',remove:'1',reason:'Duplicate'},now+day);
  assert.equal(removed.history[0].comment,null);
  assert.equal(removed.history[0].deleted.reason,'Duplicate');
  assert.deepEqual(demoWork([removed],guest.id,{start:now+day})[0].workActions.map(a=>a.kind),
    ['comment-edit','comment-delete']);
  assert.equal(removed.history[0].revisions,undefined);
  const triaged=change(state,removed,'triage',{...fields,description:'New description'},now+day);
  assert.ok(triaged.history[0].comment.endsWith(fields.description));
});
