import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as settle} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import { attachmentField, enableAttachments } from '../public/attachments.js';

let serial=0;
function browser(t,path='/') {
  const dom=new JSDOM('<div id="tracker"></div>',{url:'https://tracker.test'+path});
  const {window}=dom;
  const {document}=window;
  window.scrollTo=()=>{};
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  // jsdom does not yet emit the browser's formdata event from this constructor.
  class FormData extends window.FormData {
    constructor(form) {
      super(form);
      if(form)form.dispatchEvent(Object.assign(new window.Event('formdata'),{formData:this}));
    }
  }
  const globals={window,document,location:window.location,FormData};
  const previous={};
  for(const [key,value] of Object.entries(globals)){previous[key]=globalThis[key];globalThis[key]=value;}
  const originalFetch=globalThis.fetch;
  t.after(()=>{
    dom.window.close();
    globalThis.fetch=originalFetch;
    for(const key of Object.keys(globals)){
      if(previous[key]===undefined) delete globalThis[key];else globalThis[key]=previous[key];
    }
  });
  const find=selector=>document.querySelector(selector);
  async function action(key){find('[data-action="'+key+'"]').click();await settle();}
  async function submit(){find('dialog form').requestSubmit();await settle();}
  const change=(el,value)=>{el.value=value;el.dispatchEvent(new window.Event('change',{bubbles:true}));};
  function drag(zone,type,files=[],types=['Files'],relatedTarget=null){
    const event=Object.assign(new window.Event(type,{bubbles:true,cancelable:true}),{dataTransfer:{files,types},relatedTarget});
    zone.dispatchEvent(event);return event;
  }
  return {window,document,find,action,change,submit,drag,FormData};
}

const tester={id:1,name:'Dev',email:'dev@example.invalid',role:'reporter',workspace:'mobile'};
const ticket={id:1,title:'Save failed',description:'Details',reporter:'Dev',reporter_id:1,area:'UI',priority:'High',status:'Open',created:1,updated:1,version:1};
async function app(t,path,user,onRequest=()=>undefined) {
  const ui=browser(t,path), calls=[];
  globalThis.fetch=async (path,options={})=>{
    const url=new URL(path,'https://tracker.test');
    const route=url.pathname.replace(/^\/api\/v2\//,''),method=options.method||'GET';
    calls.push({route,method,workspace:url.searchParams.get('workspace'),body:options.body});
    const defaults={session:{user,workspace:user?{name:'Mobile <QA>',code:user.workspace}:null},issues:[ticket],activity:[],workspaces:[],users:[],'admin/storage':null};
    const value=await onRequest(route,method,options.body) ?? defaults[route];
    assert.notEqual(value,undefined,'Unhandled test endpoint '+method+' '+route);
    return {ok:!value?.error,json:async()=>value};
  };
  await import('../public/tracker.js?test='+ ++serial);
  await settle();
  return {...ui,calls};
}

test('drop and picker append, reject invalid batches atomically, support removal, preserve focus and serialize only visible evidence',t=>{
  const {document,window,find,drag,FormData}=browser(t);
  document.body.innerHTML='<form><div id="resolution">'+attachmentField+'</div></form>';
  const form=find('form'), zone=find('label'), picker=find('input');
  enableAttachments(form);
  const file=name=>new window.File(['data'],name,{type:'text/plain'});
  const names=()=>new FormData(form).getAll('files').map(f=>f.name);
  assert.equal(drag(zone,'dragenter',[],['text/plain']).defaultPrevented,false);
  assert.equal(drag(zone,'dragover').dataTransfer.dropEffect,'copy');
  drag(zone,'dragleave',[],[],picker);assert.ok(zone.classList.contains('dragging'));
  drag(zone,'dragleave');assert.ok(!zone.classList.contains('dragging'));
  drag(zone,'drop',[file('a.txt'),file('<b>.log')]);
  assert.deepEqual(names(),['a.txt','<b>.log']);
  assert.equal(find('.attachment-list b'),null);
  Object.defineProperty(picker,'files',{value:[file('b.txt')]});
  picker.dispatchEvent(new window.Event('change'));
  assert.deepEqual(names(),['a.txt','<b>.log','b.txt']);
  drag(zone,'drop',Array(8).fill(file('c.txt')));
  assert.match(find('[role=alert]').textContent,/10 files/);
  assert.equal(names().length,3);
  find('#resolution').hidden=true;assert.deepEqual(names(),[]);find('#resolution').hidden=false;
  find('.attachment-list button').click();assert.deepEqual(names(),['<b>.log','b.txt']);
  assert.equal(document.activeElement.getAttribute('aria-label'),'Remove <b>.log');
  find('.attachment-list button').click();find('.attachment-list button').click();
  assert.equal(document.activeElement,picker);assert.deepEqual(names(),[]);
  assert.match(find('[role=status]').textContent,/0 attachments/);
});

for(const [path,field,admin] of [['/login','identity',false],['/admin','password',true]]){
  test('Enter submits the '+(admin?'administrator':'reporter')+' form exactly once with native validation',async t=>{
    const {find,window,calls}=await app(t,path,null,(route)=>route==='login'?{error:'Invalid credentials'}:undefined);
    const input=find('input[name='+field+']');
    const press=init=>input.dispatchEvent(new window.KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'Enter',...init}));
    press({});assert.equal(calls.filter(c=>c.route==='login').length,0);
    find('[name=identity]').value='Tester';find('[name=password]').value='test-only-password';
    for(const init of [{key:'a'},{isComposing:true},{keyCode:229},{repeat:true}]) press(init);
    assert.equal(calls.filter(c=>c.route==='login').length,0);
    press({});press({});await settle();
    const logins=calls.filter(c=>c.route==='login');
    assert.equal(logins.length,1);assert.equal(JSON.parse(logins[0].body).admin,admin);
    assert.match(find('[role=alert]').textContent,/Invalid credentials/);
    assert.equal(find('[type=submit]').disabled,false);
  });
}

test('reporters request access in the named workspace without entering it',async t=>{
  const {action,find,submit,calls}=await app(t,'/login?workspace=mobile',null,route=>route==='register'?{pending:true}:undefined);
  assert.equal(find('[data-action=nav-workspaces]'),null);
  await action('register');
  for(const [name,value] of Object.entries({name:'Dev',email:'a@b.test',password:'test-only-password'}))find('[name='+name+']').value=value;
  await submit();
  assert.match(find('.form-intro').textContent,/approve/);
  assert.equal(find('form').dataset.form,'login');
  assert.ok(calls.every(c=>c.workspace==='mobile'));
  assert.ok(!calls.some(c=>c.route==='issues'));
});

test('report submission includes multiple files, reports New and returns directly to the issue list',async t=>{
  const {action,find,submit,drag,window,calls}=await app(t,'/?workspace=mobile',tester,(route,method)=>route==='issues' && method==='POST'?{...ticket,id:2,status:'New'}:undefined);
  await action('new');
  find('[name=title]').value='Example';find('[name=description]').value='Details';
  drag(find('.attachment-drop'),'drop',[new window.File(['a'],'one.txt'),new window.File(['b'],'two.txt')]);
  await submit();
  const request=calls.find(c=>c.route==='issues' && c.method==='POST');
  assert.deepEqual(request.body.getAll('files').map(f=>f.name),['one.txt','two.txt']);
  assert.equal(find('dialog').open,false);assert.match(find('.toast').textContent,/MOBILE-002 reported as New/);
});

test('the UAT owner provisions a project and its first admin, and receives distinct shareable project links',async t=>{
  const directory=[];
  const {action,find,submit,calls}=await app(t,'/',{...tester,role:'admin',workspace:'uat'},(route,method,body)=>{
    if(route!=='workspaces')return;
    if(method==='POST'){const b=JSON.parse(body);directory.push({code:b.code,name:b.name});return directory[0];}
    return directory;
  });
  await action('nav-workspaces');await action('create-workspace');
  const values={name:'Orders & returns',code:'orders',adminName:'Project lead',adminEmail:'lead@example.invalid',adminPassword:'test-only-password'};
  for(const [key,value] of Object.entries(values))find('[name='+key+']').value=value;
  await submit();
  const post=calls.find(c=>c.route==='workspaces' && c.method==='POST');
  assert.deepEqual(JSON.parse(post.body),{name:values.name,code:'orders',admin:{name:values.adminName,email:values.adminEmail,password:values.adminPassword}});
  assert.equal(post.workspace,'uat');
  assert.ok(find('a[href="/projects/orders/login"]'));assert.ok(find('a[href="/projects/orders/admin"]'));
});

test('a project sub-admin sees only the project membership controls and approves a pending reporter',async t=>{
  const person={id:15,name:'Applicant',email:'applicant@example.invalid',role:'reporter',pending:true,blocked:false};
  const {action,find,calls,submit}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},(route,method)=>{
    if(route==='users')return [person];
    if(route==='admin/storage')return {databaseBytes:14,imageBytes:0,videoBytes:0,otherBytes:0,measuredAt:'2026-11-18'};
    if(route==='users/15' && method==='PATCH'){person.pending=false;return {ok:true};}
  });
  assert.equal(find('[data-action="nav-workspaces"]'),null);
  await action('nav-users');assert.match(find('tbody').textContent,/Pending approval/);
  assert.ok(find('a[href="/projects/mobile/login"]'));
  await action('invite-reporters');
  assert.equal(find('[aria-label="Project sign-in link"]').value,'https://tracker.test/projects/mobile/login');
  await action('dismiss');
  await action('approve-15');
  const approval=calls.find(c=>c.route==='users/15');
  assert.equal(approval.workspace,'mobile');assert.deepEqual(JSON.parse(approval.body),{approve:true});
  assert.match(find('tbody').textContent,/Active/);assert.equal(find('[data-action="approve-15"]'),null);
  await action('nav-api');assert.match(find('.docs').textContent,/POST \/api\/v2\/login\?workspace=mobile/);
  await action('switch-workspace');find('[name=code]').value='bad/code';await submit();
  assert.match(find('.form-error').textContent,/valid workspace code/);
});

test('a named project path selects the right workspace and sign-in role even with a conflicting query',async t=>{
  const {find,calls}=await app(t,'/projects/payroll/admin?workspace=uat',null);
  assert.equal(find('form').dataset.form,'admin');
  assert.ok(calls.every(call=>call.workspace==='payroll'));
});

test('the owner creation link prompts for the first administrator and proposes a project URL code',async t=>{
  const {find,window,submit,calls}=await app(t,'/admin?create=workspace',{...tester,role:'admin',workspace:'uat'});
  const name=find('[name=name]'),code=find('[name=code]');
  name.value='Customer Portal';name.dispatchEvent(new window.Event('input'));
  assert.equal(code.value,'customer-portal');
  code.value='portal';name.value='Customer Portal UAT';name.dispatchEvent(new window.Event('input'));
  assert.equal(code.value,'portal');
  await submit();
  assert.ok(find('[name=adminEmail]').required);
  assert.ok(!calls.some(c=>c.method==='POST'));
});

test('owner can manage project administrators from the directory',async t=>{
  const endpoint='workspaces/web/admins';
  const admin={name:'Lead',email:'lead@example.invalid',id:42,blocked:false};
  const {action,submit,find,calls}=await app(t,'/',{...tester,role:'admin',workspace:'uat'},(route,method)=>{
    if(route==='workspaces')return [{code:'web',name:'Web project'}];
    if(route===endpoint&&method==='GET')return [admin];
    if(route.startsWith(endpoint))return {ok:true};
  });
  await action('nav-workspaces');await action('admins-web');
  await action('admin-access-42');await submit();
  assert.ok(calls.some(c=>c.route===endpoint+'/42'&&JSON.parse(c.body).blocked===true));
  await action('admin-password-42');find('[name=password]').value='test-password-123';await submit();
  assert.ok(calls.some(c=>c.route===endpoint+'/42'&&JSON.parse(c.body).password==='test-password-123'));
  await action('add-project-admin');
  for(const [key,value] of Object.entries({name:'Second',email:'another@example.invalid',password:'test-password-456'}))find('[name='+key+']').value=value;
  await submit();assert.ok(calls.some(c=>c.route===endpoint&&c.method==='POST'));
});

for(const status of ['Fixed','Closed']){
  test('an already '+status+' ticket accepts more evidence, and switching to Open sends only the status/version JSON',async t=>{
    const {action,find,window,drag,submit,change,calls}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
      if(route==='issues/1')return method==='GET'?{...ticket,status,files:[],history:[]}:{error:'Keep test form open'};
    });
    await action('issue-1');
    assert.equal(find('[data-evidence]').hidden,false);assert.equal(find('[name=comment]').required,false);
    drag(find('.attachment-drop'),'drop',[new window.File(['proof'],'proof.log')]);
    await submit();
    assert.equal(calls.at(-1).body.get('status'),status);
    assert.equal(calls.at(-1).body.get('files').name,'proof.log');
    change(find('[name=status]'),'Open');await submit();
    assert.deepEqual(JSON.parse(calls.at(-1).body),{status:'Open',version:1});
  });
}

test('ticket shows the workspace name and scoped media, and resolution controls enforce a fix comment and retain evidence on retry',async t=>{
  const files=[['p','proof.png','image/png'],['v','clip.mp4','video/mp4'],['d','notes.txt','application/octet-stream']].map(([id,name,type])=>({id,name,type,event_version:1}));
  let saved=false;
  const {action,find,window,drag,submit,change,calls}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route!=='issues/1')return;
    if(method==='PATCH')return saved?{ok:true}:{error:'Try again'};
    return {...ticket,files,history:[{version:1,actor:'Dev',status:'New',created:1},{version:2,kind:'evidence',actor:'Dev',status:'Closed',created:2}]};
  });
  await action('issue-1');
  assert.equal(find('#dialog-title').textContent,'MOBILE-001 · Mobile <QA>');
  assert.equal(find('#dialog-title').children.length,0);
  assert.match(find('.media img').src,/\/api\/v2\/files\/p\?workspace=mobile/);
  assert.match(find('.media video').src,/\/api\/v2\/files\/v\?workspace=mobile/);
  assert.ok(find('.media a[download]'));assert.match(find('.history').textContent,/3 attachments/);
  assert.match(find('.history').textContent,/added resolution evidence/);
  const select=find('[name=status]'),note=find('[name=comment]'),panel=find('[data-evidence]');
  assert.ok(panel.hidden);change(select,'Fixed');assert.ok(!panel.hidden && note.required);
  await submit();assert.equal(calls.filter(c=>c.method==='PATCH').length,0);
  note.value='   ';await submit();assert.match(find('.form-error').textContent,/Explain/);
  note.value='Corrected validation';
  drag(find('.attachment-drop'),'drop',[new window.File(['trace'],'trace.log')]);
  change(select,'Open');assert.ok(panel.hidden && note.disabled);
  change(select,'Closed');assert.ok(!panel.hidden && note.disabled);
  change(select,'Fixed');await submit();
  const request=calls.find(c=>c.method==='PATCH');
  assert.equal(request.workspace,'mobile');assert.equal(request.body.get('version'),'1');
  assert.equal(request.body.get('comment'),'Corrected validation');
  assert.equal(request.body.get('files').name,'trace.log');assert.match(find('.form-error').textContent,/Try again/);
  saved=true;await submit();assert.match(find('.toast').textContent,/Status saved/);
});
