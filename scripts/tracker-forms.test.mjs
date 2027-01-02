import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {resolveObjectURL} from 'node:buffer';
import {once} from 'node:events';
import {Worker} from 'node:worker_threads';
import {readdirSync, readFileSync} from 'node:fs';
import test from 'node:test';
import {setImmediate as settle, setTimeout as delay} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {defaultProjectType, projectTemplates, templateAreas} from '../public/issue-options.js';
import { attachmentField, enableAttachments } from '../public/attachments.js';
import {hasTranslation, languages, requiredTranslationKeys} from '../public/i18n.js';
import {clarificationStatus, handoffMessages} from '../public/issue-workflow.js';
import {buildMarkdown} from './build-markdown.mjs';
import {buildKnowledgeDocuments} from './build-knowledge-documents.mjs';
import {verifyDocuments,sampleWorkbook,officeFile} from './verify-knowledge-documents.mjs';
import {buildDemoExport} from './build-demo-export.mjs';

await Promise.all([buildMarkdown('public'),buildKnowledgeDocuments('public')]);
const {renderMarkdown}=await import('../public/issue-markdown.js');
const {MarkdownIt}=await import('../public/vendor/markdown.js');
// Import once. Unique module URLs keep every closed jsdom window in Node's module cache.
const {mountTracker}=await import('../public/tracker.js');
const trackerCss=readFileSync(new URL('../public/tracker.css',import.meta.url),'utf8');
// Node 22 retains completed test hooks until the file finishes. Drop the
// callback after teardown so its closure can release the window and DOM.
function afterBrowserTest(t,cleanup){
  t.after(()=>{
    try { cleanup(); } finally { cleanup=null; }
  });
}

function browser(t,path='/',{build}={}) {
  // A build stamps the page's meta tags, as scripts/build-vercel.mjs and the Worker do.
  const head=build?`<meta name="build-commit" content="${build}"><meta name="build-time" content="2026-12-07T09:00:00.000Z">`:'';
  const dom=new JSDOM(head+'<div id="tracker"></div>',{url:'https://tracker.test'+path});
  const {window}=dom;
  const {document}=window;
  const style=document.createElement('style');style.textContent=trackerCss;document.head.append(style);
  window.scrollTo=()=>{};
  window.HTMLElement.prototype.scrollIntoView=function(){};
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  // jsdom does not yet emit the browser's formdata event from this constructor.
  class FormData extends window.FormData {
    constructor(form) {
      super(form);
      if(form)form.dispatchEvent(Object.assign(new window.Event('formdata'),{formData:this}));
    }
  }
  const globals={window,document,location:window.location,FormData,DOMParser:window.DOMParser};
  const previous={};
  for(const [key,value] of Object.entries(globals)){previous[key]=globalThis[key];globalThis[key]=value;}
  const originalFetch=globalThis.fetch;
  afterBrowserTest(t,()=>{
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
    const event=Object.assign(new window.Event(type,{bubbles:true,cancelable:true}),{dataTransfer:{files,types,setData(){}},relatedTarget});
    zone.dispatchEvent(event);return event;
  }
  return {window,document,find,action,change,submit,drag,FormData};
}

const tester={id:1,name:'Dev',email:'dev@example.invalid',role:'reporter',workspace:'mobile'};
const ticket={id:1,title:'Save failed',description:'Details',reporter:'Dev',reporter_id:1,area:'UI',priority:'High',status:'Open',created:1,updated:1,version:1};
async function app(t,path,user,onRequest=()=>undefined,page={}) {
  const ui=browser(t,path,page), calls=[];
  page.prepare?.(ui.window);
  globalThis.fetch=async (path,options={})=>{
    const url=new URL(path,'https://tracker.test');
    const route=url.pathname.replace(/^\/api\/v2\//,''),method=options.method||'GET';
    calls.push({route,method,search:url.search,workspace:url.searchParams.get('workspace'),format:url.searchParams.get('format'),includeReviews:url.searchParams.get('includeReviews'),before:url.searchParams.get('before'),body:options.body});
    const defaults={session:{user,workspace:{name:url.searchParams.get('workspace')==='uat'?'UAT workspace':user?'Mobile <QA>':url.searchParams.get('workspace'),code:url.searchParams.get('workspace')}},issues:[ticket],activity:[],'issue-worked':{items:[],next:null,total:0},workspaces:[],users:[],tokens:[],assignees:[],'work-areas':{workAreas:templateAreas(defaultProjectType)},'admin/site-storage':null};
    const value=await onRequest(route,method,options.body,url,options.headers) ?? defaults[route];
    assert.notEqual(value,undefined,'Unhandled test endpoint '+method+' '+route);
    if (value instanceof Response) return value;
    return {ok:!value?.error,status:value?.httpStatus??(value?.error?400:200),json:async()=>value};
  };
  // Requests in the order the app sent them; getUpload() returns the latest.
  const sent=[];
  ui.window.XMLHttpRequest=class {
    upload={};
    open(method,url){this.method=method;this.url=url;}
    async send(body){
      sent.push(this);
      try {
        const response=await fetch(this.url,{method:this.method,body});
        this.status=response.status;
        this.responseText=JSON.stringify(await response.json());
        this.onload();
      } catch {this.onerror();}
    }
  };
  mountTracker();
  await settle();
  return {...ui,calls,getUpload:()=>sent.at(-1)};
}

const deferred=()=>{
  let resolve,reject;
  const promise=new Promise((accept,fail)=>{resolve=accept;reject=fail;});
  return {promise,resolve,reject};
};

test('the overview gets totals, recent issues and due pages without requesting the full issue list',async t=>{
  const now=Date.now(),today=new Date(now).toISOString().slice(0,10);
  const overdue={...ticket,id:7,title:'First reminder',due_date:today};
  const another={...overdue,id:9,title:'Second reminder'};
  const {action,find,calls}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Open:695,Closed:310},priorityCounts:{High:500,Medium:300,Low:205},unresolvedWithoutDueDate:490,recent:[ticket],reported:[{created:now,n:61}],
      due:{items:[overdue],next:JSON.stringify([today,'',7])}};
    if(route==='issue-due'){
      assert.deepEqual(JSON.parse(url.searchParams.get('after')),[today,'',7]);
      return {items:[another],next:null};
    }
  });
  assert.deepEqual([...find('.project-summary').querySelectorAll('strong')].map(el=>el.textContent),['490','500','300','205']);
  assert.equal(find('[data-issue-total]').textContent,'1005');
  assert.equal(find('[data-action="filter-0"] strong').textContent,'695');
  assert.match(find('.recent').textContent,/Save failed/);
  assert.ok(find('[data-reported="61"]'));
  assert.match(find('dialog').textContent,/First reminder/);
  await action('go-to-due-issues');
  await action('more-due');
  assert.match(find('.due-panel').textContent,/Second reminder/);
  assert.equal(find('[data-action="more-due"]'),null);
  assert.deepEqual(calls.map(c=>c.route).filter(r=>['issues','issue-search','issue-due','dashboard'].includes(r)),['dashboard','issue-due']);
});

test('long due lists show five issues, expand into a scrolling area and collapse again',async t=>{
  const today=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
  const due=Array.from({length:7},(_,k)=>({...ticket,id:k+1,title:'Due '+(k+1),due_date:today}));
  const ui=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Open:7},recent:[],reported:[],due:{items:due,next:null}};
  });
  const {action,find,document}=ui,press=keyboard(ui);
  const ids=selector=>[...find(selector).querySelectorAll('[data-due-id]')].filter(row=>!row.hidden).map(row=>Number(row.dataset.dueId));
  // The sign-in reminder lists the first five and points to the rest.
  assert.deepEqual(ids('dialog'),[1,2,3,4,5]);
  await press('j');
  assert.equal(find('.due-modal .due-list').scrollTop,40);
  assert.equal(find('.due-modal').scrollTop,0);
  await press('ArrowUp');
  assert.equal(find('.due-modal .due-list').scrollTop,0);
  assert.match(find('dialog .due-modal-more').textContent,/2 more due issues are listed under Due issues/);
  await action('go-to-due-issues');
  assert.deepEqual(ids('[data-due-issues]'),[1,2,3,4,5]);
  assert.equal(find('.due-scroll').classList.contains('expanded'),false);
  assert.equal(find('[data-action="due-show-less"]'),null);
  await action('more-due-shown');
  assert.deepEqual(ids('[data-due-issues]'),[1,2,3,4,5,6,7]);
  assert.equal(find('.due-scroll').classList.contains('expanded'),true);
  assert.equal(find('[data-action="more-due-shown"]'),null);
  // A draft on a row past the first five survives collapsing and expanding again.
  const editor=find('[data-due-id="7"] [data-due-editor]');
  editor.open=true;editor.dispatchEvent(new document.defaultView.Event('toggle'));
  editor.querySelector('textarea[name="comment"]').value='Draft kept';
  await action('due-show-less');
  assert.deepEqual(ids('[data-due-issues]'),[1,2,3,4,5]);
  assert.equal(find('.due-scroll').classList.contains('expanded'),false);
  assert.equal(document.activeElement,find('#due-issues-title'));
  await action('more-due-shown');
  assert.equal(find('[data-due-id="7"] textarea[name="comment"]').value,'Draft kept');
});

test('the due reminder says more due issues wait when the server has another page',async t=>{
  const today=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
  const due=Array.from({length:3},(_,k)=>({...ticket,id:k+1,title:'Due '+(k+1),due_date:today}));
  const {find}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Open:3},recent:[],reported:[],due:{items:due,next:JSON.stringify([today,'',3])}};
  });
  assert.equal(find('dialog').querySelectorAll('[data-due-id]').length,3);
  assert.match(find('dialog .due-modal-more').textContent,/More due issues are listed under Due issues/);
});

test('recent issues uses the full local list when paging is off',async t=>{
  const rows=Array.from({length:6},(_,k)=>({...ticket,id:6-k}));
  const {action,find}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues')return rows;
    const issue=rows.find(row=>route==='issues/'+row.id);
    if(issue)return {...issue,files:[],history:[]};
  });
  await action('issue-2');
  await action('next-issue');
  assert.equal(find('.issue-navigation').dataset.current,'1');
  assert.equal(find('.issue-navigation [aria-live]').textContent,'6 / 6');
});

test('the recent issues preview keeps five rows and pages through older issues on demand',async t=>{
  const rows=Array.from({length:7},(_,k)=>({...ticket,id:7-k,created:12345}));
  const searches=[];
  const {find,action}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{Open:7},recent:rows.slice(0,5),reported:[],due:{items:[],next:null}};
    if(route==='issue-search'){
      searches.push(url.searchParams);
      return {items:rows.slice(5),next:null};
    }
    const issue=rows.find(row=>route==='issues/'+row.id);
    if(issue)return {...issue,files:[],history:[]};
  });
  const position=()=>find('.issue-navigation [aria-live]').textContent;
  await action('issue-3');
  assert.equal(position(),'5 / 7');
  assert.equal(searches.length,0);
  await action('next-issue');
  assert.equal(searches[0].get('after'),'[12345,3]');
  assert.equal(find('.issue-navigation').dataset.current,'2');
  assert.equal(position(),'6 / 7');
  await action('previous-issue');
  assert.equal(position(),'5 / 7');
  await action('next-issue');
  await action('next-issue');
  assert.equal(position(),'7 / 7');
  assert.ok(find('[data-action="next-issue"]').disabled);
  assert.equal(searches.length,1);
  assert.equal(find('[data-recent-issues]').querySelectorAll('.issue-link').length,5);
});

test('issue navigation counts every match and reads the next page past the loaded rows',async t=>{
  const page=(from,count)=>Array.from({length:count},(_,k)=>({...ticket,id:from-k,title:'Issue '+(from-k)}));
  const searches=[];
  const {find,window}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Open:120},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-areas')return {areas:[],nextArea:null};
    if(route==='issue-search'){
      searches.push(url.searchParams);
      return url.searchParams.has('after')?{items:page(70,50),next:'[1,21]'}:{items:page(120,50),next:'[1,71]',total:120};
    }
    if(route.startsWith('issues/')){const id=Number(route.slice(7));return {...ticket,id,title:'Issue '+id,history:[],files:[]};}
  });
  find('[data-action="nav-issues"]').click();await settle();
  assert.equal(find('.issue-filter-summary output').textContent,'Total issues 120');
  find('#results [data-action="issue-71"]').click();await settle();
  const nav=()=>find('#modal .issue-navigation');
  assert.equal(nav().querySelector('[aria-live]').textContent,'50 / 120');
  assert.equal(nav().querySelector('[data-action="next-issue"]').disabled,false);
  assert.equal(searches.length,1);
  find('[data-action="next-issue"]').click();
  await settle();await settle();
  assert.equal(searches.at(-1).get('after'),'[1,71]');
  assert.equal(find('.issue-filter-summary output').textContent,'Total issues 120');
  assert.equal(nav().dataset.current,'70');
  assert.equal(nav().querySelector('[aria-live]').textContent,'51 / 120');
  nav().querySelector('[data-action="previous-issue"]').dispatchEvent(new window.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));
  await settle();
  assert.equal(nav().dataset.current,'71');
});

test('issue navigation continues into rows a running page read appends after the issue opens',async t=>{
  const page=(from,count)=>Array.from({length:count},(_,k)=>({...ticket,id:from-k,title:'Issue '+(from-k)}));
  const searches=[], lastPage=deferred();
  const {find}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Open:100},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-areas')return {areas:[],nextArea:null};
    if(route==='issue-search'){
      searches.push(url.searchParams);
      return url.searchParams.has('after')?lastPage.promise:{items:page(100,50),next:'[1,51]',total:100};
    }
    if(route.startsWith('issues/')){const id=Number(route.slice(7));return {...ticket,id,title:'Issue '+id,history:[],files:[]};}
  });
  find('[data-action="nav-issues"]').click();await settle();
  find('[data-action="more-issues"]').click();await settle();
  find('#results [data-action="issue-51"]').click();await settle();
  lastPage.resolve({items:page(50,50),next:null});await settle();
  const nav=()=>find('#modal .issue-navigation');
  find('[data-action="next-issue"]').click();
  await settle();await settle();
  assert.equal(nav().dataset.current,'50');
  assert.equal(nav().querySelector('[aria-live]').textContent,'51 / 100');
  assert.equal(searches.length,2);
});

test('issue navigation asks about a draft typed while Next reads the next page',async t=>{
  const page=(from,count)=>Array.from({length:count},(_,k)=>({...ticket,id:from-k,title:'Issue '+(from-k)}));
  const nextPage=deferred();
  const {find,window}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Open:100},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-areas')return {areas:[],nextArea:null};
    if(route==='issue-search')return url.searchParams.has('after')?nextPage.promise:{items:page(100,50),next:'[1,51]',total:100};
    if(route.startsWith('issues/')){const id=Number(route.slice(7));return {...ticket,id,title:'Issue '+id,history:[],files:[]};}
  });
  const prompts=[];let discard=false;
  window.confirm=message=>{prompts.push(message);return discard;};
  find('[data-action="nav-issues"]').click();await settle();
  find('#results [data-action="issue-51"]').click();await settle();
  const nav=()=>find('#modal .issue-navigation');
  find('[data-action="next-issue"]').click();await settle();
  assert.equal(prompts.length,0);
  find('#modal [name=comment]').value='Typed while the page loads';
  nextPage.resolve({items:page(50,50),next:null});await settle();await settle();
  assert.equal(prompts.length,1);
  assert.match(prompts[0],/Discard unsaved changes/);
  assert.equal(nav().dataset.current,'51');
  assert.equal(find('#modal [name=comment]').value,'Typed while the page loads');
  assert.equal(nav().querySelector('[data-action="next-issue"]').disabled,false);
  discard=true;
  find('[data-action="next-issue"]').click();await settle();await settle();
  assert.equal(prompts.length,2);
  assert.equal(nav().dataset.current,'50');
});

test('issue navigation keeps its place when an edit removes the open issue from the results',async t=>{
  const page=(from,count)=>Array.from({length:count},(_,k)=>({...ticket,id:from-k,title:'Issue '+(from-k)}));
  const searches=[];
  let version=1;
  const {action,find,submit}=await app(t,'/?workspace=mobile',tester,(route,_method,body,url)=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Open:120},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-areas')return {areas:[],nextArea:null};
    if(route==='issue-search'){
      searches.push(url.searchParams);
      const after=url.searchParams.get('after');
      if(after==='[1,70]')return {items:page(69,10),next:null};
      // After the edit, issue 71 no longer matches: the first page ends at issue 70.
      return searches.length===1?{items:page(120,50),next:'[1,71]',total:120}:{items:[...page(120,49),...page(70,1)],next:'[1,70]',total:119};
    }
    if(route==='issues/71/comments'){
      version++;
      return {...ticket,id:71,title:'Issue 71',version,historyEntry:{actor:'Dev',kind:'comment',comment:JSON.parse(body).comment,status:'Open',version,created:1}};
    }
    if(route.startsWith('issues/')){const id=Number(route.slice(7));return {...ticket,id,title:'Issue '+id,version:id===71?version:1,history:[],files:[]};}
  });
  find('[data-action="nav-issues"]').click();await settle();
  find('#results [data-action="issue-71"]').click();await settle();
  await action('comment');find('[name=comment]').value='Checked';await submit();
  await settle();await settle();
  const nav=()=>find('#modal .issue-navigation');
  find('[data-action="next-issue"]').click();
  await settle();await settle();
  assert.equal(nav().dataset.current,'70');
  assert.equal(searches.length,2);
  find('[data-action="next-issue"]').click();
  await settle();await settle();
  assert.equal(searches.at(-1).get('after'),'[1,70]');
  assert.equal(nav().dataset.current,'69');
  assert.equal(nav().querySelector('[data-action="next-issue"]').disabled,false);
});

test('issue navigation keeps reading pages after an edit refreshes the list',async t=>{
  const page=(from,count)=>Array.from({length:count},(_,k)=>({...ticket,id:from-k,title:'Issue '+(from-k)}));
  const searches=[];
  let version=1;
  const {action,find,submit,document}=await app(t,'/?workspace=mobile',tester,(route,_method,body,url)=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Open:120},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-areas')return {areas:[],nextArea:null};
    if(route==='issue-search'){
      searches.push(url.searchParams);
      return url.searchParams.has('after')?{items:page(70,50),next:'[1,21]'}:{items:page(120,50),next:'[1,71]',total:120};
    }
    if(route==='issues/71/comments'){
      version++;
      return {...ticket,id:71,title:'Issue 71',version,historyEntry:{actor:'Dev',kind:'comment',comment:JSON.parse(body).comment,status:'Open',version,created:1}};
    }
    if(route.startsWith('issues/')){const id=Number(route.slice(7));return {...ticket,id,title:'Issue '+id,version:id===71?version:1,history:[],files:[]};}
  });
  find('[data-action="nav-issues"]').click();await settle();
  find('#results [data-action="issue-71"]').click();await settle();
  await action('comment');find('[name=comment]').value='Checked';await submit();
  await settle();await settle();
  // The edit read the first page again and replaced the list the issue was opened from.
  assert.equal(searches.length,2);
  const nav=()=>find('#modal .issue-navigation');
  assert.equal(nav().querySelector('[aria-live]').textContent,'50 / 120');
  find('[data-action="next-issue"]').click();
  await settle();await settle();
  assert.equal(searches.at(-1).get('after'),'[1,71]');
  assert.equal(nav().dataset.current,'70');
  await action('dismiss');
  assert.equal(document.activeElement,find('#results [data-action="issue-70"]'));
});

test('scrolling near Show more issues loads the next page without a click',async t=>{
  const observers=[];
  const searches=[];
  const {find,window}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Open:2},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-areas')return {areas:[],nextArea:null};
    if(route==='issue-search'){
      searches.push(url.searchParams);
      return url.searchParams.has('after')?{items:[{...ticket,id:1,title:'Older'}],next:null}:{items:[{...ticket,id:2,title:'Newer'}],next:'[1,2]',total:2};
    }
  });
  globalThis.IntersectionObserver=window.IntersectionObserver=class {
    constructor(callback){this.callback=callback;observers.push(this);}
    observe(target){this.target=target;}
    disconnect(){this.target=null;}
  };
  afterBrowserTest(t,()=>{delete globalThis.IntersectionObserver;});
  find('[data-action="nav-issues"]').click();await settle();
  const watcher=observers.findLast(o=>o.target);
  assert.equal(watcher.target.dataset.action,'more-issues');
  const firstRow=find('#results tbody tr');
  watcher.callback([{isIntersecting:true,target:watcher.target}]);
  await settle();
  assert.equal(searches.at(-1).get('after'),'[1,2]');
  assert.match(find('#results').textContent,/Newer[\s\S]*Older/);
  // The next page is appended: the rows already on screen are kept rather than rebuilt.
  assert.equal(find('#results tbody tr'),firstRow);
  assert.equal(find('#results tbody').rows.length,2);
  assert.equal(find('#results [data-action="more-issues"]'),null);
});

test('issue searches page on demand and discard responses from a previous filter',async t=>{
  const previous=deferred(),requests=[];
  const {action,find,window,calls}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Closed:105},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-areas')return {areas:['Web'],nextArea:null};
    if(route==='issue-search'){
      const params=url.searchParams;requests.push(params);
      if(requests.length===1)return previous.promise;
      if(params.has('after'))return {items:[{...ticket,id:8,title:'Second match'}],next:null};
      return {items:[{...ticket,id:7,title:'First match'}],next:'[1,7]',areas:['UI'],nextArea:'UI'};
    }
  });
  await action('metric-resolved');
  assert.equal(requests[0].get('status'),'Resolved');
  find('#assignment-options input[value=mine]').click();await settle();
  assert.equal(requests[1].get('assignment'),'mine');
  assert.match(find('#results').textContent,/First match/);
  previous.resolve({error:'Expired',httpStatus:401});await settle();
  assert.match(find('.profile').textContent,/Dev/);
  await action('more-issues');
  assert.equal(requests[2].get('after'),'[1,7]');
  assert.match(find('#results').textContent,/First match[\s\S]*Second match/);
  find('#status-filter').click();
  find('#status-options input[value="Open"]').click();await settle();
  const statuses=['Open','Fixed','Closed'];
  assert.deepEqual(requests.at(-1).getAll('status'),statuses);
  assert.equal(requests.at(-1).get('assignment'),'mine');
  assert.equal(requests.at(-1).has('after'),false);
  await action('more-issues');
  assert.deepEqual(requests.at(-1).getAll('status'),statuses);
  assert.equal(requests.at(-1).get('after'),'[1,7]');
  find('#priority-filter').click();
  find('#priority-options input[value="Low"]').click();
  find('#priority-options input[value="High"]').click();
  find('#work-area-filter').click();
  find('#work-area-options input[value="UI"]').click();await settle();
  const more=find('[data-more-areas]');
  more.focus();more.click();await settle();
  assert.deepEqual([...find('#work-area-options').querySelectorAll('input')].map(o=>o.value),['','UI','Web']);
  assert.ok(find('#work-area-options input[value="UI"]').checked);
  assert.equal(window.document.activeElement,find('#work-area-options input[value="Web"]'));
  window.document.activeElement.click();await settle();
  await action('more-issues');
  assert.deepEqual(requests.at(-1).getAll('area'),['UI','Web']);
  assert.deepEqual(requests.at(-1).getAll('priority'),['High','Low']);
  assert.deepEqual(requests.at(-1).getAll('status'),statuses);
  assert.equal(requests.at(-1).get('after'),'[1,7]');
  await action('nav-mine');
  assert.equal(requests.at(-1).get('mine'),'1');
  const query=find('#query');query.value='web';query.dispatchEvent(new window.Event('input',{bubbles:true}));
  await delay(220);
  assert.equal(requests.at(-1).get('q'),'web');assert.ok(requests.at(-1).getAll('areaAlias').includes('Web'));
  assert.equal(calls.some(c=>c.route==='issues'),false);
});

test('the workspace opens on the first issue page without waiting for older issues or the activity chart',async t=>{
  const older=deferred(),activity=deferred();
  const latest={...ticket,id:3,title:'Latest issue',created:3};
  const previous={...ticket,id:2,title:'Older issue',area:'Archive & storage',created:2};
  const {action,find,window}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='issues')return url.searchParams.has('before')?older.promise:{items:[latest],nextBefore:3};
    if(route==='activity')return activity.promise;
  });
  assert.match(find('.profile').textContent,/Dev/);
  assert.match(find('.recent').textContent,/Latest issue/);
  assert.match(find('[data-workspace-metrics]').textContent,/Loading remaining issues/);
  assert.equal(find('.metric-count'),null);
  assert.equal(find('.chart'),null);
  await action('nav-issues');
  const query=find('#query');
  query.value='Older';query.dispatchEvent(new window.Event('input',{bubbles:true}));
  assert.match(find('#results').textContent,/Loading remaining issues/);
  assert.doesNotMatch(find('#results').textContent,/No issues found/);
  older.resolve({items:[previous],nextBefore:null});await settle();
  assert.equal(find('#query'),query);
  assert.equal(query.value,'Older');
  assert.deepEqual([...find('#work-area-options').querySelectorAll('input')].map(o=>o.value),['','Archive & storage','UI']);
  assert.match(find('#results').textContent,/Older issue/);
  assert.equal(find('[data-issue-total]').textContent,'2');
  await action('nav-overview');
  assert.equal(find('.metric-count strong').textContent,'2');
  assert.equal(find('.chart'),null);
  activity.resolve([]);await settle();
  assert.ok(find('.chart'));
});

test('background issue and activity reads cannot restore account data or prompt sign-in after logout',async t=>{
  const older=deferred(),activity=deferred();
  const {action,find}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='issues')return url.searchParams.has('before')?older.promise:{items:[ticket],nextBefore:2};
    if(route==='activity')return activity.promise;
    if(route==='logout')return {ok:true};
  });
  await action('logout');
  older.resolve({items:[{...ticket,title:'Private issue'}],nextBefore:null});
  activity.resolve({error:'Sign in again',httpStatus:401});await settle();
  assert.match(find('.profile').textContent,/Guest user/);
  assert.doesNotMatch(find('#tracker').textContent,/Private issue/);
  assert.equal(find('dialog').open,false);
});

test('clicking an issue shows its summary before the detail request settles',async t=>{
  const read=deferred();
  const {action,find,calls}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues/1')return read.promise;
  });
  await action('nav-issues');
  find('#results [data-action="issue-1"]').click();
  const dialog=find('#modal'), close=find('#modal [data-action="dismiss"]');
  assert.ok(dialog.open);
  assert.equal(find('.details h3').textContent,ticket.title);
  assert.equal(find('.body-copy').textContent,ticket.description);
  assert.match(find('.details [role="status"]').textContent,/Loading/);
  assert.equal(find('.details form'),null);
  read.resolve({...ticket,title:'Updated title',version:2,status:'Fixed',
    files:[{id:'log',name:'run.log',type:'text/plain',event_version:2}],
    history:[{version:2,actor:'Dev',status:'Fixed',created:2}]});
  await settle();
  assert.equal(find('#modal [data-action="dismiss"]'),close);
  assert.equal(find('.details h3').textContent,'Updated title');
  assert.equal(find('.details [name=status]').value,'Fixed');
  assert.match(find('.history').textContent,/1 attachment/);
  assert.match(find('.media').textContent,/run.log/);
  assert.equal(calls.filter(c=>c.route==='issues/1').length,1);
});

test('the issues beside an open one are read ahead, shown at once and rechecked in the background',async t=>{
  const rows=[1,2,3].map(id=>({...ticket,id,title:'Issue '+id}));
  const reads={1:0,2:0,3:0}, rechecks={};
  const {find,change,calls}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues')return rows;
    const id=Number(route.match(/^issues\/(\d)$/)?.[1]);
    if(!id)return;
    reads[id]++;
    if(rechecks[id]&&reads[id]>1)return rechecks[id].promise;
    return {...rows[id-1],description:'Details '+id,files:[],history:[]};
  });
  find('[data-action="nav-issues"]').click();await settle();
  // Newest first: 3, 2, 1.
  find('#results [data-action="issue-2"]').click();await settle();
  assert.equal(find('.details .body-copy').textContent,'Details 2');
  assert.deepEqual(reads,{1:1,2:1,3:1});
  rechecks[1]=deferred();
  find('[data-action="next-issue"]').click();await settle();
  // The copy read ahead is complete at once: no loading notice, and the status form is ready.
  assert.equal(find('#modal .issue-navigation').dataset.current,'1');
  assert.equal(find('.details .body-copy').textContent,'Details 1');
  assert.equal(find('.details p[role="status"]'),null);
  assert.ok(find('.details form[data-form="update"]'));
  // It is still read again, and a newer version replaces it.
  assert.equal(reads[1],2);
  rechecks[1].resolve({...rows[0],title:'Issue 1 changed',description:'Details 1',version:2,status:'In progress',files:[],history:[]});
  await settle();
  assert.equal(find('.details h3').textContent,'Issue 1 changed');
  assert.equal(find('.details [name=status]').value,'In progress');
  // A status change in progress is never replaced by a recheck.
  rechecks[2]=deferred();
  find('[data-action="previous-issue"]').click();await settle();
  assert.equal(find('.details .body-copy').textContent,'Details 2');
  change(find('[name=status]'),'Fixed');
  find('[name=comment]').value='Draft fix note';
  rechecks[2].resolve({...rows[1],title:'Issue 2 changed',description:'Details 2',version:2,files:[],history:[]});
  await settle();
  assert.equal(find('.details h3').textContent,'Issue 2');
  assert.equal(find('[name=comment]').value,'Draft fix note');
  assert.ok(!calls.some(call=>call.method!=='GET'));
});

test('a reopened issue never shows a saved copy older than the list row',async t=>{
  let version=1;
  const read=deferred();
  const {find,window,document}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Open:1},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-areas')return {areas:[],nextArea:null};
    if(route==='issue-search')return {items:[{...ticket,version}],next:null,total:1,latestNumber:1,issueRevision:version};
    if(route==='issue-latest')return {latestNumber:1,issueRevision:version};
    if(route==='issues/1')return version===1?{...ticket,title:'Version 1',files:[],history:[]}:read.promise;
  });
  Object.defineProperty(document,'hidden',{value:false,configurable:true});
  find('[data-action="nav-issues"]').click();await settle();
  find('#results [data-action="issue-1"]').click();await settle();
  assert.equal(find('.details h3').textContent,'Version 1');
  find('[data-action="dismiss"]').click();await settle();
  // Another tester changes the issue, and the background check refreshes the list row.
  version=2;
  window.dispatchEvent(new window.Event('focus'));await settle();await settle();
  find('#results [data-action="issue-1"]').click();await settle();
  // The saved version 1 is not shown while version 2 is read.
  assert.match(find('.details p[role="status"]').textContent,/Loading/);
  read.resolve({...ticket,version:2,title:'Version 2',files:[],history:[]});await settle();
  assert.equal(find('.details h3').textContent,'Version 2');
});

test('a new search shows matching rows already read until the server answers',async t=>{
  const login={...ticket,id:2,title:'Login crash',created:2};
  const checkout={...ticket,id:1,title:'Checkout total'};
  const email={...ticket,id:3,title:'Receipt email',created:3};
  const searches=[];
  const {find,window}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Open:3},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-areas')return {areas:[],nextArea:null};
    if(route==='issue-search'){
      const request=deferred();
      searches.push({params:url.searchParams,request});
      return searches.length===1?{items:[login,checkout],next:null,total:2}:request.promise;
    }
  });
  find('[data-action="nav-issues"]').click();await settle();
  assert.match(find('#results').textContent,/Login crash[\s\S]*Checkout total/);
  const query=find('#query');
  query.value='checkout';query.dispatchEvent(new window.Event('input',{bubbles:true}));
  // Before the delayed request is even sent, the rows already read are filtered.
  assert.match(find('#results').textContent,/Checkout total/);
  assert.doesNotMatch(find('#results').textContent,/Login crash/);
  assert.match(find('#results [role="status"]').textContent,/Loading/);
  await delay(220);
  assert.equal(searches.at(-1).params.get('q'),'checkout');
  // The server searches every issue, including ones not loaded yet.
  searches.at(-1).request.resolve({items:[email,checkout],next:null,total:2});await settle();
  assert.match(find('#results').textContent,/Receipt email[\s\S]*Checkout total/);
  assert.equal(find('#results [role="status"]'),null);
  assert.equal(find('.issue-filter-summary output').textContent,'Total issues 2');
  // A failed search shows no stale preview, only the error and a retry.
  query.value='login';query.dispatchEvent(new window.Event('input',{bubbles:true}));
  assert.match(find('#results').textContent,/Login crash/);
  await delay(220);
  searches.at(-1).request.resolve({error:'Temporarily unavailable',httpStatus:503});await settle();
  assert.doesNotMatch(find('#results').textContent,/Login crash/);
  assert.match(find('#results').textContent,/Could not load all issues/);
});

test('an issue opened from loaded matches gains Next when the search results arrive',async t=>{
  const login={...ticket,id:2,title:'Login crash',created:2};
  const checkout={...ticket,id:1,title:'Checkout total'};
  const email={...ticket,id:3,title:'Checkout email',created:3};
  const searches=[];
  const {find,window}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Open:3},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-areas')return {areas:[],nextArea:null};
    if(route==='issue-search'){
      const request=deferred();
      searches.push(request);
      return searches.length===1?{items:[login,checkout],next:null,total:2}:request.promise;
    }
    if(route.startsWith('issues/')){const id=Number(route.slice(7));return {...[checkout,login,email][id-1],files:[],history:[]};}
  });
  find('[data-action="nav-issues"]').click();await settle();
  const query=find('#query');
  query.value='checkout';query.dispatchEvent(new window.Event('input',{bubbles:true}));
  find('#results [data-action="issue-1"]').click();await settle();
  const nav=()=>find('#modal .issue-navigation');
  assert.equal(nav().querySelector('[data-action="next-issue"]').disabled,true);
  await delay(220);
  searches.at(-1).resolve({items:[checkout,email],next:null,total:2});await settle();
  assert.equal(nav().querySelector('[data-action="next-issue"]').disabled,false);
  assert.equal(nav().querySelector('[aria-live]').textContent,'1 / 2');
  find('[data-action="next-issue"]').click();await settle();
  assert.equal(nav().dataset.current,'3');
  assert.equal(find('.details h3').textContent,'Checkout email');
});

test('a newer version seen in an earlier list still hides a saved copy after the search changes',async t=>{
  let version=1;
  const read=deferred(), searches=[];
  const {find,window,document}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Open:1},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-areas')return {areas:[],nextArea:null};
    if(route==='issue-search'){
      searches.push(url.searchParams);
      // The search typed below waits, so only the rows already seen can be shown.
      return url.searchParams.has('q')?new Promise(()=>{}):{items:[{...ticket,version}],next:null,total:1,latestNumber:1,issueRevision:version};
    }
    if(route==='issue-latest')return {latestNumber:1,issueRevision:version};
    if(route==='issues/1')return version===1?{...ticket,title:'Version 1',files:[],history:[]}:read.promise;
  });
  Object.defineProperty(document,'hidden',{value:false,configurable:true});
  find('[data-action="nav-issues"]').click();await settle();
  find('#results [data-action="issue-1"]').click();await settle();
  find('[data-action="dismiss"]').click();await settle();
  version=2;
  window.dispatchEvent(new window.Event('focus'));await settle();await settle();
  const query=find('#query');
  query.value='save';query.dispatchEvent(new window.Event('input',{bubbles:true}));
  find('#results [data-action="issue-1"]').click();await settle();
  assert.match(find('.details p[role="status"]').textContent,/Loading/);
  read.resolve({...ticket,version:2,title:'Version 2',files:[],history:[]});await settle();
  assert.equal(find('.details h3').textContent,'Version 2');
  // Let the delayed search request go out before the page closes.
  await delay(220);
  assert.equal(searches.at(-1).get('q'),'save');
});

test('an older recheck finishing after Reload issue cannot bring back the earlier version',async t=>{
  const late=deferred();
  let reads=0;
  const {find,change,window}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='issues')return [ticket];
    if(route==='issues/1'&&method==='GET'){
      reads++;
      if(reads===2)return late.promise;
      return reads===1?{...ticket,title:'Version 1',files:[],history:[]}:{...ticket,version:2,title:'Version 2',files:[],history:[]};
    }
    if(route==='issues/1'&&method==='PATCH')return {error:'This issue changed. Reload it and try again.',httpStatus:409};
  });
  find('[data-action="nav-issues"]').click();await settle();
  find('#results [data-action="issue-1"]').click();await settle();
  find('[data-action="dismiss"]').click();await settle();
  // Reopening shows the saved copy, and its recheck is slow.
  find('#results [data-action="issue-1"]').click();await settle();
  assert.equal(reads,2);
  change(find('[name=status]'),'In progress');
  find('form[data-form="update"]').requestSubmit();await settle();
  // Reloading keeps the status change, so there is nothing to ask about.
  const prompts=[];
  window.confirm=message=>{prompts.push(message);return true;};
  find('#modal [data-reload]').click();await settle();
  assert.equal(prompts.length,0);
  assert.equal(find('.details h3').textContent,'Version 2');
  assert.equal(find('[name=status]').value,'In progress');
  late.resolve({...ticket,title:'Version 1',files:[],history:[]});await settle();
  find('[data-action="dismiss"]').click();await settle();
  assert.equal(prompts.length,1);
  find('#results [data-action="issue-1"]').click();
  assert.equal(find('.details h3').textContent,'Version 2');
  await settle();
});

test('a read ahead older than a refreshed list row is replaced by a new read before it is shown',async t=>{
  let version=1;
  const ahead=deferred(), reads=[];
  const rows=()=>[{...ticket,id:2,title:'Issue 2',created:2},{...ticket,id:1,title:'Issue 1',version}];
  const {find,window,document}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Open:2},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-areas')return {areas:[],nextArea:null};
    if(route==='issue-search')return {items:rows(),next:null,total:2,latestNumber:2,issueRevision:version};
    if(route==='issue-latest')return {latestNumber:2,issueRevision:version};
    if(route==='issues/2')return {...rows()[0],files:[],history:[]};
    if(route==='issues/1'){reads.push(version);return reads.length===1?ahead.promise:{...rows()[1],title:'Version '+version,files:[],history:[]};}
  });
  Object.defineProperty(document,'hidden',{value:false,configurable:true});
  find('[data-action="nav-issues"]').click();await settle();
  find('#results [data-action="issue-2"]').click();await settle();
  assert.deepEqual(reads,[1]);
  find('[data-action="dismiss"]').click();await settle();
  version=2;
  window.dispatchEvent(new window.Event('focus'));await settle();await settle();
  find('#results [data-action="issue-1"]').click();await settle();
  ahead.resolve({...ticket,version:1,title:'Version 1',files:[],history:[]});await settle();await settle();
  assert.deepEqual(reads,[1,2]);
  assert.equal(find('.details h3').textContent,'Version 2');
});

test('a saved issue shows a removed attachment as gone even when the version is unchanged',async t=>{
  const files=[{id:'shot',name:'screen.png',type:'image/png',event_version:1},{id:'log',name:'run.log',type:'text/plain',event_version:1}];
  const {find}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues')return [ticket];
    if(route==='issues/1')return {...ticket,files:[...files],history:[]};
  });
  find('[data-action="nav-issues"]').click();await settle();
  find('#results [data-action="issue-1"]').click();await settle();
  assert.match(find('.media').textContent,/run\.log/);
  find('[data-action="dismiss"]').click();await settle();
  // An administrator removes the log in project settings, which keeps the issue version.
  files.pop();
  find('#results [data-action="issue-1"]').click();
  assert.match(find('.media').textContent,/run\.log/);
  await settle();
  assert.doesNotMatch(find('.media').textContent,/run\.log/);
  assert.match(find('.media').textContent,/screen\.png/);
});

test('an issue opened from search results shows its description at once in a dialog of fixed height',async t=>{
  const read=deferred();
  const row={...ticket,description:'Steps: open the cart, then pay.'};
  const {find,window}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Open:1},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-areas')return {areas:[],nextArea:null};
    if(route==='issue-search')return {items:[row],next:null,total:1};
    if(route==='issues/1')return read.promise;
  });
  find('[data-action="nav-issues"]').click();await settle();
  find('#results [data-action="issue-1"]').click();await settle();
  // The search row carries the description, so only history and attachments are still loading.
  assert.equal(find('.details .body-copy').textContent,row.description);
  assert.match(find('.details p[role="status"]').textContent,/Loading/);
  const dialog=find('#modal');
  assert.equal(window.getComputedStyle(dialog).height,'90dvh');
  read.resolve({...row,files:[],history:[]});await settle();
  assert.equal(window.getComputedStyle(dialog).height,'90dvh');
  // Forms opened from the issue keep fitting their content.
  find('[data-action="comment"]').click();await settle();
  assert.notEqual(window.getComputedStyle(dialog).height,'90dvh');
});

test('loaded search rows are matched on their description while the server searches',async t=>{
  const rows=[{...ticket,id:2,title:'Login crash',description:'Happens after the token expires.',created:2},
    {...ticket,id:1,title:'Checkout total',description:'The receipt rounds the tax twice.'}];
  let searches=0;
  const {find,window}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Open:2},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-areas')return {areas:[],nextArea:null};
    if(route==='issue-search')return ++searches===1?{items:rows,next:null,total:2}:new Promise(()=>{});
  });
  find('[data-action="nav-issues"]').click();await settle();
  const query=find('#query');
  query.value='rounds the tax';query.dispatchEvent(new window.Event('input',{bubbles:true}));
  assert.match(find('#results').textContent,/Checkout total/);
  assert.doesNotMatch(find('#results').textContent,/Login crash/);
  await delay(220);
});

test('a failed detail read can be retried and a superseded retry cannot replace another issue',async t=>{
  const retry=deferred(),second={...ticket,id:2,title:'Second issue'};
  let attempts=0;
  const {action,find}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues')return [ticket,second];
    if(route==='issues/1')return ++attempts===1?{error:'Temporarily unavailable'}:retry.promise;
    if(route==='issues/2')return {...second,history:[],files:[]};
  });
  await action('nav-issues');
  await action('issue-1');
  assert.match(find('.details [role="status"]').textContent,/Temporarily unavailable/);
  find('.details [data-action="issue-1"]').click();
  assert.equal(attempts,2);
  await action('dismiss');
  await action('issue-2');
  retry.resolve({error:'Expired session',httpStatus:401});
  await settle();
  assert.equal(find('.details h3').textContent,'Second issue');
  assert.ok(find('.details [name=status]'));
});

test('comment and triage confirmations use the committed event and do not wait for chart or detail GETs',async t=>{
  const activity=deferred(),detailRead=deferred();
  let reads=0,version=1,priority='High';
  const current=()=>({...ticket,version,priority});
  const {action,find,submit,calls}=await app(t,'/?issue=1&workspace=mobile',{...tester,role:'admin'},(route,method,body)=>{
    if(route==='activity')return activity.promise;
    if(route==='users')return [{id:9,name:'Alex'}];
    if(route==='issues/1'&&method==='GET')return ++reads===1?{...current(),files:[],history:[]}:detailRead.promise;
    if(route==='issues/1/comments'||route==='issues/1/triage'){
      const input=JSON.parse(body);
      assert.equal(input.version,version);
      const comment=route.endsWith('comments');
      if(!comment)priority=input.priority;
      version++;
      return {...current(),historyEntry:{actor:'Dev',kind:comment?'comment':'triage',
        comment:comment?input.comment:'Priority: High → '+priority,status:'Open',version,created:1}};
    }
  });
  await action('comment');find('[name=comment]').value='Checked <b>notes</b>';await submit();
  assert.match(find('dialog[open] > .toast.visible').textContent,/Comment posted/);
  assert.ok(find('dialog .toast[data-kind="success"] > svg[aria-hidden="true"]'));
  assert.equal(find('.fix-note').textContent,'Checked <b>notes</b>');
  assert.equal(find('.fix-note b'),null);
  await action('triage');
  assert.match(find('dialog[open] > .toast.visible').textContent,/Comment posted/);
  find('[name=priority]').value='Low';await submit();
  assert.match(find('dialog[open] > .toast.visible').textContent,/Issue updated/);
  assert.match(find('.detail-tags').textContent,/Low priority/);
  assert.equal(find('.history').querySelectorAll('.fix-note').length,2);
  assert.equal(reads,1);
  assert.equal(calls.filter(c=>c.route==='activity').length,1);
  activity.resolve([]);await settle();
});

test('a delayed older issue page cannot replace a newer saved version',async t=>{
  const older=deferred();
  const {action,find,submit}=await app(t,'/?issue=1&workspace=mobile',{...tester,role:'admin'},(route,method,_body,url)=>{
    if(route==='issues')return url.searchParams.has('before')?older.promise:{items:[{...ticket,id:2}],nextBefore:2};
    if(route==='users')return [];
    if(route==='issues/1'&&method==='GET')return {...ticket,files:[],history:[]};
    if(route==='issues/1/triage')return {...ticket,version:2,priority:'Low',historyEntry:{
      kind:'triage',actor:'Dev',version:2,created:2,status:'Open',comment:'Priority: High → Low',
    }};
  });
  await action('triage');find('[name=priority]').value='Low';await submit();
  older.resolve({items:[ticket],nextBefore:null});await settle();
  assert.match(find('[data-action="issue-1"]').closest('tr').querySelector('.pri').textContent,/Low/);
  assert.equal(find('.fix-note').textContent,'Priority: High → Low');
});

test('a concurrent attachment appears with its history count without replacing the status draft',async t=>{
  const refresh=deferred();
  let reads=0;
  const {action,find,submit}=await app(t,'/?issue=1&workspace=mobile',tester,(route,method)=>{
    if(route==='issues/1'&&method==='GET')return ++reads===1?{...ticket,files:[],history:[]}:refresh.promise;
    if(route==='issues/1/comments'&&reads===2)return {...ticket,version:4,historyEntry:{
      kind:'comment',actor:'Dev',version:4,created:4,status:'Open',comment:'Done',
    }};
    if(route==='issues/1/comments')return {...ticket,version:3,historyEntry:{
      kind:'comment',actor:'Dev',version:2,created:2,status:'Open',comment:'**Checking**',
    }};
  });
  await action('comment');find('[name=comment]').value='**Checking**';await submit();
  const draft=find('form[data-form="update"] textarea');
  draft.value='Unsent explanation';
  refresh.resolve({...ticket,version:3,files:[{id:'abc',name:'trace.log',type:'text/plain',event_version:3}],
    history:[{kind:'triage',actor:'Dev',version:3,created:3,status:'Open'},
      {kind:'comment',actor:'Dev',version:2,created:2,status:'Open',comment:'**Checking**'}]});
  await settle();
  assert.equal(find('.history .fix-note strong').textContent,'Checking');
  assert.equal(find('.media a[download] bdi').textContent,'trace.log');
  assert.equal(find('.history-attachments').textContent,'1 attachment');
  await action('show-attachments');
  assert.equal(document.activeElement,find('.media a[download]'));
  assert.equal(find('form[data-form="update"] textarea'),draft);
  assert.equal(draft.value,'Unsent explanation');
  draft.value='';
  await action('comment');find('[name=comment]').value='Done';await submit();
  assert.equal(reads,2);
  assert.equal(find('.media a[download] bdi').textContent,'trace.log');
});

test('comments, evidence and triage preserve deletion until a later status change',async t=>{
  const history=['comment','evidence','triage','deletion','status'].map((kind,index)=>({
    kind,version:5-index,actor:'Dev',created:5-index,status:index===4?'Open':'Closed',
  }));
  const {action,find}=await app(t,'/?issue=1&workspace=mobile',tester,route=>
    route==='issues/1'?{...ticket,status:'Closed',version:history.length,files:[],history:[...history]}:undefined);
  assert.equal(find('[data-action="delete-issue"]'),null);
  history.unshift({kind:'status',version:7,actor:'Dev',created:7,status:'Closed'},
    {kind:'status',version:6,actor:'Dev',created:6,status:'Open'});
  await action('issue-1');
  assert.ok(find('[data-action="delete-issue"]'));
});

test('an older Worker history refresh does not clear a new draft or turn a saved comment into a failure',async t=>{
  const detailRead=deferred();
  let reads=0;
  const {action,find,submit}=await app(t,'/?issue=1&workspace=mobile',tester,(route,method)=>{
    if(route==='issues/1'&&method==='GET')return ++reads===1?{...ticket,files:[],history:[]}:detailRead.promise;
    if(route==='issues/1/comments')return {...ticket,version:2};
  });
  await action('comment');find('[name=comment]').value='First';await submit();
  assert.match(find('.toast').textContent,/Comment posted/);
  assert.match(find('[data-history-pending]').textContent,/Loading latest issue history/);
  await action('comment');
  const draft=find('[name=comment]');draft.value='Do not erase this';
  detailRead.resolve({...ticket,version:2,files:[],history:[{
    kind:'comment',actor:'Dev',version:2,created:1,status:'Open',comment:'First',
  }]});await settle();
  assert.equal(find('[name=comment]'),draft);
  assert.equal(draft.value,'Do not erase this');
});

test('Issues assigned to me keeps the assignee fixed when clearing filters',async t=>{
  const issues=[ticket,{...ticket,id:2,title:'Other assignee',assignee_id:2},
    {...ticket,id:3,title:'My assignment',reporter_id:2,assignee_id:tester.id,status:'Fixed'}];
  const {action,find}=await app(t,'/?workspace=mobile',tester,route=>route==='issues'?issues:undefined);
  await action('nav-assigned');
  assert.equal(find('main h1').textContent,'Issues assigned to me');
  assert.equal(find('#assignment-filter'),null);
  const titles=()=>[...find('#results').querySelectorAll('.issue-link b')].map(el=>el.textContent);
  assert.deepEqual(titles(),['My assignment']);
  find('#status-filter').click();find('#status-options input[value="Open"]').click();
  assert.match(find('#results').textContent,/No issues found/);
  await action('clear-filters');
  assert.deepEqual(titles(),['My assignment']);
  await action('nav-issues');
  assert.equal(find('#assignment-filter').value,'');
  assert.equal(titles().length,3);
});

test('assigned searches keep the current assignee across pages and reset on My reports',async t=>{
  const searches=[];
  const {action}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-search'){
      searches.push(url.searchParams);
      return {items:[{...ticket,id:searches.length,assignee_id:tester.id}],next:searches.length===1?'[1,1]':null};
    }
  });
  await action('nav-assigned');
  await action('more-issues');
  assert.deepEqual(searches.map(params=>params.get('assignment')),['mine','mine']);
  assert.equal(searches[0].has('mine'),false);
  assert.equal(searches[1].get('after'),'[1,1]');
  await action('nav-mine');
  assert.equal(searches.at(-1).has('assignment'),false);
  assert.equal(searches.at(-1).get('mine'),'1');
});

test('My work loads personal activity independently, ignores stale responses and opens the selected issue',async t=>{
  const today=deferred(), searches=[];
  const other={...ticket,id:2,title:'Shared issue',reporter_id:7,workedAt:100,workActions:[
    {kind:'status',status:'In progress',count:1,lastAt:50},
    {kind:'status',status:'Fixed',count:1,lastAt:100},
    {kind:'comment',count:2,lastAt:80},
  ]};
  const {action,find,change,submit}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-search')return {items:[ticket],total:1,next:null};
    if(route==='issue-worked'){
      searches.push(url.searchParams);
      if(searches.length===1)return today.promise;
      if(url.searchParams.has('after'))return {items:[{...ticket,workedAt:50}],next:null};
      return {items:[other],next:'[100,2]'};
    }
    if(route==='issues/2/comments'){
      other.workedAt=200;other.version++;
      other.workActions[2]={kind:'comment',count:3,lastAt:200};
      return {...other,historyEntry:{actor:'Dev',kind:'comment',comment:'Checked',version:2,status:'Open',created:200}};
    }
    if(route==='issues/2')return {...other,files:[],history:[]};
    if(route==='issues/1')return {...ticket,files:[],history:[]};
  });
  await action('nav-mine');
  assert.equal(find('main h1').textContent,'My work');
  assert.equal(find('.reports-heading h2').textContent,'My reports');
  assert.equal(find('.work-panel').open,true);
  await delay(5);
  assert.equal(searches.length,1);
  assert.equal(find('#work-period').value,'1');
  assert.ok(searches[0].has('start')&&searches[0].has('end'));
  change(find('#work-period'),'all');await settle();
  assert.ok(!searches[1].has('start')&&!searches[1].has('end'));
  today.resolve({items:[],next:null});await settle();
  assert.match(find('.work-results').textContent,/Shared issue/);
  assert.equal(find('.work-results .work-actions').textContent,
    'Fixed the issue · Added a comment ×2 · Changed status to In progress');
  assert.equal(find('.work-results .pill').textContent,'Open');
  assert.doesNotMatch(find('#results').textContent,/Shared issue/);
  await action('more-work');
  assert.equal(searches[2].get('after'),'[100,2]');
  assert.equal(find('.work-results').querySelectorAll('.issue-link').length,2);
  await action('issue-2');
  assert.equal(find('dialog h3').textContent,'Shared issue');
  assert.match(find('.issue-navigation').textContent,/1 \/ 2/);
  await action('comment');find('[name=comment]').value='Checked';await submit();await settle();
  await action('dismiss');
  assert.equal(find('#work-period').value,'all');
  assert.equal(find('.work-results time').dateTime,new Date(200).toISOString());
  assert.match(find('.work-results .work-actions').textContent,/^Added a comment ×3 · Fixed the issue/);
  assert.equal(find('.work-results').querySelectorAll('.issue-link').length,2);
  find('.work-panel summary').click();await delay(5);
  assert.equal(find('.work-panel').open,false);
  assert.equal(find('.work-results .issue-link'),null);
  assert.equal(find('#results .issue-link b').textContent,ticket.title);
});

test('My work combines actions and dates across pages, drops stale results and clears only the action',async t=>{
  const now=new Date(2026,2,10,15);
  t.mock.method(Date,'now',()=>now.getTime());
  const pending=deferred(), queries=[];
  const {action,find,change}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route!=='issue-worked')return;
    const params=url.searchParams;
    queries.push(params);
    if(params.getAll('action').join(',')==='fixed')return pending.promise;
    if(!params.getAll('action').includes('comment'))return {items:[],next:null,total:0};
    const after=params.get('after');
    return {items:[{...ticket,id:after?2:1,workedAt:+now,workActions:[{kind:'comment',count:1,lastAt:+now}]}],
      next:after?null:'[100,1]',total:after?undefined:2};
  });
  await action('nav-mine');await delay(5);
  const count=()=>find('.work-result-count').textContent;
  const selector=find('#actions-filter');
  const option=value=>find(`#actions-options input[value="${value}"]`);
  selector.click();
  assert.equal(selector.getAttribute('aria-expanded'),'true');
  assert.ok(option('').checked);
  assert.equal(count(),'Total issues 0');
  assert.equal(selector.value,'');
  assert.equal(queries.at(-1).has('action'),false);
  option('fixed').click();
  assert.equal(count(),'');
  assert.equal(queries.at(-1).get('action'),'fixed');
  assert.equal(Number(queries.at(-1).get('start')),+new Date(2026,2,10));
  option('comment').click();
  assert.equal(selector.textContent,'Fixed the issue, Added a comment');
  assert.equal(selector.getAttribute('aria-expanded'),'true');
  assert.equal(option('').checked,false);
  assert.deepEqual(queries.at(-1).getAll('action'),['fixed','comment']);
  change(find('#work-period'),'7');await settle();
  pending.resolve({items:[],next:null,total:0});await settle();
  assert.equal(count(),'Total issues 2');
  assert.equal(find('.issue-result-count').textContent,'Total issues 1');
  assert.equal(find('.work-actions').textContent,'Added a comment');
  assert.match(find('.work-results').textContent,/Last matching action/);
  await action('more-work');
  assert.equal(count(),'Total issues 2');
  const last=queries.at(-1);
  assert.deepEqual(last.getAll('action'),['fixed','comment']);
  assert.equal(last.get('after'),'[100,1]');
  assert.equal(Number(last.get('start')),+new Date(2026,2,4));
  assert.equal(Number(last.get('end')),+new Date(2026,2,11));
  option('fixed').click();await settle();
  assert.deepEqual(queries.at(-1).getAll('action'),['comment']);
  assert.equal(selector.textContent,'Added a comment');
  option('triage').click();
  option('comment').click();await settle();
  assert.equal(queries.at(-1).has('after'),false);
  assert.equal(count(),'Total issues 0');
  assert.match(find('.work-notice').textContent,/No matching activity/);
  option('fixed').click();
  option('').click();await settle();
  assert.ok(option('').checked);
  assert.equal(option('fixed').checked,false);
  assert.equal(selector.textContent,'All actions');
  assert.equal(queries.at(-1).has('action'),false);
  assert.equal(queries.at(-1).get('start'),last.get('start'));
  assert.equal(find('#results .issue-link b').textContent,ticket.title);
});

test('My work restores relative dates and actions on return, recalculating the range before loading',async t=>{
  const now=new Date(2026,2,10,15), queries=[];
  t.mock.method(Date,'now',()=>now.getTime());
  const {action,find,change}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='issue-worked'){
      queries.push(url.searchParams);
      return {items:[],next:null,total:0};
    }
  });
  await action('nav-mine');await delay(5);
  change(find('#work-period'),'7');
  find('#actions-filter').click();
  find('#actions-options input[value=fixed]').click();
  find('#actions-options input[value=comment]').click();
  await action('nav-issues');
  now.setDate(12);
  const reads=queries.length;
  await action('nav-mine');
  assert.equal(find('.work-panel').open,true);
  assert.equal(find('#work-period').value,'7');
  assert.equal(find('#actions-filter').textContent,'Fixed the issue, Added a comment');
  await delay(5);
  assert.equal(queries.length,reads+1);
  assert.equal(Number(queries.at(-1).get('start')),+new Date(2026,2,6));
  assert.equal(Number(queries.at(-1).get('end')),+new Date(2026,2,13));
  assert.deepEqual(queries.at(-1).getAll('action'),['fixed','comment']);
  find('#actions-filter').click();
  find('#actions-options input[value=""]').click();
  await action('nav-overview');await action('nav-mine');
  assert.equal(find('#work-period').value,'7');
  assert.equal(find('#actions-filter').textContent,'All actions');
});

test('My work restores custom dates across reloads only for the same account and project',async t=>{
  const request=route=>route==='issue-worked'?{items:[],next:null,total:0}:undefined;
  const {action,find,change,window}=await app(t,'/?workspace=mobile',tester,request);
  await action('nav-mine');await delay(5);
  change(find('#work-period'),'custom');
  change(find('#work-from'),'2026-02-12');
  change(find('#work-to'),'2026-02-14');
  change(find('#work-to'),'2026-02-11');
  find('#actions-filter').click();
  find('#actions-options input[value=comment]').click();
  await settle();
  const saved={...window.localStorage};
  for(const user of [tester,{...tester,id:2},{...tester,workspace:'other'}]){
    const ui=await app(t,'/?workspace='+user.workspace,user,request,{prepare:w=>Object.assign(w.localStorage,saved)});
    await ui.action('nav-mine');
    const same=user===tester;
    assert.equal(ui.find('#work-period').value,same?'custom':'1');
    assert.equal(ui.find('#actions-options input[value=comment]').checked,same);
    if(same){
      assert.equal(ui.find('#work-from').value,'2026-02-12');
      assert.equal(ui.find('#work-to').value,'2026-02-14');
    }
  }
});

test('My work handles malformed preferences and keeps choices in memory if storage is blocked',async t=>{
  const {action,find,change,window}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issue-worked')return {items:[],next:null,total:0};
  });
  const key='tracker:work-filter:mobile:1';
  window.localStorage.setItem(key,'{broken');
  await action('nav-mine');
  assert.equal(find('#work-period').value,'1');
  window.localStorage.setItem(key,JSON.stringify({period:'custom',from:'2026-02-31',to:'2026-03-06',actions:['unknown','fixed','fixed']}));
  await action('nav-mine');
  assert.equal(find('#work-period').value,'1');
  assert.equal(find('#actions-filter').textContent,'Fixed the issue');
  Object.defineProperty(window,'localStorage',{get(){throw Error('Storage disabled');}});
  change(find('#work-period'),'yesterday');
  await action('nav-issues');await action('nav-mine');
  assert.equal(find('#work-period').value,'yesterday');
  assert.equal(find('#actions-filter').textContent,'Fixed the issue');
});

test('renaming the resolved stage keeps the active My work action and updates its label',async t=>{
  const {action,find,change}=await app(t,'/',null);
  await action('nav-mine');await delay(5);
  find('#actions-filter').click();
  find('#actions-options input[value=fixed]').click();
  await action('workspace-settings');
  const form=find('[data-form="issue-workflow"]');
  change(form.elements.resolutionLabel,'Completed');
  form.requestSubmit();await settle();await settle();
  await action('dismiss');
  assert.ok(find('#actions-options input[value=fixed]').checked);
  assert.equal(find('#actions-filter').textContent,'Completed the issue');
  assert.equal(find('#actions-options input[value=fixed] + span').textContent,'Completed the issue');
});

test('work actions follow resolution terminology and show custom status names as text',async t=>{
  const {action,find}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {user:tester,workspace:{code:'mobile',resolutionLabel:'Completed'}};
    if(route==='issue-worked')return {items:[{...ticket,workedAt:100,workActions:[
      {kind:'status',status:'Fixed',count:1,lastAt:100},
      {kind:'status',status:'<b>Testing</b>',count:1,lastAt:80},
    ]}],next:null};
  });
  await action('nav-mine');await delay(5);
  assert.equal(find('#actions-options input[value=fixed] + span').textContent,'Completed the issue');
  assert.equal(find('.work-actions').textContent,'Completed the issue · Changed status to <b>Testing</b>');
  assert.equal(find('.work-actions b'),null);
});

test('custom work dates reject reversed ranges and recover from a failed read',async t=>{
  const searches=[];
  const {action,find,change}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route!=='issue-worked')return;
    searches.push(url.searchParams);
    return searches.length===1?{error:'Offline',httpStatus:503}:{items:[],next:null,total:0};
  });
  await action('nav-mine');await delay(5);
  assert.equal(find('[data-action=more-work]').textContent,'Retry');
  assert.equal(find('.work-result-count').textContent,'');
  await action('more-work');
  assert.equal(find('.work-result-count').textContent,'Total issues 0');
  assert.match(find('.work-results').textContent,/No activity/);
  change(find('#work-period'),'custom');
  change(find('#work-from'),'2026-02-12');
  change(find('#work-to'),'2026-02-14');await settle();
  assert.equal(Number(searches.at(-1).get('start')),+new Date(2026,1,12));
  assert.equal(Number(searches.at(-1).get('end')),+new Date(2026,1,15));
  const count=searches.length;
  change(find('#work-to'),'2026-02-11');await settle();
  assert.equal(searches.length,count);
  assert.equal(find('.work-result-count').textContent,'');
  assert.match(find('.work-results').textContent,/valid date range/);
});

test('My reports combines reporter, search, priority, work area and status filters, then resets them when navigating',async t=>{
  const issues=[ticket,{...ticket,id:2,title:'Other reporter',reporter_id:2,area:'Office'},
    {...ticket,id:3,title:'Layout',area:'Billing',priority:'Low',status:'Fixed'}];
  const {action,find,window}=await app(t,'/?workspace=mobile',tester,route=>route==='issues'?issues:undefined);
  await action('nav-mine');
  assert.equal(find('#results').querySelectorAll('tbody tr').length,2);
  assert.doesNotMatch(find('#results').textContent,/Other reporter/);
  const area=value=>find(`#work-area-options input[value="${value}"]`).click();
  find('#work-area-filter').click();
  assert.deepEqual([...find('#work-area-options').querySelectorAll('input')].map(o=>o.value),['','Billing','UI']);
  area('Billing');
  assert.deepEqual([...find('#results').querySelectorAll('.issue-link b')].map(el=>el.textContent),['Layout']);
  const query=find('#query');
  query.value='BILLING';query.dispatchEvent(new window.Event('input',{bubbles:true}));
  assert.match(find('#results').textContent,/Layout/);assert.doesNotMatch(find('#results').textContent,/Save failed/);
  find('#priority-filter').click();find('#priority-options input[value="High"]').click();assert.match(find('#results').textContent,/No issues found/);
  find('#priority-options input[value="Low"]').click();
  find('#status-filter').click();find('#status-options input[value="Fixed"]').click();
  assert.match(find('#results').textContent,/MOBILE-003/);
  find('#work-area-filter').click();area('UI');area('Billing');assert.match(find('#results').textContent,/Adjust the search or filters/);
  area('');assert.match(find('#results').textContent,/Layout/);
  area('Billing');
  await action('nav-issues');assert.equal(find('#query').value,'');
  assert.equal(find('#work-area-filter').value,'');
  assert.equal(find('#results').querySelectorAll('tbody tr').length,3);
});

test('priority and area checkboxes match any choice within each filter and intersect across filters',async t=>{
  const issues=[
    {...ticket,area:'Design, docs & QA'},
    {...ticket,id:2,priority:'Medium',area:'Resolved'},
    {...ticket,id:3,priority:'Low',area:'Resolved'},
    {...ticket,id:4,priority:'High',area:'Other'},
    {...ticket,id:5,priority:'High',area:'Resolved',status:'Closed'},
  ];
  const ui=await app(t,'/?workspace=mobile',tester,route=>route==='issues'?issues:undefined);
  const {action,find,document}=ui,press=keyboard(ui);
  await action('nav-issues');
  const ids=()=>[...find('#results').querySelectorAll('.issue-link')].map(link=>link.dataset.action);
  const toggle=(key,value)=>find(`#${key}-options input[value="${value}"]`).click();
  find('#priority-filter').click();
  toggle('priority','High');toggle('priority','Medium');
  assert.equal(find('#priority-filter').textContent,'High, Medium');
  assert.equal(find('#priority-options').hidden,false);
  find('#work-area-filter').click();
  assert.equal(find('#priority-options').hidden,true);
  toggle('work-area','Design, docs & QA');toggle('work-area','Resolved');
  assert.deepEqual(ids(),['issue-5','issue-2','issue-1']);
  await press('Escape',{},find('#work-area-options input'));
  assert.equal(document.activeElement,find('#work-area-filter'));
  find('#status-filter').click();toggle('status','Open');
  assert.deepEqual(ids(),['issue-2','issue-1']);
  find('#priority-filter').click();toggle('priority','');
  assert.deepEqual(ids(),['issue-3','issue-2','issue-1']);
  find('#work-area-filter').click();toggle('work-area','');
  assert.deepEqual(ids(),['issue-4','issue-3','issue-2','issue-1']);
});

test('status checkboxes combine matches and support Resolved, All statuses and keyboard dismissal',async t=>{
  const issues=['New','In progress','Fixed','Closed'].map((status,i)=>({...ticket,id:i+1,status}));
  const ui=await app(t,'/?workspace=mobile',tester,route=>route==='issues'?issues:undefined);
  const {action,find,document}=ui,press=keyboard(ui);
  await action('nav-issues');
  const toggle=find('#status-filter'), options=find('#status-options');
  const box=value=>options.querySelector(`input[value="${value}"]`);
  const ids=()=>[...find('#results').querySelectorAll('.issue-link')].map(link=>link.dataset.action);
  toggle.click();
  assert.equal(box('').checked,true);
  box('Open').click();box('In progress').click();
  assert.deepEqual(ids(),['issue-2','issue-1']);
  assert.equal(toggle.textContent,'Open, In progress');
  assert.equal(options.hidden,false);
  box('Open').click();box('Resolved').click();
  assert.deepEqual(ids(),['issue-4','issue-3','issue-2']);
  assert.ok(box('Fixed').checked&&box('Closed').checked);
  box('Closed').click();
  assert.equal(box('Resolved').checked,false);
  assert.deepEqual(ids(),['issue-3','issue-2']);
  await press('Escape',{},box('Closed'));
  assert.equal(options.hidden,true);
  assert.equal(document.activeElement,toggle);
  await press('ArrowDown');
  assert.equal(document.activeElement,box(''));
  box('').click();
  assert.equal(ids().length,4);
  assert.equal(toggle.textContent,'All statuses');
  assert.equal(options.querySelectorAll(':checked').length,1);
  find('h1').click();
  assert.equal(toggle.getAttribute('aria-expanded'),'false');
});

test('Open includes legacy New issues in dashboard totals, filters and issue details',async t=>{
  const legacy={...ticket,status:'New'};
  const {action,find}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues')return [legacy,{...ticket,id:2}];
    if(route==='issues/1')return {...legacy,status:'New',files:[],history:[]};
  });
  assert.equal(find('.metric:nth-child(2) strong').textContent,'2');
  await action('filter-0');
  assert.equal(find('#status-filter').value,'Open');
  assert.equal(find('#results').querySelectorAll('tbody tr').length,2);
  await action('issue-1');
  assert.equal(find('.detail-tags .pill').textContent,'Open');
  assert.deepEqual([...find('[name=status]').options].map(o=>o.value),['Open','In progress',clarificationStatus,'Fixed','Closed']);
  assert.equal(find('[name=status]').value,'Open');
});

test('dashboard summary buttons open All issues with matching rows and reset previous filters',async t=>{
  const rows=[ticket,{...ticket,id:2,status:'In progress',priority:'Low',due_date:''},
    {...ticket,id:3,status:'Fixed',priority:'Medium'},{...ticket,id:4,status:'Closed'},
    {...ticket,id:5,due_date:'2099-01-01'}];
  const {action,find}=await app(t,'/?workspace=mobile',tester,route=>route==='issues'?rows:undefined);
  const ids=()=>[...find('#results').querySelectorAll('tbody [data-action^="issue-"]')].map(el=>el.dataset.action).sort();
  await action('metric-undated');
  assert.equal(find('h1').textContent,'All issues');
  assert.equal(find('#status-filter').value,'Open,In progress,'+clarificationStatus);
  assert.equal(find('#undated-filter').checked,true);
  assert.equal(find('.issue-filter-summary output').textContent,'Total issues 2');
  assert.deepEqual(ids(),['issue-1','issue-2']);
  find('#undated-filter').click();
  assert.equal(find('.issue-filter-summary output').textContent,'Total issues 3');
  assert.deepEqual(ids(),['issue-1','issue-2','issue-5']);
  find('#undated-filter').click();
  for(const [priority,expected] of [['High',[1,4,5]],['Medium',[3]],['Low',[2]]]){
    await action('nav-overview');
    const name='metric-priority-'+priority;
    assert.equal(find('[data-action="'+name+'"]').textContent,String(expected.length));
    await action(name);
    assert.equal(find('#priority-filter').value,priority);
    assert.equal(find('#status-filter').value,'');
    assert.equal(find('#undated-filter').checked,false);
    assert.deepEqual(ids(),expected.map(id=>'issue-'+id));
  }
});

test('dashboard summary filters reach paged searches and clear on empty results',async t=>{
  const searches=[];
  const {action,find}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{},recent:[],reported:[],due:{items:[],next:null},
      priorityCounts:{High:0,Medium:0,Low:0},unresolvedWithoutDueDate:0};
    if(route==='issue-search'){
      searches.push(url.searchParams);
      return {items:[],total:0,next:null,areas:[],nextArea:null};
    }
  });
  await action('metric-undated');
  assert.deepEqual(searches.at(-1).getAll('status'),['Open','In progress',clarificationStatus]);
  assert.equal(find('.issue-filter-summary output').textContent,'Total issues 0');
  assert.equal(searches.at(-1).get('due'),'none');
  await action('clear-filters');
  assert.equal(find('#undated-filter').checked,false);
  assert.equal(searches.at(-1).has('due'),false);
  await action('nav-overview');
  await action('metric-priority-Medium');
  assert.equal(searches.at(-1).get('priority'),'Medium');
  assert.equal(searches.at(-1).has('status'),false);
});

test('dashboard metric counts open matching issue views and graphs expose hover details',async t=>{
  const issues=[ticket,{...ticket,id:2,status:'In progress'},
    {...ticket,id:3,status:'Fixed'},{...ticket,id:4,status:'Closed'}];
  const {action,find,document,window}=await app(t,'/?workspace=mobile',tester,route=>route==='issues'?issues:undefined);
  assert.equal(document.querySelectorAll('.metric-count').length,4);
  assert.equal(document.querySelectorAll('.chart-hover').length,7);
  assert.match(find('.chart-hover').getAttribute('aria-label'),/reported, \d+ resolved/);
  assert.equal(find('.donut').dataset.values,'1,1,0,1,1');
  find('.chart-hover').dispatchEvent(Object.assign(new window.Event('pointermove',{bubbles:true}),{clientX:80,clientY:80}));
  assert.equal(find('.chart-wrap .graph-tooltip').hidden,false);
  assert.match(find('.chart-wrap .graph-tooltip').textContent,/Reported \d+Resolved \d+/);
  const donut=find('.donut');
  donut.getBoundingClientRect=()=>({left:0,top:0,right:160,bottom:160,width:160,height:160});
  donut.dispatchEvent(Object.assign(new window.Event('pointermove',{bubbles:true}),{clientX:80,clientY:5}));
  assert.equal(find('.donut-wrap .graph-tooltip').hidden,false);
  assert.match(find('.donut-wrap .graph-tooltip').textContent,/OpenIssues 1/);
  assert.ok(find('.break-legend button').classList.contains('graph-active'));

  await action('filter-1');
  assert.equal(find('#status-filter').value,'In progress');
  assert.equal(find('#results').querySelectorAll('tbody tr').length,1);
  await action('nav-overview');
  await action('metric-resolved');
  assert.equal(find('#status-filter').value,'Resolved');
  assert.equal(find('#results').querySelectorAll('tbody tr').length,2);
  assert.match(find('#results').textContent,/MOBILE-003/);
  assert.match(find('#results').textContent,/MOBILE-004/);
  await action('nav-overview');
  await action('metric-all');
  assert.equal(find('#status-filter').value,'');
  assert.equal(find('#results').querySelectorAll('tbody tr').length,4);
});

test('dashboard counts re-fixes but does not double-count closing a fixed ticket or adding more evidence',async t=>{
  const now=Date.now();
  const events=['New','Fixed','Closed','Closed','Open','Fixed'].map((status,index)=>({
    issue_id:1,created:now,status,version:index+1,
  })).reverse();
  const {action,find,change}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues')return [{...ticket,status:'Fixed',created:now}];
    if(route==='activity')return events;
  });
  assert.match(find('.chart').getAttribute('aria-label'),/Daily resolutions: 0, 0, 0, 0, 0, 0, 2\./);
  change(find('#range'),'14');assert.equal(find('#range').value,'14');
  await action('filter-3');assert.equal(find('#status-filter').value,'Fixed');
  assert.match(find('#results').textContent,/Save failed/);
});

test('a workspace mismatch loads no private lists; Retry fetches the correct workspace once available',async t=>{
  let wrong=true;
  const {find,action,calls}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {user:{...tester,workspace:wrong?'other':'mobile'},workspace:{name:'Mobile'}};
  });
  assert.match(find('.error').textContent,/connection unavailable/i);
  assert.deepEqual(calls.map(c=>c.route),['session']);
  wrong=false;await action('retry');
  assert.equal(find('.error'),null);assert.match(find('.space').textContent,/Mobile/);
  assert.ok(calls.some(c=>c.route==='issues'));
});

for(const [mode,path,input,expected] of [
  ['login','/projects/mobile/login','  New-Team  ','/projects/new-team/login'],
  ['admin','/projects/mobile/admin','https://tracker.test/projects/team/login?x=1#secret','/projects/team/admin'],
  ['register','/projects/mobile/login?request=access','/projects/team/login','/projects/team/login?request=access']
]){
  test('workspace change keeps the '+mode+' flow and only carries the workspace code',async t=>{
    const {find,submit,window}=await app(t,path,null,route=>route==='session'?{user:null,workspace:{name:'Mobile <QA>',code:'mobile'}}:undefined);
    const field=find('dialog form[data-form="'+mode+'"] .auth-workspace');
    assert.equal(field.querySelector('b').textContent,'Mobile <QA>');
    assert.equal(field.querySelector('small').textContent,'mobile');
    const button=field.querySelector('button');
    assert.equal(button.textContent,'Change');
    button.click();await settle();
    let destination;
    globalThis.location={origin:window.location.origin,assign:url=>{destination=url;}};
    find('[name=code]').value='https://other.test/projects/team/login';
    await submit();
    assert.equal(destination,undefined);
    assert.match(find('.form-error').textContent,/valid workspace code/);
    find('[name=code]').value=input;
    await submit();
    assert.equal(destination,expected);
  });
}

test('failed sign-in reminds users to check the workspace',async t=>{
  const {find,submit}=await app(t,'/projects/mobile/login',null,route=>route==='login'?{error:'Check your credentials and workspace access.',httpStatus:401}:undefined);
  find('[name=identity]').value='tester';
  find('[name=password]').value='wrong';
  await submit();
  assert.equal(find('.form-error').textContent,'Check your workspace, name or email, and password.');
});

for (const path of ['/projects/tess/login', '/projects/tess/admin', '/?workspace=tess&issue=3']) {
  test('an unknown workspace offers home and the workspace picker at '+path, async t=>{
    const {find,action,calls}=await app(t,path,null,()=>({user:null,workspace:null}));
    assert.equal(find('main h1').textContent,'Workspace ‘tess’ was not found');
    assert.equal(find('main a[href="/"]').textContent,'Back to home');
    assert.equal(find('dialog[open], .hero, [data-action=login]'),null);
    assert.equal(find('[data-action=switch-workspace]').textContent,'Open another workspace');
    await action('switch-workspace');
    assert.ok(find('dialog[open] form[data-form=switch-workspace] input[name=code]'));
    await action('dismiss');
    assert.ok(find('main a[href="/"]'));
    assert.deepEqual(calls.map(c=>[c.route,c.workspace]),[['session','tess']]);
  });
}

test('retrying a failed lookup shows a confirmed missing workspace in the guest language',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['zh-CN']}));
  let offline=true;
  const {find,action}=await app(t,'/projects/tess/login',null,()=>{
    if(offline) throw Error('Offline');
    return {user:null,workspace:null};
  });
  assert.ok(find('[data-action=retry]'));
  offline=false;
  await action('retry');
  assert.equal(find('h1').textContent,'找不到工作区“tess”');
  assert.equal(find('main a').textContent,'返回首页');
});

test('a visitor can request a free workspace from a missing project and resume email verification',async t=>{
  const {action,submit,find,calls}=await app(t,'/projects/tess/login',null,route=>{
    if(route==='session')return {user:null,workspace:null};
    if(route==='workspace-signup') return {sent:true};
    if(route==='workspace-signup/verify') return {error:'Verification code is invalid or expired.'};
  });
  await action('free-signup');
  assert.equal(find('[name=code]').value,'tess');
  assert.match(find('form p').textContent,/100 MiB.*99 total issues/);
  find('[name=name]').value='Tess project';
  find('[name=email]').value='visitor@example.invalid';
  await submit();
  assert.equal(find('form').dataset.form,'verify-workspace');
  await action('dismiss');await action('free-signup');await action('enter-verification');
  find('[name=verificationCode]').value='invalid';
  find('[name=adminName]').value='Visitor';find('[name=password]').value='test-password';
  await submit();
  assert.match(find('[role=alert]').textContent,/invalid or expired/);
  assert.deepEqual(calls.map(c=>c.route),['session','workspace-signup','workspace-signup/verify']);
});

test('free signup offers three replacement codes and requests new verification if a code is claimed',async t=>{
  const {action,submit,find,window,calls,change}=await app(t,'/',null,(route,method,body)=>{
    if(!route.startsWith('workspace-signup'))return;
    const {code}=JSON.parse(body);
    if(route==='workspace-signup' && code!=='toa-sit')return {sent:true};
    return {httpStatus:409,error:'This workspace code is already in use.',suggestions:[1,2,3].map(n=>code+'-'+n)};
  });
  await action('free-signup');
  const fields=find('dialog form').elements;
  fields.namedItem('name').value='toa sit';
  fields.namedItem('name').dispatchEvent(new window.Event('input'));
  fields.email.value='owner@example.org';
  change(fields.typePreset,'Store opening');
  await submit();
  const choices=find('[role=alert]').querySelectorAll('button');
  assert.deepEqual(Array.from(choices,b=>b.textContent),['toa-sit-1','toa-sit-2','toa-sit-3']);
  choices[1].click();
  assert.equal(find('[role=alert]').hidden,true);
  assert.equal(find('[data-link-preview] output').textContent,'https://tracker.test/projects/toa-sit-2/login');
  await submit();
  const draft={name:'toa sit',code:'toa-sit-2',email:'owner@example.org',projectType:'Store opening'};
  assert.deepEqual(JSON.parse(calls.at(-1).body),draft);
  find('[name=verificationCode]').value='proof';
  find('[name=adminName]').value='Visitor';find('[name=password]').value='test-password';
  await submit();
  find('[role=alert] button').click();
  assert.equal(find('dialog form').dataset.form,'free-signup');
  await submit();
  assert.deepEqual(JSON.parse(calls.at(-1).body),{...draft,code:'toa-sit-2-1'});
});

test('free signup copies the current sign-in URL and selects it when clipboard access fails',async t=>{
  const {action,find,window}=await app(t,'/',null);
  const written=[];
  const navigator={clipboard:{writeText:async url=>{written.push(url);}}};
  t.mock.getter(globalThis,'navigator',()=>navigator);
  await action('free-signup');
  const preview=find('[data-link-preview]'), button=preview.querySelector('button');
  const code=find('[data-form="free-signup"]').elements.code;
  const edit=value=>{code.value=value;code.dispatchEvent(new window.Event('input',{bubbles:true}));};
  assert.equal(preview.hidden,true);
  assert.equal(button.type,'button');
  edit('orchard');
  button.click();await settle();
  assert.deepEqual(written,['https://tracker.test/projects/orchard/login']);
  assert.match(preview.querySelector('[role=status]').textContent,/copied/);
  assert.equal(preview.querySelector('[role=status]').dataset.message,'success');
  assert.ok(button.classList.contains('copied'));
  edit('orchard-store');
  assert.ok(!button.classList.contains('copied'));
  assert.equal(preview.querySelector('[role=status]').textContent,'');
  delete navigator.clipboard;
  button.click();await settle();
  assert.equal(window.getSelection().toString(),'https://tracker.test/projects/orchard-store/login');
  assert.equal(preview.querySelector('[role=status]').dataset.message,'warning');
  edit('bad code');
  assert.equal(preview.hidden,true);
});

test('inline validation focuses the first invalid field, preserves hints and clears corrected errors',async t=>{
  const {action,find,document,window,submit}=await app(t,'/',null);
  await action('free-signup');
  const name=find('dialog [name=name]');
  name.setAttribute('aria-describedby','existing-hint');
  await submit();
  assert.equal(document.activeElement,name);
  assert.equal(name.getAttribute('aria-invalid'),'true');
  const error=find('dialog .field-error');
  assert.equal(error.dataset.message,'error');
  assert.equal(error.textContent,name.validationMessage);
  assert.equal(name.getAttribute('aria-describedby'),'existing-hint '+error.id);
  await submit();
  assert.equal(find('dialog .field-error'),error);
  name.value='Orchard Store';
  name.dispatchEvent(new window.Event('input',{bubbles:true}));
  assert.equal(name.hasAttribute('aria-invalid'),false);
  assert.equal(name.getAttribute('aria-describedby'),'existing-hint');
  assert.equal(error.isConnected,false);
});

test('free signup suggests an editable workspace code, previews its link, and carries the chosen project type',async t=>{
  const {action,submit,find,window,calls,change}=await app(t,'/',null,route=>route==='workspace-signup'?{sent:true}:undefined);
  await action('free-signup');
  const type=(field,value)=>{field.value=value;field.dispatchEvent(new window.Event('input',{bubbles:true}));};
  const form=find('[data-form="free-signup"]'), fields=form.elements;
  type(fields.namedItem('name'),'Orchard Café Opening');
  assert.equal(fields.code.value,'orchard-cafe-opening');
  assert.equal(find('[data-link-preview] output').textContent,'https://tracker.test/projects/orchard-cafe-opening/login');
  type(fields.code,'orchard-store');type(fields.namedItem('name'),'Orchard Store');
  assert.equal(fields.code.value,'orchard-store');
  assert.equal(find('[data-link-preview] output').textContent,'https://tracker.test/projects/orchard-store/login');
  change(fields.typePreset,'Store opening');fields.email.value='owner@example.org';
  await submit();
  assert.deepEqual(JSON.parse(calls.at(-1).body),{name:'Orchard Store',code:'orchard-store',email:'owner@example.org',projectType:'Store opening'});
});

test('a guest who chooses Report issue returns to that form after sign-in, then can sign out',async t=>{
  let active=false;
  const {action,submit,find,calls}=await app(t,'/?workspace=mobile',null,(route,method)=>{
    if(route==='session')return {user:active?tester:null,workspace:{name:'Mobile'}};
    if(route==='login' && method==='POST'){active=true;return {ok:true};}
    if(route==='logout'){active=false;return {ok:true};}
  });
  await action('dismiss');await action('new');
  find('[name=identity]').value='Dev';find('[name=password]').value='fixture';
  await submit();assert.equal(find('dialog form').dataset.form,'new');
  await action('dismiss');await action('logout');assert.equal(active,false);
  assert.match(find('.profile').textContent,/Guest user/);assert.ok(calls.every(c=>c.workspace==='mobile'));
});

test('retrying a report sends the same submission key and a new report gets another',async t=>{
  const keys=[];
  const {action,find,submit}=await app(t,'/?workspace=mobile',tester,(route,method,body)=>{
    if(route==='issues' && method==='POST'){
      keys.push(body.get('idempotency_key'));
      if(keys.length===1)throw Error('Response lost');
      return ticket;
    }
  });
  async function fillReport(){
    await action('new');
    const {elements}=find('dialog form');
    elements.title.value=ticket.title;
    elements.description.value=ticket.description;
  }
  await fillReport(); await submit(); await submit();
  await fillReport(); await submit();
  assert.equal(keys.length,3);
  assert.match(keys[0],/^[0-9a-f]{32}$/);
  assert.equal(keys[1],keys[0]);
  assert.notEqual(keys[2],keys[0]);
});

test('reports and feedback carry the page build while issue details show only system versions',async t=>{
  const web='a'.repeat(40), api='b'.repeat(40);
  const reports=[], feedback=[];
  const {action,find,submit}=await app(t,'/?workspace=mobile',tester,(route,method,body)=>{
    if(route==='issues' && method==='POST'){reports.push([body.get('web_commit'),body.get('build_version')]);return ticket;}
    if(route==='issues')return [ticket,{...ticket,id:2},{...ticket,id:3}];
    if(route==='feedback'){feedback.push(JSON.parse(body));return {ok:true};}
    if(route==='issues/1')return {...ticket,feedback_contact:"Sam <sam@example.org>",build_version:"2.0 <beta>",web_commit:web,api_commit:api,history:[],files:[]};
    if(route==='issues/2')return {...ticket,id:2,web_commit:web,api_commit:web,history:[],files:[]};
    if(route==='issues/3')return {...ticket,id:3,history:[],files:[]};
  },{build:web});
  await action('new');
  find('dialog form').elements.title.value='Seen on this build';
  find('dialog form').elements.description.value='Details';
  const version=find('dialog input[name=build_version]');
  assert.equal(version.required,false);
  version.value='2.0 <beta>';
  await submit();
  assert.deepEqual(reports,[[web,'2.0 <beta>']]);
  await action('feedback');
  find('dialog input[name=title]').value='Keyboard navigation';
  find('dialog textarea').value='Tab skips the menu.';
  await submit();
  assert.equal(feedback.at(-1).web_commit,web);
  await action('dismiss');

  await action('nav-issues');
  await action('issue-1');
  assert.equal(find('.details .feedback-contact').textContent,'Sam <sam@example.org>');
  const reported=find('.details .issue-build-version');
  assert.equal(reported.previousElementSibling.textContent,'Reported in build version');
  assert.equal(reported.textContent,'2.0 <beta>');
  assert.doesNotMatch(find('.details .properties').textContent,/Tracker build|aaaaaaa|bbbbbbb/);
  for(const id of [2,3]){
    await action('dismiss');await action('issue-'+id);
    assert.doesNotMatch(find('.details .properties').textContent,/build|aaaaaaa/i);
  }
});

test('a page without a full build commit sends none',async t=>{
  const reports=[];
  const {action,find,submit}=await app(t,'/?workspace=mobile',tester,(route,method,body)=>{
    if(route==='issues' && method==='POST'){reports.push(body.has('web_commit'));return ticket;}
  },{build:'abc1234'});
  await action('new');
  find('dialog form').elements.title.value='Local build';
  find('dialog form').elements.description.value='Details';
  await submit();
  assert.deepEqual(reports,[false]);
  assert.equal(find('.build-label'),null);
});

test('history highlights full member mentions only and preserves surrounding comment text',async t=>{
  const comment='@Evan Zhang, ask (@李明) and @Evan.\nDev@Evan.com @Evan.other @Evan_1 @Evans @unknown <img>';
  const {find}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,files:[],history:[{kind:'comment',actor:'Dev',created:1,status:'Open',comment}]};
    if(route==='assignees')return [{name:'Evan'},{name:'Evan Zhang'},{name:'李明'}];
  });
  const note=find('.history .fix-note');
  assert.deepEqual([...note.querySelectorAll('.history-mention')].map(el=>el.textContent),['Evan Zhang','李明','Evan']);
  assert.equal(note.textContent,'Evan Zhang, ask (李明) and Evan.\nDev@Evan.com @Evan.other @Evan_1 @Evans @unknown <img>');
  assert.equal(note.querySelector('img'),null);
});

test('history highlights mentions inside Markdown without changing links, code or literal status notes',async t=>{
  const roster=deferred();
  const comment='- **@Alex <QA>** and @Dev\n- `@Dev` [@Dev](https://example.org/log)\n\n~~~\n@Dev\n~~~';
  const history=[
    {kind:'comment',actor:'Dev',created:2,status:'Open',comment},
    {kind:'status',actor:'Dev',created:1,status:'Open',comment:'**Checked** by @Dev'},
  ];
  const {find,calls}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,files:[],history};
    if(route==='assignees')return roster.promise;
  });
  const [post,status]=find('.history').querySelectorAll('.fix-note');
  assert.equal(post.querySelector('li strong').textContent,'@Alex <QA>');
  const link=post.querySelector('a'), code=post.querySelector('pre code');
  roster.resolve([{name:'Dev'},{name:'Alex <QA>'}]);
  await settle();
  assert.equal(calls.filter(c=>c.route==='assignees').length,1);
  assert.equal(post.querySelector('li strong .history-mention').textContent,'Alex <QA>');
  assert.equal(post.querySelector('li > .history-mention').textContent,'Dev');
  assert.equal(post.querySelector('qa,code .history-mention,a .history-mention'),null);
  assert.equal(post.querySelector('li code').textContent,'@Dev');
  assert.equal(post.querySelector('pre code'),code);
  assert.equal(code.textContent,'@Dev\n');
  assert.equal(post.querySelector('a'),link);
  assert.equal(link.textContent,'@Dev (example.org)');
  assert.equal(link.href,'https://example.org/log');
  assert.equal(status.textContent,'**Checked** by Dev');
  assert.equal(status.querySelector('strong'),null);
  assert.equal(status.querySelector('.history-mention').textContent,'Dev');
});

test('mentions in Markdown code, links and email addresses do not need a second directory read',async t=>{
  const comment='dev@example.org `@Dev` [@Dev](https://example.org)\n\n~~~\n@Dev\n~~~';
  const {find,calls}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,files:[],history:[{kind:'comment',actor:'Dev',created:1,status:'Open',comment}]};
  });
  assert.equal(find('.history pre code').textContent,'@Dev\n');
  assert.equal(find('.history a').textContent,'@Dev (example.org)');
  assert.equal(calls.filter(c=>c.route==='assignees').length,1);
});

test('comments load active members on @, filter while loading and insert at the caret',async t=>{
  const roster=deferred();
  const {action,find,window,calls}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,files:[],history:[]};
    if(route==='assignees')return roster.promise;
  });
  await action('comment');
  const initialReads=calls.filter(c=>c.route==='assignees').length;
  const field=find('textarea[name=comment]');
  assert.ok(find('dialog.comment-modal'));
  assert.equal(field.rows,8);
  assert.equal(field.getAttribute('aria-describedby'),'markdown-support comment-mention-help');
  assert.equal(find('#comment-mention-help').textContent,'Type @ to mention a team member.');
  field.focus();
  const type=(text,pos=text.length)=>{
    field.value=text;
    field.setSelectionRange(pos,pos);
    field.dispatchEvent(new window.Event('input',{bubbles:true}));
  };
  const key=key=>field.dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  type('dev@example.org');
  assert.equal(calls.filter(c=>c.route==='assignees').length,initialReads);
  type('Ask @');
  type('Ask @al, please',7);
  roster.resolve([{name:'Dev'},{name:'Alice'},{name:'Alex <QA>'}]);
  await settle();
  const list=find('#mention-options');
  assert.equal(list.children.length,2);
  assert.equal(key('ArrowDown'),false);
  assert.equal(key('Enter'),false);
  assert.equal(field.value,'Ask @Alex <QA>, please');
  assert.equal(field.selectionStart,14);
  assert.ok(list.hidden);
  assert.equal(find('.markdown-count').textContent,field.value.length+' / 4000');
  find('#preview-tab').click();
  assert.equal(find('#preview-panel').textContent,field.value);
  assert.equal(find('#preview-panel qa'),null);
  find('#write-tab').click();
  assert.equal(field.selectionStart,14);
  type(field.value+' @');
  assert.equal(list.children.length,3);
  assert.equal(key('Escape'),false);
  assert.ok(list.hidden && find('#modal').open);
  assert.equal(calls.filter(c=>c.route==='assignees').length,initialReads+1);
});

test('Add comment previews Markdown locally and posts source that renders identically on save and reopen',async t=>{
  const source=[
    '## Retested','- **Save** failed','- Ask @Lee','','```js','if (x < 2) retry();','```','',
    '| Step | Result |','| --- | --- |','| Login | OK |','',
    '[Log](https://docs.example.org/run) [unsafe](javascript:void) ![image](https://example.org/pixel)',
    '<button data-action="dismiss">Close</button>',
  ].join('\n');
  let saved;
  const ui=await app(t,'/?issue=1&workspace=mobile',tester,(route,method,body)=>{
    if(route==='issues/1')return {...ticket,version:saved?2:1,files:[],history:saved?[saved]:[]};
    if(route==='issues/1/comments'){
      saved={kind:'comment',actor:'Dev',status:'Open',version:2,created:2,comment:JSON.parse(body).comment};
      return {...ticket,version:2,historyEntry:saved};
    }
  });
  const {action,find,window,document,calls}=ui,press=keyboard(ui);
  await action('comment');
  const field=find('#issue-comment'), panel=find('#preview-panel');
  assert.equal(field.labels[0].textContent,'Comment');
  assert.equal(find('.markdown-heading #markdown-support').textContent.trim(),'Markdown supported');
  assert.equal(field.maxLength,4000);
  assert.equal(field.required,true);
  assert.equal(find('.markdown-count').textContent,'0 / 4000');
  assert.equal(find('.markdown-footer summary').textContent,'Markdown guide');
  assert.doesNotMatch(find('.markdown-footer').textContent,/Use attachments/);
  const before=calls.length;
  field.value=source;
  field.dispatchEvent(new window.Event('input',{bubbles:true}));
  assert.equal(find('.markdown-count').textContent,source.length+' / 4000');
  find('#write-tab').focus();
  assert.equal(await press('ArrowRight'),true);
  assert.equal(document.activeElement,find('#preview-tab'));
  assert.equal(panel.querySelector('h2').textContent,'Retested');
  assert.equal(panel.querySelector('ul strong').textContent,'Save');
  assert.equal(panel.querySelector('pre code').textContent,'if (x < 2) retry();\n');
  assert.equal(panel.querySelector('td').textContent,'Login');
  assert.equal(panel.querySelector('button,[data-action],img,[src]'),null);
  assert.equal(panel.querySelectorAll('a').length,1);
  assert.equal(panel.querySelector('a small').textContent,'(docs.example.org)');
  assert.ok(panel.querySelector('a').relList.contains('noreferrer'));
  assert.ok(panel.textContent.includes('<button data-action="dismiss">Close</button>'));
  const html=panel.innerHTML;
  await press('ArrowLeft');
  assert.equal(field.value,source);
  find('#preview-tab').click();
  assert.equal(calls.length,before);
  assert.equal(await press('Enter',{ctrlKey:true},panel),true);
  const posts=calls.filter(c=>c.route==='issues/1/comments');
  assert.equal(posts.length,1);
  assert.equal(posts[0].method,'POST');
  assert.deepEqual(JSON.parse(posts[0].body),{version:1,comment:source});
  assert.equal(find('.history .fix-note').innerHTML,html);
  assert.equal(find('.details > .body-copy').textContent,ticket.description);
  await action('dismiss');await action('issue-1');
  assert.equal(find('.history .fix-note').innerHTML,html);
});

test('Markdown comment validation returns to Write and a failed post preserves the draft for retry',async t=>{
  let attempts=0;
  const {action,find,window,document,submit,calls}=await app(t,'/?issue=1&workspace=mobile',tester,(route,method,body)=>{
    if(route==='issues/1')return {...ticket,files:[],history:[]};
    if(route==='issues/1/comments'){
      if(++attempts===1)return {error:'Try again',httpStatus:503};
      return {...ticket,version:2,historyEntry:{kind:'comment',actor:'Dev',status:'Open',version:2,created:2,comment:JSON.parse(body).comment}};
    }
  });
  await action('comment');
  const field=find('#issue-comment');
  for(const value of ['','  \n ','**'+'x'.repeat(3997)+'**']){
    field.value=value;
    field.dispatchEvent(new window.Event('input',{bubbles:true}));
    find('#preview-tab').click();
    const panel=find('#preview-panel');
    assert.equal(panel.textContent,value.trim()?value:'Nothing to preview yet.');
    assert.equal(panel.childElementCount,0);
    await submit();
    assert.equal(find('#write-panel').hidden,false);
    assert.equal(document.activeElement,field);
    assert.equal(field.getAttribute('aria-invalid'),'true');
    assert.equal(attempts,0);
  }
  const source='**'+ 'x'.repeat(3996)+'**';
  field.value=source;
  field.dispatchEvent(new window.Event('input',{bubbles:true}));
  assert.equal(find('.markdown-count').textContent,'4000 / 4000');
  assert.equal(field.hasAttribute('aria-invalid'),false);
  assert.equal(field.getAttribute('aria-describedby'),'markdown-support comment-mention-help');
  find('#preview-tab').click();
  await submit();
  assert.match(find('.form-error').textContent,/Try again/);
  assert.equal(find('#preview-panel strong').textContent.length,3996);
  const confirm=t.mock.method(window,'confirm',()=>false);
  find('#modal [data-action="issue-1"]').click();await settle();
  assert.equal(confirm.mock.callCount(),1);
  assert.equal(find('#issue-comment').value,source);
  await submit();
  assert.deepEqual(calls.filter(c=>c.route==='issues/1/comments').map(c=>JSON.parse(c.body).comment),[source,source]);
  assert.equal(find('.history .fix-note strong').textContent.length,3996);
});

test('long Markdown discussions format older posts on scroll and stop observing after leaving the issue',async t=>{
  const history=Array.from({length:12},(_,i)=>({
    kind:'comment',actor:'Dev',status:'Open',version:13-i,created:13-i,
    comment:'**Post '+(12-i)+'** @Dev <img src="/never.png">',
  }));
  const watched=new Set();
  let notify,observedRoot;
  const {action,find,calls}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,files:[],version:13,history};
    if(route==='assignees')return [{name:'Dev'}];
  },{prepare(window){
    window.IntersectionObserver=class {
      constructor(callback,options){
        observedRoot=options.root;
        notify=(target,isIntersecting)=>callback([{target,isIntersecting}],this);
      }
      observe(target){watched.add(target);}
      unobserve(target){watched.delete(target);}
      disconnect(){watched.clear();}
    };
  }});
  const posts=find('.history').querySelectorAll('.fix-note');
  const oldest=posts[posts.length-1];
  assert.equal(observedRoot,find('.history'));
  assert.equal(posts[0].querySelector('strong').textContent,'Post 12');
  assert.equal(posts[0].querySelector('.history-mention').textContent,'Dev');
  assert.ok(watched.has(oldest));
  notify(oldest,false);
  assert.equal(oldest.textContent,history.at(-1).comment);
  assert.equal(oldest.childElementCount,0);
  notify(oldest,true);
  await settle();
  assert.equal(oldest.querySelector('strong').textContent,'Post 1');
  assert.equal(oldest.querySelector('.history-mention').textContent,'Dev');
  assert.equal(calls.filter(c=>c.route==='assignees').length,1);
  assert.equal(find('.history img'),null);
  assert.ok(!watched.has(oldest));
  const [pending]=watched;
  assert.ok(pending);
  await action('comment');
  assert.equal(watched.size,0);
  notify(pending,true);
  assert.equal(pending.childElementCount,0);
  assert.ok(find('#issue-comment'));
});

test('the localized demo previews and reopens Markdown comments without translating or uploading their contents',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['zh-CN']}));
  const {action,find,calls,submit}=await app(t,'/?workspace=issue-tracker',null,route=>
    route==='session'?{user:null,workspace:{name:'Issue tracker',code:'issue-tracker',isDefaultWorkspace:true}}:undefined);
  await action('issue-61');
  await action('comment');
  assert.equal(find('#comment-label').textContent,'评论');
  assert.equal(find('#comment-mention-help').textContent,'输入 @ 即可提及团队成员。');
  assert.equal(find('#preview-tab').textContent,'预览');
  assert.equal(find('#markdown-support').textContent.trim(),'支持 Markdown');
  assert.equal(find('.markdown-footer summary').textContent,'Markdown 指南');
  find('#issue-comment').value='**Open**\n\n> 复现成功';
  find('#preview-tab').click();
  assert.equal(find('#preview-panel strong').textContent,'Open');
  await submit();
  assert.equal(find('.history .fix-note strong').textContent,'Open');
  await action('dismiss');await action('issue-61');
  assert.equal(find('.history .fix-note blockquote p').textContent,'复现成功');
  assert.deepEqual(calls.map(c=>c.route),['session']);
});

test('Knowledge document conversion',verifyDocuments);

function knowledgeDemo(t,locale='en',page){
  t.mock.getter(globalThis,'navigator',()=>({languages:[locale]}));
  return app(t,'/?workspace=issue-tracker',null,route=>route==='session'?
    {user:null,workspace:{name:'Issue tracker',code:'issue-tracker',isDefaultWorkspace:true}}:undefined,page);
}

test('Knowledge supports passage comments on headings with paired style markers',async t=>{
  const {action,find,submit,window,document}=await knowledgeDemo(t);
  window.Range.prototype.getClientRects=()=>[{top:123,height:18}];
  await action('nav-knowledge');await action('knowledge-new');
  const {title,body}=find('[data-form=knowledge]').elements;
  title.value='Styled heading';
  body.value='## <u>Check</u><strong>!</strong> <em>Now</em>\n\nDetails';
  await submit();
  const range=document.createRange();
  range.selectNodeContents(find('.kb-body h2 em'));
  const selection=window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  document.dispatchEvent(new window.Event('selectionchange'));
  assert.equal(find('.kb-on-selection').hidden,false);
  find('.kb-on-selection').click();
  assert.equal(find('#modal .kb-quote span').textContent,'Now');
  find('#modal textarea').value='Check the timing.';
  await submit();
  assert.equal(find('.kb-discussion li p').textContent,'Check the timing.');
});

test('Knowledge counts a visible reader once and keeps selected text, attribution and feedback in the private demo',async t=>{
  const {action,find,submit,window,document,calls}=await knowledgeDemo(t);
  // jsdom has selections but no layout. Supply one line for the margin button.
  window.Range.prototype.getClientRects=()=>[{top:123,height:18}];
  const open='knowledge-page-'+'2'.padStart(32,'0');
  await action('nav-knowledge');
  await action(open);
  assert.match(find('.kb-stats').textContent,/1 min read/);
  assert.equal(find('[data-viewers]').textContent,'0 viewers');
  Object.defineProperty(document,'hidden',{value:false,configurable:true});
  document.dispatchEvent(new window.Event('visibilitychange'));
  await settle();
  assert.equal(find('[data-viewers]').textContent,'1 viewer');
  find('[data-read]').click();await settle();
  assert.equal(find('[data-readers]').textContent,'1 marked as read');
  find('[data-reaction=idea]').click();await settle();
  assert.equal(find('[data-reaction=idea]').getAttribute('aria-pressed'),'true');
  find('[data-add-label]').click();
  find('.kb-label-form input').value='Mobile <QA>';
  find('.kb-label-form').requestSubmit();await settle();
  assert.equal(find('.kb-tag bdi').textContent,'Mobile <QA>');
  const pay=find('.kb-body p strong'), range=document.createRange(), selection=window.getSelection();
  range.setStart(pay.firstChild,0);
  range.setEnd(pay.nextSibling,7);
  selection.removeAllRanges();
  selection.addRange(range);
  assert.equal(selection.toString(),'Pay button');
  document.dispatchEvent(new window.Event('selectionchange'));
  assert.equal(find('.kb-on-selection').hidden,false);
  find('.kb-on-selection').click();
  assert.equal(find('#modal .kb-quote span').textContent,'Pay button');
  const now=Date.now();
  find('#modal textarea').value='1. Should this say <b>Confirm</b>?';
  await submit();
  assert.equal(find('.kb-author strong').textContent,'Guest user');
  const created=Date.parse(find('.kb-author time').dateTime);
  assert.ok(created>=now&&created<=Date.now());
  assert.equal(find('.kb-discussion .body-copy ol li').textContent,'Should this say <b>Confirm</b>?');
  assert.equal(find('.kb-discussion .body-copy b'),null);
  assert.match(find('.kb-marker').title,/Should this say <b>Confirm/);
  assert.equal(find('[data-discussion]').textContent,'1 comment');
  await action('knowledge-home');
  assert.equal(find('.kb-row-title .kb-tag').textContent,'Mobile <QA>');
  await action(open);
  assert.equal(find('[data-viewers]').textContent,'1 viewer');
  assert.equal(find('[data-read]').getAttribute('aria-pressed'),'true');
  assert.equal(find('[data-reaction=idea] b').textContent,'1');
  assert.equal(Date.parse(find('.kb-author time').dateTime),created);
  find('.kb-marker').click();
  assert.equal(document.activeElement,find('.kb-discussion .kb-quote button'));
  find('.kb-discussion .kb-quote button').click();
  assert.equal(selection.toString(),'Pay button');
  selection.removeAllRanges();
  document.dispatchEvent(new window.Event('selectionchange'));
  await action('knowledge-comment');
  assert.equal(find('#modal blockquote'),null);
  find('#modal textarea').value='Whole page';
  await submit();
  assert.equal(find('[data-discussion]').textContent,'2 comments');
  window.confirm=()=>true;
  await action('knowledge-archive');
  assert.equal(find('[data-discussion]').textContent,'2 comments');
  assert.equal(find('[data-action=knowledge-comment],[data-delete],[data-read],[data-add-label],.kb-on-selection'),null);
  assert.ok(find('[data-reaction=idea]').disabled);
  await action('knowledge-archive');
  find('.kb-discussion [data-delete]').click();await settle();
  assert.equal(find('[data-discussion]').textContent,'1 comment');
  find('.kb-discussion [data-delete]').click();await settle();
  assert.equal(find('.kb-marker'),null);
  assert.equal(find('.kb-discussion li'),null);
  find('.kb-tag button').click();await settle();
  assert.equal(find('.kb-tag'),null);
  find('[data-reaction=idea]').click();await settle();
  assert.equal(find('[data-reaction=idea]').getAttribute('aria-pressed'),'false');
  assert.deepEqual(calls.map(call=>call.route),['session']);
});

test('Knowledge comments and replies preview and render Markdown after posting and reopening',async t=>{
  const {action,find,submit,window,document}=await knowledgeDemo(t);
  const open='knowledge-page-'+'2'.padStart(32,'0');
  await action('nav-knowledge');
  await action(open);
  await action('knowledge-comment');
  const field=find('#modal textarea');
  assert.equal(field.maxLength,4000);
  assert.equal(field.getAttribute('aria-describedby'),'markdown-support');
  assert.equal(find('#comment-mention-help'),null);
  assert.equal(find('#comment-label').textContent,'Comment');
  field.value='   ';
  field.dispatchEvent(new window.Event('input'));
  find('#preview-tab').click();
  await submit();
  assert.equal(document.activeElement,field);
  assert.equal(find('#write-panel').hidden,false);
  field.value='Where can I find build b97bcf1?';
  field.setSelectionRange(field.value.indexOf('b97bcf1'),field.value.length-1);
  find('[data-format=bold]').click();
  assert.equal(field.value,'Where can I find build **b97bcf1**?');
  find('#preview-tab').click();
  assert.equal(find('#preview-panel strong').textContent,'b97bcf1');
  await submit();
  assert.equal(find('.kb-message .body-copy strong').textContent,'b97bcf1');
  find('.kb-message [data-reply]').click();
  assert.equal(find('.kb-reply-to .body-copy strong').textContent,'b97bcf1');
  assert.equal(find('#comment-label').textContent,'Reply');
  const reply=find('#modal textarea');
  reply.value='See [builds](?knowledge=all) and `git log`.\n\n<img src="bad">';
  reply.setSelectionRange(0,3);
  reply.dispatchEvent(new window.KeyboardEvent('keydown',{key:'u',ctrlKey:true,bubbles:true,cancelable:true}));
  assert.ok(reply.value.startsWith('<u>See</u>'));
  find('#preview-tab').click();
  assert.equal(find('#preview-panel a').target,'_blank');
  assert.equal(find('#preview-panel u').textContent,'See');
  assert.equal(find('#preview-panel code').textContent,'git log');
  assert.equal(find('#preview-panel img'),null);
  await submit();
  const checkReply=()=>{
    const body=find('.kb-thread .kb-message .body-copy');
    assert.equal(body.querySelector('a').dataset.action,'knowledge-page-all');
    assert.equal(body.querySelector('u').textContent,'See');
    assert.equal(body.querySelector('code').textContent,'git log');
    assert.equal(body.querySelector('img'),null);
    assert.equal(body.lastElementChild.textContent,'<img src="bad">');
  };
  checkReply();
  await action('knowledge-home');
  await action(open);
  assert.equal(find('.kb-message .body-copy strong').textContent,'b97bcf1');
  checkReply();
});

test('Knowledge shows replies under their parent, loads earlier replies and keeps children when a comment is removed',async t=>{
  const {action,find,document,window,submit,calls}=await knowledgeDemo(t);
  const open='knowledge-page-'+'2'.padStart(32,'0'), root='.kb-discussion > ol > li';
  const child=root+' > .kb-thread > ol > li';
  await action('nav-knowledge');
  await action(open);
  await action('knowledge-comment');
  find('#modal textarea').value='Question <b>';
  await submit();
  const now=Date.now();
  for(let i=1;i<=4;i++){
    find(root+' > .kb-message [data-reply]').click();
    assert.equal(find('#modal .kb-reply-to strong').textContent,'Reply to Guest user');
    assert.equal(find('#modal .kb-reply-to p').textContent,'Question <b>');
    assert.equal(find('#modal .kb-reply-to b'),null);
    assert.equal(document.activeElement,find('#modal textarea'));
    find('#modal textarea').value='Answer '+i;
    await submit();
    const message=find(child+':last-child > .kb-message');
    assert.equal(message,document.activeElement);
    assert.equal(message.querySelector('strong').textContent,'Guest user');
    assert.equal(message.querySelector('p').textContent,'Answer '+i);
    const created=Date.parse(message.querySelector('time').dateTime);
    assert.ok(created>=now&&created<=Date.now());
  }
  find(child+':last-child [data-reply]').click();
  assert.equal(find('#modal .kb-reply-to p').textContent,'Answer 4');
  find('#modal textarea').value='Follow-up';
  await submit();
  assert.equal(find('[data-discussion]').textContent,'6 comments');
  await action('knowledge-home');
  await action(open);
  const answers=()=>[...document.querySelectorAll(child+' > .kb-message > .body-copy')].map(p=>p.textContent);
  assert.deepEqual(answers(),['Answer 2','Answer 3','Answer 4']);
  const earlier=find(root+' > .kb-thread > .kb-earlier button');
  assert.equal(earlier.textContent,'Show earlier replies');
  earlier.focus();
  earlier.click();await settle();
  assert.deepEqual(answers(),['Answer 1','Answer 2','Answer 3','Answer 4']);
  assert.equal(document.activeElement,find(child+' > .kb-message'));
  const nested=find(child+' .kb-earlier button');
  assert.equal(nested.textContent,'View replies (1)');
  nested.focus();
  nested.click();await settle();
  assert.equal(find(child+' .kb-thread .kb-message > .body-copy').textContent,'Follow-up');
  const followUp=find(child+' .kb-thread .kb-message');
  assert.equal(document.activeElement,followUp);
  followUp.querySelector('[data-reply]').click();
  find('#modal textarea').value='Another question';
  await submit();
  assert.equal(find('.kb-parent').textContent,'In reply to Guest user');
  find('.kb-parent').click();
  assert.equal(document.activeElement,followUp);
  window.confirm=()=>true;
  followUp.querySelector('[data-delete]').click();await settle();
  assert.equal(find('.kb-parent').textContent,'Comment deleted');
  assert.equal(find('.kb-parent').parentElement.querySelector('p').textContent,'Another question');
  find(root+' > .kb-message [data-delete]').click();await settle();
  assert.ok(find(root+' > .kb-message .kb-deleted'));
  assert.equal(find(root+' > .kb-message [data-reply]'),null);
  assert.equal(answers().length,4);
  assert.equal(find('[data-discussion]').textContent,'5 comments');
  await action('knowledge-archive');
  assert.ok(find(child));
  assert.equal(find('.kb-discussion [data-reply],.kb-discussion [data-delete]'),null);
  assert.deepEqual(calls.map(call=>call.route),['session']);
});

test('Knowledge targets the selected parent on every retry, keeps failed reply drafts and shows concurrent replies',async t=>{
  const id='c'.repeat(32), path='knowledge/'+id, attempts=[];
  const parent={id:'b'.repeat(32),author:'Ben',author_id:2,version:7,created:1234,comment:'Question',parentId:null,replyCount:0};
  const other={...parent,id:'a'.repeat(32),parentId:parent.id,created:2000,author:'Ana',author_id:3,comment:'Answer'};
  let posted;
  const {find,submit,document}=await app(t,'/?knowledge='+id+'&workspace=mobile',tester,(route,method,body,url)=>{
    if(route==='session')return {knowledge:true,user:tester};
    if(route===path+'/issues')return {items:[],next:null};
    if(route===path)return {id,title:'Checkout',kind:'module',body:'Press **Pay**.',version:7,created:1,updated:1,
      author:'Ana',editor:'Ana',author_id:3,activity:{viewed:1,viewers:3,read:0,readers:0,labels:[],comments:1,reactions:[]}};
    if(route!==path+'/comments')return;
    if(method==='GET'){
      if(!url.searchParams.has('parentId'))return {version:7,total:1,items:[parent]};
      assert.equal(url.searchParams.get('parentId'),parent.id);
      return {version:7,total:3,items:[posted,other]};
    }
    const input=JSON.parse(body);
    attempts.push(input);
    if(attempts.length===1)return {httpStatus:404,error:'Comment not found.'};
    posted={...parent,id:input.requestId,parentId:parent.id,created:3000,author:'Dev',author_id:tester.id,comment:input.comment};
    return {comment:posted,activity:{comments:3}};
  });
  find('.kb-discussion [data-reply]').click();
  find('#modal textarea').value='Draft';
  await submit();
  assert.ok(find('#modal[open]'));
  assert.match(find('.form-error').textContent,/Comment not found/);
  assert.equal(find('#modal textarea').value,'Draft');
  assert.equal(find('.kb-thread'),null);
  await submit();
  assert.deepEqual(attempts[0],{comment:'Draft',version:7,anchor:null,parentId:parent.id,requestId:attempts[1].requestId});
  assert.deepEqual(attempts[1],attempts[0]);
  assert.deepEqual([...document.querySelectorAll('.kb-thread strong')].map(el=>el.textContent),['Ana','Dev']);
  assert.equal(find('.kb-thread li:last-child time').dateTime,new Date(posted.created).toISOString());
  assert.equal(document.activeElement,find('.kb-thread li:last-child .kb-message'));
  assert.equal(find('[data-discussion]').textContent,'3 comments');
});

test('Knowledge notifications open the exact reply with its context and let readers return to all comments',async t=>{
  const id='a'.repeat(32), path='knowledge/'+id, user={...tester,knowledgeMail:true};
  const parent={id:'b'.repeat(32),version:2,author_id:user.id,author:user.name,created:1,comment:'What changed?',replyCount:5};
  const reply={...parent,id:'c'.repeat(32),parentId:parent.id,author_id:2,author:'Ana <QA>',comment:'Added <button>Pay</button>',replyCount:0};
  const alert={id:42,pageId:id,author:reply.author,title:'Checkout <b>',reply:1,excerpt:reply.comment,created:2345,readAt:null};
  let unread=2;
  const updates=[];
  const {action,submit,find,window,document}=await app(t,'/?workspace=mobile',user,(route,method,body,url)=>{
    if(route==='session')return {user,knowledge:true,knowledgeUnread:unread};
    if(route==='knowledge/notifications'){
      if(method==='PATCH'){
        const fields=JSON.parse(body);
        updates.push(fields);
        unread=fields.id?1:0;
        alert.readAt=12345;
        return {unread};
      }
      if(url.searchParams.get('count'))return {unread};
      if(url.searchParams.get('before'))return {unread,items:[{...alert,id:40,reply:0}],next:null};
      return {unread,items:[alert],next:42};
    }
    if(route===path+'/issues')return {items:[],next:null};
    if(route===path)return {id,title:'Checkout',kind:'module',body:'Pay',version:2,created:1,updated:2,author:'Ana',
      editor:'Ana',author_id:2,activity:{viewed:1,viewers:2,read:0,readers:0,labels:[],comments:6,reactions:[]}};
    if(route===path+'/comments'){
      if(url.searchParams.get('notification')==='42')return {version:2,total:6,thread:[parent,reply]};
      return {version:2,total:6,items:[{...parent,comment:'Full discussion'}],next:null};
    }
    if(route==='account/settings')return {user:{...user,knowledgeMail:JSON.parse(body).knowledgeMail}};
  });
  assert.match(find('.kb-bell').getAttribute('aria-label'),/2 unread/);
  find('.kb-bell').click();await settle();
  assert.equal(find('.kb-inbox strong').textContent,'Ana <QA> replied to your comment');
  assert.equal(find('.kb-inbox bdi').textContent,'Checkout <b>');
  assert.equal(find('.kb-alert-body > span').textContent,reply.comment);
  assert.equal(find('.kb-alert-body button'),null);
  assert.equal(find('.kb-alert-body time').dateTime,new Date(alert.created).toISOString());
  find('.kb-alert-status button').click();await settle();
  assert.equal(find('.kb-inbox li:last-child strong').textContent,'Ana <QA> commented on your article');
  assert.equal(document.activeElement,find('.kb-inbox li:last-child a'));
  assert.deepEqual(updates,[]);
  find('.kb-inbox .kb-unread').click();await settle();
  assert.equal(new URLSearchParams(window.location.search).get('notification'),'42');
  assert.equal(find('.kb-highlight > .body-copy').textContent,reply.comment);
  assert.equal(find('.kb-discussion li > .kb-message > .body-copy').textContent,parent.comment);
  assert.equal(document.activeElement,find('.kb-highlight'));
  assert.equal(find('.kb-bell b').textContent,'1');
  assert.deepEqual(updates,[{id:42}]);
  find('.kb-all-comments').click();await settle();
  assert.equal(new URLSearchParams(window.location.search).get('notification'),null);
  assert.equal(find('.kb-highlight'),null);
  assert.equal(find('.kb-discussion li p').textContent,'Full discussion');
  find('.kb-bell').click();await settle();
  find('.kb-inbox [data-read-all]').click();await settle();
  assert.deepEqual(updates,[{id:42},{through:42}]);
  assert.equal(document.activeElement,find('.kb-inbox [data-reload]'));
  assert.equal(find('.kb-bell b').hidden,true);
  await action('dismiss');
  await action('settings');
  assert.ok(find('[name=knowledgeMail]').checked);
  find('[name=knowledgeMail]').click();
  await submit();
  await action('settings');
  assert.equal(find('[name=knowledgeMail]').checked,false);
  await action('dismiss');
  unread=3;
  Object.defineProperty(document,'hidden',{value:false,configurable:true});
  document.dispatchEvent(new window.Event('visibilitychange'));await settle();
  assert.equal(find('.kb-bell b').textContent,'3');
  assert.equal(find('.kb-bell b').hidden,false);
});

test('Knowledge notification checks pause in hidden tabs and discard stale responses after opening the inbox or signing out',async t=>{
  const old=deferred(),expired=deferred();
  let polls=0;
  const {action,find,window,document}=await app(t,'/?workspace=mobile',tester,(route,method,body,url)=>{
    if(route==='session')return {user:tester,knowledge:true,knowledgeUnread:2};
    if(route==='knowledge/notifications'){
      if(url.searchParams.has('count'))return ++polls===1?old.promise:expired.promise;
      return {unread:0,items:[],next:null};
    }
    if(route==='logout')return {ok:true};
  });
  function visibility(hidden){
    Object.defineProperty(document,'hidden',{value:hidden,configurable:true});
    document.dispatchEvent(new window.Event('visibilitychange'));
  }
  visibility(true);
  assert.equal(polls,0);
  visibility(false);
  visibility(false);
  assert.equal(polls,1);
  find('.kb-bell').click();await settle();
  assert.match(find('.kb-inbox').textContent,/No Knowledge notifications yet/);
  assert.equal(find('.kb-inbox [data-read-all]').hidden,true);
  old.resolve({unread:2});await settle();
  assert.equal(find('.kb-bell b').hidden,true);
  await action('dismiss');
  visibility(false);
  await action('logout');
  expired.resolve({error:'Expired',httpStatus:401});await settle();
  visibility(false);
  assert.equal(polls,2);
  assert.equal(find('.kb-bell'),null);
  assert.equal(find('dialog').open,false);
});

test('a deleted Knowledge notification falls back to the article without acknowledging another message',async t=>{
  const id='d'.repeat(32), path='knowledge/'+id;
  const {find,calls,window}=await app(t,'/?workspace=mobile&knowledge='+id+'&notification=99',tester,(route,method,body,url)=>{
    if(route==='session')return {user:tester,knowledge:true,knowledgeUnread:0};
    if(route===path)return {id,title:'Guide',kind:'module',body:'Guide',version:1,created:1,updated:1,author:'Dev',
      editor:'Dev',author_id:1,activity:{viewed:1,viewers:1,read:0,readers:0,labels:[],comments:0,reactions:[]}};
    if(route===path+'/issues')return {items:[],next:null};
    if(route===path+'/comments')return url.searchParams.has('notification')?{httpStatus:404,error:'Comment not found.'}:
      {version:1,total:0,items:[],next:null};
  });
  assert.match(find('.toast').textContent,/Comment not found/);
  assert.equal(find('.kb-all-comments'),null);
  assert.equal(new URLSearchParams(window.location.search).get('notification'),null);
  assert.ok(!calls.some(c=>c.route==='knowledge/notifications'));
});

test('Knowledge retains a comment draft and retry ID when a page changes before posting',async t=>{
  const id='c'.repeat(32),path='knowledge/'+id,attempts=[];
  const {action,find,submit}=await app(t,'/?knowledge='+id+'&workspace=mobile',tester,(route,method,body)=>{
    if(route==='session')return {knowledge:true,user:tester};
    if(route===path+'/issues')return {items:[],next:null};
    if(route===path)return {id,title:'Checkout',kind:'module',body:'Press **Pay**.',version:7,created:1,updated:1,
      author:'Dev',editor:'Dev',author_id:1,activity:{viewed:1,viewers:2,read:0,readers:1,labels:[],comments:0,reactions:[]}};
    if(route===path+'/comments'&&method==='POST'){
      attempts.push(JSON.parse(body));
      return {httpStatus:409,error:'This page changed. Open the latest version before saving.'};
    }
  });
  await action('knowledge-comment');
  find('#modal textarea').value='Keep my draft.';
  await submit();
  assert.ok(find('#modal[open]'));
  assert.match(find('.form-error').textContent,/This page changed/);
  assert.ok(find('.form-error a').href.includes(id));
  assert.equal(find('#modal textarea').value,'Keep my draft.');
  await submit();
  assert.equal(attempts.length,2);
  assert.match(attempts[0].requestId,/^[a-f0-9]{32}$/);
  assert.deepEqual(attempts[0],{comment:'Keep my draft.',version:7,anchor:null,requestId:attempts[1].requestId});
  assert.equal(find('.kb-discussion li'),null);
});

test('Knowledge reviews the local file, keeps edits between sheets and sends just the selected articles',async t=>{
  const id='a'.repeat(32), path='knowledge/'+id;
  let saved;
  const {action,find,submit,window,drag,calls}=await app(t,'/?knowledge=all&workspace=mobile',tester,(route,method,body)=>{
    if(route==='session')return {knowledge:true,knowledgeImport:true,user:tester};
    if(route==='knowledge'||route===path+'/issues')return {items:[],next:null,groups:[]};
    if(route==='knowledge/import'){
      assert.equal(method,'POST');
      saved=JSON.parse(body);
      return {ids:[id]};
    }
    if(route===path)return {id,...saved.pages[0],version:1,created:1,updated:1,author:'Dev',editor:'Dev',author_id:1};
  });
  await action('knowledge-import');
  const initialCalls=calls.length;
  const input=find('.kb-file-drop input');
  Object.defineProperty(input,'files',{value:[sampleWorkbook()]});
  input.dispatchEvent(new window.Event('change',{bubbles:true}));
  for(let i=0;i<150&&!find('.kb-review');i++)await delay(10);
  assert.equal(calls.length,initialCalls);
  assert.ok(find('.kb-review'));
  assert.equal(find('[name=folder]').value,'Rollout');
  const title=find('[name=title]');
  assert.equal(title.value,'Launch');
  title.value='Launch plan';
  title.dispatchEvent(new window.Event('input',{bubbles:true}));
  const body=find('#issue-body');
  body.value+='\n\nNew details';
  body.dispatchEvent(new window.Event('input',{bubbles:true}));
  find('[data-next]').click();
  assert.equal(title.value,'Follow-up');
  find('.kb-include input').click();
  find('[data-prev]').click();
  assert.equal(title.value,'Launch plan');
  assert.equal(find('#issue-body').value,body.value);
  const press=keyboard({window});
  assert.equal(await press('f',{},find('.kb-resize')),false);
  assert.ok(!find('.kb-fullscreen'));
  assert.ok(await press('Enter',{altKey:true},find('#issue-body')));
  find('#preview-tab').click();
  assert.equal(find('#preview-panel td').textContent,'First | phase');
  window.confirm=()=>false;
  await action('dismiss');
  assert.ok(find('.kb-fullscreen[open]'));
  await submit();
  assert.match(saved.requestId,/^[a-f0-9]{32}$/);
  assert.deepEqual(saved.pages,[{title:'Launch plan',body:body.value,folder:'Rollout',kind:'note',visibility:'members'}]);
  assert.equal(find('[name=visibility]'),null);
  assert.equal(find('.kb-reader h1').textContent,'Launch plan');
  await action('knowledge-home');await action('knowledge-import');
  drag(find('.kb-file-drop'),'drop',[new File(['invalid'],'wrong.docx')]);
  for(let i=0;i<40&&find('.kb-transfer [role=alert]').hidden;i++)await delay(10);
  assert.match(find('.kb-transfer [role=alert]').textContent,/readable DOCX/);
  assert.equal(calls.filter(({route})=>route==='knowledge/import').length,1);
});

test('Knowledge imports a workbook locally, exports only chosen pages and never uploads the source',async t=>{
  const {action,find,submit,window,drag,calls}=await knowledgeDemo(t);
  await action('nav-knowledge');await action('knowledge-import');
  drag(find('.kb-file-drop'),'drop',[sampleWorkbook()]);
  for(let i=0;i<150&&!find('.kb-review');i++)await delay(10);
  assert.ok(find('.kb-review'));
  await submit();await settle();
  assert.equal(find('.kb-list-heading h2').textContent,'Rollout');
  assert.equal(window.document.querySelectorAll('.kb-row-title').length,2);
  let blob,name;
  t.mock.method(URL,'createObjectURL',value=>{blob=value;return 'blob:test';});
  t.mock.method(window.HTMLAnchorElement.prototype,'click',function(){name=this.download;});
  await action('knowledge-export');
  assert.equal(window.document.querySelectorAll('.kb-checklist input').length,2);
  find('.kb-choose input').click();
  assert.ok(find('[data-download]').disabled);
  find('.kb-checklist input').click();
  const title=find('.kb-checklist span').firstChild.textContent.trim();
  find('[name=format][value=xlsx]').click();
  find('[data-download]').click();
  for(let i=0;i<150&&!blob;i++)await delay(10);
  assert.equal(name,title+'.xlsx');
  const {convertDocument}=await import('../public/knowledge-import.js');
  const pages=await convertDocument(new File([blob],name));
  assert.equal(pages.length,1);
  assert.equal(pages[0].title,title);
  assert.ok(!calls.some(call=>call.route.startsWith('knowledge')));
});

test('Page details keep the current audience visible when collapsed',async t=>{
  const {action,find,change}=await knowledgeDemo(t);
  await action('nav-knowledge');
  await action('knowledge-new');
  const toggle=find('.kb-details-toggle'), audience=find('[name=visibility]');
  assert.equal(toggle.getAttribute('aria-expanded'),'false');
  assert.equal(toggle.querySelector('span').textContent,'Team members only');
  toggle.click();
  assert.equal(toggle.getAttribute('aria-expanded'),'true');
  change(audience,'admins');
  toggle.click();
  assert.equal(toggle.getAttribute('aria-expanded'),'false');
  assert.equal(toggle.querySelector('span').textContent,'Admins only');
  assert.equal(audience.value,'admins');
});

test('Knowledge suggests localized page types and existing folders without choosing one',async t=>{
  const {action,find}=await knowledgeDemo(t,'zh-CN');
  await action('nav-knowledge');
  await action('knowledge-new');
  const {folder,kind}=find('form[data-form=knowledge]').elements;
  const names=[...folder.list.options].map(option=>option.value);
  assert.deepEqual(names.slice(0,6),[...kind.options].map(option=>option.textContent));
  assert.ok(names.includes('Engineering'));
  assert.equal(new Set(names).size,names.length);
  assert.equal(folder.value,'');
  folder.value='Extra';
  kind.value='project';
  kind.dispatchEvent(new window.Event('change'));
  assert.equal(folder.value,'Extra');
});

for(const [platform,shortcut,modifier] of [['Win32','Ctrl+V','ctrlKey'],['MacIntel','Cmd+V','metaKey']]){
  test('Knowledge pastes a screenshot at the caret with '+shortcut,async t=>{
    const ui=await knowledgeDemo(t,'en',{prepare(window){
      Object.defineProperty(window.navigator,'platform',{value:platform});
    }});
    const {action,find,window,document}=ui;
    await action('nav-knowledge');
    await action('knowledge-new');
    const field=find('#issue-body');
    field.value='BeforeAfter';
    field.focus();
    field.setSelectionRange(6,6);
    const image=new window.File(['screenshot'],'image.png',{type:'image/png'});
    const items=[{kind:'string'},{kind:'file',getAsFile:()=>image}];
    const paste=(text,files)=>{
      const event=new window.Event('paste',{bubbles:true,cancelable:true});
      field.dispatchEvent(Object.assign(event,{clipboardData:{
        types:['Files','text/plain'],items,files,getData:()=>text,
      }}));
      return event.defaultPrevented;
    };
    // A copied range in a spreadsheet can also include an image.
    assert.equal(paste('A\tB',[image]),false);
    assert.equal(field.value,'BeforeAfter');
    assert.equal(await keyboard(ui)('v',{[modifier]:true},field),false);
    // Browsers may expose just items, or both lists and an empty text entry.
    assert.equal(paste('',platform==='MacIntel'?[]:[image]),true);
    assert.match(field.value,/^Before\n\n\[image\.png\]\(\?attachment=[a-f0-9]{32}\)\n\nAfter$/);
    assert.equal(field.selectionStart,field.value.indexOf('After'));
    assert.equal(field.selectionEnd,field.selectionStart);
    assert.equal(document.activeElement,field);
    assert.equal(field.form.pageUploads().length,1);
    assert.ok(find('.kb-file-strip img'));
    assert.ok(find('.kb-file-help').textContent.includes(shortcut));
    find('#preview-tab').click();
    assert.equal(find('#preview-panel .document-card a').download,'image.png');
  });
}

test('Knowledge inserts and removes files at the cursor, previews media and saves only referenced files',async t=>{
  const id='b'.repeat(32), path='knowledge/'+id;
  let page,posted;
  const urls=new Set();
  const {action,find,drag,window,document,submit,calls}=await app(t,'/?workspace=mobile&knowledge=all',tester,(route,method,data)=>{
    if(route==='session')return {user:tester,workspace:{code:'mobile',videoMiB:1},knowledge:true,knowledgeAttachments:true};
    if(route==='knowledge'&&method==='POST'){
      posted=data;
      const fields=JSON.parse(data.get('page'));
      const files=data.getAll('files').map(({name,type,size},i)=>({name,type,size,ref:fields.uploads[i]}));
      page={...fields,files,id,version:1,editor:'Dev',author:'Dev',author_id:1,updated:1,created:1};
      return {id,version:1};
    }
    if(route==='knowledge')return {items:page?[{...page,files:undefined}]:[],groups:[],next:null};
    if(route===path+'/issues')return {items:[],reader:{version:page.version}};
    if(route===path)return page;
    if(route.startsWith(path+'/files/'))return new Response(sampleWorkbook());
  },{prepare(window){
    window.URL.createObjectURL=()=>{const url='blob:'+crypto.randomUUID();urls.add(url);return url;};
    window.URL.revokeObjectURL=url=>urls.delete(url);
  }});
  await action('knowledge-new');
  const form=find('form[data-form=knowledge]'),{title,body}=form.elements;
  assert.equal(find('[data-insert=file]').textContent,'Insert file');
  assert.match(find('.kb-file-help').textContent,/videos up to 1 MB/);
  title.value='Instructions';
  body.value='BeforeAfter';
  body.setSelectionRange(6,6);
  const file=(name,type,data='test')=>new window.File([data],name,{type});
  drag(body,'drop',[file('big.mov','video/quicktime',new Uint8Array(1048577))]);
  assert.equal(body.value,'BeforeAfter');
  const pasted=Object.assign(new window.Event('paste',{bubbles:true,cancelable:true}),
    {clipboardData:{files:[file('photo [1].png','image/png')],types:['Files'],getData:()=>''}});
  body.dispatchEvent(pasted);
  assert.ok(pasted.defaultPrevented);
  const input=find('#write-panel input[type=file]');
  Object.defineProperty(input,'files',{value:[file('demo.webm','video/webm'),file('events.zip','application/zip'),
    file('table.xlsx','application/octet-stream'),new File(['audio'],'voice.mp3',{type:'audio/mpeg'})]});
  input.dispatchEvent(new window.Event('change'));
  assert.equal(document.querySelectorAll('.kb-file-strip .document-card').length,5);
  assert.ok(find('.kb-file-strip img'));
  assert.ok(find('.kb-file-strip video'));
  await settle();
  assert.match(find('.kb-file-strip audio').src,/^blob:/);
  find('[aria-label="Remove voice.mp3"]').click();
  assert.ok(find('.kb-file-strip [data-format=zip] .file-placeholder'));
  find('[aria-label="Remove events.zip"]').click();
  assert.doesNotMatch(body.value,/events.zip/);
  assert.match(body.value,/^Before[\s\S]*attachment=[a-f0-9]{32}[\s\S]*After$/);
  find('#preview-tab').click();
  await settle();
  assert.ok(find('#preview-panel img'));
  assert.ok(find('#preview-panel video'));
  assert.equal(calls.filter(call=>call.method==='POST').length,0);
  find('#preview-panel [data-format=png] button').click();
  await settle();
  assert.equal(find('.attachment-viewer h2').textContent,'photo [1].png');
  find('.attachment-viewer [autofocus]').click();
  await submit();
  assert.deepEqual(posted.getAll('files').map(file=>file.name),['photo [1].png','demo.webm','table.xlsx']);
  assert.equal(urls.size,0);
  assert.match(find('.kb-body img').src,/knowledge\/[a-f0-9]+\/files\/[a-f0-9]+\?workspace=mobile/);
  assert.equal(find('.kb-body video').src,find('.kb-body [data-format=webm] a').href);
  for(let i=0;i<150&&find('.kb-body .document-card button:disabled');i++)await delay(10);
  assert.match(find('.kb-body .document-excerpt').textContent,/Launch/);
  // The library preloads Markdown without the attachment metadata.
  await action('knowledge-home');
  await action('knowledge-page-'+id);
  assert.ok(find('.kb-body img'));
  await action('knowledge-edit');
  assert.equal(document.querySelectorAll('.kb-file-strip .document-card').length,3);
  assert.deepEqual(find('form[data-form=knowledge]').pageUploads(),[]);
});

test('Knowledge passage comments work before and after an attachment on a new page',async t=>{
  const {action,find,submit,drag,window,document}=await knowledgeDemo(t);
  window.Range.prototype.getClientRects=()=>[{top:123,height:18}];
  await action('nav-knowledge');
  await action('knowledge-new');
  const {title,body}=find('[data-form=knowledge]').elements;
  title.value='Testing insertions';
  body.value='## Section 1\n\n[ISSUE-TRACKER-061](?issue=61)\n\n**After**';
  body.setSelectionRange(body.value.indexOf('**'),body.value.indexOf('**'));
  drag(body,'drop',[new File(['image'],'image.png',{type:'image/png'})]);
  // A Markdown label can differ from the filename displayed by the card.
  body.value=body.value.replace('[image.png]','[**Screen** shot]');
  await submit();
  assert.equal(find('.kb-body .file-caption bdi').textContent,'image.png');
  function select(selector){
    const range=document.createRange();
    range.selectNodeContents(find('.kb-body '+selector));
    const selection=window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new window.Event('selectionchange'));
    return find('.kb-on-selection');
  }
  assert.equal(select('h2').hidden,false);
  assert.equal(select('.file-caption').hidden,true);
  const button=select('p > strong');
  assert.equal(button.hidden,false);
  button.click();
  assert.equal(find('#modal .kb-quote span').textContent,'After');
  find('#modal textarea').value='Check this step.';
  await submit();
  assert.equal(find('.kb-discussion .kb-quote button span').textContent,'After');
  assert.match(find('.kb-marker').title,/Check this step/);
});

test('Knowledge keeps demo files local through edits, history and restore',async t=>{
  const {action,find,submit,drag,change,calls}=await knowledgeDemo(t,'en',{prepare(window){
    window.URL.createObjectURL=URL.createObjectURL;
    window.URL.revokeObjectURL=URL.revokeObjectURL;
  }});
  await action('nav-knowledge');
  await action('knowledge-new');
  find('[name=title]').value='Local design';
  drag(find('[name=body]'),'drop',[new File(['image'],'draft.png',{type:'image/png'})]);
  await submit();
  assert.equal(find('.kb-body a').download,'draft.png');
  assert.match(find('.kb-body img').src,/^blob:/);
  await action('knowledge-edit');
  find('.kb-file-strip .text-btn').click();
  find('[name=body]').value='Revised';
  await submit();
  assert.equal(find('.kb-body img'),null);
  await action('knowledge-history');
  change(find('.kb-history select'),'1');await settle();
  assert.equal(find('.kb-snapshot .document-card a').download,'draft.png');
  find('.kb-snapshot > button').click();
  assert.equal(find('.kb-file-strip .document-card a').download,'draft.png');
  await submit();
  assert.match(find('.kb-body img').src,/^blob:/);
  assert.deepEqual(calls.map(c=>c.route),['session']);
});

test('Knowledge keyboard navigation, templates, formatting, preview, editing and history stay inside the private demo',async t=>{
  const ui=await knowledgeDemo(t), {action,change,find,window,calls,submit}=ui, press=keyboard(ui);
  await press('g');await press('k');
  assert.ok(find('[data-action=nav-knowledge][aria-current]'));
  await press('/');
  assert.equal(window.document.activeElement,find('#knowledge-search'));
  await action('knowledge-new');
  const form=find('[data-form=knowledge]'), {title,folder,kind,body}=form.elements;
  assert.equal(body.labels[0].textContent,'Page content');
  assert.equal(body.getAttribute('aria-describedby'),'markdown-support');
  assert.equal(find('.markdown-heading #markdown-support').textContent.trim(),'Markdown supported');
  title.value='Why [we] chose this';folder.value='My folder';
  change(kind,'decision');
  assert.match(body.value,/## Options considered\n[\s\S]*## Rationale/);
  change(kind,'release');
  assert.match(body.value,/## Known issues/);
  body.value='    [Example](?issue=61)';
  find('#preview-tab').click();
  assert.equal(find('#preview-panel code').textContent.trim(),'[Example](?issue=61)');
  assert.equal(find('#preview-panel a'),null);
  find('#write-tab').click();
  body.value='Balance retries';
  change(kind,'decision');
  assert.equal(body.value,'Balance retries');
  body.setSelectionRange(0,7);
  find('[data-format=bold]').click();
  assert.equal(body.value,'**Balance** retries');
  body.setSelectionRange(body.value.length,body.value.length);
  find('[data-insert=issue]').click();await settle();
  const query=find('.knowledge-picker input');
  query.value='ISSUE-TRACKER-061';
  query.dispatchEvent(new window.Event('input',{bubbles:true}));await settle();
  assert.equal(find('.knowledge-suggestions small').textContent,'ISSUE-TRACKER-061');
  await press('Enter',{},query);
  assert.match(body.value,/\[ISSUE-TRACKER-061\]\(\?issue=61\)$/);
  find('#preview-tab').click();
  assert.equal(find('#preview-panel a').target,'_blank');
  assert.equal(find('#preview-panel strong').textContent,'Balance');
  await press('Enter',{ctrlKey:true},find('#preview-tab'));
  assert.equal(find('.kb-reader h1').textContent,title.value);
  const url=new URL(window.location.href);
  assert.match(url.searchParams.get('knowledge'),/^[a-f0-9]{32}$/);
  assert.equal(url.searchParams.get('demo'),'1');
  assert.equal(find('.kb-context a').dataset.action,'issue-61');
  assert.equal(find('.kb-body a').dataset.action,'issue-61');
  await action('knowledge-edit');
  find('[name=body]').value='Revised';
  await submit();
  assert.equal(find('.kb-body').textContent,'Revised');
  assert.equal(find('.kb-context li'),null);
  await action('knowledge-history');
  change(find('.kb-history select'),'1');await settle();
  assert.equal(find('.kb-snapshot strong').textContent,'Balance');
  find('.kb-snapshot button').click();
  assert.equal(find('[name=body]').value,body.value);
  await submit();
  assert.match(find('.kb-byline').textContent,/v3/);
  await action('knowledge-folder');
  assert.equal(find('[data-folder][aria-current]').dataset.folder,'My folder');
  assert.equal(find('.kb-row-title strong').textContent,title.value);
  assert.deepEqual(calls.map(c=>c.route),['session']);
});

for(const [platform,mod,modifier] of [['Win32','Ctrl','ctrlKey'],['MacIntel','Cmd','metaKey']]){
  test('Knowledge formats selected page content with '+mod+'+B/I/U/H',async t=>{
    const ui=await knowledgeDemo(t,'en',{prepare(window){
      Object.defineProperty(window.navigator,'platform',{value:platform});
    }});
    const {action,find,document,submit}=ui, press=keyboard(ui);
    await action('nav-knowledge');await action('knowledge-new');
    const {title,body}=find('[data-form=knowledge]').elements;
    title.value='Formatting';
    body.value='Intro\nSummary\nBold Italic Underline';
    const keys={[modifier]:true};
    title.select();
    assert.equal(await press('b',keys,title),false);
    assert.equal(await press('h',keys,title),false);
    body.focus();
    body.setSelectionRange(0,5);
    for(const extra of [{shiftKey:true},{altKey:true},{isComposing:true},{ctrlKey:true,metaKey:true}])
      assert.equal(await press('b',{...keys,...extra}),false);
    for(const [key,label,format] of [['b','Bold','bold'],['I','Italic','italic'],['u','Underline','underline'],['h','Summary','heading']]){
      const original=body.value;
      const start=body.value.indexOf(label);
      body.setSelectionRange(start,start+label.length);
      assert.ok(await press(key,keys));
      assert.equal(document.activeElement,body);
      assert.equal(body.value.slice(body.selectionStart,body.selectionEnd),label);
      const button=find('[data-format='+format+']');
      assert.equal(button.getAttribute('aria-pressed'),'true');
      assert.ok(button.title.includes(mod+'+'+key.toUpperCase()));
      assert.ok(button.hasAttribute('aria-keyshortcuts'));
      const value=body.value;
      assert.ok(await press(key,{...keys,repeat:true}));
      assert.equal(body.value,value);
      assert.ok(await press(key,keys));
      assert.equal(body.value,original);
      assert.equal(button.getAttribute('aria-pressed'),'false');
      assert.equal(body.value.slice(body.selectionStart,body.selectionEnd),label);
      assert.ok(await press(key,keys));
      assert.equal(body.value,value);
    }
    assert.equal(body.value,'Intro\n## Summary\n**Bold** *Italic* <u>Underline</u>');
    assert.equal(find('.markdown-count').textContent,body.value.length+' / 32000');
    find('#preview-tab').click();
    for(const host of ['#preview-panel','.kb-body']){
      if(host==='.kb-body')await submit();
      for(const [tag,text] of [['h2','Summary'],['strong','Bold'],['em','Italic'],['u','Underline']])
        assert.equal(find(host+' '+tag).textContent,text);
    }
    await action('knowledge-edit');
    const saved=find('[name=body]'), caret=saved.value.indexOf('Underline')+2;
    saved.setSelectionRange(caret,caret);
    saved.focus();
    assert.equal(find('[data-format=underline]').getAttribute('aria-pressed'),'true');
    find('[name=title]').focus();
    assert.equal(find('.knowledge-tools [aria-pressed=true]'),null);
  });
}

// jsdom does not perform the browser's default textarea edit after beforeinput.
function typeInPage(ui,field,text){
  for(const char of text){
    const inputType=char==='\n'?'insertLineBreak':'insertText';
    const init={bubbles:true,inputType,data:char==='\n'?null:char};
    if(!field.dispatchEvent(new ui.window.InputEvent('beforeinput',{...init,cancelable:true})))continue;
    field.setRangeText(char,field.selectionStart,field.selectionEnd,'end');
    field.dispatchEvent(new ui.window.InputEvent('input',init));
  }
}

for(const modifier of ['ctrlKey','metaKey']){
  test('Knowledge number shortcuts toggle H1 through H6 at the caret using Alt and '+modifier,async t=>{
    const mac=modifier==='metaKey';
    const ui=await knowledgeDemo(t,'en',{prepare(window){
      Object.defineProperty(window.navigator,'platform',{value:mac?'MacIntel':'Win32'});
    }});
    const {action,find}=ui,press=keyboard(ui);
    await action('nav-knowledge');await action('knowledge-new');
    const {body,title}=find('[data-form=knowledge]').elements;
    const levels=find('[data-heading-level]'),heading=find('[data-format=heading]'),keys={[modifier]:true,altKey:true};
    assert.ok(levels.title.includes(mac?'Cmd+Option+1–6':'Ctrl+Alt+1–6'));
    for(let n=0;n<=6;n++){
      const label=n?'H'+n:'Normal text';
      assert.equal(levels.options[n].text,label+' · '+(mac?'Cmd+Option+':'Ctrl+Alt+')+n);
    }
    assert.equal(await press('1',keys,title),false);
    body.focus();
    assert.equal(await press('@',{ctrlKey:true,altKey:true,code:'Digit2',modifierAltGraph:true}),false);
    for(const key of ['7','8','9'])assert.equal(await press(key,keys),false);
    for(const key of ['b','i','u','h'])assert.equal(await press(key,keys),false);
    for(const extra of [{shiftKey:true},{[modifier]:false},{isComposing:true},{ctrlKey:true,metaKey:true}])
      assert.equal(await press('1',{...keys,...extra}),false);
    const original='Before\nTitle\nAfter';
    body.value=original;
    body.setSelectionRange(9,9);
    for(let n=1;n<=6;n++){
      const key=String(n),formatted='Before\n'+'#'.repeat(n)+' Title\nAfter';
      assert.equal(levels.options[n].getAttribute('aria-keyshortcuts'),'Control+Alt+'+n+' Meta+Alt+'+n);
      assert.equal(await press(key,{[modifier]:true,code:'Digit'+n}),false);
      assert.equal(body.value,original);
      assert.ok(await press(key,keys));
      assert.equal(body.value,formatted);
      assert.equal(levels.value,key);
      assert.equal(heading.getAttribute('aria-pressed'),'true');
      assert.equal(body.selectionStart,10+n);
      assert.equal(body.selectionEnd,body.selectionStart);
      assert.ok(await press(key,{...keys,repeat:true}));
      assert.equal(body.value,formatted);
      assert.ok(await press(key,keys));
      assert.equal(body.value,original);
      assert.equal(body.selectionStart,9);
      assert.equal(heading.getAttribute('aria-pressed'),'false');
    }
    body.value='';
    assert.ok(await press(mac?'¢':'4',{...keys,code:'Digit4'}));
    typeInPage(ui,body,'Heading\nPlain');
    assert.equal(body.value,'#### Heading\nPlain');
    assert.equal(heading.getAttribute('aria-pressed'),'false');
    await press('h',{[modifier]:true});
    assert.equal(body.value,'#### Heading\n#### Plain');
  });

  test('Knowledge resets any heading to normal text using Alt+0 and '+modifier,async t=>{
    const ui=await knowledgeDemo(t), {action,find}=ui,press=keyboard(ui);
    await action('nav-knowledge');await action('knowledge-new');
    const {body,title}=find('[data-form=knowledge]').elements;
    const keys={[modifier]:true,altKey:true,code:'Digit0'};
    assert.equal(await press('0',keys,title),false);
    body.focus();
    for(let level=1;level<=6;level++){
      body.value='#'.repeat(level)+' **Title**\n# Next';
      body.setSelectionRange(level+5,level+5);
      assert.equal(await press('0',{[modifier]:true}),false);
      assert.ok(await press(modifier==='metaKey'?'º':'0',keys));
      assert.equal(body.value,'**Title**\n# Next');
      assert.equal(body.selectionStart,4);
      assert.equal(find('[data-format=heading]').getAttribute('aria-pressed'),'false');
      await press('0',keys);
      assert.equal(body.value,'**Title**\n# Next');
    }
    body.value='Title\n===\nplain\n###### Last';
    body.select();
    await press('0',keys);
    assert.equal(body.value,'Title\nplain\nLast');
    assert.equal(body.selectionEnd,body.value.length);
  });

  test('Knowledge number shortcuts change selected heading levels and restore plain text using Alt and '+modifier,async t=>{
    const ui=await knowledgeDemo(t), {action,find}=ui,press=keyboard(ui),keys={[modifier]:true,altKey:true};
    await action('nav-knowledge');await action('knowledge-new');
    const body=find('[name=body]');
    body.focus();
    body.value='Before **Title** after';
    body.setSelectionRange(9,14);
    await press('2',keys);
    await press('5',keys);
    assert.equal(body.value,'Before \n##### **Title**\n after');
    assert.equal(body.value.slice(body.selectionStart,body.selectionEnd),'Title');
    await press('5',keys);
    assert.equal(body.value,'Before **Title** after');
    assert.equal(body.value.slice(body.selectionStart,body.selectionEnd),'Title');
    body.value='# One\n## Two';
    body.select();
    await press('1',keys);
    assert.equal(body.value,'# One\n# Two');
    await press('1',keys);
    assert.equal(body.value,'One\nTwo');
    body.value='### First\n### Second';
    body.setSelectionRange(5,5);
    await press('3',keys);
    assert.equal(body.value,'First\n### Second');
  });

  test('Knowledge toggles the current line as a heading and Enter starts a paragraph using '+modifier,async t=>{
    const ui=await knowledgeDemo(t), {action,find,submit}=ui,press=keyboard(ui);
    await action('nav-knowledge');await action('knowledge-new');
    const {title,body}=find('[data-form=knowledge]').elements;
    const heading=find('[data-format=heading]'),keys={[modifier]:true};
    title.value='Headings';
    body.focus();
    const check=(value,at,active)=>{
      assert.equal(body.value,value);
      assert.equal(body.selectionStart,at);
      assert.equal(body.selectionEnd,at);
      assert.equal(heading.getAttribute('aria-pressed'),String(active));
    };
    for(const extra of [{shiftKey:true},{altKey:true},{isComposing:true},{ctrlKey:true,metaKey:true}])
      assert.equal(await press('h',{...keys,...extra}),false);
    assert.ok(await press('h',keys));
    check('## ',3,true);
    assert.ok(await press('h',{...keys,repeat:true}));
    check('## ',3,true);
    heading.click();
    check('',0,false);
    heading.click();
    typeInPage(ui,body,'Overview\n');
    check('## Overview\n',12,false);
    typeInPage(ui,body,'Details\nNext');
    const draft=body.value,at=draft.indexOf('Details')+3;
    body.setSelectionRange(at,at);
    assert.ok(await press('H',keys));
    check('## Overview\n## Details\nNext',at+3,true);
    assert.ok(await press('h',keys));
    check(draft,at,false);
    body.setSelectionRange(draft.length,draft.length);
    assert.ok(await press('h',keys));
    typeInPage(ui,body,'\nParagraph');
    check('## Overview\nDetails\n## Next\nParagraph',body.value.length,false);
    find('#preview-tab').click();
    for(const host of ['#preview-panel','.kb-body']){
      if(host==='.kb-body')await submit();
      assert.deepEqual([...find(host).querySelectorAll('h2,p')].map(el=>[el.localName,el.textContent]),
        [['h2','Overview'],['p','Details'],['h2','Next'],['p','Paragraph']]);
    }
  });

  test('Knowledge toggles typing styles without a selection using '+modifier,async t=>{
    const ui=await knowledgeDemo(t), {action,find,document,submit}=ui,press=keyboard(ui);
    await action('nav-knowledge');await action('knowledge-new');
    const {title,body}=find('[data-form=knowledge]').elements;
    title.value='Typing';
    const button=format=>find('[data-format='+format+']');
    const keys={[modifier]:true};
    body.focus();
    assert.equal(await press('b',{...keys,shiftKey:true}),false);
    assert.equal(await press('i',{...keys,isComposing:true}),false);
    assert.ok(await press('b',keys));
    assert.ok(await press('b',{...keys,repeat:true}));
    assert.equal(button('bold').getAttribute('aria-pressed'),'true');
    assert.equal(body.value,'');
    assert.equal(find('.markdown-count').textContent,'0 / 32000');
    typeInPage(ui,body,'Hello world');
    assert.equal(body.value,'**Hello world**');
    button('bold').click();
    button('bold').click();
    typeInPage(ui,body,'!');
    assert.equal(body.value,'**Hello world!**');
    assert.ok(await press('b',keys));
    assert.equal(button('bold').getAttribute('aria-pressed'),'false');
    typeInPage(ui,body,' plain ');
    button('italic').click();
    assert.equal(document.activeElement,body);
    typeInPage(ui,body,'italic ');
    assert.ok(await press('u',keys));
    assert.equal(button('italic').getAttribute('aria-pressed'),'true');
    assert.equal(button('underline').getAttribute('aria-pressed'),'true');
    typeInPage(ui,body,'both');
    assert.ok(await press('i',keys));
    typeInPage(ui,body,' under\nnext');
    button('underline').click();
    typeInPage(ui,body,' end');
    assert.equal(body.selectionStart,body.value.length);
    assert.equal(body.selectionEnd,body.selectionStart);
    assert.equal(find('.markdown-count').textContent,body.value.length+' / 32000');
    find('#preview-tab').click();
    for(const host of ['#preview-panel','.kb-body']){
      if(host==='.kb-body')await submit();
      const panel=find(host);
      assert.equal(panel.querySelector('strong').textContent,'Hello world!');
      assert.equal(panel.querySelector('em').textContent,'italic');
      assert.equal(panel.querySelector('em u,u em').textContent,'both');
      assert.equal([...panel.querySelectorAll('u')].map(node=>node.textContent).join(' '),'both under next');
      assert.ok(panel.textContent.endsWith('next end'));
    }
  });
}

test('Knowledge heading dropdown applies all six levels and keeps them in Preview and saved pages',async t=>{
  const ui=await knowledgeDemo(t,'en',{prepare(window){
    window.CSS={supports:(property,value)=>property==='appearance'&&value==='base-select'};
    Object.defineProperty(window.navigator,'platform',{value:'Win32'});
  }}), {action,find,change,document,submit}=ui;
  await action('nav-knowledge');await action('knowledge-new');
  const {title,body}=find('[data-form=knowledge]').elements;
  const button=find('[data-format=heading]'),levels=button.nextElementSibling;
  assert.equal(levels.getAttribute('aria-label'),'Heading level');
  assert.deepEqual([...levels.options].filter(o=>!o.hidden).map(o=>o.text),['Normal text','H1','H2','H3','H4','H5','H6']);
  assert.deepEqual([...levels.options].filter(o=>!o.hidden).map(o=>o.dataset.shortcut),
    [0,1,2,3,4,5,6].map(n=>'Ctrl+Alt+'+n));
  assert.equal(levels.options[0].getAttribute('aria-keyshortcuts'),'Control+Alt+0 Meta+Alt+0');
  title.value='Hierarchy';
  body.focus();
  for(let n=1;n<=6;n++){
    levels.focus();
    change(levels,String(n));
    assert.equal(document.activeElement,body);
    assert.equal(levels.value,String(n));
    assert.equal(button.getAttribute('aria-pressed'),'true');
    typeInPage(ui,body,'Title '+n+'\n');
    assert.equal(button.getAttribute('aria-pressed'),'false');
    assert.ok(body.value.endsWith('#'.repeat(n)+' Title '+n+'\n'));
  }
  typeInPage(ui,body,'Body');
  find('#preview-tab').click();
  for(const host of ['#preview-panel','.kb-body']){
    if(host==='.kb-body')await submit();
    for(let n=1;n<=6;n++)assert.equal(find(host+' h'+n).textContent,'Title '+n);
    assert.equal(find(host+' p').textContent,'Body');
  }
  await action('knowledge-edit');
  const saved=find('[name=body]');
  saved.setSelectionRange(2,2);
  saved.focus();
  assert.equal(find('[data-heading-level]').value,'1');
});

test('Knowledge heading dropdown returns headings and mixed selections to Normal text',async t=>{
  const ui=await knowledgeDemo(t), {action,find,change,document,window}=ui;
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('[name=body]'),levels=find('[data-heading-level]'),heading=find('[data-format=heading]');
  body.value='**Title**';
  body.setSelectionRange(4,4);
  body.focus();
  const normal=()=>{
    assert.notEqual(levels.value,'0');
    levels.focus();
    change(levels,'0');
    assert.equal(document.activeElement,body);
    assert.equal(levels.value,'0');
    assert.equal(heading.getAttribute('aria-pressed'),'false');
  };
  for(let n=1;n<=6;n++){
    levels.focus();
    change(levels,String(n));
    assert.equal(body.value,'#'.repeat(n)+' **Title**');
    normal();
    assert.equal(body.value,'**Title**');
    assert.equal(body.selectionStart,4);
    assert.equal(body.selectionEnd,4);
  }
  heading.click();
  assert.equal(body.value,'###### **Title**');
  body.value='## **Title**\nPlain\n\nLast\n===';
  body.select();
  body.dispatchEvent(new window.Event('select'));
  assert.equal(levels.value,'');
  normal();
  assert.equal(body.value,'**Title**\nPlain\n\nLast');
  assert.equal(body.selectionStart,0);
  assert.equal(body.selectionEnd,body.value.length);
});

test('Knowledge heading dropdown changes existing levels and keeps the caret and shortcuts in sync',async t=>{
  const ui=await knowledgeDemo(t), {action,find,change,window}=ui,press=keyboard(ui);
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('[name=body]'),levels=find('[data-heading-level]');
  body.focus();
  for(const [source,expected] of [['Plain','#### Plain'],['> ## Plain','> #### Plain'],
    ['- ### Plain','- #### Plain'],['###### Plain ###','#### Plain ###'],['Plain\n===','#### Plain']]){
    body.value=source;
    const at=source.indexOf('Plain')+2;
    body.setSelectionRange(at,at);
    levels.focus();
    change(levels,'4');
    assert.equal(body.value,expected);
    assert.equal(body.selectionStart,expected.indexOf('Plain')+2);
    assert.equal(body.selectionEnd,body.selectionStart);
    assert.equal(levels.value,'4');
  }
  await press('h',{ctrlKey:true});
  assert.equal(body.value,'Plain');
  await press('h',{metaKey:true});
  assert.equal(body.value,'#### Plain');
  body.value='### A\n# B';
  body.setSelectionRange(4,4);
  body.dispatchEvent(new window.Event('select'));
  assert.equal(levels.value,'3');
  body.select();
  change(levels,'2');
  assert.equal(body.value,'## A\n## B');
  assert.equal(levels.value,'2');
});

test('Knowledge heading dropdown preserves selections across level changes and toggles',async t=>{
  const ui=await knowledgeDemo(t), {action,find,change}=ui;
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('[name=body]'),levels=find('[data-heading-level]');
  const original='Before **Title** after';
  body.value=original;
  body.focus();
  body.setSelectionRange(9,14);
  for(const n of [2,5,1]){
    levels.focus();
    change(levels,String(n));
    assert.equal(body.value,'Before \n'+'#'.repeat(n)+' **Title**\n after');
    assert.equal(body.value.slice(body.selectionStart,body.selectionEnd),'Title');
  }
  find('[data-format=heading]').click();
  assert.equal(body.value,original);
  assert.equal(body.value.slice(body.selectionStart,body.selectionEnd),'Title');
  body.value='Line one\nLine two';
  body.select();
  change(levels,'6');
  assert.equal(body.value,'###### Line one\n###### Line two');
  change(levels,'3');
  assert.equal(body.value,'### Line one\n### Line two');
  find('[data-format=heading]').click();
  assert.equal(body.value,'Line one\nLine two');
  body.value='First\nSecond\n---';
  body.setSelectionRange(2,2);
  levels.focus();
  change(levels,'1');
  assert.equal(body.value,'First\nSecond\n===');
  levels.focus();
  change(levels,'5');
  assert.equal(body.value,'First\nSecond\n===');
  assert.equal(levels.value,'1');
  assert.match(find('.toast').textContent,/Choose H1 or H2/);
});

test('Knowledge toggles headings without splitting active inline formatting on Enter',async t=>{
  const ui=await knowledgeDemo(t), {action,find}=ui,press=keyboard(ui);
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('#issue-body');
  body.focus();
  await press('b',{ctrlKey:true});
  typeInPage(ui,body,'Title');
  await press('h',{ctrlKey:true});
  typeInPage(ui,body,'\n');
  assert.equal(body.value,'## **Title**\n');
  assert.equal(find('[data-format=heading]').getAttribute('aria-pressed'),'false');
  assert.equal(find('[data-format=bold]').getAttribute('aria-pressed'),'true');
  await press('b',{ctrlKey:true});
  typeInPage(ui,body,'Body');
  assert.equal(body.value,'## **Title**\nBody');
});

test('Knowledge toggles headings at line boundaries and preserves containers, code and limits',async t=>{
  const ui=await knowledgeDemo(t), {action,find}=ui,press=keyboard(ui);
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('#issue-body'),heading=find('[data-format=heading]');
  body.focus();
  for(const [line,expected,at] of [
    ['','## ',0],['**bold**','## **bold**',0],['word','## word',4],
    ['> Title','> ## Title',3],['- Title','- ## Title',7],['1. Title','1. ## Title',5],
    ...['- item\n\n  - nested\n\n    ','- item\n\n  - nested\n\n    > ','- item\n\n  - nested\n\n\t']
      .map(prefix=>[prefix+'paragraph',prefix+'## paragraph',prefix.length+2]),
  ]){
    body.value='\n'+line+'\n\nAfter';
    body.setSelectionRange(1+at,1+at);
    await press('h',{ctrlKey:true});
    assert.equal(body.value,'\n'+expected+'\n\nAfter');
    assert.equal(body.selectionStart,4+at);
    assert.equal(heading.getAttribute('aria-pressed'),'true');
    heading.click();
    assert.equal(body.value,'\n'+line+'\n\nAfter');
    assert.equal(body.selectionStart,1+at);
  }
  for(const source of ['# Title','### Title ###','Title\n=====']){
    body.value=source;
    body.setSelectionRange(source.length,source.length);
    heading.click();
    assert.equal(body.value,'Title');
    assert.equal(body.selectionStart,5);
  }
  for(const source of ['~~~\ncode\n~~~','one\n**two\nthree**','| column |\n|---|\n| row |','x'.repeat(body.maxLength-2)]){
    body.value=source;
    const at=source.indexOf('\n')+2;
    body.setSelectionRange(at,at);
    await press('h',{ctrlKey:true});
    assert.equal(body.value,source);
    assert.equal(body.selectionStart,at);
  }
});

test('Knowledge headings keep lazy continuation lines inside their quote or list',async t=>{
  const ui=await knowledgeDemo(t), {action,find}=ui,press=keyboard(ui);
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('#issue-body'),keys={ctrlKey:true,altKey:true};
  body.focus();
  for(const [source,expected] of [
    ['> first\nsecond','> first\n> ## second'],
    ['- first\nsecond','- first\n  ## second'],
    ['- first\n second\nthird','- first\n  ## second\n  third'],
    ['> 10. first\n> second','> 10. first\n>     ## second'],
    ['- first\n  - nested\nsecond','- first\n  - nested\n    ## second'],
    ['> second\nthird','> ## second\n> third'],
  ]){
    body.value=source;
    const at=source.indexOf('second')+3;
    body.setSelectionRange(at,at);
    await press('2',keys);
    assert.equal(body.value,expected);
    assert.equal(body.selectionStart,expected.indexOf('second')+3);
    assert.equal(find('[data-format=heading]').getAttribute('aria-pressed'),'true');
    await press('2',keys);
    assert.equal(body.value,source);
    assert.equal(body.selectionStart,at);
  }
});

test('Knowledge typing mode keeps the draft clean and inserts at the caret',async t=>{
  const ui=await knowledgeDemo(t), {action,find}=ui,press=keyboard(ui);
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('#issue-body');
  body.value='Before  After';
  body.focus();
  body.setSelectionRange(7,7);
  const button=find('[data-format=underline]');
  button.click();button.click();
  assert.equal(body.value,'Before  After');
  assert.equal(body.selectionStart,7);
  button.click();
  typeInPage(ui,body,'new');
  await press('u',{ctrlKey:true});
  typeInPage(ui,body,'!');
  assert.equal(body.value,'Before <u>new</u>! After');
  body.value='**leftright**';
  body.setSelectionRange(6,6);
  await press('b',{ctrlKey:true});
  typeInPage(ui,body,'X');
  assert.equal(body.value,'**left**X**right**');
  body.value='***leftright***';
  body.setSelectionRange(7,7);
  await press('b',{ctrlKey:true});
  await press('i',{ctrlKey:true});
  typeInPage(ui,body,'X');
  assert.equal(body.value,'***left***X***right***');
});

test('Knowledge typing mode keeps inherited strikethrough when switching off bold',async t=>{
  const ui=await knowledgeDemo(t), {action,find}=ui;
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('#issue-body');
  body.value='**~~leftright~~**';
  body.setSelectionRange(8,8);
  find('[data-format=bold]').click();
  typeInPage(ui,body,'new text');
  assert.equal(body.value,'**~~left~~**~~new text~~**~~right~~**');
  find('#preview-tab').click();
  const panel=find('#preview-panel');
  assert.deepEqual([...panel.querySelectorAll('s')].map(n=>n.textContent),['left','new text','right']);
  assert.deepEqual([...panel.querySelectorAll('strong')].map(n=>n.textContent),['left','right']);
});

test('Knowledge typing mode preserves path separators on both sides of styled text',async t=>{
  const ui=await knowledgeDemo(t), {action,find}=ui;
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('#issue-body');
  for(const style of ['bold','italic','underline']){
    const button=find('[data-format='+style+']');
    typeInPage(ui,body,'C:\\');
    button.click();
    typeInPage(ui,body,'tmp\\new\\');
    button.click();
    typeInPage(ui,body,' ');
  }
  find('#preview-tab').click();
  const panel=find('#preview-panel');
  for(const tag of ['strong','em','u'])assert.equal(panel.querySelector(tag).textContent,'tmp\\new\\');
  assert.equal(panel.textContent.trim(),Array(3).fill('C:\\tmp\\new\\').join(' '));
});

test('Knowledge formatting protects link destinations while allowing labels and whole links',async t=>{
  const ui=await knowledgeDemo(t), {action,find}=ui,press=keyboard(ui);
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('#issue-body');
  body.focus();
  for(const [source,selected] of [
    ['[website](https://example.com)','example'],
    ['**[website](https://example.com/a[b])**','example'],
    ['[website](https://example.com)','site](https://ex'],
    ['<https://example.com>','example'],
    ['[ticket](?issue=12)','issue'],
    ['[website][ref]\n\n[ref]: https://example.com','ref'],
    ['[website][]\n\n[website]: https://example.com','website'],
  ]){
    body.value=source;
    const at=source.indexOf(selected);
    body.setSelectionRange(at,at+selected.length);
    for(const key of ['b','i','u','h']){
      await press(key,{ctrlKey:true});
      assert.equal(body.value,source);
      assert.equal(body.value.slice(body.selectionStart,body.selectionEnd),selected);
    }
  }
  const link='[website](https://example.com)';
  body.value=link;
  body.setSelectionRange(1,8);
  await press('b',{ctrlKey:true});
  assert.equal(body.value,'[**website**](https://example.com)');
  await press('b',{ctrlKey:true});
  assert.equal(body.value,link);
  await press('h',{ctrlKey:true});
  assert.equal(body.value,'## '+link);
  await press('h',{ctrlKey:true});
  assert.equal(body.value,link);
  body.select();
  await press('i',{ctrlKey:true});
  assert.equal(body.value,'*'+link+'*');
});

test('Knowledge typing mode preserves code and link destinations and handles native input',async t=>{
  const ui=await knowledgeDemo(t), {action,find,window}=ui;
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('#issue-body');
  body.value='`code` [link](?issue=1) ';
  body.setSelectionRange(5,5);
  find('[data-format=bold]').click();
  typeInPage(ui,body,'s');
  const at=body.value.indexOf(')');
  body.setSelectionRange(at,at);
  typeInPage(ui,body,'2');
  body.setRangeText('typed',body.value.length,body.value.length,'end');
  body.dispatchEvent(new window.InputEvent('input',{inputType:'insertText',data:'typed',bubbles:true}));
  assert.equal(body.value,'`codes` [link](?issue=12) **typed**');
  for(const source of ['    code','~~~\ncode']){
    body.value=source;
    body.setSelectionRange(source.length,source.length);
    typeInPage(ui,body,'xyz');
    assert.equal(body.value,source+'xyz');
  }
});

test('Knowledge typing mode formats punctuation next to words in Preview and saved pages',async t=>{
  const ui=await knowledgeDemo(t), {action,find,submit}=ui;
  await action('nav-knowledge');await action('knowledge-new');
  const {title,body}=find('[data-form=knowledge]').elements;
  title.value='Punctuation';
  body.value='Hello';
  body.setSelectionRange(5,5);
  const bold=find('[data-format=bold]'),italic=find('[data-format=italic]');
  bold.click();
  typeInPage(ui,body,'! ');
  bold.click();
  typeInPage(ui,body,'Yes');
  italic.click();
  typeInPage(ui,body,'?');
  italic.click();
  body.setSelectionRange(0,0);
  italic.click();
  typeInPage(ui,body,'“');
  italic.click();
  find('#preview-tab').click();
  for(const host of ['#preview-panel','.kb-body']){
    if(host==='.kb-body')await submit();
    const panel=find(host);
    assert.equal(panel.textContent.trim(),'“Hello! Yes?');
    assert.equal(panel.querySelector('strong').textContent,'!');
    assert.deepEqual([...panel.querySelectorAll('em')].map(n=>n.textContent),['“','?']);
  }
});

test('Knowledge typing mode keeps punctuation styled when switching off inside a phrase',async t=>{
  const ui=await knowledgeDemo(t), {action,find}=ui;
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('#issue-body');
  body.value='**hello(world)** and *hello(world)*';
  const insertPlain=(style,at)=>{
    body.setSelectionRange(at,at);
    find('[data-format='+style+']').click();
    typeInPage(ui,body,'X');
  };
  insertPlain('bold',body.value.indexOf('world'));
  insertPlain('italic',body.value.lastIndexOf('('));
  find('#preview-tab').click();
  const panel=find('#preview-panel');
  assert.equal(panel.textContent.trim(),'hello(Xworld) and helloX(world)');
  assert.deepEqual([...panel.querySelectorAll('strong')].map(n=>n.textContent),['hello(','world)']);
  assert.deepEqual([...panel.querySelectorAll('em')].map(n=>n.textContent),['hello','(world)']);
});

test('Knowledge typing mode preserves emphasis when prepending punctuation after a word',async t=>{
  const ui=await knowledgeDemo(t), {action,find}=ui;
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('#issue-body');
  body.value='Hello**world** and Hello*world*';
  for(const [format,marker] of [['bold','**'],['italic','*']]){
    const at=body.value.indexOf(marker+'world');
    body.setSelectionRange(at,at);
    const button=find('[data-format='+format+']');
    button.click();
    typeInPage(ui,body,'!');
    assert.equal(body.value.slice(body.selectionStart,body.selectionStart+5),'world');
    button.click();
  }
  find('#preview-tab').click();
  assert.equal(find('#preview-panel').textContent.trim(),'Hello!world and Hello!world');
  for(const tag of ['strong','em'])assert.equal(find('#preview-panel '+tag).textContent,'!world');
});

test('Knowledge typing mode continues existing bold and italic spans on either side',async t=>{
  const ui=await knowledgeDemo(t), {action,find}=ui;
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('#issue-body');
  for(const [style,marker] of [['bold','**'],['italic','*']]){
    const button=find('[data-format='+style+']');
    body.value=marker+'hello'+marker;
    body.setSelectionRange(body.value.length,body.value.length);
    button.click();
    typeInPage(ui,body,'world and more');
    button.click();
    typeInPage(ui,body,'!');
    assert.equal(body.value,marker+'helloworld and more'+marker+'!');
    body.setSelectionRange(0,0);
    button.click();
    typeInPage(ui,body,'hi');
    assert.equal(body.value,marker+'hihelloworld and more'+marker+'!');
    assert.equal(body.selectionStart,marker.length+2);
    button.click();
  }
});

test('Knowledge typing mode keeps adjacent styles distinct in Preview',async t=>{
  const ui=await knowledgeDemo(t), {action,find}=ui;
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('#issue-body');
  for(const [format,text] of [['bold','one'],['italic','two'],['bold','three'],
    ['underline','four'],['italic','five'],['underline','six']]){
    find('[data-format='+format+']').click();
    typeInPage(ui,body,text);
  }
  find('#preview-tab').click();
  const panel=find('#preview-panel');
  assert.equal(panel.textContent.trim(),'onetwothreefourfivesix');
  assert.deepEqual([...panel.querySelectorAll('strong')].map(n=>n.textContent),['one','two']);
  assert.deepEqual([...panel.querySelectorAll('em')].map(n=>n.textContent),['two','three','four']);
  assert.deepEqual([...panel.querySelectorAll('u')].map(n=>n.textContent),['four','five']);
});

test('Knowledge typing mode uses native edits for undoable marker changes without duplicating input',async t=>{
  const ui=await knowledgeDemo(t), {action,find,document,window}=ui;
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('#issue-body'),edits=[];
  // jsdom has no editing commands. Emulate the synchronous input generated
  // when a browser accepts an insertText command.
  document.execCommand=(command,showUI,data)=>{
    assert.equal(command,'insertText');
    assert.equal(document.activeElement,body);
    edits.push([body.selectionStart,body.selectionEnd,data]);
    body.setRangeText(data,body.selectionStart,body.selectionEnd,'end');
    body.dispatchEvent(new window.InputEvent('input',{inputType:command,data,bubbles:true}));
    return true;
  };
  find('[data-format=bold]').click();
  typeInPage(ui,body,'Hi ');
  assert.deepEqual(edits,[[0,0,'**H**'],[0,6,'**Hi** ']]);
  assert.equal(body.value,'**Hi** ');
  document.execCommand=()=>false;
  typeInPage(ui,body,'there');
  assert.equal(body.value,'**Hi there**');
  assert.equal(body.selectionStart,10);
});

test('Knowledge typing mode handles backspace, composition and the character limit',async t=>{
  const ui=await knowledgeDemo(t), {action,find,window}=ui;
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('#issue-body'),bold=find('[data-format=bold]');
  const backspace=()=>{
    body.setRangeText('',body.selectionStart-1,body.selectionStart,'end');
    body.dispatchEvent(new window.InputEvent('input',{inputType:'deleteContentBackward',bubbles:true}));
  };
  bold.click();
  typeInPage(ui,body,'a b');
  backspace();
  assert.equal(body.value,'**a** ');
  backspace();backspace();
  assert.equal(body.value,'');
  assert.equal(bold.getAttribute('aria-pressed'),'true');
  body.dispatchEvent(new window.CompositionEvent('compositionstart'));
  body.setRangeText('你好',0,0,'end');
  body.dispatchEvent(new window.InputEvent('input',{inputType:'insertCompositionText',data:'你好',isComposing:true,bubbles:true}));
  assert.equal(body.value,'你好');
  body.dispatchEvent(new window.CompositionEvent('compositionend',{data:'你好'}));
  assert.equal(body.value,'**你好**');
  typeInPage(ui,body,'!');
  assert.equal(body.value,'**你好!**');
  assert.equal(find('.markdown-count').textContent,'7 / 32000');
  body.value='a'.repeat(body.maxLength-1);
  typeInPage(ui,body,'x');
  assert.equal(body.value,'a'.repeat(body.maxLength-1));
  bold.click();
  typeInPage(ui,body,'x');
  assert.equal(body.value,'a'.repeat(body.maxLength-1)+'x');
});

test('Knowledge toolbar follows the caret and highlights only styles shared by the selection',async t=>{
  const ui=await knowledgeDemo(t), {action,find,window}=ui;
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('[name=body]');
  body.focus();
  const active=()=>['heading','bold','italic','underline'].filter(format=>
    find('[data-format='+format+']').getAttribute('aria-pressed')==='true');
  const select=(label,offset,length,event='selectionchange')=>{
    const index=body.value.indexOf(label);
    assert.ok(index>=0);
    body.setSelectionRange(index+offset,index+offset+length);
    body.dispatchEvent(new window.Event(event));
    return active();
  };
  body.value='Plain **bold text** next *emphasis* and <u>underlined</u>\n\n## Title ***<u>combined</u>***\n\n__first__\n**second**';
  assert.deepEqual(select('bold text',3,0),['bold']);
  assert.deepEqual(select('bold text',0,0),['bold']);
  assert.deepEqual(select('bold text',9,0),['bold']);
  assert.deepEqual(select('bold text',2,5,'select'),['bold']);
  assert.deepEqual(select('**bold text**',0,13),['bold']);
  assert.deepEqual(select('next',1,0,'click'),[]);
  assert.deepEqual(select('emphasis',2,0,'keyup'),['italic']);
  assert.deepEqual(select('underlined',1,3),['underline']);
  assert.deepEqual(select('Plain',0,11),[]);
  assert.deepEqual(select('Title',1,0),['heading']);
  assert.deepEqual(select('combined',4,0),['heading','bold','italic','underline']);
  assert.deepEqual(select('combined',0,8),['heading','bold','italic','underline']);
  assert.deepEqual(select('## Title',0,19),['heading']);
  assert.deepEqual(select('first',0,14),['bold']);
  assert.equal(find('[data-format=list]').hasAttribute('aria-pressed'),false);
  body.value='## Plain';
  assert.deepEqual(select('Plain',2,0,'input'),['heading']);
  body.value='Plain';
  assert.deepEqual(select('Plain',2,0,'input'),[]);
  body.value='Escaped \\*literal\\* and `**sample**`\n\n~~~\n## **example**\n~~~';
  for(const word of ['literal','sample','example'])assert.deepEqual(select(word,2,0),[]);
  body.value='- List **item**\n\n> _quote_\n\n|Column|Other|\n|---|---|\n|plain|<u>cell</u>|';
  assert.deepEqual(select('item',2,0),['bold']);
  assert.deepEqual(select('quote',1,2),['italic']);
  assert.deepEqual(select('cell',1,0),['underline']);
  body.value='**on two\nlines** and [*a link*](?issue=7)';
  assert.deepEqual(select('two',1,6),['bold']);
  assert.deepEqual(select('a link',3,0),['italic']);
  assert.deepEqual(select('issue',1,0),[]);
});

test('Knowledge removes a highlighted style from selected words or their heading line',async t=>{
  const ui=await knowledgeDemo(t), {action,find,window}=ui, press=keyboard(ui);
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('[name=body]');
  body.focus();
  for(const [key,format,source,selected,expected] of [
    ['u','underline','<u>hello world</u>','lo wo','<u>hel</u>lo wo<u>rld</u>'],
    ['u','underline','<u>C:\\folder</u>','folder','<u>C:\\\\</u>folder'],
    ['u','underline','<u>C:\\folder</u>','C:\\','C:\\\\<u>folder</u>'],
    ['u','underline','**<u>hello world</u>**','world','**<u>hello </u>world**'],
    ['b','bold','**hello world**','world','**hello** world'],
    ['i','italic','*hello world*','hello','hello *world*'],
    ['b','bold','**one two three**','two','**one** two **three**'],
    ['b','bold','**hello(world)**','world','**hello**(world)'],
    ['i','italic','*before “word” after*','word','*before* “word” *after*'],
    ['b','bold','__hello world__','lo wo','**hel**lo wo**rld**'],
    ['i','italic','_hello world_','lo wo','*hel*lo wo*rld*'],
    ['b','bold','**outer *inner* text**','inner','**outer** *inner* **text**'],
    ['b','bold','**outer *some inner content* text**','inner','**outer *some*** *inner* ***content* text**'],
    ['b','bold','**outer ~~removed~~ text**','removed','**outer** ~~removed~~ **text**'],
    ['b','bold','**outer ~~some old content~~ text**','old','**outer ~~some~~** ~~old~~ **~~content~~ text**'],
    ['i','italic','***hello world***','world','***hello*** **world**'],
    ['b','bold','**[hello world](https://example.com)**','world','[hello world](https://example.com)'],
    ['b','bold','**a `foo bar` z**','foo','**a** `foo bar` **z**'],
    ['b','bold','**a [see *issue*](?issue=7) z**','see','**a** [see *issue*](?issue=7) **z**'],
    ['h','heading','## The **new** title','title','The **new** title'],
    ['h','heading','> ## Title','Title','> Title'],
    ['h','heading','- ### Title ###','Title','- Title'],
    ['h','heading','1. ## Title','Title','1. Title'],
  ]){
    body.value='Start\n'+source+'\nEnd';
    const offset=body.value.indexOf(selected);
    body.setSelectionRange(offset,offset+selected.length);
    body.dispatchEvent(new window.Event('select'));
    const button=find('[data-format='+format+']');
    assert.equal(button.getAttribute('aria-pressed'),'true');
    assert.ok(await press(key,{ctrlKey:true}));
    assert.equal(body.value,'Start\n'+expected+'\nEnd');
    assert.equal(body.value.slice(body.selectionStart,body.selectionEnd),selected);
    assert.equal(button.getAttribute('aria-pressed'),'false');
    if(selected==='inner')assert.equal(find('[data-format=italic]').getAttribute('aria-pressed'),'true');
  }
  for(const [source,expected] of [['Title\n=====','Title'],['> Title\n> ---','> Title'],['- Title\n  ===','- Title']]){
    body.value=source+'\n\nEnd';
    const offset=body.value.indexOf('Title');
    body.setSelectionRange(offset,offset+5);
    body.dispatchEvent(new window.Event('select'));
    const button=find('[data-format=heading]');
    assert.equal(button.getAttribute('aria-pressed'),'true');
    button.click();
    assert.equal(body.value,expected+'\n\nEnd');
    assert.equal(body.value.slice(body.selectionStart,body.selectionEnd),'Title');
    assert.equal(button.getAttribute('aria-pressed'),'false');
  }
  for(const [key,source] of [['u','<u>one\ntwo</u>'],['i','*one\ntwo*'],['b','**one\ntwo**'],
    ['b','**one** **two**'],['u','<u>one</u> <u>two</u>']]){
    body.value=source;
    body.select();
    assert.ok(await press(key,{ctrlKey:true}));
    assert.equal(body.value,source.includes('\n')?'one\ntwo':'one two');
    assert.equal(body.value.slice(body.selectionStart,body.selectionEnd),body.value);
  }
});

test('Knowledge formatting preserves quote prefixes and escaped pipes when splitting emphasis',async t=>{
  const ui=await knowledgeDemo(t), {action,find,window}=ui, press=keyboard(ui);
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('#issue-body'),bold=find('[data-format=bold]');
  body.focus();
  const table='| Name | Value |\n| --- | --- |\n| a\\|b | ';
  for(const [source,selected,expected] of [
    ['> **one\n> two**','two','> **one**\n> two'],
    ['> **one\n> two**','one','> one\n> **two**'],
    ['> > **one\n> > two\n> > three**','two','> > **one**\n> > two\n> > **three**'],
    [table+'**hello\\|world** |','world',table+'**hello**\\|world |'],
    [table+'**hello\\|world** |','hello',table+'hello\\|**world** |'],
  ]){
    body.value=source;
    const start=source.indexOf(selected);
    body.setSelectionRange(start,start+selected.length);
    body.dispatchEvent(new window.Event('select'));
    assert.equal(bold.getAttribute('aria-pressed'),'true',source);
    await press('b',{ctrlKey:true});
    assert.equal(body.value,expected);
    assert.equal(body.value.slice(body.selectionStart,body.selectionEnd),selected);
    assert.equal(bold.getAttribute('aria-pressed'),'false');
  }
});

test('Knowledge uses a single H2 for a multiline code span or link and keeps the preceding paragraph separate',async t=>{
  const ui=await knowledgeDemo(t), {action,find}=ui, press=keyboard(ui);
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('[name=body]');
  for(const [source,tag] of [['Use `one\ntwo` here','code'],['Read [one\ntwo](?issue=2) here','a']]){
    const draft='Before\n'+source+'\nAfter';
    body.value=draft;
    body.focus();
    body.setSelectionRange(7,7+source.length);
    await press('h',{ctrlKey:true});
    assert.equal(body.value,'Before\n\n'+source+'\n---\nAfter');
    find('#preview-tab').click();
    assert.ok(find('#preview-panel h2 '+tag));
    assert.equal(find('#preview-panel p').textContent,'Before');
    find('#write-tab').click();
    body.focus();
    await press('h',{ctrlKey:true});
    assert.equal(body.value,draft);
  }
});

test('Knowledge clears repeated styles without changing literal markers in code',async t=>{
  const ui=await knowledgeDemo(t), {action,find}=ui, press=keyboard(ui);
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('[name=body]');
  body.focus();
  body.value='<u>one <u>two</u> <u>**three**</u> four</u>';
  body.select();
  await press('u',{ctrlKey:true});
  assert.equal(body.value,'one two **three** four');
  body.value='\\<u>word</u>';
  body.setSelectionRange(4,8);
  await press('u',{ctrlKey:true});
  assert.equal(body.value,'\\<u><u>word</u></u>');
  assert.equal(find('[data-format=underline]').getAttribute('aria-pressed'),'true');
  await press('u',{ctrlKey:true});
  assert.equal(body.value,'\\<u>word</u>');
  for(const source of ['Use `foo` here','Use `one\ntwo` here','Read [one\ntwo](?issue=2) here']){
    body.value=source;
    body.select();
    await press('b',{ctrlKey:true});
    assert.equal(body.value,'**'+source+'**');
    await press('b',{ctrlKey:true});
    assert.equal(body.value,source);
  }
  for(const source of ['~~~\n**literal**\n~~~','    **literal**','Example `**literal**` here']){
    body.value=source;
    const start=source.indexOf('**');
    body.setSelectionRange(start,start+'**literal**'.length);
    await press('b',{ctrlKey:true});
    assert.equal(body.value,source);
  }
});

test('Knowledge keeps literal punctuation when clearing styles next to a link destination',async t=>{
  const ui=await knowledgeDemo(t), {action,find}=ui,press=keyboard(ui);
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('#issue-body');
  for(const [key,source,selected,visible] of [
    ['b','**[website]**(https://example.com)','**[website]**','[website](https://example.com)'],
    ['u','[issue]<u>(?issue=1)</u>','(?issue=1)','[issue](?issue=1)'],
    ['i','*[website]*(https://example.com)','[website]','[website](https://example.com)'],
    ['u','<u><</u>https://example.com>','<u><</u>','<https://example.com>'],
  ]){
    body.value=source;
    body.focus();
    const start=source.indexOf(selected);
    body.setSelectionRange(start,start+selected.length);
    await press(key,{ctrlKey:true});
    find('#preview-tab').click();
    assert.equal(find('#preview-panel a'),null,source);
    assert.equal(find('#preview-panel p').textContent,visible);
    find('#write-tab').click();
    body.focus();
    await press(key,{ctrlKey:true});
    assert.equal(body.value,source);
  }
});

test('Knowledge keeps paragraph text when clearing styles exposes Markdown block markers',async t=>{
  const ui=await knowledgeDemo(t), {action,find}=ui,press=keyboard(ui);
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('#issue-body');
  for(const [key,source,visible,end=source.length] of [
    ['b','**---**','---'],['b','**1. Item**','1. Item'],['b','**# Title**','# Title'],
    ['i','*+ Item*','+ Item'],['u','<u>> Quote</u>','> Quote'],['b','**-** Item','- Item',5],
  ]){
    body.value=source;
    body.focus();
    body.setSelectionRange(0,end);
    await press(key,{ctrlKey:true});
    find('#preview-tab').click();
    assert.equal(find('#preview-panel p')?.textContent,visible,source);
    assert.equal(find('#preview-panel :is(hr,h1,ul,ol,blockquote,strong,em,u)'),null,source);
    find('#write-tab').click();
    body.focus();
    await press(key,{ctrlKey:true});
    assert.equal(body.value,source);
  }
  body.value='**# Title**\n\n**1. Item**';
  body.select();
  await press('b',{ctrlKey:true});
  assert.equal(body.value,'\\# Title\n\n1\\. Item');
});

test('Knowledge formats escaped markers without changing literal text or the selection',async t=>{
  const ui=await knowledgeDemo(t), {action,find}=ui,press=keyboard(ui);
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('[name=body]');
  for(const [key,tag,selected] of [['i','em','*word*'],['b','strong','_word_'],['3','h3','*word*'],['2','h2','# Title']]){
    const keys={ctrlKey:true,altKey:tag.startsWith('h')};
    body.value='\\'+selected;
    body.focus();
    body.setSelectionRange(1,body.value.length);
    await press(key,keys);
    assert.equal(body.value.slice(body.selectionStart,body.selectionEnd),selected);
    find('#preview-tab').click();
    assert.equal(find('#preview-panel').textContent.trim(),selected);
    assert.equal(find('#preview-panel '+tag).textContent,selected);
    find('#write-tab').click();
    body.focus();
    await press(key,keys);
    assert.equal(body.value,'\\'+selected);
    assert.equal(body.selectionStart,1);
    assert.equal(body.selectionEnd,body.value.length);
  }
});

test('Knowledge formats selected punctuation and trailing backslashes reversibly',async t=>{
  const ui=await knowledgeDemo(t), {action,find}=ui, press=keyboard(ui);
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('#issue-body');
  for(const [key,tag] of [['b','strong'],['i','em'],['u','u']]){
    for(const [source,selected] of [['Hello!','!'],['“Hello','“'],['C:\\','C:\\'],['C:\\folder','folder']]){
      body.value=source;
      body.focus();
      const start=source.indexOf(selected);
      body.setSelectionRange(start,start+selected.length);
      await press(key,{ctrlKey:true});
      assert.equal(body.value.slice(body.selectionStart,body.selectionEnd),selected);
      find('#preview-tab').click();
      const panel=find('#preview-panel');
      assert.equal(panel.textContent.trim(),source);
      assert.equal(panel.querySelector(tag).textContent,selected);
      find('#write-tab').click();
      body.focus();
      await press(key,{ctrlKey:true});
      assert.equal(body.value,source);
      assert.equal(body.value.slice(body.selectionStart,body.selectionEnd),selected);
    }
  }
});

test('Knowledge toggles selected Markdown, preserves other styles and keeps the selection active',async t=>{
  const ui=await knowledgeDemo(t), {action,find}=ui, press=keyboard(ui);
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('[name=body]');
  for(const [format,source] of [['bold','**word**'],['italic','*word*'],['underline','<u>word</u>'],['heading','## word']]){
    body.value='Before\n'+source+'\nAfter';
    body.setSelectionRange(7,7+source.length);
    find('[data-format='+format+']').click();
    assert.equal(body.value,'Before\nword\nAfter');
    assert.equal(body.value.slice(body.selectionStart,body.selectionEnd),'word');
  }
  for(const [key,expected] of [['b','**word**'],['i','***word***'],['u','***<u>word</u>***'],
    ['i','**<u>word</u>**'],['b','<u>word</u>'],['u','word']]){
    assert.ok(await press(key,{ctrlKey:true}));
    assert.equal(body.value,'Before\n'+expected+'\nAfter');
    assert.equal(body.value.slice(body.selectionStart,body.selectionEnd),'word');
  }
  for(const key of ['b','i','u','h']){
    const source='\n  First \n\nSecond \n';
    body.value=source;
    body.select();
    assert.ok(await press(key,{ctrlKey:true}));
    assert.ok(await press(key,{ctrlKey:true}));
    assert.equal(body.value,source);
  }
  body.value='One **bold** word';
  body.select();
  await press('i',{ctrlKey:true});
  await press('i',{ctrlKey:true});
  assert.equal(body.value,'One **bold** word');
  body.value='*one*\n\ntwo';
  body.select();
  await press('i',{ctrlKey:true});
  assert.equal(body.value,'*one*\n\n*two*');
  await press('i',{ctrlKey:true});
  assert.equal(body.value,'one\n\ntwo');
});

test('Knowledge formatting keeps adjacent text out of headings and treats raw HTML and code literally',async t=>{
  const ui=await knowledgeDemo(t), {action,find}=ui, press=keyboard(ui);
  await action('nav-knowledge');await action('knowledge-new');
  const body=find('[name=body]');
  body.focus();
  body.value='BeforeFirst\nSecondAfter';
  body.setSelectionRange(6,18);
  assert.ok(await press('h',{ctrlKey:true}));
  assert.equal(body.value,'Before\n## First\n## Second\nAfter');
  assert.ok(await press('h',{ctrlKey:true}));
  assert.equal(body.value,'BeforeFirst\nSecondAfter');
  body.value='First \n\nSecond ';
  body.select();
  assert.ok(await press('i',{ctrlKey:true}));
  assert.equal(body.value,'*First* \n\n*Second* ');
  body.value='a'.repeat(body.maxLength);
  body.select();
  assert.ok(await press('u',{ctrlKey:true}));
  assert.equal(body.value,'a'.repeat(body.maxLength));
  body.value='word **nested** and <u class="bad">plain</u> and `<u>code</u>` and <u>unclosed';
  body.setSelectionRange(0,15);
  find('[data-format=underline]').click();
  find('#preview-tab').click();
  const panel=find('#preview-panel');
  assert.equal(panel.querySelectorAll('u').length,1);
  assert.equal(panel.querySelector('u strong').textContent,'nested');
  assert.equal(panel.querySelector('code').textContent,'<u>code</u>');
  assert.ok(panel.textContent.includes('<u class="bad">plain</u>'));
  assert.ok(panel.textContent.endsWith('<u>unclosed'));
});

test('Knowledge library opens a blank page with n or N and keeps R for reporting issues',async t=>{
  const ui=await knowledgeDemo(t), {action,find,document}=ui, press=keyboard(ui);
  await action('nav-knowledge');
  for(const options of [{ctrlKey:true},{metaKey:true},{altKey:true},{isComposing:true},{repeat:true}]){
    assert.equal(await press('n',options),false);
  }
  assert.equal(await press('N',{shiftKey:true},find('#knowledge-search')),false);
  assert.equal(find('#modal[open]'),null);
  for(const [key,options] of [['n',{}],['N',{shiftKey:true}],['N',{}]]){
    assert.equal(await press(key,options,document.body),true);
    const form=find('#modal[open] form[data-form=knowledge]');
    assert.ok(form);
    assert.equal(form.elements.title.value,'');
    assert.equal(form.elements.kind.value,'note');
    assert.equal(await press('n',{},form.elements.body),false);
    await action('dismiss');
  }
  assert.equal(find('[data-action=knowledge-new]').getAttribute('aria-keyshortcuts'),'n');
  assert.equal(find('[data-action=new]').getAttribute('aria-keyshortcuts'),'r');
  await action('shortcuts');
  assert.match(find('.shortcut-help').textContent,/New page\s*N/);
  assert.doesNotMatch(find('.shortcut-help').textContent,/R \/ N/);
  await press('Escape',{},find('.shortcut-help button'));
  assert.ok(await press('r',{},document.body));
  assert.ok(find('#modal[open] form[data-form=new]'));
});

test('Knowledge uses Alt+Enter throughout the editor and leaves F and browser Find alone',async t=>{
  const ui=await knowledgeDemo(t), {action,find,document}=ui, press=keyboard(ui);
  await action('nav-knowledge');
  assert.equal(await press('Enter',{altKey:true},find('#knowledge-search')),false);
  await action('knowledge-new');
  const dialog=find('#modal'), toggle=find('.kb-resize');
  const {title,kind,folder,body}=find('[data-form=knowledge]').elements;
  for(const field of [title,kind,folder,body,toggle,find('[data-format=bold]')]){
    for(const options of [{},{ctrlKey:true},{metaKey:true}]){
      assert.equal(await press('f',options,field),false);
    }
    assert.equal(dialog.classList.contains('kb-fullscreen'),false);
  }
  for(const options of [{ctrlKey:true},{metaKey:true},{shiftKey:true},{isComposing:true}]){
    assert.equal(await press('Enter',{altKey:true,...options},body),false);
    assert.ok(!find('.kb-fullscreen'));
  }
  body.value='First draft';body.focus();body.setSelectionRange(0,5);
  assert.equal(await press('Enter',{altKey:true},body),true);
  assert.ok(find('.kb-fullscreen'));
  assert.equal(document.activeElement,body);
  assert.deepEqual([body.value,body.selectionStart,body.selectionEnd],['First draft',0,5]);
  assert.equal(await press('Enter',{altKey:true,repeat:true},body),true);
  assert.ok(find('.kb-fullscreen'));
  assert.ok(await press('Enter',{altKey:true},find('[data-format=bold]')));
  assert.ok(!find('.kb-fullscreen'));
  find('#preview-tab').click();
  assert.equal(await press('f',{},find('#preview-panel')),false);
  assert.ok(await press('Enter',{altKey:true},find('#preview-panel')));
  assert.ok(find('.kb-fullscreen'));
  assert.equal(find('#preview-panel').textContent.trim(),'First draft');
  await press('?',{},toggle);
  assert.match(find('.shortcut-help section').textContent,/Toggle full screen in the editor/);
  assert.equal(find('.shortcut-help section kbd').textContent,'Alt+Enter');
  assert.equal(await press('Enter',{altKey:true},find('.shortcut-help button')),false);
  await press('Escape',{},find('.shortcut-help button'));
  assert.ok(find('.kb-fullscreen'));
  assert.ok(await press('Enter',{altKey:true},toggle));
  assert.ok(!find('.kb-fullscreen'));
  find('#write-tab').click();
  find('[data-insert=issue]').click();await settle();
  assert.equal(await press('f',{},find('.knowledge-picker input')),false);
  assert.ok(!find('.kb-fullscreen'));
  assert.ok(await press('Enter',{altKey:true},find('.knowledge-picker input')));
  assert.ok(find('.kb-fullscreen'));
  assert.equal(find('.knowledge-picker').hidden,false);
  assert.equal(find('#issue-body').value,'First draft');
});

test('Knowledge shows Option+Return on Mac and preserves Command+F and Command+Enter',async t=>{
  const ui=await knowledgeDemo(t,'en',{prepare(window){
    Object.defineProperty(window.navigator,'platform',{value:'MacIntel'});
  }});
  const {action,find}=ui,press=keyboard(ui);
  await action('nav-knowledge');await action('knowledge-new');
  const toggle=find('.kb-resize'), body=find('#issue-body');
  find('[data-form=knowledge] [name=title]').value='Release notes';
  body.value='Feature details';
  assert.equal(toggle.title,'Enter full screen (Option+Return)');
  assert.equal(toggle.getAttribute('aria-keyshortcuts'),'Alt+Enter');
  assert.equal(await press('f',{metaKey:true},toggle),false);
  assert.ok(await press('Enter',{altKey:true},body));
  assert.equal(toggle.title,'Exit full screen (Option+Return / Esc)');
  assert.equal(toggle.getAttribute('aria-keyshortcuts'),'Alt+Enter Escape');
  await press('?',{},toggle);
  assert.equal(find('.shortcut-help section kbd').textContent,'Option+Return');
  await press('Escape',{},find('.shortcut-help button'));
  assert.ok(await press('Enter',{altKey:true},toggle));
  assert.ok(!find('.kb-fullscreen'));
  assert.ok(await press('Enter',{metaKey:true},body));
  assert.equal(find('.kb-reader h1').textContent,'Release notes');
  assert.equal(find('.kb-body').textContent.trim(),'Feature details');
});

test('Knowledge animates both editor sizes and reverses from the visible size on Escape',async t=>{
  const ui=await knowledgeDemo(t), {action,find,window,document}=ui, press=keyboard(ui);
  await action('nav-knowledge');
  // jsdom has no layout or animation clock. Supply measured sizes and record the requested keyframes.
  const animations=[];
  window.Element.prototype.animate=function(frames,options){
    const animation={element:this,frames,options,cancel:t.mock.fn(()=>{this.style.width='';})};
    animations.push(animation);
    return animation;
  };
  const css=document.createElement('style');
  css.textContent='dialog.kb-editor {width:810px;height:640px} dialog.kb-fullscreen {width:1280px;height:800px}';
  document.head.append(css);
  await action('knowledge-new');
  const dialog=find('#modal'), fields=find('.kb-fields'), body=find('#issue-body');
  const full=()=>dialog.classList.contains('kb-fullscreen');
  fields.getBoundingClientRect=()=>({width:full()?1200:750});
  fields.querySelector('label').getBoundingClientRect=()=>({width:full()?480:750});
  fields.querySelector('.form-grid').getBoundingClientRect=()=>({width:full()?704:750});
  const sizes=()=>animations.find(a=>a.element===dialog).frames.map(f=>[f.width,f.height]);
  body.value='Stay selected';body.focus();body.setSelectionRange(5,13);
  assert.equal(animations.length,0);
  assert.ok(await press('Enter',{altKey:true},body));
  assert.deepEqual(sizes(),[['810px','640px'],['1280px','800px']]);
  assert.ok(animations.every(a=>a.options.duration>0&&a.options.duration<500));
  assert.ok(animations.some(a=>a.element===body));
  const title=animations.find(a=>a.element===fields.querySelector('label'));
  assert.deepEqual(title.frames.map(f=>f.width),['100%','40%','40%']);
  const expanding=animations.splice(0);
  dialog.style.width='978px';
  assert.ok(await press('Escape',{},body));
  assert.ok(expanding.every(a=>a.cancel.mock.callCount()===1));
  assert.deepEqual(sizes(),[['978px','800px'],['810px','640px']]);
  assert.equal(document.activeElement,body);
  assert.deepEqual([body.value,body.selectionStart,body.selectionEnd],['Stay selected',5,13]);
  find('#preview-tab').click();
  find('.kb-resize').click();
  assert.ok(animations.some(a=>a.element===find('#preview-panel')));
  animations.length=0;
  find('.kb-resize').click();
  assert.deepEqual(sizes(),[['1280px','800px'],['810px','640px']]);
  dialog.dispatchEvent(new window.Event('close'));
  assert.ok(animations.every(a=>a.cancel.mock.callCount()===1));
});

test('Knowledge keeps the end of a long draft visible without overriding a scroll during resizing',async t=>{
  const {action,find,window}=await knowledgeDemo(t);
  await action('nav-knowledge');await action('knowledge-new');
  const dialog=find('#modal'), body=find('#issue-body'), toggle=find('.kb-resize');
  let resize;
  window.Element.prototype.animate=function(){
    const animation={cancel(){}};
    if(this===dialog)resize=animation;
    return animation;
  };
  Object.defineProperties(body,{
    scrollHeight:{value:1000},
    clientHeight:{get:()=>dialog.classList.contains('kb-fullscreen')?600:300},
    scrollTop:{get(){return this.top??0;},set(y){this.top=Math.min(y,this.scrollHeight-this.clientHeight);}},
  });
  toggle.click();
  body.scrollTop=400;
  toggle.click();
  resize.onfinish();
  assert.equal(body.scrollTop,700);
  toggle.click();
  body.scrollTop=200;
  resize.onfinish();
  assert.equal(body.scrollTop,200);
});

test('Knowledge respects reduced motion on each toggle without delaying the size or shortcuts',async t=>{
  const ui=await knowledgeDemo(t), {action,find,window}=ui, press=keyboard(ui);
  await action('nav-knowledge');await action('knowledge-new');
  let reduce=true;
  window.matchMedia=query=>({matches:reduce&&query==='(prefers-reduced-motion: reduce)'});
  const animate=t.mock.fn(()=>({cancel(){}}));
  window.Element.prototype.animate=animate;
  const toggle=find('.kb-resize');
  toggle.click();
  assert.ok(find('.kb-fullscreen'));
  assert.equal(toggle.getAttribute('aria-keyshortcuts'),'Alt+Enter Escape');
  assert.ok(await press('Escape',{},toggle));
  assert.ok(!find('.kb-fullscreen'));
  assert.equal(animate.mock.callCount(),0);
  reduce=false;
  toggle.click();
  assert.ok(animate.mock.callCount()>0);
});

test('Knowledge full screen preserves the draft, selection, picker, preview and the usual save shortcut',async t=>{
  const ui=await knowledgeDemo(t), {action,find,document}=ui, press=keyboard(ui);
  await action('nav-knowledge');await action('knowledge-new');
  const modal=find('#modal'), toggle=find('.kb-editor .kb-resize'), close=find('.dialog-head [data-action=dismiss]');
  const form=find('[data-form=knowledge]'), {title,body,folder}=form.elements;
  const expanded=()=>modal.classList.contains('kb-fullscreen');
  assert.equal(toggle.nextElementSibling,close);
  assert.equal(toggle.getAttribute('aria-label'),'Enter full screen');
  assert.equal(toggle.title,'Enter full screen (Alt+Enter)');
  title.value='Checkout retries';folder.value='Product';
  body.value='Check duplicate payments';body.focus();body.setSelectionRange(6,15);
  toggle.click();
  assert.ok(expanded());
  assert.equal(toggle.getAttribute('aria-label'),'Exit full screen');
  assert.equal(toggle.getAttribute('aria-keyshortcuts'),'Alt+Enter Escape');
  assert.ok(!close.hasAttribute('aria-keyshortcuts'));
  assert.equal(document.activeElement,body);
  assert.equal(find('#issue-body'),body);
  find('[data-format=bold]').click();
  assert.equal(body.value,'Check **duplicate** payments');
  find('[data-insert=issue]').click();await settle();
  await press('Escape');
  assert.ok(find('.knowledge-picker').hidden);
  assert.ok(expanded());
  find('#preview-tab').click();
  const bold=find('#preview-panel strong');
  toggle.click();
  assert.ok(!expanded());
  assert.equal(find('#preview-panel strong'),bold);
  assert.ok(!find('#preview-panel').hidden);
  assert.equal(close.getAttribute('aria-keyshortcuts'),'Escape');
  assert.equal(toggle.getAttribute('aria-keyshortcuts'),'Alt+Enter');
  toggle.click();
  await press('Enter',{ctrlKey:true},toggle);
  assert.equal(find('.kb-reader h1').textContent,title.value);
  assert.equal(find('.kb-body strong').textContent,'duplicate');
  assert.equal(find('[data-action=knowledge-folder]').textContent,folder.value);
  await action('knowledge-edit');
  assert.ok(!find('.kb-fullscreen'));
  assert.equal(find('#issue-body').value,body.value);
});

test('Knowledge Escape restores before dismissing, while Close still protects unsaved changes',async t=>{
  const ui=await knowledgeDemo(t,'zh-CN'), {action,find,window}=ui, press=keyboard(ui);
  await action('nav-knowledge');await action('knowledge-new');
  const toggle=find('.kb-resize'), modal=find('#modal'), body=find('#issue-body');
  assert.equal(toggle.title,'进入全屏 (Alt+Enter)');
  body.value='草稿';
  let prompts=0;
  window.confirm=()=>{prompts++;return false;};
  toggle.click();
  assert.equal(toggle.getAttribute('aria-label'),'退出全屏');
  await press('Escape',{isComposing:true},body);
  assert.ok(find('.kb-fullscreen'));
  assert.ok(await press('Escape',{},body));
  assert.ok(modal.open&&!find('.kb-fullscreen'));
  assert.equal(prompts,0);
  await press('Escape',{},body);
  assert.equal(prompts,1);
  toggle.click();
  await action('dismiss');
  assert.equal(prompts,2);
  assert.ok(find('.kb-fullscreen[open]'));
  modal.dispatchEvent(new window.Event('cancel',{cancelable:true}));
  assert.ok(!find('.kb-fullscreen'));
  assert.equal(prompts,2);
  assert.equal(body.value,'草稿');
  toggle.click();
  window.confirm=()=>true;
  await action('dismiss');await action('new');
  assert.ok(find('[data-form=new]'));
  assert.ok(!find('.kb-resize,.kb-fullscreen'));
});

test('Knowledge links from issue descriptions and comments open in the same tracker and respect unsaved drafts',async t=>{
  const {action,find,window,submit,calls}=await knowledgeDemo(t);
  await action('issue-61');
  await action('triage');
  const field=find('#issue-description');
  field.value='Read the specification';
  field.setSelectionRange(9,field.value.length);
  find('[data-insert=knowledge]').click();await settle();
  find('.knowledge-suggestions button').click();
  assert.match(field.value,/^Read the \[specification\]\(\?knowledge=/);
  find('#preview-tab').click();
  const preview=find('#preview-panel a');
  assert.equal(preview.textContent,'specification');
  assert.equal(preview.dataset.action,undefined);
  const url=preview.href;
  await submit();
  assert.equal(find('.details .body-copy .kb-reference').href,url);
  await action('knowledge-link');
  assert.equal(window.document.activeElement,find('.knowledge-picker input'));
  find('.knowledge-suggestions button').click();
  assert.match(find('#issue-comment').value,/^\[Mobile checkout\]\(\?knowledge=/);
  await submit();
  const posted=find('.history .kb-reference');
  assert.equal(posted.href,url);
  assert.equal(find('.kb-issue-panel ul').childElementCount,1);
  const status=find('form[data-form=update] [name=comment]');
  status.value='Do not lose this';
  window.confirm=()=>false;
  posted.click();await settle();
  assert.ok(find('#modal[open]'));
  assert.equal(status.value,'Do not lose this');
  window.confirm=()=>true;
  posted.click();await settle();
  assert.equal(window.location.href,url);
  assert.equal(find('.kb-reader h1').textContent,'Mobile checkout');
  assert.equal(find('#modal[open]'),null);
  assert.equal(find('.kb-body [data-target-type=issue]').dataset.action,'issue-61');
  assert.deepEqual(calls.map(c=>c.route),['session']);
});

test('Knowledge creates an issue resolution from the issue, prelinks new reports and preserves authored text in translation',async t=>{
  const {action,find,submit,calls,window}=await knowledgeDemo(t,'zh-CN');
  assert.match(find('[data-action=nav-knowledge]').textContent,/知识库/);
  await action('issue-61');
  await action('knowledge-from-issue');
  assert.equal(find('[name=kind]').value,'resolution');
  assert.match(find('[name=body]').value,/^\[ISSUE-TRACKER-061\]\(\?issue=61\)[\s\S]*## 根本原因/);
  assert.equal(find('[data-form=knowledge] [data-action=issue-61]').textContent,'返回');
  find('[name=title]').value='Open';
  find('[name=folder]').value='General';
  find('[name=body]').value+='**Open**';
  await submit();
  assert.equal(find('.kb-reader h1').textContent,'Open');
  assert.equal(find('.kb-body strong').textContent,'Open');
  assert.equal(find('[data-action=knowledge-folder]').textContent,'General');
  assert.equal(find('.kb-context a').dataset.action,'issue-61');
  const id=new URL(window.location.href).searchParams.get('knowledge');
  await action('knowledge-report');
  assert.equal(find('#issue-description').value,'[Open](?knowledge='+id+')\n\n');
  assert.ok(find('[data-form=new] [data-insert=knowledge]'));
  find('[data-form=new] [name=title]').value='Retry drops my order';
  find('#issue-description').value+='On mobile, after a timeout, retry shows no order.';
  await submit();
  assert.ok(find('#modal.issue-detail-modal[open]'));
  assert.equal(find('.kb-issue-panel li a').dataset.action,'knowledge-page-'+id);
  assert.equal(find('.kb-context ul').childElementCount,2);
  assert.equal(find('.kb-context a').dataset.action,'issue-62');
  await action('dismiss');
  assert.equal(find('.kb-reader h1').textContent,'Open');
  await action('new'); // Header action on phones and the global shortcut use the same page.
  assert.equal(find('#issue-description').value,'[Open](?knowledge='+id+')\n\n');
  assert.deepEqual(calls.map(c=>c.route),['session']);
});

test('Knowledge has a shareable library address and a link to all pages in the issue picker',async t=>{
  const {action,find,submit,window}=await knowledgeDemo(t);
  await action('nav-knowledge');
  const address=window.location.href;
  assert.equal(new URL(address).searchParams.get('knowledge'),'all');
  await action('knowledge-share');
  assert.ok(find('.kb-sharing fieldset').disabled);
  find('.kb-copy button').click();await settle();
  assert.equal(find('.kb-copy input').value,address);
  await action('dismiss');
  await action('nav-issues');
  await action('issue-61');
  await action('comment');
  find('[data-insert=knowledge]').click();await settle();
  find('.knowledge-picker [data-library]').click();
  assert.equal(find('#issue-comment').value,'[Knowledge](?knowledge=all)');
  await submit();
  const link=find('.history .kb-reference');
  assert.equal(link.href,address);
  link.click();await settle();
  assert.ok(find('.kb-results li a'));
  assert.equal(find('#modal[open]'),null);
});

test('Knowledge sharing is explicit, keeps a team link, warns on edits and can revoke a public URL',async t=>{
  const id='c'.repeat(32), token='a'.repeat(64), path='knowledge/'+id, url='/?knowledge='+id+'&workspace=mobile';
  const page={id,version:2,title:'Release checklist',kind:'release',folder:'Dev',body:'Check [links](?issue=1)',author_id:1,editor:'Dev',updated:3,created:1};
  const changes=[];
  let grant=null;
  const {action,find,window}=await app(t,url,tester,(route,method,body)=>{
    if(route==='session')return {knowledge:true,knowledgeSharing:true,user:tester};
    if(route===path)return {...page,shared:!!grant};
    if(route==='knowledge'||route===path+'/issues')return {items:[],next:null};
    if(route===path+'/share'){
      if(method==='PATCH'){
        const change=JSON.parse(body);
        changes.push(change);
        grant=change.audience==='anyone'?token:null;
      }
      return {token:grant,manage:true};
    }
  });
  await action('knowledge-share');
  assert.equal(find('.kb-copy input').value,'https://tracker.test'+url);
  assert.ok(find('[name=audience][value=team]').checked);
  find('[value=anyone]').click();
  assert.equal(changes.length,0);
  assert.match(find('.kb-share-options .help').textContent,/Link labels are visible/);
  assert.equal(find('.kb-share-links a[href]'),null);
  assert.ok(find('.kb-copy').hidden);
  find('.kb-share-options button').click();await settle();
  assert.deepEqual(changes,[{audience:'anyone',version:2,token:null}]);
  assert.equal(find('.kb-copy input').value,'https://tracker.test/?share=knowledge#'+token);
  assert.equal(find('.kb-share-links a').href,find('.kb-copy input').value);
  assert.equal(find('.kb-share-links a').target,'_blank');
  assert.ok(!find('[data-shared]').hidden);
  await action('dismiss');
  await action('knowledge-edit');
  assert.match(find('[data-public-edit]').textContent,/public link/);
  await action('dismiss');
  await action('knowledge-share');
  find('[value=team]').click();
  find('.kb-share-options button').click();await settle();
  assert.deepEqual(changes[1],{audience:'team',version:2,token});
  assert.ok(find('[data-shared]').hidden);
  assert.equal(find('.kb-copy input').value,'https://tracker.test'+url);
  assert.equal(find('.kb-share-links a[href]'),null);
  assert.equal(window.location.search,url.slice(1));
});

test('Knowledge library sharing creates only the board link and keeps the signed-in team address',async t=>{
  const token='b'.repeat(64), user={...tester,role:'project-admin'}, writes=[];
  const {action,find}=await app(t,'/?knowledge=all&workspace=mobile',user,(route,method,body)=>{
    if(route==='session')return {knowledge:true,knowledgeSharing:true,user};
    if(route==='knowledge')return {items:[],groups:[],next:null};
    if(route==='knowledge/all/share'){
      if(method==='GET')return {token:null,manage:true};
      writes.push(JSON.parse(body));
      return {token,manage:true};
    }
  });
  await action('knowledge-share');
  const team=find('.kb-copy input').value;
  assert.equal(team,'https://tracker.test/?knowledge=all&workspace=mobile');
  find('[value=anyone]').click();
  assert.match(find('.kb-share-options .help').textContent,/Private pages stay hidden/);
  assert.deepEqual(writes,[]);
  find('.kb-share-options button').click();await settle();
  assert.deepEqual(writes,[{audience:'anyone',token:null}]);
  assert.equal(find('.kb-share-links a').href,'https://tracker.test/?share=knowledge#'+token);
  find('[data-team]').click();await settle();
  assert.equal(find('[data-manual]').value,team);
  find('[value=team]').click();
  assert.match(find('.kb-share-options .help').textContent,/Individual public page links will still work/);
});

test('Public Knowledge shows only the anonymous reader and never resolves internal links or a signed-in account',async t=>{
  const board='b'.repeat(64),token='c'.repeat(64);
  const {window,find}=browser(t,'/?share=knowledge#'+board);
  const requests=[];
  globalThis.fetch=async(path,options)=>{
    const input=JSON.parse(options.body);
    requests.push([path,options.method,options.credentials,input.token]);
    return Response.json(input.token===board?{type:'library',items:[{token,kind:'note',title:'<Private> & public'}],next:null}:
      {type:'page',title:'<Private> & public',kind:'note',body:'**Verified** [issue](?issue=1) [internal](?knowledge=all) [help](https://example.com)'});
  };
  await mountTracker();
  assert.equal(find('.kb-public-list a').href,'https://tracker.test/?share=knowledge#'+token);
  find('.kb-public-list a').click();
  await new Promise(resolve=>window.addEventListener('hashchange',resolve,{once:true}));
  await settle();
  assert.equal(find('article h1').textContent,'<Private> & public');
  assert.equal(find('.kb-stats').textContent,'1 min read');
  assert.equal(find('.kb-marker,.kb-discussion,[data-viewers],[data-reaction],[data-read],[data-add-label]'),null);
  assert.equal(find('.kb-body strong').textContent,'Verified');
  assert.equal(find('.kb-body a').href,'https://example.com/');
  assert.equal(find('.kb-body .kb-key').textContent,'issue');
  assert.equal(find('.kb-body a[href*="?"],.sidebar,.kb-actions,.kb-context,dialog'),null);
  assert.deepEqual(requests,[board,token].map(key=>['/api/v2/shared-knowledge','POST','omit',key]));
});

test('Knowledge page conflicts keep the draft and a route to the current version, with admin controls hidden for a non-author',async t=>{
  const id='a'.repeat(32), path='knowledge/'+id, link='/?knowledge='+id+'&workspace=mobile';
  const page={id,version:4,title:'Stable page',kind:'note',folder:'Dev',body:'Published',author_id:2,author:'Jo',editor:'Dev',updated:3,created:1};
  let payload;
  const {find,action,submit,window}=await app(t,link,tester,(route,method,body)=>{
    if(route==='session')return {knowledge:true,user:tester};
    if(route===path&&method==='PATCH'){
      payload=JSON.parse(body);
      return {error:'This page changed. Open the latest version before saving.',httpStatus:409};
    }
    if(route===path)return page;
    if(route==='knowledge'||route===path+'/issues')return {items:[],next:null};
  });
  assert.equal(find('.kb-reader h1').textContent,page.title);
  assert.equal(find('[data-action=knowledge-archive]'),null);
  await action('knowledge-edit');
  find('#issue-body').value='Work in progress';
  await submit();
  assert.equal(payload.version,4);
  assert.equal(payload.body,'Work in progress');
  assert.equal(find('#modal[open] #issue-body').value,payload.body);
  assert.equal(find('.form-error a').href,'https://tracker.test'+link);
  window.confirm=()=>false;
  await action('dismiss');
  assert.ok(find('#modal[open]'));
});

test('Knowledge history picks up a newer revision and restores against the version the reader actually saw',async t=>{
  const id='c'.repeat(32), path='knowledge/'+id;
  const original={id,title:'First draft',body:'First',kind:'module',folder:'Payments',version:1,
    author_id:tester.id,author:tester.name,editor:tester.name,created:1,updated:1};
  const latest={...original,title:'Team edits',version:2,body:'Second',editor:'Jo',updated:2};
  let current=original, submitted;
  const {action,change,find,submit}=await app(t,'/?knowledge='+id+'&workspace=mobile',tester,(route,method,body)=>{
    if(route==='session')return {knowledge:true,user:tester};
    if(route===path&&method==='PATCH'){
      submitted=JSON.parse(body);
      current={...original,version:3};
      return {id,version:3};
    }
    if(route===path)return current;
    if(route===path+'/versions')return {items:[original]};
    if(route===path+'/versions/1')return original;
    if(route==='knowledge'||route===path+'/issues')return {items:[],next:null};
  });
  assert.equal(find('.kb-reader h1').textContent,original.title);
  current=latest;
  await action('knowledge-history');
  const versions=find('.kb-history select');
  assert.equal(versions.value,'2');
  assert.equal(find('.kb-snapshot h3').textContent,latest.title);
  change(versions,'1');await settle();
  find('.kb-snapshot button').click();
  await submit();
  assert.equal(submitted.body,original.body);
  assert.equal(submitted.version,2);
  assert.match(find('.kb-byline').textContent,/v3/);
});

test('Knowledge tables fill the page, keep ticket numbers whole and leave long labels free to wrap',async t=>{
  const id='d'.repeat(32), other='e'.repeat(32), path='knowledge/'+id;
  const body=['| Ticket | Summary | Related |','| --- | --- | --- |',
    '| [MOBILE-022](?issue=22) | [MOBILE-021](?issue=21) and more | [Storefront launch requirements](?knowledge='+other+') |',
    '| [](?issue=5) | Text | [the slow checkout report](?issue=4) |','| | | |','','| Note |','| --- |'].join('\n');
  const page={id,version:1,title:'Release',kind:'release',folder:'',body,author_id:2,author:'Jo',editor:'Jo',updated:3,created:1};
  const {find}=await app(t,'/?knowledge='+id+'&workspace=mobile',tester,route=>{
    if(route==='session')return {knowledge:true,user:tester};
    if(route===path)return page;
    if(route===path+'/issues')return {items:[],next:null};
  });
  const [table,empty]=find('.kb-body').querySelectorAll('.markdown-table > table');
  assert.deepEqual([...table.querySelectorAll('.kb-key')].map(link=>link.textContent),['MOBILE-022','MOBILE-021','MOBILE-005']);
  assert.equal(table.querySelectorAll('.kb-reference').length,5);
  // Only a column made up entirely of ticket numbers shrinks to fit them.
  assert.deepEqual([...table.querySelectorAll('.kb-key-column')].map(cell=>cell.textContent),['Ticket']);
  assert.equal(empty.querySelector('.kb-key-column'),null);
});

const libraryPage=(digit,body)=>({
  id:digit.repeat(32),title:'Article '+digit,kind:'note',folder:'Team',author:'Jo',editor:'Dev',author_id:2,
  created:1,updated:2,version:1,shared:0,visibility:'members',excerpt:'Preview',body,
  activity:{viewers:1,comments:0,labels:[]},
});
const readerContext=page=>({items:[],next:null,reader:{version:page.version,visibility:page.visibility,shared:page.shared,
  activity:{...page.activity,viewed:1,read:0,readers:0,reactions:[]}}});

test('Knowledge displays recent and searched bodies before live activity arrives and reuses the matching list',async t=>{
  let now=Date.now();
  t.mock.method(Date,'now',()=>now);
  const recent=libraryPage('a','Recent **content**'), match=libraryPage('b','Search match'), older=libraryPage('c');
  const pending=deferred(), search=deferred();
  const {find,action,calls,window}=await app(t,'/?workspace=mobile',tester,(route,method,body,url)=>{
    if(route==='session')return {user:tester,knowledge:true};
    if(route==='knowledge'){
      if(url.searchParams.get('q')==='match')search.resolve();
      const items=url.searchParams.has('q')?[match]:[recent,older];
      return {items,next:null,groups:[]};
    }
    if(route==='knowledge/'+recent.id+'/issues')return pending.promise;
    if(route==='knowledge/'+match.id+'/issues')return readerContext(match);
    if(route==='knowledge/'+older.id)return {...older,body:'Older content',activity:null};
    if(route==='knowledge/'+older.id+'/issues')return {items:[],next:null};
  });
  const requests=()=>calls.filter(call=>call.route.startsWith('knowledge'));
  await action('nav-knowledge');
  assert.deepEqual(requests().map(call=>call.route),['knowledge']);
  assert.match(requests()[0].search,/preload=1/);
  now+=119_999;
  await action('knowledge-page-'+recent.id);
  assert.equal(requests().at(-1).route,'knowledge/'+recent.id+'/issues');
  assert.equal(find('.kb-body strong').textContent,'content');
  assert.equal(find('[data-action=knowledge-edit]').disabled,true);
  assert.match(requests().at(-1).search,/reader=1/);
  pending.resolve(readerContext(recent));
  await settle();
  assert.ok(find('.kb-discussion'));
  assert.equal(find('[data-action=knowledge-edit]').disabled,false);
  await action('knowledge-home');
  await action('knowledge-page-'+older.id);
  assert.equal(find('.kb-body').textContent.trim(),'Older content');
  await action('knowledge-home');
  const field=find('#knowledge-search');
  field.value='match';
  field.dispatchEvent(new window.Event('input',{bubbles:true}));
  await search.promise;
  await settle();
  assert.match(requests().at(-1).search,/preload=1/);
  // A different search gets its own two minutes, starting from its request.
  now+=119_999;
  await action('knowledge-page-'+match.id);
  assert.equal(find('.kb-body').textContent.trim(),'Search match');
  await action('nav-knowledge');
  assert.equal(find('#knowledge-search').value,'match');
  assert.deepEqual(requests().map(call=>call.route),['knowledge','knowledge/'+recent.id+'/issues',
    'knowledge/'+older.id,'knowledge/'+older.id+'/issues','knowledge','knowledge/'+match.id+'/issues']);
  now++;
  await action('nav-knowledge');
  assert.equal(requests().at(-1).route,'knowledge');
  assert.match(requests().at(-1).search,/q=match/);
});

test('Knowledge replaces stale preloads, drops revoked content and expires article bodies at two minutes',async t=>{
  const first=libraryPage('a','Old body'), latest={...first,version:2,body:'New body'}, path='knowledge/'+first.id;
  let revoked=false;
  const {action,find,calls}=await app(t,'/?workspace=mobile&knowledge=all',tester,(route,method,body,url)=>{
    if(route==='session')return {knowledge:true,user:tester};
    if(route==='knowledge')return {items:[first],next:null,groups:[]};
    if(route===path)return {...latest,activity:null};
    if(route===path+'/issues'&&url.searchParams.has('reader'))return revoked?
      {httpStatus:404,error:'Knowledge page not found.'}:readerContext(latest);
    if(route===path+'/issues')return {items:[],next:null};
  });
  await action('knowledge-page-'+first.id);
  assert.equal(find('.kb-body').textContent.trim(),'New body');
  await action('knowledge-home');
  revoked=true;
  await action('knowledge-page-'+first.id);
  assert.equal(find('.kb-reader'),null);
  assert.match(find('.kb-error').textContent,/not found/);
  let now=Date.now();
  t.mock.method(Date,'now',()=>now);
  await action('knowledge-home');
  assert.equal(calls.filter(call=>call.route==='knowledge').length,3);
  now+=120_000;
  await action('knowledge-page-'+first.id);
  assert.equal(find('.kb-body').textContent.trim(),'New body');
  assert.equal(calls.filter(call=>call.route===path).length,2);
});

test('Knowledge ignores a superseded list and invalidates cached Markdown before reopening a saved edit',async t=>{
  const slow=deferred(), page=libraryPage('e','Original'), path='knowledge/'+page.id;
  let latest=page;
  const {action,change,find,submit,calls}=await app(t,'/?workspace=mobile&knowledge=all',tester,(route,method,body,url)=>{
    if(route==='session')return {user:tester,knowledge:true};
    if(route==='knowledge')return url.searchParams.has('kind')?{items:[latest],next:null,groups:[]}:slow.promise;
    if(route===path+'/issues')return readerContext(latest);
    if(route===path&&method==='PATCH'){
      latest={...page,body:JSON.parse(body).body,version:2};
      return {id:page.id,version:2};
    }
    if(route===path)return {...latest,activity:null};
  });
  change(find('.kb-toolbar select'),'note');
  await settle();
  slow.resolve({items:[libraryPage('d','Late result')],next:null,groups:[]});
  await settle();
  assert.equal(find('.kb-results li a').dataset.action,'knowledge-page-'+page.id);
  await action('knowledge-page-'+page.id);
  assert.equal(calls.filter(call=>call.route===path).length,0);
  await action('knowledge-edit');
  find('#issue-body').value='Revised';
  await submit();
  assert.equal(find('.kb-body').textContent.trim(),'Revised');
  assert.deepEqual(calls.filter(call=>call.route===path).map(call=>call.method),['PATCH','GET']);
});

test('Knowledge rows drop a folder that repeats the page type, in English or the current language',async t=>{
  const rows=[['release','Release notes'],['release','发布说明'],['release','RELEASE NOTES'],['release','Mobile'],['note','Release notes']];
  const user={...tester,locale:'zh-CN'};
  const {find}=await app(t,'/?knowledge=all&workspace=mobile',user,route=>{
    if(route==='session')return {knowledge:true,user};
    if(route==='knowledge')return {next:null,groups:[{folder:'Release notes',archived:0,count:3}],
      items:rows.map(([kind,folder],n)=>({id:String(n).repeat(32),title:'Page '+n,kind,folder,excerpt:'',editor:'Jo',updated:1}))};
  });
  assert.deepEqual([...find('.kb-results ul').querySelectorAll('.kb-row-title small')].map(row=>row.textContent.trim()),
    ['发布说明','发布说明','发布说明','发布说明Mobile','常规笔记Release notes']);
  assert.ok(find('[data-folder="Release notes"]'));
});

test('Knowledge lets only administrators on a current Worker limit a page to admins and keeps its title out of shared text',async t=>{
  const id='f'.repeat(32), path='knowledge/'+id, admin={...tester,role:'project-admin'};
  const page={id,version:2,title:'Vendor escalation',kind:'note',folder:'',body:'Internal',visibility:'admins',
    author_id:1,author:'Dev',editor:'Dev',updated:3,created:1};
  const saved=[];
  const open=(user,supported,url='/?knowledge='+id+'&workspace=mobile')=>app(t,url,user,(route,method,body)=>{
    if(route==='session')return {knowledge:true,...(supported?{knowledgeVisibility:true}:{}),user};
    if(method==='PATCH'||method==='POST'){
      saved.push(JSON.parse(body));
      return {id,version:3};
    }
    if(route===path)return page;
    if(route===path+'/versions')return {items:[{...page,version:1,visibility:'members'}]};
    if(route===path+'/versions/1')return {...page,version:1,visibility:'members',body:'Public draft'};
    if(route==='issues/1')return {...ticket,history:[],files:[]};
    if(route==='knowledge')return {items:[page],next:null,groups:[]};
    if(route===path+'/issues')return {items:[],next:null};
  });
  for(const [user,supported] of [[tester,true],[admin,false]]){
    const {action,find}=await open(user,supported);
    await action('knowledge-edit');
    assert.equal(find('[name=visibility]'),null);
  }
  const {action,change,find,submit,window}=await open(admin,true);
  assert.equal(find('.kb-kind .kb-private').textContent,'Admins only');
  await action('knowledge-edit');
  assert.equal(find('[name=visibility]').value,'admins');
  // Within another internal page the title is safe. It is replaced once the page is open to members.
  const insert=async()=>{find('[data-insert=knowledge]').click();await settle();find('.knowledge-suggestions button').click();};
  const body=find('[name=body]');
  body.value='';await insert();
  assert.equal(body.value,'[Vendor escalation](?knowledge='+id+')');
  change(find('[name=visibility]'),'members');
  body.value='';await insert();
  assert.equal(body.value,'[Knowledge page](?knowledge='+id+')');
  await submit();
  assert.equal(saved.at(-1).visibility,'members');
  // Restoring a version from when the page was open keeps the page internal.
  await action('knowledge-history');
  change(find('.kb-history select'),'1');await settle();
  find('.kb-snapshot button').click();
  assert.equal(find('[name=visibility]').value,'admins');
  assert.equal(find('[name=body]').value,'Public draft');
  window.confirm=()=>true;
  await action('dismiss');
  await action('knowledge-report');
  assert.equal(find('#issue-description').value,'[Knowledge page](?knowledge='+id+')\n\n');
  const issue=await open(admin,true,'/?issue=1&workspace=mobile');
  await issue.action('knowledge-link');
  assert.equal(issue.find('.knowledge-suggestions small').textContent,'Admins only');
  issue.find('.knowledge-suggestions button').click();
  assert.equal(issue.find('#issue-comment').value,'[Knowledge page](?knowledge='+id+')');
});

test('Knowledge says that limiting a public page to admins ends its link, and does not offer an admins-only page a new one',async t=>{
  const id='d'.repeat(32), path='knowledge/'+id, admin={...tester,role:'project-admin'}, saved=[];
  let page={id,version:1,title:'Status page',kind:'note',folder:'',body:'Hello',shared:1,visibility:'members',
    author_id:2,author:'Jo',editor:'Jo',updated:3,created:1};
  const {action,change,find,submit}=await app(t,'/?knowledge='+id+'&workspace=mobile',admin,(route,method,body)=>{
    if(route==='session')return {knowledge:true,knowledgeSharing:true,knowledgeVisibility:true,user:admin};
    if(route===path&&method==='PATCH'){
      saved.push(JSON.parse(body));
      page={...page,version:2,shared:0,visibility:'admins'};
      return {id,version:2};
    }
    if(route===path)return page;
    if(route===path+'/share')return {manage:page.visibility==='members',token:page.shared?'a'.repeat(64):null};
    if(route==='knowledge'||route===path+'/issues')return {items:[],next:null,groups:[]};
  });
  await action('knowledge-edit');
  const access=find('[name=visibility]'), warning=find('[data-public-edit]');
  assert.deepEqual([...access.options].map(option=>option.textContent),['Anyone with the link','Admins only']);
  assert.match(warning.textContent,/will see your changes/);
  change(access,'admins');
  assert.equal(warning.textContent,'Saving turns off the public link.');
  await submit();
  assert.equal(saved[0].visibility,'admins');
  assert.ok(find('[data-shared]').hidden);
  assert.equal(find('.kb-kind .kb-private').textContent,'Admins only');
  await action('knowledge-share');
  assert.equal(find('.kb-share-options :checked').value,'admins');
  assert.ok(find('.kb-share-options fieldset').disabled);
  assert.ok(find('.kb-share-links').hidden);
  assert.equal(find('.kb-share-options .help').textContent,
    'Only administrators can open this link. To share the page, first change who can see it.');
  await action('dismiss');
  await action('knowledge-edit');
  assert.deepEqual([...find('[name=visibility]').options].map(option=>option.textContent),['Team members only','Admins only']);
  assert.equal(find('[data-public-edit]'),null);
});

test('Knowledge import offers administrators one visibility choice for every page in the file',async t=>{
  const admin={...tester,role:'project-admin'};
  let saved;
  const {action,change,find,submit,window}=await app(t,'/?knowledge=all&workspace=mobile',admin,(route,method,body)=>{
    if(route==='session')return {knowledge:true,knowledgeImport:true,knowledgeVisibility:true,user:admin};
    if(route==='knowledge')return {items:[],next:null,groups:[]};
    if(route==='knowledge/import'){
      saved=JSON.parse(body);
      return {ids:saved.pages.map((_,i)=>String(i).repeat(32))};
    }
  });
  await action('knowledge-import');
  const input=find('.kb-file-drop input');
  Object.defineProperty(input,'files',{value:[sampleWorkbook()]});
  input.dispatchEvent(new window.Event('change',{bubbles:true}));
  for(let i=0;i<150&&!find('.kb-review');i++)await delay(10);
  const access=find('.kb-review [name=visibility]');
  assert.equal(access.closest('label').firstChild.textContent,'Who can see these pages');
  assert.equal(access.value,'members');
  assert.equal(find('.kb-source small'),null);
  change(access,'admins');
  find('[data-next]').click();
  assert.equal(access.value,'admins');
  await submit();
  assert.deepEqual(saved.pages.map(page=>page.visibility),['admins','admins']);
});

test('Pasting a public Knowledge link into a comment keeps the internal reference and discards the grant',async t=>{
  const id='a'.repeat(32), token='b'.repeat(64), board='c'.repeat(64);
  const {action,find,window,calls}=await app(t,'/?workspace=mobile&issue=1',tester,(route,method,body)=>{
    if(route==='session')return {knowledge:true,knowledgeSharing:true,user:tester};
    if(route==='issues/1')return {...ticket,history:[],files:[]};
    if(route==='knowledge')return {items:[],next:null};
    if(route==='knowledge/resolve-share'){
      assert.equal(method,'POST');
      const key=JSON.parse(body).token;
      return key===token?{id,title:'Launch plan'}:key===board?{id:'all'}:{error:'Unavailable',httpStatus:404};
    }
  });
  await action('comment');
  const field=find('#issue-comment');
  const paste=(key,origin='https://tracker.test')=>{
    const event=Object.assign(new window.Event('paste',{bubbles:true,cancelable:true}),{
      clipboardData:{types:['text/plain'],getData:()=>origin+'/?share=knowledge#'+key,files:[]},
    });
    field.dispatchEvent(event);
    return event.defaultPrevented;
  };
  assert.equal(paste(token,'https://other.test'),false);
  assert.equal(paste(token),true);
  assert.ok(!field.value.includes(token));
  await settle();
  assert.equal(field.value,'[Launch plan](?knowledge='+id+')');
  field.value='';
  paste(board);await settle();
  assert.equal(field.value,'[Knowledge](?knowledge=all)');
  field.value='';
  paste(token);field.value='Later edits';await settle();
  assert.equal(field.value,'Later edits');
  paste('d'.repeat(64));await settle();
  assert.equal(field.value,'Later edits');
  assert.equal(calls.filter(c=>c.route==='knowledge/resolve-share').length,4);
  for(const request of calls)assert.ok(!request.search.includes(token));
});

test('Knowledge paste resolves titles without overwriting subsequent typing or reinterpreting other projects',async t=>{
  const id='b'.repeat(32), page=deferred();
  const {action,find,window,calls}=await app(t,'/?workspace=mobile&issue=1',tester,route=>{
    if(route==='session')return {knowledge:true,user:tester};
    if(route==='issues/1')return {...ticket,history:[],files:[]};
    if(route==='knowledge')return {items:[],next:null};
    if(route==='knowledge/'+id)return page.promise;
  });
  await action('comment');
  const field=find('#issue-comment');
  const paste=url=>{
    const event=Object.assign(new window.Event('paste',{bubbles:true,cancelable:true}),{
      clipboardData:{types:['text/plain'],getData:()=>url,files:[]},
    });
    field.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const url='https://tracker.test/?knowledge='+id;
  assert.equal(paste(url+'&workspace=web'),false);
  assert.equal(field.value,'');
  assert.equal(paste(url+'&workspace=mobile'),true);
  const reference='[Knowledge page](?knowledge='+id+')';
  assert.equal(field.value,reference);
  field.value+=' continued';
  page.resolve({id,title:'See [retry]'});await settle();
  assert.equal(field.value,reference+' continued');
  field.value='';
  paste(url+'&workspace=mobile');await settle();
  assert.equal(field.value,'[See \\[retry\\]](?knowledge='+id+')');
  assert.equal(calls.filter(c=>c.route==='knowledge/'+id).length,2);
});

test('Markdown keeps line breaks, escaped punctuation and pasted logs readable without formatting code',t=>{
  const {document}=browser(t), host=document.createElement('div');
  const log='\t<error id="42"> **Failed** & [trace](https://logs.example.org)\n\t重试 🧪';
  renderMarkdown(host,['First line','Second line \\*literal\\* and `**inline**`','','~~~xml',log,'~~~'].join('\n'));
  assert.equal(host.querySelector('p').textContent,'First line\nSecond line *literal* and **inline**');
  assert.ok(host.querySelector('p br'));
  assert.equal(host.querySelector('p code').textContent,'**inline**');
  assert.equal(host.querySelector('pre code').textContent,log+'\n');
  assert.equal(host.querySelector('error,em,strong,a,[class]'),null);
});

test('Markdown preserves nested reproduction steps, quotes and non-default list numbering',t=>{
  const {document}=browser(t), host=document.createElement('div');
  renderMarkdown(host,'4. ~~Open~~\n   - **Retry**\n     > Still failing\n5. Done');
  const steps=host.querySelector('ol');
  assert.equal(steps.start,4);
  assert.equal(steps.children.length,2);
  assert.equal(steps.querySelector('li s').textContent,'Open');
  assert.equal(steps.querySelector('ul li strong').textContent,'Retry');
  assert.equal(steps.querySelector('ul li blockquote p').textContent,'Still failing');
  assert.equal(steps.lastElementChild.textContent,'Done');
});

test('Markdown reference links and angle autolinks disclose the normalized host and isolate new tabs',t=>{
  const {document}=browser(t), host=document.createElement('div');
  renderMarkdown(host,[
    '[trusted.example][guide] <HTTPS://Support.Example.org/faq> https://plain.example.org',
    '', '[guide]: https://bücher.example:8443/a?x=1&y=2 "untrusted title"',
  ].join('\n'));
  const links=[...host.querySelectorAll('a')];
  assert.deepEqual(links.map(link=>link.href),['https://xn--bcher-kva.example:8443/a?x=1&y=2','https://support.example.org/faq']);
  for(const link of links){
    assert.equal(link.querySelector('small[dir=ltr]').textContent,'('+link.host+')');
    assert.equal(link.target,'_blank');
    assert.deepEqual([...link.relList].sort(),['nofollow','noopener','noreferrer','ugc']);
    assert.equal(link.hasAttribute('title'),false);
  }
  assert.ok(host.textContent.includes('https://plain.example.org'));
});

test('Markdown leaves reference images, malformed URLs and credentials inert beside a valid link',t=>{
  const {document}=browser(t), host=document.createElement('div');
  renderMarkdown(host,[
    '![**proof** <b>][image] [bad port](https://example.org:99999) [login](https://user:pass@example.org/)',
    '[missing host](https:///path) [safe](https://docs.example.org/)',
    '', '[image]: https://images.example.org/trace.png',
  ].join('\n'));
  assert.equal(host.querySelector('img,[src],b,strong'),null);
  assert.ok(host.textContent.includes('![**proof** <b>](https://images.example.org/trace.png)'));
  assert.deepEqual([...host.querySelectorAll('a')].map(link=>link.href),['https://docs.example.org/']);
});

test('Markdown sanitizes parser output independently of the parser’s own HTML and link restrictions',t=>{
  const {document}=browser(t), host=document.createElement('div');
  // Simulate an extension emitting markup that the default parser would never produce.
  t.mock.method(MarkdownIt.prototype,'render',()=>`
    <p id="modal" class="body-copy" data-action="dismiss" aria-label="Close" style="display:none" onclick="noop()">
      <button>Control</button><img src="https://images.example.org/pixel">
      <a href="http://example.org"><strong>Plain</strong></a>
      <a href="https://user@example.org/"><em>Credentials</em></a>
      <a href="https://docs.example.org/" target="_self" rel="opener" download>Docs</a>
    </p>`);
  renderMarkdown(host,'**Report**');
  assert.equal(host.querySelector('p').attributes.length,0);
  assert.equal(host.querySelector('button,img,[src],[download]'),null);
  assert.equal(host.querySelector('p > strong').textContent,'Plain');
  assert.equal(host.querySelector('p > em').textContent,'Credentials');
  assert.equal(host.querySelectorAll('a').length,1);
  const link=host.querySelector('a');
  assert.equal(link.href,'https://docs.example.org/');
  assert.equal(link.target,'_blank');
  assert.ok(link.relList.contains('noopener')&&!link.relList.contains('opener'));
});

test('Markdown stays plain text when the browser lacks the DOM support required for sanitizing',t=>{
  const {window,document}=browser(t), host=document.createElement('div');
  window.DOMImplementation.prototype.createHTMLDocument=undefined;
  const render=t.mock.method(MarkdownIt.prototype,'render');
  const source='**Details** [link](https://example.org/) <img src="https://example.org/pixel">';
  renderMarkdown(host,source);
  assert.equal(render.mock.callCount(),0);
  assert.equal(host.textContent,source);
  assert.equal(host.childElementCount,0);
  assert.equal(host.classList.contains('markdown'),false);
});

test('Markdown clears stale formatting and shows literal source when rendering fails or produces no content',t=>{
  const {document}=browser(t), host=document.createElement('div');
  function checkFallback(source){
    renderMarkdown(host,source);
    assert.equal(host.textContent,source);
    assert.equal(host.childElementCount,0);
    assert.equal(host.classList.contains('markdown'),false);
  }
  renderMarkdown(host,'[old](https://example.org/)');
  assert.ok(host.querySelector('a'));
  checkFallback('[unused]: https://example.org/');
  checkFallback('');
  renderMarkdown(host,'**old**');
  assert.ok(host.querySelector('strong'));
  t.mock.method(MarkdownIt.prototype,'render',()=>{throw new Error('Parser unavailable');});
  checkFallback('<button data-action="dismiss">Close</button> **new**');
});

test('Markdown preview shares the saved renderer, preserves source and supports keyboard tabs',async t=>{
  const description=[
    '## Steps','1. Click **Save**','2. Choose *Retry*','','- Check `status`','','> Expected','Next line',
    '','---','','```json','{"error":"<invalid>"}','```','','| State | Count |','| --- | ---: |','| Failed | 2 |',
  ].join('\n');
  const ui=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='issues' && method==='POST')return {...ticket,description};
    if(route==='issues/1')return {...ticket,description,history:[],files:[]};
  });
  const {action,find,document,window,calls,submit}=ui, press=keyboard(ui);
  await action('new');
  const field=find('[name=description]'), write=find('#write-tab'), preview=find('#preview-tab'), panel=find('#preview-panel');
  assert.equal(field.labels[0].textContent,'Description');
  assert.equal(field.getAttribute('aria-describedby'),'markdown-support');
  assert.equal(find('.markdown-heading #markdown-support').textContent.trim(),'Markdown supported');
  assert.ok(find('#markdown-support svg[aria-hidden="true"]'));
  assert.equal(find('#markdown-support').nextElementSibling,write.closest('[role="tablist"]'));
  assert.equal(field.placeholder,'What happened? Include steps to reproduce and the expected result.');
  assert.equal(field.maxLength,12000);
  assert.equal(panel.hidden,true);
  assert.match(find('.markdown-editor details pre').textContent,/\*\*Bold\*\*/);
  find('dialog [name=title]').value=ticket.title;
  field.value=description;
  field.dispatchEvent(new window.Event('input',{bubbles:true}));
  assert.equal(find('.markdown-count').textContent,description.length+' / 12000');
  const before=calls.length;
  write.focus();
  assert.equal(await press('ArrowRight'),true);
  assert.equal(document.activeElement,preview);
  assert.equal(preview.getAttribute('aria-selected'),'true');
  assert.equal(write.tabIndex,-1);
  assert.ok(find('#write-panel').hidden&&!panel.hidden);
  assert.equal(find('#preview-panel h2').textContent,'Steps');
  assert.equal(find('#preview-panel ol strong').textContent,'Save');
  assert.equal(find('#preview-panel ol em').textContent,'Retry');
  assert.equal(find('#preview-panel ul code').textContent,'status');
  assert.ok(find('#preview-panel blockquote br'));
  assert.ok(find('#preview-panel hr'));
  assert.equal(find('#preview-panel pre code').textContent,'{"error":"<invalid>"}\n');
  assert.equal(find('#preview-panel table td').textContent,'Failed');
  // The scrolling box around a table is ours. Nothing from the source may carry a class or a style.
  assert.equal(find('#preview-panel [style],#preview-panel [class]:not(.markdown-table)'),null);
  assert.equal(await press('ArrowDown',{},panel),false);
  await press('Home');
  assert.equal(document.activeElement,write);
  assert.equal(field.value,description);
  assert.ok(panel.hidden);
  await press('End');
  assert.equal(before,calls.length);
  const html=panel.innerHTML;
  await submit();
  assert.equal(calls.find(c=>c.route==='issues'&&c.method==='POST').body.get('description'),description);
  await action('nav-issues');await action('issue-1');
  assert.equal(find('.body-copy').innerHTML,html);
});

test('Markdown tabs refresh the preview after edits and preserve the selection when returning to Write',async t=>{
  const ui=await app(t,'/?workspace=mobile',tester);
  const {action,find,window,document}=ui, press=keyboard(ui);
  await action('new');
  const field=find('#issue-description'), write=find('#write-tab'), preview=find('#preview-tab');
  const panel=find('#preview-panel'), input=find('#write-panel');
  function type(value){
    field.value=value;
    field.dispatchEvent(new window.Event('input',{bubbles:true}));
    assert.equal(find('.markdown-count').textContent,value.length+' / 12000');
  }
  function checkTabs(current){
    for(const [button,section] of [[write,input],[preview,panel]]){
      assert.equal(button.getAttribute('aria-controls'),section.id);
      assert.equal(section.getAttribute('aria-labelledby'),button.id);
      assert.equal(button.getAttribute('aria-selected'),String(button===current));
      assert.equal(button.tabIndex,button===current?0:-1);
      assert.equal(section.hidden,button!==current);
    }
  }
  checkTabs(write);
  type('[old](https://example.org/)');
  field.setSelectionRange(1,4);
  write.focus();
  assert.equal(await press('ArrowLeft',{ctrlKey:true}),false);
  assert.equal(await press('Tab'),false);
  checkTabs(write);
  assert.equal(await press('ArrowLeft'),true);
  assert.equal(document.activeElement,preview);
  checkTabs(preview);
  assert.ok(panel.querySelector('a'));
  panel.scrollTop=100;
  find('#description-label').click();
  checkTabs(write);
  assert.deepEqual([field.selectionStart,field.selectionEnd],[1,4]);
  type('**Updated 🐞**');
  preview.click();
  assert.equal(panel.scrollTop,0);
  assert.equal(panel.querySelector('a'),null);
  assert.equal(panel.querySelector('strong').textContent,'Updated 🐞');
  assert.equal(await press('ArrowRight',{},preview),true);
  checkTabs(write);
  type('  \n ');
  preview.click();
  assert.equal(panel.childElementCount,0);
  assert.equal(panel.textContent,'Nothing to preview yet.');
});

test('failed Markdown edits keep the draft and attachment for a keyboard retry from Preview',async t=>{
  const description='## Repro\n\nSee `trace.log` and **retry**.';
  const added={id:'trace',name:'trace.log',type:'text/plain',event_version:2};
  let attempts=0;
  const ui=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,files:[],history:[]};
    if(route==='issues/1/triage'){
      if(++attempts===1)return {error:'Try again',httpStatus:503};
      return {...ticket,description,version:2,addedFiles:[added],historyEntry:{kind:'triage',actor:'Dev',status:'Open',version:2,created:2}};
    }
  });
  const {action,find,drag,window,submit,calls}=ui, press=keyboard(ui);
  await action('triage');
  find('#issue-description').value=description;
  find('#preview-tab').click();
  const confirm=t.mock.method(window,'confirm',()=>false);
  await action('dismiss');
  assert.equal(confirm.mock.callCount(),1);
  assert.equal(find('#preview-panel h2').textContent,'Repro');
  drag(find('.attachment-drop'),'drop',[new window.File(['details'],added.name)]);
  await submit();
  assert.match(find('.form-error').textContent,/Try again/);
  assert.equal(find('#issue-description').value,description);
  assert.equal(find('#preview-panel').hidden,false);
  assert.equal(await press('Enter',{ctrlKey:true},find('#preview-panel')),true);
  const saves=calls.filter(c=>c.route==='issues/1/triage');
  assert.equal(saves.length,2);
  for(const {method,body} of saves){
    assert.equal(method,'PATCH');
    assert.deepEqual(body.getAll('description'),[description]);
    assert.equal(body.get('version'),'1');
    assert.deepEqual(body.getAll('files').map(file=>file.name),[added.name]);
  }
  assert.equal(find('.body-copy strong').textContent,'retry');
  assert.match(find('.media').textContent,/trace\.log/);
});

test('Markdown discussion posts leave titles, status notes and audit entries literal and preserve edit permissions',async t=>{
  const title='**Title**', comment='[Evidence](https://example.org/) <b>closed</b>';
  const history=['status','comment','triage','deletion','evidence','build'].map((kind,i)=>({
    kind,comment,actor:'Dev',status:'Open',version:6-i,created:6-i,
  }));
  const {action,find}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,title,reporter_id:8,description:'**Description**',version:6,files:[],history};
  });
  assert.equal(find('.body-copy strong').textContent,'Description');
  assert.equal(find('.details h3').textContent,title);
  assert.equal(find('.details h3').childElementCount,0);
  const notes=find('.history').querySelectorAll('.fix-note');
  assert.equal(notes.length,history.length);
  assert.equal(notes[1].querySelector('a').href,'https://example.org/');
  assert.equal(notes[1].querySelector('b'),null);
  for(const [index,note] of notes.entries()){
    if(history[index].kind==='comment')continue;
    assert.equal(note.textContent,comment);
    assert.equal(note.childElementCount,0);
  }
  await action('triage');
  assert.ok(find('[data-form=triage]'));
  assert.equal(find('.markdown-editor,[name=description],#preview-tab'),null);
});

test('an admin can preview an empty legacy description, save a title edit and then add Markdown',async t=>{
  let current={...ticket,reporter_id:8,description:''};
  const {action,find,submit,calls}=await app(t,'/?issue=1&workspace=mobile',{...tester,role:'admin'},(route,method,body)=>{
    if(route==='issues/1')return {...current,files:[],history:[]};
    if(route==='issues/1/triage'){
      current={...current,...JSON.parse(body),version:current.version+1};
      return {...current,historyEntry:{kind:'triage',actor:'Dev',status:'Open',version:current.version,created:2}};
    }
  });
  await action('triage');
  assert.equal(find('#issue-description').required,false);
  find('[name=title]').value='Legacy report';
  find('#preview-tab').click();
  assert.equal(find('#preview-panel').textContent,'Nothing to preview yet.');
  await submit();
  assert.equal(Object.hasOwn(JSON.parse(calls.find(c=>c.method==='PATCH').body),'description'),false);
  assert.equal(find('.details h3').textContent,'Legacy report');
  await action('triage');
  find('#issue-description').value='**Added by admin**';
  find('#preview-tab').click();
  await submit();
  assert.equal(find('.details h3').textContent,'Legacy report');
  assert.equal(find('.body-copy strong').textContent,'Added by admin');
});

test('Markdown renders the cached summary safely and ignores a late response for the previous issue',async t=>{
  const pending=deferred();
  const first={...ticket,id:2,description:'**Cached** <img src="https://example.org/pixel">'};
  const {action,find}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues')return [first,ticket];
    if(route==='issues/2')return pending.promise;
    if(route==='issues/1')return {...ticket,description:'## Current',files:[],history:[]};
  });
  await action('nav-issues');
  await action('issue-2');
  assert.equal(find('.body-copy strong').textContent,'Cached');
  assert.equal(find('.body-copy img'),null);
  await action('next-issue');
  assert.equal(find('.body-copy h2').textContent,'Current');
  pending.resolve({...first,description:'[Stale](https://example.org/)',files:[],history:[]});
  await settle();
  assert.equal(find('.body-copy h2').textContent,'Current');
  assert.equal(find('.body-copy a'),null);
});

test('Markdown treats HTML and embeds as text and exposes only isolated HTTPS destinations',async t=>{
  const description=[
    '<button data-action="dismiss">Close</button> <img src="https://example.org/track">',
    '<iframe src="https://example.org"></iframe> <script>text</script>',
    '![proof](https://example.org/image.png) [plain](http://example.org)',
    '[relative](/api/issues) [protocol-relative](//example.org) [email](mailto:user@example.org)',
    '[other](javascript:void) [file](data:text/plain,hello) [credentials](https://user@example.org/)',
    '[friendly label](https://docs.example.org/guide?x=1&y=2 "title")',
  ].join('\n');
  const {find,action}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,description,history:[],files:[]};
  });
  function check(host){
    assert.match(host.textContent,/<button data-action="dismiss">Close<\/button>/);
    assert.match(host.textContent,/!\[proof\]/);
    assert.equal(host.querySelector('[data-action],button,iframe,script,img,svg,form,[src],[style],[title]'),null);
    const links=host.querySelectorAll('a');
    assert.equal(links.length,1);
    assert.equal(links[0].href,'https://docs.example.org/guide?x=1&y=2');
    assert.equal(links[0].target,'_blank');
    assert.ok(links[0].relList.contains('noreferrer')&&links[0].relList.contains('noopener'));
    assert.match(links[0].textContent,/docs\.example\.org/);
  }
  check(find('.body-copy'));
  await action('triage');
  assert.equal(find('[name=description]').value,description);
  find('#preview-tab').click();
  check(find('#preview-panel'));
});

test('Markdown editing sends raw text and renders the saved change without translating issue content',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['zh-CN']}));
  const previous='**Open**\n</textarea>\nDetails', description='3. **Open**\n4. Save';
  const {action,find,submit,calls}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,description:previous,history:[],files:[]};
    if(route==='issues/1/triage')return {...ticket,version:2,description,historyEntry:{kind:'triage',actor:'Dev',status:'Open',version:2,created:2}};
  });
  assert.equal(find('.body-copy strong').textContent,'Open');
  await action('triage');
  const field=find('[name=description]');
  assert.equal(field.defaultValue,previous);
  assert.equal(find('#preview-tab').textContent,'预览');
  assert.equal(find('.markdown-editor summary').textContent,'Markdown 指南');
  field.value=description;
  find('#preview-tab').click();
  assert.equal(find('#preview-panel ol').start,3);
  await submit();
  assert.equal(JSON.parse(calls.find(c=>c.route==='issues/1/triage').body).description,description);
  assert.equal(find('.body-copy ol strong').textContent,'Open');
  assert.equal(find('.body-copy ol').start,3);
});

test('empty Markdown previews return to the editable description for validation and AI prompts',async t=>{
  const {find,action,submit,document,window,calls}=await app(t,'/?workspace=mobile',tester);
  window.confirm=()=>true;
  for(const mode of ['new','feedback']){
    await action(mode);
    const field=find('dialog [name=description]');
    find('dialog [name=title]').value=ticket.title;
    find('#preview-tab').click();
    assert.equal(find('#preview-panel').textContent,'Nothing to preview yet.');
    await submit();
    assert.ok(!find('#write-panel').hidden);
    assert.equal(document.activeElement,field);
    assert.equal(field.getAttribute('aria-invalid'),'true');
    if(mode==='new'){
      find('#preview-tab').click();
      find('[data-analyze]').click();
      assert.ok(!find('#write-panel').hidden);
      assert.equal(document.activeElement,field);
    }
    await action('dismiss');
  }
  assert.ok(!calls.some(c=>c.method==='POST'));
});

test('Markdown bounds sparse tables without losing rows and keeps over-limit descriptions readable',t=>{
  const {document}=browser(t);
  const host=document.createElement('div');
  const rows=Array.from({length:100},(_,i)=>'row'+i);
  renderMarkdown(host,'|a'.repeat(40)+'|\n'+'|-'.repeat(40)+'|\n'+rows.join('\n'));
  assert.ok(host.querySelector('table'));
  assert.ok(host.querySelectorAll('td').length<600);
  assert.deepEqual(host.textContent.match(/row\d+/g),rows);
  const source='**'+ 'a'.repeat(11996)+'**';
  renderMarkdown(host,source);
  assert.equal(host.querySelector('strong').textContent.length,11996);
  renderMarkdown(host,source+'<b>more</b>');
  assert.equal(host.childElementCount,0);
  assert.equal(host.textContent,source+'<b>more</b>');
});

test('Markdown in the private demo survives creating, previewing, editing and reopening a report locally',async t=>{
  const {action,find,submit,calls}=await app(t,'/?workspace=issue-tracker',null,route=>
    route==='session'?{user:null,workspace:{name:'Issue tracker',code:'issue-tracker',isDefaultWorkspace:true}}:undefined);
  const original='## خطوات\n\n1. **Save**', edited='> Retry\n\n`<failed>`';
  await action('new');
  find('dialog [name=title]').value='Retry in demo';
  find('#issue-description').value=original;
  find('#preview-tab').click();
  assert.equal(find('#preview-panel h2').textContent,'خطوات');
  await submit();
  await action('issue-62');
  assert.equal(find('#demo-description ol strong').textContent,'Save');
  await action('triage');
  assert.equal(find('#issue-description').value,original);
  find('#issue-description').value=edited;
  await submit();
  await action('dismiss');
  await action('issue-62');
  assert.equal(find('#demo-description blockquote p').textContent,'Retry');
  assert.equal(find('#demo-description code').textContent,'<failed>');
  await action('triage');
  assert.equal(find('#issue-description').value,edited);
  assert.deepEqual(calls.map(c=>c.route),['session']);
});

test('Markdown report descriptions preview mentions from the assignment roster without assigning',async t=>{
  const {action,find,window,calls}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='assignees')return [{id:2,name:'Lee Chen',assignment_roles:['Tester']}];
  });
  await action('new');
  const field=find('textarea[name=description]');
  field.focus();
  field.value='**Check** with @che';
  field.dispatchEvent(new window.Event('input',{bubbles:true}));
  await settle();
  find('#mention-options [role=option]').click();
  assert.equal(field.value,'**Check** with @Lee Chen ');
  assert.equal(find('.markdown-count').textContent,field.value.length+' / 12000');
  find('#preview-tab').click();
  assert.equal(find('#preview-panel strong').textContent,'Check');
  assert.equal(find('#preview-panel').textContent,'Check with @Lee Chen');
  assert.equal(field.form.elements.assignee_id.value,'');
  assert.equal(calls.filter(c=>c.route==='assignees').length,1);
});

test('a tester can request clarification from a BA or PM when reporting under the handoff rule',async t=>{
  const {action,find,change,submit,calls}=await app(t,'/?workspace=mobile',tester,(route,method,body)=>{
    if(route==='work-areas')return {workAreas:['General'],revision:3,handoffRule:true};
    if(route==='assignees')return [tester,{id:2,name:'Alex',assignment_roles:['BA (Business Analyzer)']},
      {id:3,name:'Lee',assignment_roles:['PM (Project Manager)']}];
    if(route==='issues'&&method==='POST')return {...ticket,status:body.get('status'),assignee_id:Number(body.get('assignee_id'))};
  });
  await action('new');
  const fields=find('dialog form').elements;
  assert.equal(fields.status.value,'Open');
  assert.deepEqual(statusChoices(find),['Open','Needs clarification']);
  change(fields.assignee_id,'1');
  assert.deepEqual(statusChoices(find),['Open','In progress',clarificationStatus]);
  change(fields.status,clarificationStatus);
  change(fields.assignee_id,'2');
  assert.match(fields.assignee_id.selectedOptions[0].textContent,/BA/);
  change(fields.assignee_id,'3');
  assert.match(fields.assignee_id.selectedOptions[0].textContent,/PM/);
  assert.deepEqual(statusChoices(find),['Open',clarificationStatus]);
  fields.title.value='Is this expected?';fields.description.value='Discount remains after checkout.';
  await submit();
  const {body}=calls.find(c=>c.route==='issues'&&c.method==='POST');
  assert.equal(body.get('status'),clarificationStatus);
  assert.equal(body.get('assignee_id'),'3');
});

test('new reports use the configured default and offer only current active stages',async t=>{
  const {action,find,change,submit,calls}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='work-areas')return {workAreas:['General'],revision:4,statuses:['Queued','QA & review','Fixed','Closed']};
    if(route==='issues'&&method==='POST')return {...ticket,status:'QA & review'};
  });
  await action('new');
  const fields=find('dialog form').elements;
  assert.equal(fields.status.value,'Queued');
  assert.deepEqual(statusChoices(find),['Queued','QA & review']);
  change(fields.status,'QA & review');
  fields.title.value='Review';fields.description.value='Check the invoice.';
  await submit();
  assert.equal(calls.find(c=>c.route==='issues'&&c.method==='POST').body.get('status'),'QA & review');
});

test('report form submits preset and custom modules, project assignees and optional deadlines',async t=>{
  const people=[{id:1,name:'Dev'},{id:2,name:'Lead <QA>'}];
  const {action,submit,find,change,calls}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='assignees')return people;
    if(route==='issues' && method==='POST')return ticket;
  });
  for(const [module,assigned,day,time] of [
    ['General','','',''],['Cache/Redis','2','2028-02-29',''],['Other…','1','2028-03-01','00:00']
  ]){
    await action('new');
    const form=find('dialog form'),fields=form.elements;
    assert.deepEqual([...fields.area.options].map(o=>o.text),['General','Web','iOS','Android','Public','Staff access','Admin access','Backend','Database','Cache/Redis','Load Balancer','Other…']);
    assert.deepEqual([...fields.assignee_id.options].map(o=>o.text),['Not assigned',...people.map(u=>u.name)]);
    assert.equal(fields.assignee_id.value,'');
    assert.equal(fields.area.value,'General');
    fields.title.value='Save failed';fields.description.value='Details';
    change(fields.area,module==='Other…'?'':module);
    if(module==='Other…')fields.custom_area.value='Checkout';
    fields.assignee_id.value=assigned;fields.due_date.value=day;fields.due_time.value=time;
    await submit();
    const body=calls.filter(c=>c.route==='issues'&&c.method==='POST').at(-1).body;
    assert.equal(body.get('area'),module==='Other…'?'Checkout':module);
    assert.equal(body.get('assignee_id'),assigned);
    assert.equal(body.get('due_date'),day);assert.equal(body.get('due_time'),time);
    assert.ok(!body.has('custom_area'));
  }
});

test('AI receives the Markdown source from Preview and leaves editable presets and submission to the reporter',async t=>{
  const {action,find,change,submit,calls}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='issues/analyze')return {area:'Cache/Redis',priority:'High'};
    if(route==='issues' && method==='POST')return ticket;
  });
  await action('new');
  const button=find('[data-analyze]'), fields=button.form.elements;
  button.click();await settle();
  assert.equal(calls.some(c=>c.route==='issues/analyze'),false);
  const description='**Redis** returns the old quantity.\n\n[Log](https://example.org/cart)';
  fields.title.value='Stale cart';fields.description.value=description;
  change(fields.area,'');fields.custom_area.value='Cart';
  find('#preview-tab').click();
  assert.equal(find('#preview-panel strong').textContent,'Redis');
  button.click();await settle();
  assert.deepEqual(JSON.parse(calls.at(-1).body),{title:fields.title.value,description});
  assert.equal(calls.at(-1).workspace,'mobile');
  assert.equal(fields.area.value,'Cache/Redis');assert.equal(fields.priority.value,'High');
  assert.ok(fields.custom_area.disabled);assert.equal(find('[data-custom-module]').hidden,true);
  assert.equal(calls.some(c=>c.route==='issues' && c.method==='POST'),false);
  change(fields.priority,'Medium');await submit();
  const body=calls.find(c=>c.route==='issues' && c.method==='POST').body;
  assert.equal(body.get('description'),description);
  assert.equal(body.get('priority'),'Medium');assert.equal(body.get('area'),'Cache/Redis');
});

test('report dialog opens before its choices load and reuses them while refreshing in the background',async t=>{
  const pending={};
  const later=route=>new Promise(resolve=>{(pending[route]??=[]).push(resolve);});
  const {action,find,calls,change}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='assignees'||route==='work-areas')return later(route);
  });
  const finish=(route,value)=>pending[route].shift()(value);
  await action('new');
  let fields=find('dialog form[data-form="new"]').elements, submit=find('dialog form .primary');
  assert.ok(find('dialog').open);
  assert.ok(fields.status.disabled);assert.ok(fields.area.disabled);assert.ok(fields.assignee_id.disabled);assert.ok(submit.disabled);
  assert.deepEqual([...fields.area.options].map(o=>o.text),['Loading…']);
  finish('assignees',[{id:2,name:'Lee'}]);finish('work-areas',{workAreas:['General','Web']});await settle();
  assert.equal(fields.area.disabled,false);assert.equal(submit.disabled,false);
  assert.deepEqual([...fields.area.options].map(o=>o.text),['General','Web','Other…']);
  assert.equal(fields.area.value,'General');
  assert.deepEqual([...fields.assignee_id.options].map(o=>o.text),['Not assigned','Lee']);

  await action('dismiss');await action('new');
  fields=find('dialog form[data-form="new"]').elements;submit=find('dialog form .primary');
  assert.equal(calls.filter(c=>c.route==='assignees').length,2,'reopening refreshes the choices');
  assert.deepEqual([...fields.area.options].map(o=>o.text),['General','Web','Other…']);
  assert.equal(submit.disabled,false);
  change(fields.status,clarificationStatus);
  fields.area.value='Web';fields.assignee_id.value='2';
  finish('assignees',[{id:1,name:'Dev'},{id:2,name:'Lee'}]);finish('work-areas',{workAreas:['General','Web','iOS'],
    revision:2,statuses:['Queued',clarificationStatus,'Closed']});await settle();
  assert.deepEqual(statusChoices(find),['Queued',clarificationStatus]);
  assert.equal(fields.status.value,clarificationStatus);
  assert.deepEqual([...fields.area.options].map(o=>o.text),['General','Web','iOS','Other…']);
  assert.deepEqual([...fields.assignee_id.options].map(o=>o.text),['Not assigned','Dev','Lee']);
  assert.equal(fields.area.value,'Web');assert.equal(fields.assignee_id.value,'2');
});

test('a choices refresh during an attachment upload keeps the selections and leaves the form disabled',async t=>{
  const pending={}, saved=deferred();
  const later=route=>new Promise(resolve=>{(pending[route]??=[]).push(resolve);});
  const {action,find,window,drag,submit}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='assignees'||route==='work-areas')return later(route);
    if(route==='issues' && method==='POST')return saved.promise;
  });
  const finish=(route,value)=>pending[route].shift()(value);
  await action('new');
  finish('assignees',[{id:2,name:'Lee'}]);finish('work-areas',{workAreas:['General','Web']});await settle();
  await action('dismiss');await action('new');
  const fields=find('dialog form[data-form="new"]').elements;
  fields.title.value='Save failed';fields.description.value='Details';
  fields.area.value='Web';fields.assignee_id.value='2';
  drag(find('.attachment-drop'),'drop',[new window.File(['trace'],'trace.log')]);
  await submit();
  assert.ok(fields.area.disabled,'the upload disables the form');
  finish('assignees',[{id:1,name:'Dev'},{id:2,name:'Lee'}]);finish('work-areas',{workAreas:['General','Web','iOS']});await settle();
  assert.deepEqual([...fields.assignee_id.options].map(o=>o.text),['Not assigned','Dev','Lee']);
  assert.equal(fields.area.value,'Web');assert.equal(fields.assignee_id.value,'2');
  assert.ok(fields.area.disabled);assert.ok(fields.assignee_id.disabled);
  saved.reject(Error('offline'));await settle();
  assert.match(find('.form-error').textContent,/Upload interrupted/);
  assert.equal(fields.area.disabled,false);
  assert.equal(fields.area.value,'Web');assert.equal(fields.assignee_id.value,'2');
});

test('report dialog explains when its choices cannot be loaded',async t=>{
  const {action,find}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='assignees')return {error:'The server could not complete the request. Please try again.',httpStatus:503};
  });
  await action('new');
  assert.ok(find('dialog').open);
  assert.match(find('dialog .form-error').textContent,/could not complete/);
  assert.ok(find('dialog form .primary').disabled);
});

test('analysis can be retried and a late response preserves edits made while waiting',async t=>{
  let finish;
  const {action,find,change}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues/analyze') return new Promise(resolve=>{finish=resolve;});
  });
  await action('new');
  const button=find('[data-analyze]'), fields=button.form.elements;
  fields.title.value='Login';fields.description.value='Login fails';
  button.click();assert.ok(button.disabled);
  finish({error:'AI analysis is unavailable. Please try again later.',httpStatus:503});await settle();
  assert.equal(fields.area.value,'General');assert.equal(fields.priority.value,'Medium');
  assert.match(find('[data-analysis-status]').textContent,/unavailable/);assert.equal(button.disabled,false);
  button.click();change(fields.area,'Android');
  finish({area:'Backend',priority:'High'});await settle();
  assert.equal(fields.area.value,'Android');assert.equal(fields.priority.value,'Medium');
});

test('administrator creates and blocks a reporter and exports the project totals in a CSV',async t=>{
  const members=[];
  const {action,submit,find,calls,window}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},(route,method,body)=>{
    if(route==='users' && method==='POST'){members.push({id:25,name:JSON.parse(body).name,email:'qa@example.invalid',role:'reporter',blocked:false});return {ok:true};}
    if(route==='users')return members;
    if(route==='users/25'){members[0].blocked=JSON.parse(body).blocked;return {ok:true};}
    if(route==='statistics')return new Response('Issue count\r\n2', {headers:{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="mobile-statistics-2026-11-18.zip"'}});
  });
  await action('nav-users');await action('add-member');
  for(const [key,value] of Object.entries({name:'QA',email:'qa@example.invalid',password:'tester-password'}))find('[name='+key+']').value=value;
  await submit();assert.equal(find('tbody tr td:first-child').textContent,'QA');assert.equal(find('tbody tr td:nth-child(5)').textContent,'Active');
  await action('block-25');await submit();assert.match(find('tbody').textContent,/Blocked/);
  await action('block-25');await submit();assert.match(find('tbody').textContent,/Active/);
  let filename;
  t.mock.method(window.HTMLAnchorElement.prototype,'click',function(){filename=this.download;});
  await action('export-stats');
  assert.match(find('dialog').textContent,/Mobile <QA>/);
  await action('download-csv');
  assert.equal(filename,'mobile-statistics-2026-11-18.zip');
  assert.equal(calls.at(-1).route,'statistics');
  assert.equal(calls.at(-1).format,'csv');
  assert.equal(calls.at(-1).method,'GET');
  find('#export-ai').checked=true;
  await action('download-csv');
  assert.equal(calls.at(-1).method,'POST');
  assert.equal(calls.at(-1).format,'csv');
  assert.ok(calls.every(c=>c.workspace==='mobile'));
});

test('an administrator can replace an unverified invitation without approving the address',async t=>{
  const invited={id:25,name:'New reporter',role:'reporter',email:'qa@example.invalid',pending:2,awaitingVerification:true};
  let people=[invited];
  const {action,submit,find,calls}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},(route,method)=>{
    if(route==='users')return people;
    if(route==='users/25/invitation' && method==='DELETE'){people=[];return {ok:true};}
  });
  await action('nav-users');
  assert.match(find('tbody').textContent,/Awaiting email verification/);
  assert.equal(find('[data-action=approve-25]'),null);
  await action('cancel-invitation-25');
  assert.match(find('dialog').textContent,/qa@example.invalid/);
  await submit();
  assert.ok(calls.some(call=>call.method==='DELETE' && call.workspace==='mobile'));
  assert.equal(find('tbody tr'),null);
});

test('an administrator can approve an invitation without the invitee opening the email',async t=>{
  const invited={id:25,name:'New reporter',role:'reporter',email:'qa@example.invalid',pending:2,awaitingVerification:true};
  const blocked={...invited,id:26,email:'blocked@example.invalid',blocked:1};
  let people=[invited,blocked];
  const {action,submit,change,find,calls}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},(route,method)=>{
    if(route==='users')return people;
    if(route==='users/25/approve-invitation' && method==='POST'){people=[{...invited,pending:0,awaitingVerification:false},blocked];return {ok:true};}
  });
  await action('nav-users');
  assert.equal(find('[data-action=approve-invitation-26]'),null);
  await action('approve-invitation-25');
  assert.match(find('dialog').textContent,/qa@example.invalid/);
  change(find('dialog [name=password]'),'Chosen-by-admin1');
  await submit();
  const call=calls.find(call=>call.route==='users/25/approve-invitation');
  assert.equal(call.method,'POST');assert.equal(call.workspace,'mobile');
  assert.deepEqual(JSON.parse(call.body),{password:'Chosen-by-admin1'});
  assert.equal(find('[data-action=approve-invitation-25]'),null);
  assert.match(find('.toast').textContent,/Invitation approved/);
});

test('CSV export reports an expired session in the dialog without downloading',async t=>{
  const {action,find,calls,window}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},route=>{
    if(route==='statistics')return {error:'Sign in to access the testing workspace.',httpStatus:401};
  });
  const click=t.mock.method(window.HTMLAnchorElement.prototype,'click',()=>{});
  await action('export-stats');await action('download-csv');
  assert.match(find('#export-status').textContent,/Sign in to access/);
  assert.equal(click.mock.callCount(),0);
  assert.equal(calls.at(-1).method,'GET');
  await action('export-sign-in');
  assert.match(find('dialog h2').textContent,/Administrator sign in/);
});

test('one AI CSV request is in flight and a quota denial remains visible',async t=>{
  const report=deferred();
  const {action,find,calls,window}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},route=>{
    if(route==='statistics')return report.promise;
  });
  const click=t.mock.method(window.HTMLAnchorElement.prototype,'click',()=>{});
  await action('export-stats');find('#export-ai').checked=true;
  await action('download-csv');await action('download-csv');
  assert.deepEqual(calls.filter(c=>c.route==='statistics').map(c=>c.method),['POST']);
  assert.match(find('#export-status').textContent,/Preparing/);
  report.resolve({error:'This project has used today’s AI allowance. Try again tomorrow.',httpStatus:429});await settle();
  assert.match(find('#export-status').textContent,/AI allowance/);
  assert.equal(click.mock.callCount(),0);
  assert.equal(find('[data-action=download-csv]').disabled,false);
});

test('reopening the export dialog shows the pending request and restores controls after it settles',async t=>{
  const report=deferred();
  const {action,find,calls,window}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},(route,method)=>{
    if(route==='statistics')return method==='POST'?report.promise:new Response('ZIP',{headers:{'Content-Type':'application/zip'}});
  });
  const click=t.mock.method(window.HTMLAnchorElement.prototype,'click',()=>{});
  await action('export-stats');find('#export-ai').checked=true;
  await action('download-csv');
  await action('dismiss');assert.equal(find('dialog').open,false);
  await action('export-stats');
  assert.match(find('#export-status').textContent,/Preparing/);
  assert.equal(find('[data-action=download-csv]').disabled,true);
  assert.equal(find('[data-action=download-xlsx]').disabled,true);
  await action('download-csv');
  assert.deepEqual(calls.filter(c=>c.route==='statistics').map(c=>c.method),['POST']);
  report.resolve({error:'AI unavailable',httpStatus:429});await settle();
  assert.equal(find('#export-status').textContent,'');
  assert.equal(find('[data-action=download-csv]').disabled,false);
  assert.equal(find('[data-action=download-xlsx]').disabled,false);
  assert.equal(click.mock.callCount(),0);
  await action('download-csv');
  assert.deepEqual(calls.filter(c=>c.route==='statistics').map(c=>c.method),['POST','GET']);
  assert.equal(click.mock.callCount(),1);
});

test('overview offers Excel to project admins and handles a failed download without saving a file',async t=>{
  let denied=true;
  const {action,find,calls,window}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},route=>{
    if(route==='statistics')return denied?{error:'Access denied',httpStatus:403}
      :new Response('test workbook',{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition':'attachment; filename="mobile-statistics-2026-11-18.xlsx"'}});
  });
  let filename;
  t.mock.method(window.HTMLAnchorElement.prototype,'click',function(){filename=this.download;});
  await action('export-stats');await action('download-xlsx');
  assert.equal(find('#export-status').textContent,'Access denied');assert.equal(filename,undefined);
  assert.equal(calls.at(-1).method,'GET');
  find('#export-ai').checked=true;
  denied=false;await action('download-xlsx');
  assert.equal(calls.at(-1).method,'POST');
  assert.equal(calls.at(-1).includeReviews,'1');
  assert.equal(filename,'mobile-statistics-2026-11-18.xlsx');
  assert.equal(calls.at(-1).format,'xlsx');assert.equal(calls.at(-1).workspace,'mobile');
});

test('the reporter overview does not offer administrator statistics exports',async t=>{
  const {find}=await app(t,'/?workspace=mobile',tester);
  assert.equal(find('[data-action="export-stats"]'),null);
});

test('project Off pauses daily options, preserves preferences and allows immediate alerts',async t=>{
  const user={...tester,issueMail:{mode:'daily',hour:7,zone:'Asia/Tokyo'}};
  const saves=[];
  const {action,change,submit,find}=await app(t,'/?workspace=mobile',user,(route,method,body)=>{
    if(route==='session')return {user,workspace:{name:'Mobile',code:'mobile'},dailyDigestsEnabled:false};
    if(route==='account/settings'){saves.push(JSON.parse(body));return {user};}
  });
  await action('settings');
  assert.match(find('dialog').textContent,/disabled by your project administrator/);
  for(const mode of ['daily','hybrid'])assert.ok(find(`[name=issueMail] option[value="${mode}"]`).disabled);
  assert.ok(find('[name=digestHour]').disabled);
  assert.ok(find('[name=digestZone]').disabled);
  await submit();
  assert.equal(saves[0].issueMail,undefined);
  await action('settings');
  change(find('[name=issueMail]'),'instant');
  await submit();
  assert.deepEqual(saves[1].issueMail,{mode:'instant',hour:7,zone:'Asia/Tokyo'});
});

test('browser language is detected for guests and a signed-in language preference can be saved',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['fr-CA']}));
  let selected=null;
  const localized={...tester,locale:null};
  const {action,change,submit,find,document,calls}=await app(t,'/?workspace=mobile',localized,(route,method,body)=>{
    if(route==='session')return {user:localized,workspace:{name:'Mobile',code:'mobile'},dailyDigestsEnabled:true};
    if(route==='issues')return [{...ticket,assignee:'Open'},{...ticket,id:2,assignee:null}];
    if(route==='account/settings'&&method==='PATCH'){
      selected=JSON.parse(body).locale;
      return {user:{...localized,locale:selected}};
    }
  });
  assert.equal(document.documentElement.lang,'fr');
  assert.match(find('[data-action="nav-overview"]').textContent,/Vue d’ensemble/);
  assert.deepEqual([...document.querySelectorAll('tbody td:nth-child(5)')].map(cell=>cell.textContent),['Open','Non attribué']);
  await action('settings');
  assert.equal(find('[name=locale]').options.length,13);
  assert.equal(find('[name=issueMail]').value,'hybrid');
  change(find('[name=issueMail]'),'daily');
  change(find('[name=digestHour]'),'7');
  change(find('[name=digestZone]'),'Asia/Tokyo');
  change(find('[name=locale]'),'ja');await submit();
  assert.deepEqual(JSON.parse(calls.find(c=>c.route==='account/settings').body).issueMail,{mode:'daily',hour:7,zone:'Asia/Tokyo'});
  assert.equal(selected,'ja');assert.equal(document.documentElement.lang,'ja');
  assert.match(find('[data-action="nav-overview"]').textContent,/概要/);
  assert.equal(JSON.parse(calls.find(c=>c.route==='account/settings').body).locale,'ja');
  await action('new');
  for(const [value,label] of [
    ['Backend','バックエンド'],['Database','データベース'],['Cache/Redis','キャッシュ/Redis'],['Load Balancer','ロードバランサー']
  ]){
    assert.equal(find(`[name=area] option[value="${value}"]`).text,label);
  }
  assert.equal(find('[name=title]').placeholder,'課題の概要');
  assert.match(find('.attachment-drop').textContent,/ファイルを選択/);
});

test('every core issue-flow label, placeholder and dynamic phrase is translated',()=>{
  for(const [code] of languages){
    for(const key of requiredTranslationKeys) assert.equal(hasTranslation(code,key),true,`${code} is missing ${key}`);
  }
});

for(const route of ['/','/?workspace=uat']){
  test('sample descriptions and replies render Markdown on '+route,async t=>{
    const {action,find}=await app(t,route,null);
    await action('nav-issues');
    await action('issue-53');
    assert.equal(find('.details h3').textContent,'Order total is cut off on mobile');
    assert.equal(find('.body-copy strong').textContent,'320 px');
    assert.equal(find('.body-copy ol li:nth-child(2) em').textContent,'Express delivery');
    assert.equal(find('.body-copy ol code').textContent,'320px');
    assert.match(find('.body-copy blockquote').textContent,/full total stays visible/);
    assert.equal(find('.history .fix-note strong').textContent,'Retested on mobile');
    assert.equal(find('.history ul li:nth-child(2) code:last-child').textContent,'390px');
  });
}

test('sample issue titles, descriptions and modules are localized across lists and details',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['zh-CN']}));
  const {action,find}=await app(t,'/?workspace=uat',null);
  await action('nav-issues');
  assert.equal(find('[data-action="issue-61"] b').textContent,'移动端结账按钮无响应');
  assert.doesNotMatch(find('#results').textContent,/Checkout button unresponsive|Date picker overlaps/);
  await action('issue-56');
  assert.equal(find('.details h3').textContent,'日期选择器与页脚重叠');
  assert.equal(find('.body-copy').textContent,'UAT 期间发现了以下问题：日期选择器与页脚重叠。测试 日历 模块时观察到了此问题。');
  assert.equal(find('.properties > div:nth-child(3) span').textContent,'日历');
  assert.match(find('.detail-tags .pri').textContent,/低优先级/);
  assert.match(find('.history').textContent,/报告了问题/);
  assert.equal(find('.details > .help').textContent,'此问题属于示例工作区。');
  await action('dismiss');await action('new');
  assert.ok(find('form[data-form="new"]'));
  assert.match(find('dialog .demo-note').textContent,/3 天/);
  await action('dismiss');await action('login');await action('register');
  assert.equal(find('[name=password]').placeholder,'至少 10 个字符');
});

test('localizing sample fixtures does not translate user-entered issue content',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['zh-CN']}));
  const {action,find}=await app(t,'/?workspace=mobile',tester,route=>
    route==='issues/1'?{...ticket,files:[],history:[]}:undefined);
  assert.equal(find('[data-action="issue-1"] b').textContent,'Save failed');
  await action('issue-1');
  assert.equal(find('.details h3').textContent,'Save failed');
  assert.equal(find('.body-copy').textContent,'Details');
  assert.equal(find('.properties > div:nth-child(3) span').textContent,'UI');
});

test('administrator sign-in copy and API errors use the selected language',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['zh-CN']}));
  const {find,submit}=await app(t,'/admin?workspace=uat',null,(route)=>{
    if(route==='login')return {error:'Cross-origin changes are restricted.',httpStatus:403};
  });
  assert.equal(find('#dialog-title').textContent,'管理员登录');
  assert.match(find('.form-intro').textContent,/管理用户并监控工作区测试统计信息/);
  assert.equal(find('[data-action=setup]').textContent,'首次设置管理员');
  assert.equal(find('[data-action=recover]').textContent,'忘记管理员密码？');
  find('[name=identity]').value='William J Zhu';find('[name=password]').value='test-only-password';
  await submit();
  assert.equal(find('.form-error').textContent,'禁止跨来源更改。');
});

test('site management copies the selected workspace and sign-in role, with a manual fallback',async t=>{
  const {action,find,document}=await app(t,'/?workspace=uat',{...tester,workspace:'uat',role:'admin'},route=>{
    if(route==='workspaces')return [{code:'uat',name:'UAT workspace',issueCount:0},{code:'toa',name:'TOA',issueCount:3}];
  });
  const written=[];
  const navigator={clipboard:{writeText:async url=>{written.push(url);}}};
  t.mock.getter(globalThis,'navigator',()=>navigator);
  await action('nav-workspaces');
  const buttons=[...document.querySelectorAll('.workspace-links button')];
  assert.equal(buttons.length,4);
  assert.equal(new Set(buttons.map(button=>button.getAttribute('aria-label'))).size,4);
  for(const button of buttons){button.click();await settle();}
  assert.deepEqual(written,['uat/login','uat/admin','toa/login','toa/admin'].map(path=>'https://tracker.test/projects/'+path));
  assert.ok(buttons.every(button=>button.classList.contains('copied')));
  assert.match(find('.toast').textContent,/link copied/);
  delete navigator.clipboard;
  buttons[3].click();await settle();
  const field=find('dialog input[readonly]');
  assert.equal(field.value.slice(field.selectionStart,field.selectionEnd),'https://tracker.test/projects/toa/admin');
});

test('the built-in UAT workspace and Site management controls use the selected language',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['hi']}));
  const ownerUser={...tester,workspace:'uat',role:'admin'};
  const {action,find,document}=await app(t,'/?workspace=uat',ownerUser,route=>{
    if(route==='workspaces')return [{code:'uat',name:'UAT workspace',issueCount:0},{code:'toa',name:'TOA',issueCount:3}];
  });
  assert.equal(find('.space b').textContent,'UAT परीक्षण कार्यस्थान');
  assert.equal(find('.hero h1').textContent,'UAT परीक्षण कार्यस्थान का अवलोकन');

  await action('nav-workspaces');
  assert.equal(find('.page-heading h1').textContent,'साइट प्रबंधन');
  assert.equal(find('.traffic h2').textContent,'ट्रैफ़िक लॉग');
  assert.equal(find('.page-heading p').textContent,'कार्यस्थान पहुँच, अटैचमेंट संग्रहण और अपलोड सीमाएँ प्रबंधित करें।');
  assert.equal(find('[data-action="create-workspace"]').textContent.trim(),'कार्यस्थान बनाएँ');
  assert.equal(find('.panel h2').childNodes[0].textContent,'कार्यस्थान');
  const rows=[...document.querySelectorAll('.owner-workspace')];
  assert.deepEqual(rows.map(row=>row.querySelector('h3').textContent),['UAT परीक्षण कार्यस्थान','TOA']);
  assert.deepEqual([...rows[0].querySelectorAll('a')].map(link=>link.textContent),['रिपोर्टर साइन इन','व्यवस्थापक साइन इन']);
  assert.equal(rows[0].querySelector('[data-action="workspace-issues:uat:0"] .count').textContent,'0');
  assert.deepEqual([...rows[0].querySelectorAll('.actions button')].slice(1).map(button=>button.textContent.trim()),
    ['प्रोजेक्ट सेटिंग','फ़ाइलें साफ़ करें','सदस्य प्रबंधित करें','प्रोजेक्ट व्यवस्थापकों को प्रबंधित करें']);
});

async function travel(window,move){
  const popped=new Promise(resolve=>window.addEventListener('popstate',resolve,{once:true}));
  await move();await popped;await settle();
}

const sidebarReads=[
  ['workspaces','Site management','workspaces',[],'.panel .count'],
  ['api','API access','tokens',[],'.token-empty'],
  ['users','User management','users',[],'.member-list'],
  ['reviews','AI project reviews','project-reviews',{items:[],nextBefore:null},'.review-log'],
];
for(const [target,title,endpoint,response,ready] of sidebarReads){
  test(title+' opens while its request is pending and keeps an open dialog when the data arrives',async t=>{
    const read=deferred();
    const {action,find,window}=await app(t,'/',{...tester,role:'admin',workspace:'uat'},route=>{
      if(route===endpoint)return read.promise;
    });
    await action('nav-'+target);
    assert.equal(find('main h1').textContent,title);
    assert.equal(find('.navitem[aria-current=page]').dataset.action,'nav-'+target);
    assert.equal(window.history.state.trackerView.target,target);
    assert.equal(find('[data-navigation-content] [role=status]').textContent,'Loading…');
    assert.equal(find(ready),null);
    const docs=find('.docs details');
    if(target==='api'){assert.ok(docs);docs.open=true;}
    await action('settings');
    const form=find('dialog form');
    assert.equal(form.dataset.form,'settings');
    read.resolve(response);await settle();
    assert.ok(find(ready));
    assert.equal(find('dialog form'),form);
    assert.ok(find('dialog').open);
    if(docs){assert.equal(find('.docs details'),docs);assert.ok(docs.open);}
  });
}

test('rapid sidebar navigation ignores late successes, server errors and expired-session responses',async t=>{
  const directory=deferred(),tokens=deferred(),roster=deferred();
  const {action,find}=await app(t,'/',{...tester,role:'admin',workspace:'uat'},route=>{
    if(route==='workspaces')return directory.promise;
    if(route==='tokens')return tokens.promise;
    if(route==='users')return roster.promise;
    if(route==='project-reviews')return {items:[],nextBefore:null};
  });
  for(const [target] of sidebarReads)await action('nav-'+target);
  assert.ok(find('.review-log'));
  directory.resolve([{code:'old',name:'Old workspace'}]);
  tokens.resolve({error:'Expired',httpStatus:401});
  roster.resolve({error:'Old failure',httpStatus:500});
  await settle();
  assert.ok(find('.review-log'));
  assert.match(find('.profile').textContent,/Dev/);
  assert.equal(find('dialog').open,false);
  assert.doesNotMatch(find('main').textContent,/Old workspace|Old failure/);
});

test('a failed navigation read can be retried on the current page',async t=>{
  let reads=0;
  const {action,find,window}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='tokens')return ++reads===1?{error:'Temporary failure',httpStatus:500}:[];
  });
  await action('nav-api');
  assert.match(find('[data-navigation-content]').textContent,/Temporary failure/);
  assert.equal(find('.token-empty'),null);
  const length=window.history.length,docs=find('.docs details');
  docs.open=true;
  await action('retry-navigation');
  assert.equal(find('.docs details'),docs);assert.ok(docs.open);
  assert.equal(window.history.length,length);
  assert.ok(find('.token-empty'));
  assert.equal(reads,2);
});

test('browser Back and Forward replay sidebar pages and dialogs in order',async t=>{
  const owner={...tester,role:'admin',workspace:'uat'};
  const {action,find,window}=await app(t,'/',owner,route=>{
    if(route==='project-reviews')return {items:[],nextBefore:null};
    if(route==='workspaces/uat/settings')return {name:'UAT workspace',usedBytes:0};
  });
  const pages=['overview','issues','assigned','mine','reviews','users','api','workspaces'];
  for(const target of pages)await action('nav-'+target);
  await action('nav-workspaces');
  const {history}=window;
  assert.equal(history.length,pages.length);
  for(const target of pages.slice(0,-1).reverse()){
    await travel(window,()=>history.back());
    assert.equal(find('.navitem[aria-current=page]').dataset.action,'nav-'+target);
  }
  for(const target of pages.slice(1)){
    await travel(window,()=>history.forward());
    assert.equal(find('.navitem[aria-current=page]').dataset.action,'nav-'+target);
  }
  for(const [key,title] of [['workspace-settings','Project settings'],['settings','Settings'],
      ['account-security','Account security'],['switch-workspace','Open workspace']]){
    await action(key);
    assert.equal(find('dialog h2').textContent,title);
    await travel(window,()=>history.back());
    assert.equal(find('dialog').open,false);
    assert.equal(find('h1').textContent,'Site management');
    await travel(window,()=>history.forward());
    assert.equal(find('dialog h2').textContent,title);
    await action('dismiss');
    assert.equal(find('dialog').open,false);
    assert.equal(history.state.trackerView.dialog,null);
  }
});

for(const user of [tester,null]){
  test(`a ${user?'reporter':'guest'} can branch from a previous sidebar visit`,async t=>{
    const {action,find,window}=await app(t,user?'/?workspace=mobile':'/',user);
    await action('nav-issues');await action('nav-api');
    await travel(window,()=>window.history.back());
    assert.equal(find('h1').textContent,'All issues');
    await action('nav-overview');
    assert.equal(window.history.length,3);
    await travel(window,()=>window.history.back());
    assert.equal(find('h1').textContent,'All issues');
    await travel(window,()=>window.history.forward());
    assert.equal(find('.navitem[aria-current=page]').dataset.action,'nav-overview');
  });
}

test('reporters can manage other logins from Account security while preserving this session',async t=>{
  const current={id:'a'.repeat(64),kind:'browser',client:'Safari 27',current:true,online:true};
  const desktop={id:'b'.repeat(64),kind:'browser',client:'Chrome 158',current:false};
  let sessions=[desktop,current,{id:'c'.repeat(64),kind:'api',current:false}];
  const {action,find,calls}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='account/sessions')return [...sessions];
    if(method==='DELETE' && route.startsWith('account/sessions/')){
      const target=route.split('/').pop();
      sessions=sessions.filter(s=>s.current || (target!=='all' && s.id!==target));
      return {ok:true};
    }
  });
  await action('account-security');
  await action('account-sessions');
  assert.match(find('.member-sessions li').textContent,/Safari 27[\s\S]*This session/);
  assert.equal(find('.member-sessions li:first-child button'),null);
  assert.equal(find('[data-terminate="all"]').textContent,'Terminate all other sessions');
  find('[data-terminate="1"]').click();
  await action('account-sessions');
  assert.equal(sessions.length,3);
  find('[data-terminate="1"]').click();
  find('[data-confirm-termination]').click();await settle();
  assert.doesNotMatch(find('.member-sessions').textContent,/Chrome 158/);
  find('[data-terminate="all"]').click();
  find('[data-confirm-termination]').click();await settle();
  assert.deepEqual(calls.filter(c=>c.method==='DELETE').map(c=>c.route),['account/sessions/'+desktop.id,'account/sessions/all']);
  assert.deepEqual(sessions,[current]);
  assert.equal(find('[data-terminate]'),null);
  assert.match(find('.member-sessions').textContent,/This session/);
});

test('the owner manages the selected workspace and can return to the directory',async t=>{
  const ownerUser={...tester,id:1,workspace:'uat',role:'admin'};
  const mobileMembers=[{id:4,name:'Mobile lead',role:'admin',email:'lead@example.invalid'},
    {id:7,name:'Mobile tester',role:'reporter',pending:1,email:'tester@example.invalid'}];
  let logins=[{id:'a'.repeat(64),kind:'browser',client:'Safari 27',os:'iOS',loginIp:'2001:db8::2',online:true,lastSeen:Date.now()},
    {id:'b'.repeat(64),kind:'api',client:'curl 8'}];
  const base='workspaces/mobile/members';
  const {action,find,calls,window}=await app(t,'/?workspace=uat',ownerUser,(route,method,body)=>{
    if(route==='workspaces')return [{code:'uat',name:'UAT workspace',issueCount:0},{code:'mobile',name:'Mobile app',issueCount:0}];
    if(route===base && method==='GET')return mobileMembers;
    if(route===base+'/4/sessions')return logins;
    if(method==='DELETE' && route.startsWith(base+'/4/sessions/')){
      const id=route.split('/').pop();
      logins=logins.filter(login=>id!=='all' && id!==login.id);
      return {ok:true};
    }
    if(route==='workspaces/mobile/settings')return {minLength:16};
    if(route===base+'/7' && method==='PATCH'){
      assert.deepEqual(JSON.parse(body),{approve:true});
      mobileMembers[1].pending=0;
      return {ok:true};
    }
    if(route==='workspaces/uat/members')return [ownerUser];
    if(route==='workspaces/uat/settings')return {minLength:8};
  });
  await action('nav-workspaces');
  const directoryLength=window.history.length;
  await action('members-mobile');
  assert.equal(window.history.length,directoryLength+1);
  assert.equal(find('main [data-action="back-to-site-management"]').textContent,'Back to Site management');
  assert.equal(find('.crumb .crumb-parent').textContent,'Site management');
  assert.equal(find('.crumb [aria-current="page"]').textContent,'Manage members');
  assert.match(find('.page-heading p').textContent,/Mobile app/);
  assert.equal(find('.page-heading a').pathname,'/projects/mobile/login');
  const copied=[];
  t.mock.getter(globalThis,'navigator',()=>({clipboard:{writeText:async url=>{copied.push(url);}}}));
  await action('copy-sign-in-link');
  assert.deepEqual(copied,['https://tracker.test/projects/mobile/login']);
  assert.match(find('tbody tr').textContent,/project-admin/);
  assert.equal(find('[data-action="member-sessions-7"]'),null);
  await action('member-sessions-4');
  assert.match(find('.member-sessions').textContent,/Mobile lead[\s\S]*Safari 27[\s\S]*Online[\s\S]*Web · iOS[\s\S]*2001:db8::2/);
  find('[data-terminate="0"]').click();
  assert.match(find('dialog').textContent,/Terminate session[\s\S]*Safari 27/);
  assert.doesNotMatch(find('dialog').textContent,/curl 8/);
  await action('member-sessions-4');
  assert.equal(logins.length,2);
  find('[data-terminate="0"]').click();
  find('[data-confirm-termination]').click();await settle();
  assert.equal(logins.length,1);
  assert.match(find('.member-sessions').textContent,/curl 8/);
  find('[data-terminate="all"]').click();
  assert.match(find('dialog').textContent,/Terminate all sessions/);
  find('[data-confirm-termination]').click();await settle();
  assert.match(find('.member-sessions').textContent,/No active sessions/);
  await action('dismiss');
  await action('approve-7');
  assert.match(find('tbody tr:nth-child(2)').textContent,/Active/);
  await action('invite-reporters');
  assert.equal(find('dialog input').value,'https://tracker.test/projects/mobile/login');
  await action('dismiss');
  await action('add-member');
  assert.equal(find('dialog [name=password]').minLength,16);
  await action('dismiss');
  assert.equal(window.history.length,directoryLength+1,'editing a roster reuses its history entry');
  await travel(window,()=>window.history.back());
  assert.equal(find('h1').textContent,'Site management');
  await travel(window,()=>window.history.forward());
  assert.match(find('.page-heading p').textContent,/Mobile app/);
  await travel(window,()=>find('.crumb .crumb-parent').click());
  assert.equal(find('h1').textContent,'Site management');
  assert.equal(find('.crumb [aria-current="page"]').textContent,'Site management');
  assert.equal(find('.crumb .crumb-parent'),null);
  await action('members-uat');
  assert.match(find('tbody').textContent,/Site owner/);
  assert.doesNotMatch(find('tbody').textContent,/Mobile tester/);
  assert.ok(calls.filter(c=>c.route.includes('/members')).every(c=>c.workspace==='uat'));
  await action('nav-users');
  assert.equal(find('h1').textContent,'User management');
  assert.ok(calls.some(c=>c.route==='users'));
});

test('the owner can page through numbered issues from another workspace',async t=>{
  const ui=await app(t,'/',{...tester,role:'admin',workspace:'uat'},(route,_method,_body,url)=>{
    if(route==='workspaces')return [{code:'mobile',name:'Mobile app',issueCount:21}];
    if(route==='workspaces/mobile/issues'){
      const first=url.searchParams.get('offset')==='0';
      return {items:[{number:first?21:1,title:'<Issue title>',status:'Open'}],hasMore:first};
    }
  });
  const {action,find}=ui,press=keyboard(ui);
  await action('nav-workspaces');
  assert.equal(find('[data-action="workspace-issues:mobile:0"] .count').textContent,'21');
  await action('workspace-issues:mobile:0');
  assert.match(find('dialog .details').textContent,/Mobile app/);
  assert.equal(find('dialog .workspace-issue small').textContent,'MOBILE-021');
  assert.equal(find('dialog .workspace-issue b').textContent,'<Issue title>');
  await press('l',{repeat:true});
  assert.equal(find('dialog .workspace-issue small').textContent,'MOBILE-021');
  await press('ArrowRight');
  assert.equal(find('dialog .workspace-issue small').textContent,'MOBILE-001');
  await press('h');
  assert.equal(find('dialog .workspace-issue small').textContent,'MOBILE-021');
});

test('Manage members confirms access changes for the selected member and leaves deleted accounts read-only',async t=>{
  const ownerUser={...tester,id:1,workspace:'uat',role:'admin'};
  const lead={id:2,role:'admin',name:'Project lead',email:'lead@example.invalid'};
  const member={...tester,id:3,name:'Project tester',accessStatus:'active',blocked:0};
  const {action,find,submit,change}=await app(t,'/',ownerUser,(route,method,body)=>{
    if(route==='workspaces')return [{code:'mobile',name:'Mobile'}];
    if(route==='workspaces/mobile/members')return [lead,member];
    if(route==='workspaces/mobile/settings')return {minLength:8};
    if(route==='workspaces/mobile/members/3' && method==='PATCH'){
      const {accessStatus,previousAccessStatus}=JSON.parse(body);
      assert.equal(previousAccessStatus,member.accessStatus);
      member.accessStatus=accessStatus;member.blocked=Number(accessStatus!=='active');
      return {ok:true};
    }
  });
  await action('nav-workspaces');await action('members-mobile');
  await action('member-access-2');
  assert.equal(find('dialog option[value=deleted]'),null);
  await action('dismiss');
  for(const value of ['inactive','active','blocked','deleted']){
    await action('member-access-3');
    const button=find('dialog [type=submit]');
    assert.equal(button.disabled,true);
    change(find('dialog select'),value);
    assert.equal(button.disabled,false);
    if(value==='deleted'){
      assert.equal(button.textContent,'Delete member');
      assert.match(find('[data-access-help]').textContent,/permanently/);
    }
    await submit();
    assert.equal(find('tbody tr:nth-child(2) td:nth-child(5)').textContent,value[0].toUpperCase()+value.slice(1));
  }
  assert.equal(find('tbody tr:nth-child(2) button'),null);
});

test('User management, storage and password reset render fully localized copy',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['hi']}));
  const ownerUser={...tester,id:1,name:'William',workspace:'uat',role:'admin'};
  const people=[ownerUser,{id:2,name:'Luyan',email:'luyan@example.invalid',role:'project-admin'},
    {id:3,name:'Nila',email:'nila@example.invalid',role:'reporter'}];
  const usage={measuredAt:'2026-11-19T10:13:44Z',databaseBytes:1310,imageBytes:2703,videoBytes:0,
    otherBytes:0,imageCount:1,videoCount:0,otherCount:0};
  const {action,find,document}=await app(t,'/?workspace=uat',ownerUser,route=>{
    if(route==='users')return people;
    if(route==='admin/site-storage')return usage;
  });
  await action('nav-users');
  assert.match(find('.page-heading p').textContent,/UAT परीक्षण कार्यस्थान/);
  assert.match(find('.page-heading p').textContent,/पहुँच स्वीकृत करें/);
  assert.deepEqual([...document.querySelectorAll('.page-heading .actions button')].map(button=>button.textContent.trim()),
    ['आँकड़े निर्यात करें','टीम के सदस्यों को आमंत्रित करें','उपयोगकर्ता जोड़ें']);
  assert.equal(find('.admin-seat-count').textContent,'5 में से 2 प्रोजेक्ट व्यवस्थापक स्थान उपयोग में हैं।');
  assert.deepEqual([...document.querySelectorAll('.member-list th')].map(cell=>cell.textContent),
    ['नाम','ईमेल','भूमिका','असाइनमेंट भूमिकाएँ','पहुँच','कार्रवाइयाँ']);
  assert.deepEqual([...document.querySelectorAll('.member-list tbody tr:first-child [data-label]')].map(cell=>cell.dataset.label),
    ['भूमिका','असाइनमेंट भूमिकाएँ','पहुँच']);
  assert.match(find('.member-list').textContent,/प्रोजेक्ट व्यवस्थापक/);
  assert.match(find('.member-list').textContent,/साइट स्वामी/);
  assert.match(find('.member-list').textContent,/रिपोर्टर/);
  assert.equal(find('.profile small').textContent,'साइट स्वामी');
  assert.doesNotMatch(find('.member-list').textContent,/\b(?:Active|Reset password|Return to reporter)\b/);
  assert.equal(find('.storage'),null);
  await action('nav-workspaces');
  assert.match(find('.storage').textContent,/संग्रहण सारांश/);
  assert.match(find('.storage').textContent,/डेटाबेस/);
  assert.match(find('.storage').textContent,/स्क्रीनशॉट और चित्र/);
  assert.match(find('.storage').textContent,/मासिक होस्टिंग अनुमान/);
  assert.match(find('#storage-estimate').textContent,/क्रेडिट\/माह/);
  assert.doesNotMatch(find('.storage').textContent,/Storage summary|Refresh usage|Estimated row data|Other files/);

  await action('nav-users');
  await action('export-stats');
  assert.equal(find('#dialog-title').textContent,'आँकड़े निर्यात करें');
  assert.match(find('dialog').textContent,/वर्तमान स्थिति और प्राथमिकता के अनुसार समूहित/);
  assert.equal(find('#'+find('[data-action="download-xlsx"]').getAttribute('aria-labelledby')).textContent,'Excel डाउनलोड करें');
  assert.equal(find('#'+find('[data-action="download-csv"]').getAttribute('aria-labelledby')).textContent,'CSV डाउनलोड करें');
  assert.doesNotMatch(find('dialog').textContent,/All issues in this project|Formatted summary|One row per status/);
  await action('dismiss');

  await action('member-password-3');
  assert.equal(find('#dialog-title').textContent,'पासवर्ड रीसेट करें');
  assert.match(find('dialog').textContent,/UAT परीक्षण कार्यस्थान.*Nila/);
  assert.match(find('dialog').textContent,/सभी ब्राउज़र और API क्लाइंट से साइन आउट/);
  assert.equal(find('dialog button.primary').textContent,'पासवर्ड रीसेट करें');
});

test('API documentation descriptions are localized while endpoints stay unchanged',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['ja']}));
  const {action,find}=await app(t,'/?workspace=uat',{...tester,workspace:'uat'});
  await action('nav-api');
  assert.equal(find('.page-heading p').textContent,'AI アシスタントまたは開発ツールを課題トラッカーに接続します。');
  assert.match(find('.docs').textContent,/UATワークスペースで承認済みの報告者アカウント/);
  assert.match(find('.docs').textContent,/未対応のチケットを新しい順に、1 ページ最大 500 件で一覧表示します/);
  assert.match(find('.docs').textContent,/ページサイズを 1〜500 で指定します/);
  assert.match(find('.docs').textContent,/コーディングエージェントにはソフトウェアリポジトリ/);
  assert.match(find('.docs').textContent,/GET \/api\/issues\?status=Open/);
  assert.equal(find('.kb-api summary').textContent,'ナレッジ API');
  assert.match(find('.kb-api').textContent,/現在のバージョン/);
  assert.match(find('.kb-api').textContent,/POST \/api\/knowledge\/import/);
  assert.doesNotMatch(find('.docs').textContent,/List open tickets|Choose a page size|Retrieve the description|Revoke the current token/);
});

test('account security and workspace switching localize every label and explanation',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['ja']}));
  const {action,find}=await app(t,'/?workspace=uat',{...tester,workspace:'uat'});
  await action('account-security');
  assert.equal(find('#dialog-title').textContent,'アカウントのセキュリティ');
  assert.match(find('dialog').textContent,/UATワークスペース/);
  assert.equal(find('[name=currentPassword]').closest('label').childNodes[0].textContent,'現在のパスワード');
  assert.equal(find('[name=password]').closest('label').childNodes[0].textContent,'新しいパスワード');
  assert.match(find('dialog .help').textContent,/すべてのブラウザと API クライアントからサインアウト/);
  assert.equal(find('dialog button.primary').textContent,'パスワードを変更');
  assert.equal(find('[data-action="confirm-logout-all"]').textContent,'すべての場所からサインアウト');
  await action('dismiss');await action('switch-workspace');
  assert.equal(find('#dialog-title').textContent,'ワークスペースを開く');
  assert.equal(find('[name=code]').closest('label').textContent,'ワークスペースのコードまたはリンク');
  assert.equal(find('dialog button.primary').textContent,'ワークスペースを開く');
});

test('the issue report form localizes its title, placeholders, picker and help text',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['fr']}));
  const {action,find}=await app(t,'/?workspace=mobile',tester);
  assert.equal(find('.profile small').textContent,'Auteur');
  await action('new');
  assert.equal(find('#dialog-title').textContent,'Signaler un problème');
  assert.equal(find('[name=title]').placeholder,'Résumez le problème');
  assert.match(find('[name=description]').placeholder,/Que s’est-il passé.*le résultat attendu\.$/);
  assert.equal(find('#markdown-support').textContent.trim(),'Markdown pris en charge');
  assert.equal(find('[name=area]').closest('label').childNodes[0].textContent,'Domaine');
  assert.equal(find('[name=priority]').closest('label').childNodes[0].textContent,'Priorité');
  assert.equal(find('.attachment-drop span').textContent,'Déposez les fichiers ici ou choisissez des fichiers');
  assert.match(find('#attachment-help').textContent,/Jusqu’à 10 fichiers/);
  assert.equal(find('dialog button.primary').textContent.trim(),'Signaler un problème');
  assert.doesNotMatch(find('dialog').textContent,/Summarize the issue|What happened|Drop files here|Up to 10 files/);
});

test('issue tables show assignees and formatted deadlines without inventing missing dates',async t=>{
  const scheduled={...ticket,assignee:'Dev',assignee_id:tester.id,due_date:'2026-11-30',due_time:'17:30'};
  const {find}=await app(t,'/?workspace=mobile',tester,route=>route==='issues'?[scheduled,{...ticket,id:2}]:undefined);
  assert.deepEqual([...find('thead tr').children].map(cell=>cell.textContent),
    ['Issue','Status','Priority','Reporter','Assignee','Due by','Reported']);
  const rows=find('tbody').rows;
  assert.deepEqual([...rows[0].querySelectorAll('[data-label]')].map(cell=>cell.dataset.label),
    ['Reporter','Assignee','Due by','Reported']);
  assert.equal(rows[0].cells[4].textContent,'Dev');
  assert.equal(rows[0].cells[5].textContent,'Nov 30, 2026 · 5:30 PM');
  assert.equal(rows[1].cells[5].textContent,'—');
});

test('a signed-out project preserves its display name in the clickable sign-in card and overview',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['hi']}));
  const {find,action}=await app(t,'/?workspace=toa',null,route=>{
    if(route==='session')return {user:null,workspace:{code:'toa',name:'UAT workspace'}};
  });
  const card=find('button.space[data-action="login"]');
  assert.ok(card);
  assert.equal(card.querySelector('b').textContent,'UAT workspace');
  assert.equal(card.querySelector('small').textContent,'प्रोजेक्ट साइन इन');
  assert.equal(find('.hero h1').textContent,'UAT workspace का अवलोकन');
  await action('dismiss');await action('login');
  assert.equal(find('dialog form').dataset.form,'login');
  assert.equal(find('.auth-workspace b').textContent,'UAT workspace');
});

test('a custom workspace name matching a system label stays verbatim in administrator confirmations',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['hi']}));
  const admin={...tester,id:1,workspace:'toa',role:'admin'};
  const people=[admin,{id:2,name:'Nila',email:'nila@example.invalid',role:'reporter',pending:false,blocked:false}];
  const {action,find}=await app(t,'/?workspace=toa',admin,route=>{
    if(route==='session')return {user:admin,workspace:{code:'toa',name:'UAT workspace'}};
    if(route==='users')return people;
  });
  await action('nav-users');
  await action('promote-2');
  const workspace=[...find('dialog').querySelectorAll('b[data-no-i18n]')]
    .find(node=>node.textContent==='UAT workspace');
  assert.ok(workspace);
  assert.doesNotMatch(find('dialog').textContent,/UAT परीक्षण कार्यस्थान/);
});

for(const available of [true,false]){
  test(available?'the project invitation copies the reporter URL':'clipboard denial preserves a selectable project invitation link',async t=>{
    const {action,find}=await app(t,'/projects/mobile/admin',{...tester,role:'admin'});
    const written=[];
    t.mock.getter(globalThis,'navigator',()=>({clipboard:{writeText:async text=>{
      if(!available)throw Error('Clipboard unavailable');
      written.push(text);
    }}}));
    assert.equal(find('[data-action="invite-reporters"]').textContent,'Invite team members');
    await action('invite-reporters');
    assert.equal(find('#dialog-title').textContent,'Invite team members');
    assert.match(find('.share-intro').textContent,/sign in to Mobile <QA> or request access/);
    assert.ok(find('dialog').classList.contains('share-modal'));
    assert.ok(find('.share-link-row'));
    await action('copy-project-link');
    const field=find('input[aria-label="Project sign-in link"]');
    if(available){
      assert.deepEqual(written,['https://tracker.test/projects/mobile/login']);
      assert.ok(find('dialog .primary.copied'));
      assert.match(find('dialog .copy-status').textContent,/link copied/);
      assert.equal(find('.toast.visible'),null);
    }else{
      assert.equal(field.value.slice(field.selectionStart,field.selectionEnd),'https://tracker.test/projects/mobile/login');
      assert.equal(find('dialog .copied'),null);
      assert.match(find('dialog .copy-status').textContent,/Copy it to share/);
    }
  });
}

test('the workspace creation deep link resumes the creation form after the owner signs in',async t=>{
  let active=false;
  const {find,submit,calls}=await app(t,'/admin?create=workspace',null,(route,method)=>{
    if(route==='session')return {user:active?{...tester,workspace:'uat',role:'admin'}:null,workspace:active?{name:'UAT workspace'}:null};
    if(route==='login'&&method==='POST'){active=true;return {ok:true};}
  });
  assert.equal(find('dialog form').dataset.form,'admin');
  find('[name=identity]').value='Owner';find('[name=password]').value='fixture';
  await submit();
  assert.equal(find('dialog form').dataset.form,'create-workspace');
  assert.ok(find('[name=adminPassword]').required);
  assert.ok(!calls.some(c=>c.route==='workspaces'&&c.method==='POST'));
});

const managementUsage={measuredAt:'2027-01-05',databaseBytes:55,imageBytes:0,videoBytes:0,imageCount:0,videoCount:0};

test('Site management renders workspaces before its storage estimate and refresh does not reset inputs or dialogs',async t=>{
  const first=deferred(),again=deferred();
  let reads=0;
  const {action,find,document,calls}=await app(t,'/?workspace=uat',{...tester,workspace:'uat',role:'admin'},route=>{
    if(route==='workspaces')return [{code:'mobile',name:'Mobile QA'}];
    if(route==='admin/site-storage')return (++reads===1?first:again).promise;
  });
  await action('nav-workspaces');
  assert.match(find('.workspaces-panel').textContent,/Mobile QA/);
  assert.match(find('[data-site-storage]').textContent,/Loading storage usage/);
  await action('create-workspace');
  const form=find('dialog form'), name=form.elements.name;
  name.value='Unsubmitted reporter';
  first.resolve(managementUsage);await settle();
  assert.equal(find('dialog form'),form);
  assert.equal(name.value,'Unsubmitted reporter');
  assert.ok(find('#storage-estimate'));
  await action('dismiss');
  const estimate=find('#storage-requests');
  estimate.value='74391';estimate.focus();
  await action('refresh-storage');
  assert.equal(find('#storage-requests'),estimate);
  again.resolve({...managementUsage,databaseBytes:65});await settle();
  assert.equal(find('#storage-requests'),estimate);
  assert.equal(estimate.value,'74391');assert.equal(document.activeElement,estimate);
  assert.equal(calls.filter(c=>c.route==='workspaces').length,1);
  assert.match(find('.storage-cards').textContent,/65 B/);
});

test('late storage errors do not replace another page and a current failure can be retried',async t=>{
  const stale=deferred();
  let reads=0;
  const {action,find}=await app(t,'/?workspace=uat',{...tester,workspace:'uat',role:'admin'},route=>{
    if(route==='admin/site-storage'){
      reads++;
      return reads===1?stale.promise:reads===2?{error:'Temporary failure',httpStatus:500}:managementUsage;
    }
  });
  await action('nav-workspaces');
  await action('nav-overview');
  stale.resolve({error:'Expired request',httpStatus:401});await settle();
  assert.match(find('.hero').textContent,/overview/);
  assert.equal(find('dialog').open,false);
  await action('nav-workspaces');
  assert.match(find('.storage').textContent,/Usage could not be loaded/);
  await action('refresh-storage');
  assert.match(find('.storage-cards').textContent,/55 B/);
});

test('Project settings opens before its read, ignores a closed dialog reply and retries errors in place',async t=>{
  const stale=deferred(),slow=deferred();
  let reads=0;
  const {action,find,calls}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},(route,_method,_body,url)=>{
    if(route!=='workspaces/mobile/settings')return;
    if(url.searchParams.get('view')==='usage')
      return {usedBytes:3*1024*1024,fileCount:3,imageBytes:2*1024*1024,videoBytes:1024*1024,otherBytes:0,storageMiB:100};
    assert.equal(url.searchParams.get('view'),'editor');
    reads++;
    return reads===1?stale.promise:reads===2?{error:'Network issue',httpStatus:500}:slow.promise;
  });
  await action('workspace-settings');
  assert.equal(find('dialog').open,true);
  assert.match(find('dialog').textContent,/Loading project settings/);
  assert.equal(find('dialog form'),null);
  await action('dismiss');
  await action('settings');
  const personal=find('dialog form');
  stale.resolve({error:'Expired request',httpStatus:401});await settle();
  assert.equal(find('dialog form'),personal);
  await action('dismiss');
  await action('workspace-settings');
  assert.match(find('dialog [role="alert"]').textContent,/Project settings could not be loaded/);
  await action('retry-project-settings:mobile');
  assert.match(find('dialog').textContent,/Loading project settings/);
  slow.resolve({name:'Mobile',minLength:12,members:[],areaSettings:{projectType:'Operations',workAreas:['General'],revision:4}});
  await settle();
  assert.equal(find('[name=minLength]').value,'12');
  assert.equal(find('[data-form="work-areas"]').dataset.revision,'4');
  // A project administrator sees the project's own storage usage against its quota, read-only.
  await settle();
  assert.equal(find('[name=storageMiB]'),null);
  const usage=find('[data-project-usage]').textContent;
  assert.match(usage,/3 MiB · 3 attachments/);
  assert.match(usage,/Quota: 100 MiB \(3% used\)/);
  assert.deepEqual([...find('[data-project-usage]').querySelectorAll('.usage-types .usage-row')].map(row=>row.textContent),
    ['Screenshots and images 2 MiB','Videos 1 MiB','Other files 0 B']);
  assert.equal(find('[data-project-usage] meter').value,3*1024*1024);
  assert.equal(calls.filter(c=>c.route==='workspaces/mobile/settings'&&c.search.includes('view=editor')).length,3);
});

test('project settings shortcuts scroll, toggle focused sections and leave fields alone',async t=>{
  const ui=await app(t,'/?workspace=uat',{...tester,role:'admin',workspace:'uat'},route=>{
    if(route==='workspaces/uat/settings')return {name:'UAT',usedBytes:0,videoMiB:20,minLength:10,
      members:[{id:'1',name:'Tester',assignment_roles:[]}]};
  });
  const {action,find}=ui,press=keyboard(ui);
  await action('workspace-settings');
  const dialog=find('#modal'),summary=find('.assignment-settings summary');
  assert.equal(ui.document.activeElement,find('#modal .dialog-head button'));
  Object.defineProperty(dialog,'clientHeight',{value:500});
  Object.defineProperty(find('#modal .dialog-head'),'offsetHeight',{value:60});
  for(const [key,top] of [['j',40],['ArrowDown',80],['k',40],['ArrowUp',0],
    ['l',400],['ArrowRight',800],['h',400],['ArrowLeft',0]]){
    assert.equal(await press(key),true);
    assert.equal(dialog.scrollTop,top);
  }
  for(const key of ['l','ArrowLeft','ArrowRight','h']){
    assert.equal(await press(key,{},summary),true);
    assert.equal(summary.parentElement.open,key==='l'||key==='ArrowRight');
    assert.equal(dialog.scrollTop,0);
  }
  for(const target of [find('[name=storageMiB]'),find('select[name=member]')]){
    for(const key of ['j','ArrowRight'])assert.equal(await press(key,{},target),false);
  }
  for(const options of [{ctrlKey:true},{shiftKey:true},{isComposing:true}]){
    assert.equal(await press('j',options),false);
  }
  assert.equal(dialog.scrollTop,0);
});

test('site owner can edit project settings while optional attachment usage is delayed',async t=>{
  const attachmentUsage=deferred();
  const admin={...tester,role:'admin',workspace:'uat'};
  const {action,find}=await app(t,'/?workspace=uat',admin,(route,_method,_body,url)=>{
    if(route==='workspaces/uat/settings'){
      if(url.searchParams.get('view')==='editor')return {name:'UAT workspace',videoMiB:20,minLength:10};
      if(url.searchParams.get('view')==='usage')return attachmentUsage.promise;
    }
  });
  await action('workspace-settings');
  assert.match(find('[data-project-usage]').textContent,/Loading attachment usage/);
  const storage=find('[name=storageMiB]');storage.value='23';
  attachmentUsage.resolve({usedBytes:2048,fileCount:2});await settle();
  assert.equal(find('[name=storageMiB]'),storage);
  assert.equal(storage.value,'23');
  assert.match(find('[data-project-usage]').textContent,/2 KiB.*2 attachments/);
});

test('Project settings accepts usage included in an older Worker response without fetching it again',async t=>{
  const {action,find,calls}=await app(t,'/?workspace=uat',{...tester,role:'admin',workspace:'uat'},route=>{
    if(route==='workspaces/uat/settings')return {name:'UAT workspace',videoMiB:20,minLength:10,usedBytes:1024,fileCount:1};
  });
  await action('workspace-settings');
  assert.match(find('[data-project-usage]').textContent,/1 KiB.*1 attachment/);
  assert.equal(calls.filter(c=>c.route==='workspaces/uat/settings').length,1);
});

test('storage forecast recalculates as the administrator changes traffic, price and allowance, and flags incomplete inputs',async t=>{
  const usage={measuredAt:'2027-01-05',databaseBytes:0,imageBytes:0,videoBytes:0,imageCount:0,videoCount:0};
  const {action,find,window}=await app(t,'/?workspace=uat',{...tester,workspace:'uat',role:'admin'},route=>route==='admin/site-storage'?usage:undefined);
  await action('nav-workspaces');
  const edit=(id,value)=>{const input=find('#storage-'+id);input.value=value;input.dispatchEvent(new window.Event('input',{bubbles:true}));};
  const estimate=()=>find('#storage-estimate').textContent;
  assert.equal(find('.free-period'),null);
  edit('requests','100000');edit('allowance','31');edit('price','2');
  assert.match(estimate(),/41 credits\/month/);assert.match(estimate(),/US\$20\.00 estimated overage/);
  edit('requests','');assert.match(estimate(),/nonnegative/);
  edit('requests','0');edit('price','');assert.match(estimate(),/US\$0/);
  usage.databaseBytes=null;await action('nav-workspaces');assert.match(estimate(),/measurement is unavailable/);
});

test('pasting files into the report dialog queues attachments with removable image previews',async t=>{
  const {window,document,find,action,FormData}=await app(t,'/?workspace=mobile',tester);
  await action('new');
  const form=find('form[data-form="new"]');
  const paste=(target,clipboardData)=>{
    const event=new window.Event('paste',{bubbles:true,cancelable:true});
    Object.assign(event,{clipboardData});
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const image=new window.File(['preview'],'screenshot.png',{type:'image/png'});
  const note=new window.File(['note'],'note.txt',{type:'text/plain'});
  const field=form.querySelector('textarea');
  assert.equal(paste(field,{files:[],items:[{kind:'string'}]}),false);
  assert.equal(paste(find('.dialog-head button'),{files:[image]}),true);
  assert.equal(paste(field,{items:[{kind:'file',getAsFile:()=>note}]}),true);
  assert.equal(paste(field,{files:Array(9).fill(image)}),true);
  assert.match(form.querySelector('.attachment-error').textContent,/10 files/);
  // Text copied from Excel or Word also carries a picture of it. In a text field the text is pasted.
  assert.equal(paste(field,{types:['text/plain','text/html','Files'],files:[image]}),false);
  assert.equal(paste(form.querySelector('[name=title]'),{types:['text/plain','Files'],files:[image]}),false);
  assert.equal(form.querySelectorAll('.attachment-list li').length,2);
  for(let i=0;i<20&&!find('.attachment-list img');i++)await delay(5);
  const thumbnail=find('.attachment-list img');
  const opener=thumbnail.closest('button');
  field.value='Unsaved description';
  for(const dismissal of ['click','cancel','Escape']){
    opener.click();
    const viewer=find('.attachment-viewer[open]');
    assert.equal(viewer.querySelector('img').src,thumbnail.src);
    assert.equal(viewer.querySelector('h2').textContent,image.name);
    if(dismissal==='Escape')viewer.querySelector('button').dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
    else if(dismissal==='cancel')viewer.dispatchEvent(new window.Event('cancel',{cancelable:true}));
    else viewer.querySelector('[autofocus]').click();
    assert.equal(document.activeElement,opener);
    assert.equal(field.value,'Unsaved description');
    assert.ok(form.closest('dialog').open);
    await settle();
  }
  assert.match(find('.attachment-list img').src,/^data:image\/png;base64,/);
  assert.deepEqual(new FormData(form).getAll('files').map(file=>file.name),['screenshot.png','note.txt']);
  find('.attachment-list button').click();
  assert.equal(find('.attachment-list img'),null);
  assert.equal(document.activeElement.getAttribute('aria-label'),'Remove note.txt');
  assert.deepEqual(new FormData(form).getAll('files').map(file=>file.name),['note.txt']);
  // A browser's Copy image carries HTML but no plain text, so it still attaches from a text field.
  assert.equal(paste(field,{types:['text/html','Files'],files:[image]}),true);
  assert.deepEqual(new FormData(form).getAll('files').map(file=>file.name),['note.txt','screenshot.png']);
});

test('pasted comment attachments get distinct names and history jumps to only that event’s files',async t=>{
  const files=['image.png','image.png','notes.txt'].map((name,i)=>({
    id:'old-'+i,name,type:i===2?'application/octet-stream':'image/png',event_version:1,
  }));
  const history=[{actor:'Other',kind:'status',status:'Open',version:1,created:1}];
  const {action,submit,window,document,find,calls}=await app(t,'/?issue=1&workspace=mobile',tester,(route,method,body)=>{
    if(route==='issues/1')return {...ticket,history,files};
    if(route==='issues/1/comments'){
      const addedFiles=body.getAll('files').map(({name,type},i)=>({id:'new-'+i,name,type,event_version:2}));
      return {...ticket,version:2,files:[...files,...addedFiles],historyEntry:{
        actor:'Dev',actor_id:tester.id,kind:'comment',status:'Open',version:2,created:Date.now(),comment:body.get('comment'),
      }};
    }
  });
  await action('comment');
  const field=find('[name=comment]');
  field.value='Follow-up';
  const image=new window.File(['screen'],'image.png',{type:'image/png'});
  const note=new window.File(['trace'],'notes.txt',{type:'text/plain'});
  for(const batch of [[image],[image,note]]){
    const paste=new window.Event('paste',{bubbles:true,cancelable:true});
    field.dispatchEvent(Object.assign(paste,{clipboardData:{files:batch}}));
    assert.ok(paste.defaultPrevented);
  }
  const expected=['image (2).png','image (3).png','notes (2).txt'];
  assert.deepEqual([...document.querySelectorAll('.attachment-list li > span')].map(el=>el.textContent),expected);
  await submit();
  const request=calls.find(c=>c.route==='issues/1/comments');
  assert.equal(request.method,'POST');
  assert.equal(request.body.get('version'),'1');
  assert.equal(request.body.get('comment'),'Follow-up');
  assert.deepEqual(request.body.getAll('files').map(f=>f.name),expected);
  const links=document.querySelectorAll('.history-attachments');
  assert.equal(links.length,2);
  assert.equal(links[0].title,expected.join('\n'));
  const scrolled=[];
  window.HTMLElement.prototype.scrollIntoView=function(){scrolled.push(this);};
  for(const [index,prefix] of [[0,'new-'],[1,'old-']]){
    assert.equal(links[index].textContent,'3 attachments');
    links[index].click();
    await settle();
    const matches=[...document.querySelectorAll('.media .history-match')];
    assert.deepEqual(matches.map(el=>el.dataset.fileId),[prefix+'0',prefix+'1',prefix+'2']);
    assert.equal(document.activeElement,matches[0]);
    assert.equal(scrolled.at(-1),matches[0]);
  }
  await action('delete-comment');
  assert.match(find('[data-message=warning]').textContent,/Attachments will remain visible/);
  assert.equal(find('.attachment-drop'),null);
});

test('comment document previews share gallery reads, preserve downloads and show only visible Office text',async t=>{
  const files=['Report.DOCX','Launch.xlsx','empty.pdf','trace.txt'].map((name,i)=>({
    name,id:String(i),event_version:i===1?2:3,type:'application/octet-stream',
  }));
  const history=[3,2].map(version=>({kind:version===3?'comment':'status',version,created:version,actor:'Dev',status:'Fixed',comment:'Updated'}));
  const watched=new Set();
  let notify;
  const {find,calls,action,document}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,version:3,files,history};
    if(route==='files/0')return new Response(officeFile('Report.docx',{
      'word/document.xml':'<document><body><p><r><t>&lt;img src="bad"&gt; 项目</t></r><r><vanish/><t>Hidden</t></r></p></body></document>',
    }));
    if(route==='files/1')return new Response(sampleWorkbook());
    if(route==='files/2')return new Response(null,{status:404});
  },{prepare(window){
    window.IntersectionObserver=class {
      constructor(callback){notify=()=>callback([...watched].map(target=>({target,isIntersecting:true})));}
      observe(target){watched.add(target);}
      unobserve(target){watched.delete(target);}
      disconnect(){watched.clear();}
    };
  }});
  assert.equal(watched.size,6);
  const reads=()=>calls.filter(c=>c.route.startsWith('files/')).map(c=>[c.route,c.workspace]);
  assert.deepEqual(reads(),[]);
  const groups=document.querySelectorAll('.history-documents');
  assert.deepEqual([...groups].map(group=>[...group.querySelectorAll('a')].map(a=>a.download)),[['Report.DOCX','empty.pdf','trace.txt'],['Launch.xlsx']]);
  notify();
  for(let i=0;i<150&&find('.document-card button:disabled');i++)await delay(10);
  assert.deepEqual(reads(),[['files/0','mobile'],['files/1','mobile'],['files/2','mobile']]);
  assert.equal(find('.media .document-excerpt').textContent,'<img src="bad"> 项目');
  const opener=groups[0].querySelector('button');
  opener.click();await settle();
  assert.equal(find('.attachment-viewer .document-excerpt').textContent,'<img src="bad"> 项目');
  assert.equal(find('.attachment-viewer img'),null);
  assert.equal(find('.attachment-viewer a').href,find('.media a').href);
  find('.attachment-viewer [autofocus]').click();
  assert.equal(document.activeElement,opener);
  const sheet=groups[1].querySelector('.document-excerpt');
  assert.match(sheet.textContent,/LaunchTask nameDueFirst \| phase/);
  assert.doesNotMatch(sheet.textContent,/Hidden|Later|11\+3/);
  assert.equal(sheet.querySelector('.document-row').children[1].textContent,'');
  assert.equal(find('[data-format=pdf] button'),null);
  assert.match(find('[data-format=pdf] a').href,/files\/2\?workspace=mobile$/);
  assert.ok(find('.media [data-format=pdf] a .file-placeholder'));
  assert.ok(groups[0].querySelector('[data-format=pdf] a .file-placeholder'));
  assert.ok(find('.media [data-format=txt] a[download]'));
  await action('show-attachments');
  assert.equal(document.activeElement,find('.media .document-card button'));
});

function previewWorker(t,module){
  // Run the real browser worker module in isolation with Node's message bridge.
  const worker=new Worker(`
    const {parentPort,workerData}=require('node:worker_threads');
    globalThis.postMessage=value=>parentPort.postMessage(value);
    import(workerData).then(()=>parentPort.on('message',data=>globalThis.onmessage({data})));
  `,{eval:true,workerData:new URL('../public/'+module,import.meta.url).href});
  t.after(()=>worker.terminate());
  return async bytes=>{
    const result=once(worker,'message');
    worker.postMessage(bytes);
    return (await result)[0];
  };
}

test('archive file lists preserve nested Unicode paths, skip folders and bound large results',async t=>{
  const {zipSync,strToU8}=await import('fflate');
  const render=previewWorker(t,'archive-worker.js');
  const zip=entries=>render({format:'zip',bytes:zipSync(entries,{level:0})});
  const empty=new Uint8Array();
  assert.deepEqual(await zip({'docs/':empty,'docs/计划.txt':strToU8('hello'),'file <b>.txt':empty}),{
    total:2,files:[{path:'docs/计划.txt',size:5},{path:'file <b>.txt',size:0}]
  });
  assert.deepEqual(await zip({}),{total:0,files:[]});
  const large=await zip(Object.fromEntries(Array.from({length:1002},(_,i)=>[i+'.txt',empty])));
  assert.equal(large.total,1002);
  assert.equal(large.files.length,1000);
  // A small solid 7z sample, including a nested archive and a Unicode path.
  const bytes=Buffer.from('N3q8ryccAASi1k1zygAAAAAAAAAiAAAAAAAAAAVKJGEBABJhcmNoaXZlUmVwb3J0SGVsbG8hAAAAgTMHrg/Pbu6MB8hDf0Gx+v3nLX3pdSAsCm7mq0V1pP7Bet2Z/7tW+HJpToSgR18XOJBTbrvembI7iWc96XiWv75nqWGXxl3TH9RIgDo66qkkM7Zu9MvgQBZvcJ/VZxkbbIvJt5wRZmqmWUK3jo7XHZ0F0E1RqT4KFV54wX23ZMKw8vkqvKq1UlhCJjUVNXvO3XUGVTu7oLnDs50UXGupoeT72tR8v1pjcUX45XcwAAAAFwYXAQmAswAHCwEAASMDAQEFXQAQAAAMgQIKAbX1cCQAAA==','base64');
  const listing=await render({format:'7z',bytes});
  assert.equal(listing.total,4);
  assert.ok(listing.files.some(file=>file.path==='文档/发布计划.txt'));
  assert.ok(listing.files.some(file=>file.path==='notes.zip'));
  for(const format of ['zip','rar','7z'])assert.equal(await render({format,bytes:strToU8('not an archive')}),null);
});

test('archive previews share a read across attachments and comments and search literal paths',async t=>{
  const files=['Plan.ZIP','More.RAR','Data.7z','Release.tar.gz','bad.zip'].map((name,id)=>({id:String(id),name,event_version:2,type:'application/octet-stream'}));
  const history=[{version:2,kind:'comment',actor:'Dev',status:'Open',created:2,comment:'Files'}];
  const entries=['资料/文档.txt','<b>.png','project/file.xlsx','more/Notes.pdf'].map(path=>({path,size:42}));
  const formats=[];
  const {find,calls,document,window}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,version:2,files,history};
    if(route.startsWith('files/'))return new Response(route);
  },{prepare(window){
    window.Worker=class {
      postMessage({format,bytes}){
        formats.push(format);
        const broken=new TextDecoder().decode(bytes)==='files/4';
        this.onmessage({data:broken?null:{total:4,files:entries}});
      }
      terminate(){}
    };
  }});
  await settle();
  assert.deepEqual(formats,['zip','rar','7z','tar.gz','zip']);
  assert.equal(calls.filter(c=>c.route.startsWith('files/')).length,files.length);
  for(const group of ['.media','.history-documents']){
    const cards=[...find(group).querySelectorAll('.document-card')];
    assert.ok(cards.every(card=>card.dataset.icon==='archive'));
    assert.equal(cards[4].querySelector('button'),null);
    assert.ok(cards[4].querySelector('a .file-placeholder'));
    assert.equal(cards[4].querySelector('a').download,'bad.zip');
    const opener=cards[0].querySelector('button');
    assert.equal(opener.querySelectorAll('.archive-row').length,3);
    assert.match(opener.textContent,/4 files/);
    assert.equal(opener.querySelector('b'),null);
    opener.click();
    await settle();
    const viewer=find('.attachment-viewer');
    assert.equal(viewer.querySelectorAll('.archive-row').length,4);
    assert.equal(viewer.querySelector('small').textContent,'42 B');
    assert.match(viewer.querySelector('a').href,/files\/0\?workspace=mobile$/);
    const input=viewer.querySelector('input');
    input.value='MORE/n';
    input.dispatchEvent(new window.Event('input',{bubbles:true}));
    assert.equal(viewer.querySelectorAll('.archive-row').length,1);
    assert.equal(viewer.querySelector('bdi').textContent,'more/Notes.pdf');
    viewer.querySelector('[autofocus]').click();
    assert.equal(document.activeElement,opener);
  }
});

test('PowerPoint thumbnails skip hidden slides, later slides and notes',async t=>{
  const {default:PowerPoint}=await import('../public/vendor/knowledge/slides.js');
  const deck=new PowerPoint();
  const hidden=deck.addSlide();
  hidden.hidden=true;
  hidden.addText('Private');
  const slide=deck.addSlide();
  slide.addText('Release review',{x:1,y:1,w:8,h:1});
  slide.addNotes('Speaker secret');
  deck.addSlide().addText('Later');

  const render=previewWorker(t,'powerpoint-worker.js');
  const {svg,width,height}=await render(await deck.write({outputType:'arraybuffer'}));
  assert.ok(width>height&&height>0);
  assert.match(svg,/Release review/);
  assert.doesNotMatch(svg,/Private|Later|Speaker secret/);
  assert.equal(await render(new Uint8Array([1,2,3])),null);
});

test('PPT and PPTX cards share each read with history and retain the download if rendering fails',async t=>{
  const files=['Plan.PPT','Release.pptx','other.ppt.txt'].map((name,id)=>({id:String(id),name,event_version:2,type:'application/octet-stream'}));
  const history=[{version:2,kind:'comment',actor:'Dev',status:'Open',created:2,comment:'Slides'}];
  let stopped=0;
  const {find,calls,document}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,version:2,files,history};
    if(route.startsWith('files/'))return new Response('unreadable');
  },{prepare(window){
    window.Worker=class {
      postMessage(){this.onmessage({data:null});}
      terminate(){stopped++;}
    };
  }});
  await settle();
  assert.equal(stopped,2);
  assert.deepEqual(calls.filter(c=>c.route.startsWith('files/')).map(c=>c.route),['files/0','files/1']);
  assert.deepEqual([...document.querySelectorAll('.history-documents a')].map(a=>a.download),['Plan.PPT','Release.pptx','other.ppt.txt']);
  assert.equal(find('.document-card button'),null);
  assert.equal(find('.media [data-format=txt] bdi').textContent,'other.ppt.txt');
});

test('animated GIFs keep the same original bytes in the gallery, comment and viewer until dismissal',async t=>{
  // Two frames with a 120 ms delay and a loop extension.
  const gif=Buffer.from('R0lGODlhCAAGAPAAAAAA/wAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQADAAAACwAAAAACAAGAAACBoSPqct9BQAh+QQADAAAACwAAAAACAAGAIAAgAAAAAACBoSPqct9BQA7','base64');
  const files=[{name:'1797861806411.GIF',id:'gif',type:'application/octet-stream',event_version:2}];
  const history=[{version:2,kind:'comment',actor:'Dev',status:'Open',created:2,comment:'Recording'}];
  const {find,calls,action}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,version:2,files,history};
    if(route==='files/gif')return new Response(gif);
  },{prepare(window){
    window.HTMLImageElement.prototype.decode=async()=>{};
  }});
  const url=find('.media [data-format=gif] img').src;
  const blob=resolveObjectURL(url);
  assert.equal(blob.type,'image/gif');
  assert.deepEqual(Buffer.from(await blob.arrayBuffer()),gif);
  assert.equal(find('.history-documents img').src,url);
  find('.history-documents button').click();await settle();
  assert.equal(find('.attachment-viewer img').src,url);
  assert.match(find('.attachment-viewer a').href,/files\/gif\?workspace=mobile$/);
  assert.equal(calls.filter(c=>c.route==='files/gif').length,1);
  find('.attachment-viewer [autofocus]').click();
  assert.ok(resolveObjectURL(url));
  await action('dismiss');
  assert.equal(resolveObjectURL(url),undefined);
});

test('invalid, oversized and undecodable GIFs retain download cards and release failed previews',async t=>{
  const payloads=['not a GIF','GIF89a\xff\xff\xff\xffabc','GIF87a\x02\0\x02\0abc'];
  const files=payloads.map((_,i)=>({id:String(i),name:i+'.gif',type:'application/octet-stream',event_version:1}));
  const decoded=[];
  const {document}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,files,history:[]};
    if(route.startsWith('files/'))return new Response(Buffer.from(payloads[Number(route.slice(6))],'latin1'));
  },{prepare(window){
    window.HTMLImageElement.prototype.decode=async function(){decoded.push(this.src);throw Error('Broken GIF');};
  }});
  await settle();
  assert.equal(decoded.length,1);
  assert.equal(resolveObjectURL(decoded[0]),undefined);
  assert.equal(document.querySelectorAll('.media .file-placeholder').length,3);
  assert.equal(document.querySelector('.media button'),null);
});

test('image worker decodes the first TIFF page and primary HEIC photo and rejects damaged or excessive images',async t=>{
  const render=previewWorker(t,'image-worker.js');
  const {default:tiff}=await import('../public/vendor/knowledge/tiff.js');
  const pixels=[251,23,42,255,40,50,60,255];
  const scan=new Uint8Array(tiff.encodeImage(pixels,2,1,{t274:[6]}));
  const page=await render(scan);
  assert.deepEqual([page.width,page.height,page.orientation],[2,1,6]);
  assert.deepEqual([...page.data],pixels);
  assert.equal(await render(scan.slice(0,-1)),null);
  assert.equal(await render(new Uint8Array(tiff.encodeImage(pixels,2,1,{t256:[8192],t257:[8192]}))),null);
  // A 64x48 solid red HEVC image with a clean aperture crop.
  const photo=new Uint8Array(Buffer.from('AAAAHGZ0eXBoZWljAAAAAG1pZjFoZWljbWlhZgAAAX1tZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAABoQABAAAAAAAAAB8AAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABodmMxAAAAAA5waXRtAAAAAAABAAAA/WlwcnAAAADdaXBjbwAAAHZodmNDAQNwAAAAkAAAAAAAHvAA/P34+AAADwNgAAEAGEABDAH//wNwAAADAJAAAAMAAAMAHroCQGEAAQAqQgEBA3AAAAMAkAAAAwAAAwAeoCCBBZbq5Ka5uAhoMCAAAAMDIAAAAwAhYgABAAZEAcFzwIkAAAATY29scm5jbHgAAQANAAaAAAAAFGlzcGUAAAAAAAAAQAAAAEAAAAAoY2xhcAAAAEAAAAABAAAAMAAAAAEAAAAAAAAAAv////AAAAACAAAAEHBpeGkAAAAAAwgICAAAABhpcG1hAAAAAAAAAAEAAQWBAgMFhAAAACdtZGF0AAAAGygBrwU4eKPJu3+ODn//6Ri3Q/2XXsMoWa1b/g==','base64'));
  const decoded=await render(photo);
  assert.deepEqual([decoded.width,decoded.height,decoded.data.length],[64,48,64*48*4]);
  assert.ok(decoded.data[0]>220&&decoded.data[1]<40&&decoded.data[2]<40&&decoded.data[3]===255);
  assert.equal(await render(photo.slice(0,24)),null);
});

test('still image cards share raster previews and preserve original downloads in comments and the viewer',async t=>{
  const files=['scan.TIF','photo.tiff','camera.HEIC','camera.heif','one.AVIF','diagram.svg','icon.ico'].map((name,id)=>({
    id:String(id),name,type:'application/octet-stream',event_version:2,
  }));
  const history=[{version:2,kind:'comment',actor:'Dev',status:'Open',created:2,comment:'Images'}];
  const sources=[];
  let stopped=0;
  const {document,find,calls,action}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,version:2,files,history};
    if(route.startsWith('files/'))return new Response('<svg><script>bad()</script></svg>');
  },{prepare(window){
    window.Worker=class {
      postMessage(){this.onmessage({data:null});}
      terminate(){stopped++;}
    };
    window.HTMLImageElement.prototype.decode=async function(){
      sources.push(resolveObjectURL(this.src)?.type??this.src.split(',')[0]);
      Object.defineProperties(this,{naturalWidth:{value:80},naturalHeight:{value:40}});
    };
    window.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){}});
    window.HTMLCanvasElement.prototype.toBlob=callback=>callback(new Blob(['pixels'],{type:'image/png'}));
  }});
  await settle();
  assert.equal(stopped,4);
  assert.equal(calls.filter(c=>c.route.startsWith('files/')).length,files.length);
  assert.deepEqual(sources,['image/avif','data:image/svg+xml;charset=utf-8','image/x-icon']);
  for(const group of ['.media','.history-documents']){
    const cards=[...find(group).querySelectorAll('.document-card')];
    assert.deepEqual(cards.map(c=>c.querySelector('a').download),files.map(f=>f.name));
    assert.ok(cards.every(c=>c.dataset.icon==='images'));
    assert.ok(cards.slice(0,4).every(c=>!c.querySelector('button')&&c.querySelector('.file-placeholder')));
    assert.ok(cards.slice(4).every(c=>resolveObjectURL(c.querySelector('img').src).type==='image/png'));
    assert.equal(document.querySelector(group+' script'),null);
  }
  const url=find('.media [data-format=svg] img').src;
  assert.equal(find('.history-documents [data-format=svg] img').src,url);
  find('.history-documents [data-format=svg] button').click();await settle();
  assert.equal(find('.attachment-viewer img').src,url);
  assert.match(find('.attachment-viewer a').href,/files\/5\?workspace=mobile$/);
  find('.attachment-viewer [autofocus]').click();
  await action('dismiss');
  assert.equal(resolveObjectURL(url),undefined);
});

test('audio attachments start muted and paused, share one download with history and stop on dismissal',async t=>{
  const files=['Voice.MP3','音乐.wav','note.m4a'].map((name,id)=>({
    id:String(id),name,type:'application/octet-stream',event_version:2,
  }));
  const history=[{kind:'comment',version:2,actor:'Dev',status:'Open',created:2,comment:'Recordings'}];
  const {window,document,find,calls,action}=await app(t,'/?workspace=mobile&issue=1',tester,route=>{
    if(route==='issues/1')return {...ticket,version:2,files,history};
    if(route.startsWith('files/'))return new Response('bytes for '+route);
  });
  await settle();
  const urls=[];
  for(const [i,type] of ['audio/mpeg','audio/wav','audio/mp4'].entries()){
    const card=' [data-file-id="'+i+'"]';
    const player=find('.media'+card+' audio');
    const copy=find('.history-documents'+card+' audio');
    for(const audio of [player,copy]){
      assert.ok(audio.controls&&audio.muted&&audio.defaultMuted&&audio.paused&&!audio.autoplay);
      assert.equal(audio.getAttribute('aria-label'),files[i].name);
      assert.equal(audio.closest('a,button'),null);
      assert.equal(audio.nextElementSibling.download,files[i].name);
      assert.ok(audio.nextElementSibling.href.endsWith('/files/'+i+'?workspace=mobile'));
    }
    assert.equal(player.src,copy.src);
    urls.push(player.src);
    const blob=resolveObjectURL(player.src);
    assert.equal(blob.type,type);
    assert.equal(await blob.text(),'bytes for files/'+i);
  }
  assert.deepEqual(calls.filter(c=>c.route.startsWith('files/')).map(c=>[c.route,c.workspace]),
    files.map(f=>['files/'+f.id,'mobile']));
  await action('show-attachments');
  const first=find('.media audio'),next=find('.history-documents audio');
  assert.equal(document.activeElement,first);
  for(const audio of [first,next]){
    Object.defineProperty(audio,'paused',{value:false,writable:true});
    audio.pause=()=>{audio.paused=true;};
    audio.dispatchEvent(new window.Event('play'));
  }
  assert.ok(first.paused&&!next.paused&&next.muted);
  next.muted=false;
  assert.ok(first.muted);
  await action('dismiss');
  assert.ok(next.paused);
  for(const url of urls)assert.equal(resolveObjectURL(url),undefined);
});

test('failed audio reads and playback errors restore both download cards and release the shared URL',async t=>{
  const files=['unavailable.aac','bad.ogg'].map((name,id)=>({
    id:String(id),name,type:'application/octet-stream',event_version:2,
  }));
  const history=[{kind:'comment',version:2,actor:'Dev',status:'Open',created:2,comment:'Recordings'}];
  const {window,document,find}=await app(t,'/?workspace=mobile&issue=1',tester,route=>{
    if(route==='issues/1')return {...ticket,version:2,files,history};
    if(route==='files/0')return new Response(null,{status:404});
    if(route==='files/1')return new Response('broken');
  });
  await settle();
  assert.equal(find('[data-format=aac] audio'),null);
  const audio=find('.history-documents audio');
  const url=audio.src;
  audio.focus();
  audio.dispatchEvent(new window.Event('error'));
  assert.equal(document.activeElement,find('.history-documents [data-format=ogg] a'));
  assert.equal(resolveObjectURL(url),undefined);
  assert.equal(find('.document-card audio'),null);
  for(const group of ['.media','.history-documents']){
    assert.equal(find(group).querySelectorAll('[data-icon=audio] a[download] .file-placeholder').length,2);
  }
});

test('download-only cards show file icons in the gallery and matching comment without preview requests',async t=>{
  const names=['1797861806411.BMP','资料.xz','音频.mid','log.json','data.csv','unknown.bin','README','<tag>.bmp'];
  const files=names.map((name,id)=>({id:String(id),name,event_version:2,type:'application/octet-stream'}));
  const history=[{version:2,kind:'comment',actor:'Dev',status:'Open',created:2,comment:'Files'}];
  const {find,calls,document,action,window}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,version:2,files,history};
  });
  for(const group of ['.media','.history-documents']){
    const cards=[...find(group).querySelectorAll('.document-card')];
    assert.deepEqual(cards.map(c=>c.dataset.icon),['images','archive','audio','code','table','file','file','images']);
    assert.deepEqual(cards.map(c=>c.querySelector('a').download),names);
    assert.equal(find(group+' button'),null);
    assert.equal(find(group+' tag'),null);
    for(const card of cards){
      assert.ok(card.querySelector('a .file-placeholder svg'));
      assert.equal(window.getComputedStyle(card.querySelector('.file-placeholder')).height,'110px');
    }
    assert.equal(cards[0].querySelector('strong').textContent,'BMP');
    assert.match(cards[0].querySelector('a').href,/files\/0\?workspace=mobile$/);
  }
  await action('show-attachments');
  assert.equal(document.activeElement,find('.media a'));
  assert.ok(!calls.some(c=>c.route.startsWith('files/')));
});

test('closing an issue cancels pending document reads',async t=>{
  const files=['one.pdf','two.pdf'].map(name=>({id:name,name,event_version:1}));
  const pending=deferred();
  const {action,calls,find}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,history:[],files};
    if(route.startsWith('files/'))return pending.promise;
  });
  assert.ok(find('.document-card button:disabled'));
  await action('dismiss');
  pending.resolve(new Response(null,{status:404}));
  await settle();
  assert.equal(calls.filter(c=>c.route.startsWith('files/')).length,1);
});

test('a saved image whose preview fails to load shows the original once',async t=>{
  const files=[{id:'big',name:'photo.jpg',type:'image/jpeg',event_version:1}];
  const {window,find}=await app(t,'/?workspace=mobile&issue=1',tester,route=>
    route==='issues/1'?{...ticket,files,history:[]}:undefined);
  const image=find('.media .attachment-preview img');
  assert.equal(image.getAttribute("loading"),"lazy");
  assert.ok(image.width>0 && image.height>0);
  assert.match(image.src,/files\/big\/thumbnail\?workspace=mobile$/);
  image.dispatchEvent(new window.Event('error'));
  assert.match(image.src,/files\/big\?workspace=mobile$/);
  // If the original fails too, keep the download and stop retrying.
  image.dispatchEvent(new window.Event('error'));
  assert.equal(find('.media img'),null);
  assert.ok(find('.media [data-icon=images] .file-placeholder'));
  assert.match(find('.media a').href,/files\/big\?workspace=mobile$/);
});

test('MOV, AVI and MKV share video frames with their comment and open the player with original downloads',async t=>{
  const files=['Screen.MOV','Clip.AVI','report.mkv','broken.avi'].map((name,id)=>({
    id:String(id),name,type:'application/octet-stream',event_version:2,
  }));
  const payloads=['1234ftypqt  ','RIFF1234AVI ','\x1a\x45\xdf\xa3webm','bad'];
  const history=[{kind:'comment',version:2,actor:'Dev',status:'Open',created:2,comment:'Clips'}];
  const conversions=[],decoded=[];
  const {find,action,calls,document}=await app(t,'/?workspace=mobile&issue=1',tester,route=>{
    if(route==='issues/1')return {...ticket,version:2,files,history};
    if(route.startsWith('files/'))return new Response(Buffer.from(payloads[Number(route.slice(6))],'latin1'));
  },{prepare(window){
    window.Worker=class{
      postMessage({container}){conversions.push(container);this.onmessage({data:new Uint8Array([1,2,3])});}
      terminate(){}
    };
    window.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){}});
    window.HTMLCanvasElement.prototype.toDataURL=()=>'data:image/jpeg;base64,ABCD';
    Object.defineProperties(window.HTMLVideoElement.prototype,{
      videoWidth:{value:1280},videoHeight:{value:720},
      src:{get(){return this.getAttribute('src');},set(url){
        this.setAttribute('src',url);
        if(!this.onloadeddata)return;
        decoded.push(url);
        if(resolveObjectURL(url).type==='video/x-msvideo')this.onerror();
        else this.onloadeddata();
      }},
    });
  }});
  await settle();
  assert.deepEqual(conversions,['avi']);
  assert.equal(resolveObjectURL(decoded[1]),undefined);
  assert.deepEqual(calls.filter(c=>c.route.startsWith('files/')).map(c=>c.workspace),Array(4).fill('mobile'));
  for(const [index,format] of ['mov','avi','mkv'].entries()){
    const card=' [data-format='+format+']';
    const frame=find('.media'+card+' img');
    assert.equal(find('.history-documents'+card+' img').dataset.video,frame.dataset.video);
    const opener=find('.history-documents'+card+' button');
    opener.click();await settle();
    const video=find('.attachment-viewer video');
    assert.ok(video.controls&&video.playsInline);
    assert.equal(video.src,frame.dataset.video);
    assert.equal(find('.attachment-viewer a').href,find('.media'+card+' a').href);
    assert.equal(find('.attachment-viewer a').download,files[index].name);
    find('.attachment-viewer [autofocus]').click();
    assert.equal(document.activeElement,opener);
  }
  assert.equal(document.querySelectorAll('[data-file-id="3"] button').length,0);
  assert.equal(document.querySelectorAll('[data-file-id="3"] .file-placeholder').length,2);
  await action('dismiss');
  assert.ok(decoded.every(url=>!resolveObjectURL(url)));
});

test('a pending video conversion allows other previews to load and stops on dismissal',async t=>{
  const files=['pending.avi','later.mov','notes.docx'].map((name,id)=>({
    id:String(id),name,type:'application/octet-stream',event_version:1,
  }));
  let stopped=0;
  const {action,calls,find}=await app(t,'/?workspace=mobile&issue=1',tester,route=>{
    if(route==='issues/1')return {...ticket,files,history:[]};
    if(route==='files/0')return new Response('RIFF1234AVI ');
    if(route==='files/2')return new Response(officeFile('notes.docx',{
      'word/document.xml':'<document><body><p><r><t>Ready</t></r></p></body></document>',
    }));
  },{prepare(window){
    window.Worker=class {postMessage(){} terminate(){stopped++;}};
    Object.defineProperty(window.HTMLVideoElement.prototype,'src',{set(){this.onerror();}});
  }});
  for(let i=0;i<100&&!find('.document-excerpt');i++)await delay(10);
  assert.equal(find('.document-excerpt').textContent,'Ready');
  assert.ok(find('[data-format=avi] button:disabled'));
  await action('dismiss');
  assert.equal(stopped,1);
  assert.ok(!calls.some(c=>c.route==='files/1'));
});

test('MP4 and WebM comments reuse gallery streams and retain one download after a media failure',async t=>{
  const files=['mp4','webm'].map(ext=>({id:ext,name:'clip.'+ext,type:'video/'+ext,event_version:2}));
  const history=[{kind:'comment',version:2,actor:'Dev',status:'Open',created:2,comment:'Clips'}];
  const {window,find,calls,document}=await app(t,'/?workspace=mobile&issue=1',tester,route=>{
    if(route==='issues/1')return {...ticket,version:2,files,history};
  });
  assert.equal(find('.history-documents video'),null);
  assert.ok(!calls.some(c=>c.route.startsWith('files/')));
  for(const file of files){
    const selector=' [data-file-id="'+file.id+'"]';
    const video=find('.media'+selector+' video');
    const opener=find('.history-documents'+selector);
    opener.click();await settle();
    assert.equal(find('.attachment-viewer video').src,video.src);
    assert.equal(find('.attachment-viewer a').download,file.name);
    find('.attachment-viewer [autofocus]').click();
    video.dispatchEvent(new window.Event('error'));
    assert.equal(document.querySelectorAll('.history-documents'+selector).length,1);
    assert.equal(document.activeElement,find('.history-documents'+selector+' a'));
    assert.equal(find('.history-documents'+selector+' a').href,video.src);
  }
});

test('unplayable videos turn into download cards in the gallery and their own activity',async t=>{
  const files=[{name:'clip.mp4',id:'clip',type:'video/mp4',event_version:2}];
  const history=[{kind:'comment',version:2,actor:'Dev',status:'Open',created:2,comment:'Clip'}];
  const {window,document,find,action}=await app(t,'/?workspace=mobile&issue=1',tester,route=>
    route==='issues/1'?{...ticket,version:2,files,history}:undefined);
  await action('show-attachments');
  find('.media video').dispatchEvent(new window.Event('error'));
  assert.equal(find('.media video'),null);
  assert.equal(document.activeElement,find('.media .history-match a'));
  assert.equal(find('.history-documents [data-icon=play] a').download,'clip.mp4');
  assert.match(find('.history-documents a').href,/files\/clip\?workspace=mobile$/);
});

test('only the selected original image can finish loading in the viewer',async t=>{
  const files=['a','b'].map(id=>({id,name:id+'.png',type:'image/png',event_version:1}));
  const {window,find}=await app(t,'/?workspace=mobile&issue=1',tester,route=>
    route==='issues/1'?{...ticket,files,history:[]}:undefined);
  find('.media .attachment-preview').click();
  const viewport=find('.attachment-scroll');
  const status=()=>viewport.querySelector('[role=status]');
  const image=()=>viewport.querySelector('img');
  assert.equal(status().textContent,'Loading…');
  image().dispatchEvent(new window.Event('load'));
  assert.equal(status(),null);
  assert.equal(image().hidden,false);

  find('.attachment-navigation button:last-child').click();
  const pending=image();
  assert.equal(pending.hidden,true);
  assert.equal(status().textContent,'Loading…');
  find('.attachment-navigation button:first-child').click();
  pending.dispatchEvent(new window.Event('load'));
  assert.equal(status().textContent,'Loading…');
  assert.equal(image().hidden,true);
  image().dispatchEvent(new window.Event('error'));
  assert.equal(status().textContent,'File unavailable.');
  assert.equal(status().classList.contains('loading'),false);

  find('.attachment-navigation button:last-child').click();
  assert.equal(status().textContent,'Loading…');
  image().dispatchEvent(new window.Event('load'));
  assert.equal(status(),null);
  assert.equal(image().hidden,false);
});

test('fullscreen image supports double click, double tap, pinch, pan, rotation and close',async t=>{
  const files=[{id:'a',name:'a.png',type:'image/png',event_version:1}];
  const {window,find}=await app(t,'/?workspace=mobile&issue=1',tester,route=>
    route==='issues/1'?{...ticket,files,history:[]}:undefined);
  const opener=find('.media .attachment-preview');
  opener.click();
  const viewer=find('.attachment-viewer'),viewport=viewer.querySelector('.attachment-scroll');
  const image=viewport.querySelector('img');
  image.dispatchEvent(new window.Event('load'));
  image.setPointerCapture=()=>{};
  Object.defineProperties(image,{naturalWidth:{value:400},naturalHeight:{value:200}});
  Object.defineProperties(viewport,{clientWidth:{value:400},clientHeight:{value:400}});
  viewport.getBoundingClientRect=()=>({left:0,top:0,width:400,height:400});
  const fullscreen=()=>viewer.classList.contains('image-fullscreen');
  image.getBoundingClientRect=()=>fullscreen()?viewport.getBoundingClientRect():{left:40,top:60,width:320,height:320};
  const doubleClick=()=>image.dispatchEvent(new window.MouseEvent('dblclick',{bubbles:true,clientX:280,clientY:260}));
  function touch(type,id,x){
    const event=new window.MouseEvent('pointer'+type,{bubbles:true,clientX:x,clientY:240});
    image.dispatchEvent(Object.assign(event,{pointerId:id,pointerType:'touch',isPrimary:id===1}));
  }
  doubleClick();
  assert.ok(fullscreen());
  // The clicked detail was (80,40) from the old center. After a 2.5×
  // resize it must still land at (280,260) in the fullscreen viewport.
  assert.equal(image.style.scale,'2');
  assert.equal(image.style.translate,'-120px -40px');
  doubleClick();
  assert.ok(!fullscreen());
  for(let i=0;i<2;i++){
    touch('down',1,240);
    touch('up',1,240);
  }
  doubleClick(); // compatibility mouse event after double tap
  assert.ok(fullscreen());
  assert.equal(image.style.translate,'-60px -10px');
  touch('down',1,100);
  touch('down',2,200);
  touch('move',2,300);
  // The midpoint moved from (150,240) to (200,240) as the span doubled.
  assert.equal(image.style.scale,'4');
  assert.equal(image.style.translate,'-20px -60px');
  touch('up',2,300);
  touch('move',1,150);
  assert.equal(image.style.translate,'30px -60px');
  touch('down',2,300);
  touch('move',2,160);
  assert.equal(image.style.scale,'');
  assert.equal(image.style.translate,'');
  touch('up',2,160);
  touch('up',1,150);
  // Zoom around (150,240) even while the picture is shorter than the screen.
  touch('down',1,100);
  touch('down',2,200);
  touch('move',1,75);
  touch('move',2,225);
  assert.equal(image.style.scale,'1.5');
  assert.equal(image.style.translate,'25px -20px');
  touch('up',2,225);
  touch('up',1,75);
  image.dispatchEvent(new window.WheelEvent('wheel',{bubbles:true,ctrlKey:true,deltaY:-50}));
  assert.ok(Number(image.style.scale)>1);
  viewer.querySelector('[aria-keyshortcuts="r"]').click();
  assert.equal(image.style.transform,'rotate(90deg)');
  assert.equal(image.style.scale,'');
  assert.ok(fullscreen());
  viewer.querySelector('[autofocus]').click();
  assert.equal(find('.attachment-viewer'),null);
  assert.equal(window.document.activeElement,opener);
});

test('Vim keys move and scroll images without moving the issue underneath',async t=>{
  const files=['a','b'].map(id=>({id,name:id+'.png',type:'image/png',event_version:1}));
  const ui=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues')return [ticket,{...ticket,id:2}];
    if(route==='issues/2')return {...ticket,id:2,files,history:[]};
  });
  const {find,action}=ui,press=keyboard(ui);
  await action('nav-issues');
  await action('issue-2');
  await action('preview-attachment');
  const viewer=find('.attachment-viewer'),viewport=viewer.querySelector('.attachment-scroll');
  const key=(value,options={})=>press(value,options,viewer.querySelector('.iconbtn'));
  const image=viewport.querySelector('img');
  assert.equal(await key('r'),true);
  assert.equal(image.style.transform,'rotate(90deg)');
  await key('r',{repeat:true});
  assert.equal(await key('r',{ctrlKey:true}),false);
  assert.equal(await key('r',{metaKey:true}),false);
  assert.equal(image.style.transform,'rotate(90deg)');
  for(let i=0;i<3;i++)await key('r');
  assert.equal(image.style.transform,'');
  const position=()=>viewer.querySelector('.attachment-position').textContent;
  assert.equal(position(),'1 / 2');
  await key('h');
  await key('l',{ctrlKey:true});
  await key('l',{isComposing:true});
  assert.equal(position(),'1 / 2');
  await key('j');
  assert.ok(viewport.scrollTop>0);
  await key('k');
  assert.equal(viewport.scrollTop,0);
  await key('ArrowDown');
  assert.ok(viewport.scrollTop>0);
  await key('l');
  assert.equal(viewport.scrollTop,0);
  assert.equal(position(),'2 / 2');
  await key('l');
  assert.equal(position(),'2 / 2');
  await key('h');
  assert.equal(position(),'1 / 2');
  await key('?',{shiftKey:true});
  assert.equal(find('.shortcut-help h3').textContent,'Image preview');
  const help=find('.shortcut-help section');
  assert.deepEqual([...help.querySelectorAll('kbd')].map(el=>el.textContent),['H / ←','L / →','J / ↓','K / ↑','R']);
  assert.match(help.textContent,/Rotate 90° clockwise/);
  await press('Escape',{},find('.shortcut-help button'));
  assert.ok(viewer.open);
  await key('l');
  await key('Escape');
  assert.equal(find('.attachment-viewer'),null);
  assert.equal(ui.document.activeElement,find('.media [data-file-id="b"]'));
  assert.equal(find('#modal[open] .issue-navigation').dataset.current,'2');
  assert.equal(find('#modal').scrollTop,0);
});

test('saved image previews navigate within the issue with buttons and arrow keys, stopping at either end',async t=>{
  const files=[['a','image/png'],['b','video/mp4'],['c','image/jpeg'],['d','text/plain'],['e','image/webp']]
    .map(([name,type])=>({id:name,name,type,event_version:1}));
  const {document,window,find}=await app(t,'/?workspace=mobile&issue=1',tester,route=>
    route==='issues/1'?{...ticket,files,history:[]}:undefined);
  const opener=document.querySelectorAll('.media .attachment-preview')[2];
  assert.match(opener.querySelector('img').src,/files\/c\/thumbnail\?workspace=mobile$/);
  opener.click();
  const viewer=find('.attachment-viewer');
  assert.match(viewer.querySelector('img').src,/files\/c\?workspace=mobile$/);
  const previous=viewer.querySelector('[aria-keyshortcuts="h ArrowLeft"]');
  const next=viewer.querySelector('[aria-keyshortcuts="l ArrowRight"]');
  const current=()=>[viewer.querySelector('h2').textContent,viewer.querySelector('img').alt,
    viewer.querySelector('.attachment-position').textContent,previous.disabled,next.disabled];
  assert.deepEqual(current(),['c','c','2 / 3',false,false]);
  const rotate=viewer.querySelector('[aria-label="Rotate 90° clockwise"]');
  const image=viewer.querySelector('img');
  for(const angle of [90,180,270,0,90]){
    rotate.click();
    assert.equal(image.style.transform,angle ? `rotate(${angle}deg)` : '');
    assert.equal(image.parentElement.classList.contains('sideways'),angle%180!==0);
  }
  next.focus();next.click();
  const nextImage=viewer.querySelector('img');
  assert.equal(nextImage.style.transform,'');
  assert.equal(nextImage.parentElement.classList.contains('sideways'),false);
  rotate.click();
  assert.equal(nextImage.style.transform,'rotate(90deg)');
  // The last image disables Next and hands its focus to Previous so arrow keys keep working.
  assert.deepEqual(current(),['e','e','3 / 3',false,true]);
  assert.equal(document.activeElement,previous);
  function arrow(key){viewer.dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));}
  arrow('ArrowRight');assert.deepEqual(current(),['e','e','3 / 3',false,true]);
  arrow('ArrowLeft');assert.deepEqual(current(),['c','c','2 / 3',false,false]);
  previous.click();
  assert.deepEqual(current(),['a','a','1 / 3',true,false]);
  assert.equal(document.activeElement,next);
  arrow('ArrowLeft');assert.deepEqual(current(),['a','a','1 / 3',true,false]);
  arrow('ArrowRight');assert.deepEqual(current(),['c','c','2 / 3',false,false]);
  assert.match(viewer.querySelector('img').src,/files\/c\?/);
  viewer.querySelector('[autofocus]').click();
  assert.equal(document.activeElement,opener);
  await settle();
  find('.media video').closest('button').click();
  assert.ok(find('.attachment-viewer video'));
  assert.equal(find('.attachment-viewer [aria-label="Rotate 90° clockwise"]'),null);
  assert.equal(find('.attachment-navigation'),null);
});

test('drop and picker append, reject invalid batches atomically, support removal, preserve focus and serialize only visible evidence',t=>{
  const {document,window,find,drag,FormData}=browser(t);
  document.body.innerHTML='<form><div id="resolution">'+attachmentField()+'</div></form>';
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

test('the password eye reveals and hides the value without submitting the sign-in form',async t=>{
  const {find,action,calls}=await app(t,'/admin',null);
  const password=find('[name=password]');password.value='visible-password';
  await action('toggle-password');
  assert.equal(password.type,'text');assert.equal(find('[data-action=toggle-password]').getAttribute('aria-pressed'),'true');
  assert.match(find('[data-action=toggle-password]').getAttribute('aria-label'),/^Hide/);
  await action('toggle-password');
  assert.equal(password.type,'password');assert.equal(find('[data-action=toggle-password]').getAttribute('aria-pressed'),'false');
  assert.equal(calls.filter(call=>call.route==='login').length,0);
});

test('a project administrator can set the deadline, password policy and email verification in their workspace',async t=>{
  const admin={...tester,role:'admin',locale:'zh-CN'};
  const policy={minLength:10,requireUpper:false,requireLower:false,requireNumber:true,requireSymbol:false};
  const {find,action,submit,calls}=await app(t,'/?workspace=mobile',admin,(route,method)=>{
    if(route==='session')return {user:admin,workspace:{name:'Mobile',code:'mobile'},passwordPolicy:policy};
    if(route==='workspaces/mobile/settings')return method==='PATCH'?{ok:true}:{settingsVersion:2,name:'Mobile',storageMiB:100,videoMiB:20,unresolvedDays:30,reporterDigestHour:-1,...policy};
  });
  assert.ok(find('[data-action=workspace-settings]'));
  await action('workspace-settings');
  const rules=find('[name=minLength]').closest('fieldset');
  assert.equal(rules.querySelector('legend').textContent,'密码规则');
  assert.deepEqual([...rules.querySelectorAll('label')].map(label=>label.textContent.trim()),
    ['密码最小长度','必须包含大写字母','必须包含小写字母','必须包含数字','必须包含符号']);
  assert.equal(rules.querySelector('.help').textContent,'新规则在创建、重置或更改密码时生效。现有密码仍可使用。');
  assert.equal(find('[name=storageMiB]'),null);assert.equal(find('[name=videoMiB]'),null);
  assert.equal(find('[name=requireReporterVerification]').checked,true);
  find('[name=requireReporterVerification]').checked=false;
  assert.equal(find('[name=unresolvedDays]').value,'30');
  find('[name=unresolvedDays]').value='14';
  assert.equal(find('[name=reporterDigestHour]').value,'-1');
  find('[name=reporterDigestHour]').value='8';
  find('[name=deadline]').value='2028-02-29';
  assert.equal(find('[name=minLength]').min,'10');
  find('[name=minLength]').value='12';find('[name=requireUpper]').checked=true;find('[name=requireSymbol]').checked=true;
  await submit();
  const request=calls.find(call=>call.route==='workspaces/mobile/settings'&&call.method==='PATCH');
  assert.deepEqual(JSON.parse(request.body),{reporterDigestHour:8,unresolvedDays:14,requireReporterVerification:false,deadline:'2028-02-29',minLength:12,requireUpper:true,requireSymbol:true,
    previous:{reporterDigestHour:-1,unresolvedDays:30,requireReporterVerification:true,deadline:null,minLength:10,requireUpper:false,requireSymbol:false}});
  await action('account-security');
  assert.equal(find('[name=password]').minLength,12);assert.equal(find('.password-help').textContent,'密码规则：至少 12 个字符, 大写字母, 数字, 符号');
});

test('reporters see a limited directory and can send reset links and verified invitations',async t=>{
  let deliveryUncertain=false;
  const {find,action,submit,calls}=await app(t,'/projects/mobile',tester,(route,method)=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},reporterPasswordSetup:true,requireReporterVerification:false};
    if(route==='users')return method==='GET'?[tester,{id:2,name:'Sam',role:'admin'}]:{pending:true};
    if(route==='users/2/password-reset')return {ok:true,deliveryUncertain};
  });
  await action('nav-users');
  assert.match(find('tbody').textContent,/Sam.*project-admin/s);
  assert.ok(find('tbody [data-action="account-security"]'));
  for(const prefix of ['transfer-','promote-','demote-','block-','member-access-','member-password-','approve-','export-stats']){
    assert.equal(find('[data-action^="'+prefix+'"]'),null);
  }
  await action('email-reset-2');
  assert.equal(find('dialog input'),null);
  await submit();
  assert.equal(calls.find(c=>c.route==='users/2/password-reset').body,'{}');
  assert.ok(find('.toast[data-kind="success"]'));
  deliveryUncertain=true;
  await action('email-reset-2');await submit();
  assert.ok(find('.toast[data-kind="warning"] > svg[aria-hidden="true"]'));
  assert.equal(find('.toast').textContent,'Email delivery is uncertain.');
  assert.equal(find('[data-action="invite-reporters"]').textContent,'Invite team members');
  await action('invite-reporters');
  assert.equal(find('#dialog-title').textContent,'Invite team members');
  assert.match(find('dialog input').value,/projects\/mobile\/login/);
  await action('add-member');
  assert.equal(find('dialog [name=password]'),null);
  find('[name=name]').value='Peer';find('[name=email]').value='peer@example.invalid';
  await submit();
  assert.deepEqual(JSON.parse(calls.find(c=>c.route==='users'&&c.method==='POST').body),{name:'Peer',email:'peer@example.invalid'});
});

test('reset email links hide the secret and require an explicit password submission',async t=>{
  const {find,submit,calls,window}=await app(t,'/projects/mobile/login#reset-password=2.secret',null,route=>{
    if(route==='password-reset')return {ok:true,admin:true};
  });
  assert.equal(window.location.hash,'');
  assert.ok(!calls.some(c=>c.method==='POST'));
  find('form[data-form="reset-password"] [name=password]').value='Fresh-password1!';
  await submit();
  const reset=calls.find(c=>c.route==='password-reset');
  assert.equal(reset.workspace,'mobile');
  assert.deepEqual(JSON.parse(reset.body),{token:'2.secret',password:'Fresh-password1!'});
  assert.ok(find('form[data-form="admin"]'));
});

test('a password reset signs the account out in its other tabs',async t=>{
  const posted=[];
  const {find,submit}=await app(t,'/projects/mobile/login#reset-password=2.secret',null,route=>{
    if(route==='password-reset')return {ok:true,admin:false};
  },{prepare:window=>{window.BroadcastChannel=function(){return {postMessage:message=>posted.push(message)};};}});
  find('form[data-form="reset-password"] [name=password]').value='Fresh-password1!';
  await submit();
  assert.deepEqual(posted,[2]);
});

test('adding a reporter with email verification asks only for their name and address',async t=>{
  const admin={...tester,role:'admin'};
  const {find,action,submit,calls}=await app(t,'/projects/mobile',admin,(route,method)=>{
    if(route==='session')return {user:admin,workspace:{name:'Mobile',code:'mobile'},requireReporterVerification:true,reporterPasswordSetup:true};
    if(route==='users' && method==='POST')return {pending:true};
  });
  await action('nav-users');await action('add-member');
  assert.equal(find('dialog [name=password]'),null);
  find('[name=name]').value='Reporter';find('[name=email]').value='invited@example.invalid';
  await submit();
  assert.deepEqual(JSON.parse(calls.find(c=>c.route==='users'&&c.method==='POST').body),{name:'Reporter',email:'invited@example.invalid'});
});

test('reporter creation waits when the active backend cannot send a password setup invitation',async t=>{
  const admin={...tester,role:'admin'};
  const {find,action,calls}=await app(t,'/projects/mobile',admin,route=>{
    if(route==='session')return {user:admin,workspace:{name:'Mobile',code:'mobile'},requireReporterVerification:true};
  });
  await action('nav-users');await action('add-member');
  assert.equal(find('[data-form=add-member]'),null);
  assert.match(find('.toast').textContent,/invitations are temporarily unavailable/);
  assert.ok(find('.toast[data-kind="error"] > svg[aria-hidden="true"]'));
  await action('shortcuts');
  assert.ok(find('.shortcut-help[open] > .toast.visible'));
  find('.shortcut-help button').click();
  await settle();
  assert.ok(find('#tracker > .toast.visible'));
  assert.ok(!calls.some(call=>call.route==='users' && call.method==='POST'));
});

test('a privileged sign-in presents the second factor only after verifying the password',async t=>{
  let signedIn=false;
  const admin={...tester,role:'admin'};
  const {find,submit,calls}=await app(t,'/projects/mobile/admin',null,(route,method,body)=>{
    if(route==='session')return {user:signedIn?admin:null,workspace:{name:'Mobile',code:'mobile'}};
    if(route==='login'){
      if(!JSON.parse(body).factor)return {httpStatus:401,error:'Enter an authenticator or recovery code.',secondFactorRequired:true};
      signedIn=true;return {user:admin};
    }
  });
  assert.ok(find('[data-login-factor]').hidden);
  find('[name=identity]').value=admin.email;find('[name=password]').value='local-password';
  await submit();
  assert.equal(find('[data-login-factor]').hidden,false);assert.equal(find('[name=factor]').required,true);
  find('[name=factor]').value='123456';await submit();
  assert.equal(JSON.parse(calls.filter(c=>c.route==='login').at(-1).body).factor,'123456');
  assert.ok(find('[data-action=account-security]'));
});

test('an administrator enrolls an authenticator and sees the one-time recovery codes',async t=>{
  const admin={...tester,role:'admin'};
  const {find,action,submit,calls}=await app(t,'/?workspace=mobile',admin,(route,method)=>{
    if(route==='account/mfa')return {enabled:false,available:true};
    if(route==='account/mfa/begin')return {setupKey:'ABCDEFG2',proof:'pending-enrollment'};
    if(route==='account/mfa/confirm' && method==='POST')return {recoveryCodes:['RECOVERYTEST']};
  });
  await action('account-security');await action('account-mfa');
  assert.match(find('dialog').textContent,/signs this account out everywhere, including here, and revokes its API access tokens/);
  find('[name=currentPassword]').value='local-password';await submit();
  assert.equal(find('input[readonly]').value,'ABCDEFG2');
  assert.match(find('dialog').textContent,/signs this account out everywhere/);
  // Authenticator apps show grouped digits; the field accepts them as displayed.
  const code=find('[name=factor]');code.value='123 456';
  assert.equal(code.validity.valid,true);
  await submit();
  const payload=JSON.parse(calls.find(c=>c.route==='account/mfa/confirm').body);
  assert.deepEqual(payload,{proof:'pending-enrollment',factor:'123 456'});
  assert.equal(find('dialog pre').textContent,'RECOVERYTEST');
});

test('a reporter confirms their email before the sign-in form appears',async t=>{
  const {find,calls,submit,window}=await app(t,'/projects/mobile/login#verify-reporter=8.proof',null,
    route=>route==='session'?{user:null,workspace:{name:'Mobile',code:'mobile'},reporterPasswordSetup:true}:route==='reporter-verification/set-password'?{ok:true}:undefined);
  assert.equal(find('dialog form').dataset.form,'verify-reporter');
  assert.ok(calls.every(call=>call.method==='GET'));
  find('[name=password]').value='recipient-chosen';
  await submit();
  const verify=calls.find(call=>call.route==='reporter-verification/set-password');
  assert.equal(verify.workspace,'mobile');
  assert.deepEqual(JSON.parse(verify.body),{invitation:'8.proof',password:'recipient-chosen'});
  assert.equal(window.location.hash,'');
  assert.equal(find('dialog form').dataset.form,'login');
  assert.match(find('.form-intro').textContent,/Email verified/);
});

test('an access requester confirms their mailbox with a click, then waits for approval',async t=>{
  const link='v1.41.'+'a'.repeat(64);
  const {find,calls,submit,window}=await app(t,'/projects/mobile/login#verify-request='+link,null,
    route=>route==='session'?{user:null,workspace:{name:'Mobile',code:'mobile'},reporterPasswordSetup:true}:route==='register/verify'?{ok:true}:undefined);
  assert.equal(find('dialog form').dataset.form,'verify-request');
  // The secret leaves the address bar at once, so later navigation cannot copy it into history.
  assert.equal(window.location.hash,'');
  // Opening the link alone sends nothing, so a mail scanner cannot confirm the request.
  assert.ok(calls.every(call=>call.method==='GET'));
  find('[name=password]').value='mailbox-owner-choice';
  await submit();
  const verify=calls.find(call=>call.route==='register/verify');
  assert.equal(verify.workspace,'mobile');
  assert.deepEqual(JSON.parse(verify.body),{request:link,password:'mailbox-owner-choice'});
  assert.equal(window.location.hash,'');
  assert.equal(find('dialog form').dataset.form,'login');
  assert.match(find('.form-intro').textContent,/Email verified.*approve/);
});

test('a verification link pasted into an open sign-in page is offered without a reload, ahead of any saved view',async t=>{
  const link='v1.41.'+'b'.repeat(64);
  const {find,window}=await app(t,'/projects/mobile/login',null,
    route=>route==='session'?{user:null,workspace:{name:'Mobile',code:'mobile'},reporterPasswordSetup:true}:undefined);
  window.location.hash='verify-request='+link;
  window.dispatchEvent(new window.HashChangeEvent('hashchange'));
  assert.equal(find('dialog form')?.dataset.form,'verify-request');
  assert.equal(window.location.hash,'');
});

test('new frontend handles outstanding legacy links when the previous backend is still live',async t=>{
  const {find,calls,submit,window}=await app(t,'/projects/mobile/login#verify-reporter=8.proof',null,
    route=>route==='reporter-verification'?{ok:true}:undefined);
  assert.equal(find('dialog [name=password]'),null);
  await submit();
  const verify=calls.find(call=>call.route==='reporter-verification');
  assert.deepEqual(JSON.parse(verify.body),{invitation:'8.proof'});
  assert.equal(window.location.hash,'');
  assert.match(find('.form-intro').textContent,/password you received/);
});

test('new invite waits for a compatible backend without clearing its link or posting credentials',async t=>{
  const {find,calls,window}=await app(t,'/projects/mobile/login#verify-reporter=v2.8.proof',null);
  assert.match(find('dialog').textContent,/temporarily unavailable/);
  assert.equal(find('dialog form'),null);
  assert.equal(window.location.hash,'#verify-reporter=v2.8.proof');
  assert.ok(calls.every(call=>call.method==='GET'));
});

test('admins can switch project templates and save a custom work area for the issue picker',async t=>{
  let settings={projectType:'Store opening',workAreas:['General','Fit-out'],revision:2};
  const {action,find,change,submit,calls}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},(route,method,body)=>{
    if(route==='workspaces/mobile/settings') return {name:'Mobile QA',areaSettings:settings};
    if(route==='workspaces/mobile/work-areas') {
      const {projectType,workAreas,revision}=JSON.parse(body);
      settings={projectType,workAreas:['General',...workAreas],revision:revision+1};
      return settings;
    }
    if(route==='work-areas')return settings;
  });
  await action('workspace-settings');
  const fields=find('[data-form="work-areas"]').elements;
  assert.equal(fields.workAreas.value,'Fit-out');
  change(fields.typePreset,'Construction');
  assert.match(fields.workAreas.value,/Structural work/);
  change(fields.typePreset,'Store opening');assert.equal(fields.workAreas.value,'Fit-out');
  change(fields.typePreset,'');fields.customType.value='Museum opening';fields.workAreas.value='Exhibits\nVisitor access';
  await submit();
  assert.deepEqual(JSON.parse(calls.at(-1).body),{projectType:'Museum opening',workAreas:['Exhibits','Visitor access'],revision:2});
  // Project settings stays open with the saved list and revision, so its other sections keep their edits.
  const saved=find('[data-form="work-areas"]');
  assert.ok(saved?.closest('dialog').open);
  assert.equal(saved.dataset.revision,'3');assert.equal(saved.elements.workAreas.value,'Exhibits\nVisitor access');
  // Switching project type and back after a save restores the saved list, not another type's areas.
  change(saved.elements.typePreset,'Construction');assert.match(saved.elements.workAreas.value,/Structural work/);
  change(saved.elements.typePreset,'');assert.equal(saved.elements.workAreas.value,'Exhibits\nVisitor access');
  await submit(saved);
  assert.equal(JSON.parse(calls.at(-1).body).revision,3);
  assert.deepEqual(JSON.parse(calls.at(-1).body).workAreas,['Exhibits','Visitor access']);
  await action('new');
  assert.deepEqual([...find('[name=area]').options].map(o=>o.text),['General','Exhibits','Visitor access','Other…']);
});

test('non-software projects show Completed for the same resolution in filters, history and updates',async t=>{
  const user={...tester,role:'project-admin'};
  const {action,find,change}=await app(t,'/?workspace=mobile',user,route=>{
    if(route==='session')return {user,workspace:{code:'mobile',name:'Shop',projectType:'Store opening'}};
    if(route==='issues')return [ticket,{...ticket,id:2,status:'Fixed'}];
    if(route==='issues/1')return {...ticket,files:[],history:[{kind:'status',version:2,created:1,status:'Fixed',actor:'Dev'}]};
  });
  assert.match(find('.break-legend').textContent,/Completed/);
  assert.equal(find('[data-action="metric-resolved"] strong').textContent,'1');
  await action('nav-issues');
  assert.match(find('#status-options').textContent,/Completed and Closed/);
  await action('issue-1');
  assert.match(find('.history-action').textContent,/Completed/);
  const select=find('dialog [name=status]');
  assert.deepEqual([...select.options].map(o=>o.textContent),['Open','In progress',clarificationStatus,'Completed','Closed']);
  change(select,'Fixed');
  assert.equal(select.selectedOptions[0].textContent,'Completed');
  assert.equal(select.form.elements.comment.required,true);
  assert.match(select.form.elements.comment.placeholder,/work completed/);
  assert.ok(find('[data-fix-build]').hidden);
});

for(const [projectType,initial,override] of [['Module','Completed','Fixed'],[defaultProjectType,'Fixed','Completed'],['Construction','Completed','Fixed']]){
  test(projectType+' can override the resolution label and restore its default',async t=>{
    const user={...tester,role:'project-admin'};
    const statuses=['Open','In progress','PR Raised','Fixed','Closed'];
    let settings={projectType,workAreas:['General'],revision:1,handoffRule:false,statuses};
    const {action,find,change,calls}=await app(t,'/?workspace=mobile',user,(route,method,body)=>{
      if(route==='session')return {user,workspace:{code:'mobile',name:'Project',...settings}};
      if(route==='workspaces/mobile/settings')return {name:'Project',areaSettings:settings};
      if(route==='workspaces/mobile/workflow'){
        const {resolutionLabel}=JSON.parse(body);
        settings={...settings,resolutionLabel,revision:settings.revision+1};
        return settings;
      }
      if(route==='issues')return [{...ticket,status:'Fixed'}];
      if(route==='issues/1')return {...ticket,status:'Fixed',history:[],files:[],workflow:settings};
    });
    const workflow=()=>find('[data-form="issue-workflow"]');
    await action('workspace-settings');
    const fields=workflow().elements;
    assert.equal(fields.resolutionLabel.value,'');
    const lines=label=>['Open','In progress','PR Raised',label,'Closed'];
    assert.equal(fields.statuses.value,lines(initial).join('\n'));
    if(projectType==='Module')fields.statuses.value=lines(override).join('\n');
    else change(fields.resolutionLabel,override);
    workflow().requestSubmit();await settle();
    assert.equal(JSON.parse(calls.at(-1).body).resolutionLabel,override);
    assert.equal(fields.statuses.value,lines(override).join('\n'));
    assert.ok(find('#handoff-rule-help').textContent.includes(override));
    await action('dismiss');
    assert.equal(find('[data-action="metric-resolved"] strong').textContent,'1');
    await action('issue-1');
    const select=find('dialog [name=status]');
    assert.equal(select.value,'Fixed');
    assert.deepEqual([...select.options].map(o=>o.textContent),lines(override));
    assert.equal(find('[data-fix-build]').hidden,projectType!==defaultProjectType);
    await action('dismiss');
    await action('workspace-settings');
    assert.equal(workflow().elements.resolutionLabel.value,override);
    change(workflow().elements.resolutionLabel,'');
    workflow().requestSubmit();await settle();
    assert.equal(JSON.parse(calls.at(-1).body).resolutionLabel,null);
    assert.equal(workflow().elements.statuses.value,lines(initial).join('\n'));
  });
}

test('switching project type relabels the saved workflow and preserves draft custom stages',async t=>{
  const {action,find,change,submit}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},(route,method,body)=>{
    if(route==='workspaces/mobile/settings')return {name:'Project',areaSettings:{projectType:defaultProjectType,workAreas:['General'],revision:1}};
    if(route==='workspaces/mobile/work-areas')return {...JSON.parse(body),workAreas:['General'],revision:2};
  });
  await action('workspace-settings');
  const areas=find('[data-form="work-areas"]'), workflow=find('[data-form="issue-workflow"]');
  const field=workflow.elements.statuses;
  field.value='Open\nInspection\nFixed\nClosed';
  change(areas.elements.typePreset,'Construction');
  await submit(areas);
  assert.equal(field.value,'Open\nInspection\nCompleted\nClosed');
  assert.equal(field.defaultValue,'Open\nIn progress\n'+clarificationStatus+'\nCompleted\nClosed');
  assert.match(find('#handoff-rule-help').textContent,/Completed/);
  change(areas.elements.typePreset,defaultProjectType);
  await submit(areas);
  assert.equal(field.value,'Open\nInspection\nFixed\nClosed');
});

test('issue editor follows saved status order after another admin changes the workflow',async t=>{
  const statuses=['Open','In progress','PR Raised','Fixed','Closed'];
  const issue={...ticket,status:'PR Raised',assignee_id:tester.id};
  let workflow={revision:3,projectType:defaultProjectType,statuses,handoffRule:true};
  const {action,find}=await app(t,'/?workspace=mobile',tester,(route,method,body,url)=>{
    if(route==='session')return {user:tester,workspace:{code:'mobile',name:'Shop',projectType:'Store opening'}};
    if(route==='issues')return [issue];
    if(route==='issues/1'){
      assert.equal(url.searchParams.get('workflow'),'1');
      return {...issue,workflow,files:[],history:[]};
    }
  });
  const labels=()=>[...find('dialog [name=status]').options].map(o=>o.textContent);
  await action('issue-1');
  assert.deepEqual(labels(),statuses);
  assert.equal(find('dialog [name=status]').value,'PR Raised');
  assert.ok(find('dialog [name=status] option[value=Closed]').disabled);
  await action('dismiss');
  // A settings-only edit changes the order even when the cached issue version is current.
  workflow={...workflow,revision:4,statuses:['Open','PR Raised','In progress','Fixed','Closed']};
  await action('issue-1');
  assert.deepEqual(labels(),workflow.statuses);
  await action('dismiss');
  workflow={...workflow,revision:3,statuses};
  await action('issue-1');
  assert.deepEqual(labels(),['Open','PR Raised','In progress','Fixed','Closed']);
});

test('due editor and status breakdown follow configured order when the login predates PR Raised',async t=>{
  const statuses=['Open','In progress','PR Raised','Fixed','Closed'];
  const issue={...overdueTicket(1),status:'PR Raised'};
  const {find,action}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{'PR Raised':1},recent:[issue],reported:[],due:{items:[issue],next:null},
      workflow:{revision:5,projectType:defaultProjectType,statuses,handoffRule:false}};
  });
  await action('go-to-due-issues');
  await expandDueIssue(find,1);
  const select=find('[data-due-id="1"] form').elements.status;
  assert.deepEqual([...select.options].map(o=>o.textContent),statuses);
  assert.deepEqual([...find('.break-legend').querySelectorAll('button span')].map(el=>el.textContent),statuses);
});

test('long status breakdowns show every filter in a grid without an internal scrollbar',async t=>{
  const statuses=Array.from({length:50},(_,i)=>'Stage '+(i+1));
  const {find,window}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{'Stage 50':3},recent:[],reported:[],due:{items:[],next:null},
      workflow:{revision:1,projectType:defaultProjectType,statuses,handoffRule:false}};
  });
  const legend=find('.break-legend'),style=window.getComputedStyle(legend);
  assert.equal(style.display,'grid');
  assert.ok(!style.maxHeight||style.maxHeight==='none');
  assert.ok(!style.overflowY||style.overflowY==='visible');
  assert.deepEqual([...legend.querySelectorAll('button span')].map(el=>el.textContent),statuses);
  assert.equal(legend.querySelector('button:last-child b').textContent,'3');
});

test('project admins edit status choices without changing existing issues',async t=>{
  const statuses=['Queued','QA <review>','Closed'];
  const {action,find,calls}=await app(t,'/?workspace=mobile',{...tester,role:'project-admin'},(route,method,body)=>{
    if(route==='workspaces/mobile/settings')return {name:'Mobile QA',areaSettings:{projectType:defaultProjectType,workAreas:['General'],revision:1}};
    if(route==='workspaces/mobile/workflow')return {...JSON.parse(body),revision:2};
    if(route==='issues/1')return {...ticket,files:[],history:[]};
    if(route==='issues')return [ticket,{...ticket,id:2,status:statuses[1]}];
  });
  await action('workspace-settings');
  const form=find('[data-form="issue-workflow"]');
  assert.equal(form.elements.statuses.value,'Open\nIn progress\n'+clarificationStatus+'\nFixed\nClosed');
  form.elements.statuses.value=statuses.join('\n');
  form.requestSubmit();await settle();
  assert.deepEqual(JSON.parse(calls.at(-1).body),{revision:1,handoffRule:false,statuses});
  assert.equal(find('[data-action="metric-resolved"] strong').textContent,'0');
  await action('nav-issues');
  assert.ok(find('#status-options').textContent.includes('QA <review>'));
  await action('issue-1');
  const select=find('dialog [name=status]');
  assert.equal(select.value,'Open');
  assert.deepEqual([...select.options].map(o=>o.value),[...statuses,'Open']);
});

test('admins turn the assignee-fixes, reporter-closes rule on and off in Project settings with the work-area revision',async t=>{
  let settings={projectType:'Store opening',workAreas:['General','Fit-out'],revision:2,handoffRule:false}, conflict=false;
  const {action,find,submit,calls}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},(route,method,body)=>{
    if(route==='workspaces/mobile/settings') return {name:'Mobile QA',areaSettings:settings};
    if(route==='workspaces/mobile/workflow'){
      if(conflict)return {error:'Project settings changed. Reopen Project settings to load the latest workflow.',httpStatus:409};
      const {handoffRule,revision}=JSON.parse(body);
      settings={...settings,handoffRule,revision:revision+1};
      return settings;
    }
    if(route==='workspaces/mobile/work-areas'){
      const {projectType,workAreas,revision}=JSON.parse(body);
      settings={...settings,projectType,workAreas:['General',...workAreas],revision:revision+1};
      return settings;
    }
  });
  await action('workspace-settings');
  const form=find('[data-form="issue-workflow"]'), toggle=form.elements.handoffRule;
  assert.equal(form.closest('details').querySelector('summary').textContent,'Issue workflow');
  assert.equal(toggle.type,'checkbox');assert.equal(toggle.checked,false,'the rule is off by default');
  assert.equal(toggle.closest('label').textContent.trim(),'The assignee completes, the reporter closes');
  assert.match(find('#'+toggle.getAttribute('aria-describedby')).textContent,/only the assignee can move an issue to In progress or Completed, and only the reporter or an administrator can close or reopen it/);
  toggle.checked=true;form.requestSubmit();await settle();
  assert.deepEqual([calls.at(-1).route,calls.at(-1).method],['workspaces/mobile/workflow','PATCH']);
  assert.deepEqual(JSON.parse(calls.at(-1).body),{handoffRule:true,revision:2});
  // Both sections share one revision, so the work areas can still be saved afterwards, and vice versa.
  assert.equal(form.dataset.revision,'3');assert.equal(find('[data-form="work-areas"]').dataset.revision,'3');
  assert.ok(form.closest('dialog').open);assert.equal(toggle.checked,true);
  assert.match(find('dialog[open] > .toast.visible').textContent,/Workflow rule turned on/);
  await submit();
  assert.deepEqual([calls.at(-1).route,JSON.parse(calls.at(-1).body).revision],['workspaces/mobile/work-areas',3]);
  assert.equal(form.dataset.revision,'4');
  conflict=true;toggle.checked=false;form.requestSubmit();await settle();
  assert.equal(form.querySelector('.form-error').hidden,false);
  assert.equal(form.querySelector('.form-error').textContent,'Project settings changed. Reopen Project settings to load the latest workflow.');
  conflict=false;form.requestSubmit();await settle();
  assert.deepEqual(JSON.parse(calls.at(-1).body),{handoffRule:false,revision:4});
  assert.match(find('.toast').textContent,/Workflow rule turned off/);
  // Reopened, the dialog shows the saved state.
  await action('dismiss');await action('workspace-settings');
  assert.equal(find('[data-form="issue-workflow"]').elements.handoffRule.checked,false);
  assert.equal(find('[data-form="issue-workflow"]').dataset.revision,'5');
});

const handoffIssues=[
  {...ticket,id:1,title:'Reported by me, assigned to Lee',reporter_id:tester.id,assignee_id:2,status:'Open'},
  {...ticket,id:2,title:'Assigned to me and fixed',reporter_id:8,assignee_id:tester.id,status:'Fixed'},
  {...ticket,id:3,title:'Reported by me and fixed',reporter_id:tester.id,assignee_id:2,status:'Fixed'},
  {...ticket,id:4,title:'Nobody assigned',reporter_id:8,assignee_id:null,status:'Open'},
  {...ticket,id:5,title:'Someone else’s fixed issue',reporter_id:8,assignee_id:9,status:'Fixed'},
  {...ticket,id:6,title:'Closed issue I reported',reporter_id:tester.id,assignee_id:tester.id,status:'Closed'},
];
async function handoffApp(t,user,rule,onRequest=()=>undefined){
  return app(t,'/?workspace=mobile',user,(route,method,body,url)=>{
    const answer=onRequest(route,method,body,url);
    if(answer!==undefined)return answer;
    if(route==='session')return {user,workspace:{name:'Mobile',code:'mobile',...(rule?{handoffRule:true}:{})}};
    if(route==='issues')return handoffIssues;
    const id=Number(route.match(/^issues\/(\d+)$/)?.[1]);
    if(id&&method==='GET')return {...handoffIssues.find(issue=>issue.id===id),files:[],history:[]};
  });
}
const statusChoices=find=>[...find('dialog [name=status]').options].filter(o=>!o.disabled).map(o=>o.value);
const statusReasons=find=>[...find('dialog [data-status-rule]').querySelectorAll('p')].map(p=>p.textContent);

test('with the handoff rule on, the status control offers only the statuses each member may set and says why',async t=>{
  const {action,find}=await handoffApp(t,tester,true);
  await action('nav-issues');
  const expect=async(id,choices,reasons)=>{
    await action('issue-'+id);
    assert.deepEqual(statusChoices(find),choices,'issue '+id);
    assert.deepEqual(statusReasons(find),reasons,'issue '+id);
    const select=find('dialog [name=status]');
    assert.equal(select.getAttribute('aria-describedby'),find('dialog [data-status-rule]').id);
    assert.equal(find('dialog [data-status-rule]').hidden,false);
    assert.equal(find('dialog [data-status-rule] [data-message]'),null);
    await action('dismiss');
  };
  await expect(1,['Open'],[handoffMessages.assigneeOnly,handoffMessages.closeWithoutFix]);
  await expect(2,['In progress',clarificationStatus,'Fixed'],[handoffMessages.reporterOnly]);
  await expect(3,['Open','Fixed','Closed'],[handoffMessages.assigneeOnly]);
  await expect(4,['Open'],[handoffMessages.unassigned,handoffMessages.closeWithoutFix]);
  await expect(5,['Fixed'],[handoffMessages.reporterOnly,handoffMessages.assigneeOnly]);
  await expect(6,['Open','Closed'],[handoffMessages.reopenFirst]);
});

test('with the handoff rule on, an administrator may close or reopen in the reporter’s place but not fix unassigned work',async t=>{
  const {action,find}=await handoffApp(t,{...tester,id:7,role:'project-admin'},true);
  await action('issue-5');
  assert.deepEqual(statusChoices(find),['Open','Fixed','Closed']);
  assert.deepEqual(statusReasons(find),[handoffMessages.assigneeOnly]);
  await action('dismiss');await action('issue-4');
  assert.deepEqual(statusChoices(find),['Open']);
  assert.deepEqual(statusReasons(find),[
    handoffMessages.unassigned,
    'Once the assignee marks this issue as Fixed, the reporter or an administrator can close it.',
  ]);
});

test('with the handoff rule off, every status stays available as before',async t=>{
  const {action,find}=await handoffApp(t,tester,false);
  await action('nav-issues');
  for(const id of [1,2,4,5,6]){
    await action('issue-'+id);
    assert.deepEqual(statusChoices(find),['Open','In progress',clarificationStatus,'Fixed','Closed']);
    assert.equal(find('dialog [data-status-rule]').hidden,true);
    assert.equal(find('dialog [name=status]').hasAttribute('aria-describedby'),false);
    await action('dismiss');
  }
});

test('handoff rule reasons are translated with the status names',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['de']}));
  const {action,find}=await handoffApp(t,tester,true);
  await action('issue-1');
  assert.deepEqual([...find('dialog [name=status]').options].map(o=>o.textContent),['Offen','In Bearbeitung','Klärung nötig','Behoben','Geschlossen']);
  assert.deepEqual(statusReasons(find),[
    'In diesem Projekt kann nur die zuständige Person dieses Issue beginnen, pausieren oder beheben.',
    'Sobald die zuständige Person dieses Issue auf „Behoben“ setzt, kann die meldende Person oder ein Administrator es schließen.',
  ]);
});

test('handoff help uses the translated Completed label outside software projects',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['de']}));
  const {action,find}=await handoffApp(t,tester,true,route=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile',projectType:'Construction',handoffRule:true}};
  });
  await action('issue-1');
  assert.ok(statusReasons(find).includes('Sobald die zuständige Person dieses Issue auf „Erledigt“ setzt, kann die meldende Person oder ein Administrator es schließen.'));
});

test('the server’s handoff refusal is shown in the status form and later forms follow the rule',async t=>{
  const {action,find,change,calls,window}=await handoffApp(t,tester,false,(route,method)=>{
    if(route==='issues/1'&&method==='PATCH')return {error:handoffMessages.assigneeOnly,httpStatus:403};
  });
  window.confirm=()=>true;
  await action('issue-1');
  const form=find('dialog form[data-form="update"]');
  change(form.elements.status,'Fixed');form.elements.comment.value='Patched the total.';
  form.requestSubmit();await settle();
  assert.equal(calls.at(-1).method,'PATCH');
  assert.equal(form.querySelector('.form-error').hidden,false);
  assert.equal(form.querySelector('.form-error').textContent,handoffMessages.assigneeOnly);
  assert.ok(find('dialog').open,'the form stays open with the draft');
  assert.equal(form.elements.comment.value,'Patched the total.');
  await action('dismiss');await action('issue-1');
  assert.deepEqual(statusChoices(find),['Open']);
});

test('the home-page due editor follows the handoff rule and rebuilds its choices after a conflict',async t=>{
  const today=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
  let latest={...ticket,id:7,title:'Due fix',due_date:today,reporter_id:tester.id,assignee_id:tester.id,status:'In progress',version:2};
  const {action,find,change}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile',handoffRule:true},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{'In progress':1},recent:[],reported:[],due:{items:[latest],next:null}};
    if(route==='issues/7'&&method==='PATCH'){
      latest={...latest,assignee_id:9,version:3};
      return {error:'This issue changed. Reopen it to get the latest version.',httpStatus:409};
    }
    if(route==='issues/7')return {...latest,files:[],history:[]};
  });
  await action('go-to-due-issues');
  await expandDueIssue(find,7);
  const form=()=>find('[data-form="due-update"][data-id="7"]');
  const choices=()=>[...form().elements.status.options].filter(o=>!o.disabled).map(o=>o.value);
  const reasons=()=>[...form().querySelectorAll('[data-status-rule] p')].map(p=>p.textContent);
  // The reporter is also the assignee, so only Closed (not yet Fixed) is unavailable.
  assert.deepEqual(choices(),['Open','In progress',clarificationStatus,'Fixed']);
  assert.deepEqual(reasons(),[handoffMessages.closeWithoutFix]);
  assert.equal(form().elements.status.getAttribute('aria-describedby'),'status-rule-due-7');
  change(form().elements.status,'Open');
  form().requestSubmit();await delay(10);
  assert.match(find('[data-due-feedback]').textContent,/This issue changed/);
  // Reassigned meanwhile: the editor keeps the latest version and explains what is no longer available.
  assert.equal(form().dataset.version,'3');
  assert.deepEqual(choices(),['In progress']);
  assert.equal(form().elements.status.value,'In progress');
  assert.deepEqual(reasons(),[handoffMessages.assigneeOnly,handoffMessages.closeWithoutFix]);
});

test('all built-in work areas have labels in every supported language',()=>{
  for(const [language] of languages){
    for(const areas of projectTemplates.values()){
      for(const area of areas)assert.ok(hasTranslation(language,area),language+' / '+area);
    }
  }
});

test('Chinese work area labels round-trip through template changes, reset, save and issue reporting',async t=>{
  let workAreas=['General','Venue','Program','活动流程','Open','自定义'];
  const {action,find,change,submit,calls}=await app(t,'/?workspace=mobile',{...tester,role:'admin',locale:'zh-CN'},(route,method,body)=>{
    if(route==='workspaces/mobile/settings') return {name:'Mobile',areaSettings:{projectType:'Event planning',workAreas,revision:2}};
    if(route==='workspaces/mobile/work-areas'){
      workAreas=['General',...JSON.parse(body).workAreas];
      return {workAreas};
    }
    if(route==='work-areas') return {workAreas};
    if(route==='issues/1') return {...ticket,area:'Program',files:[],history:[]};
    if(route==='issues/2') return {...ticket,id:2,area:'活动流程',files:[],history:[]};
    if(route==='issues') return [ticket,{...ticket,id:2}];
  });
  await action('issue-1');
  const detailArea=()=>find('.properties > div:nth-child(3) span').textContent;
  assert.equal(detailArea(),'活动流程 (Program)');
  await action('dismiss');await action('issue-2');
  assert.equal(detailArea(),'活动流程');
  await action('dismiss');await action('workspace-settings');
  const fields=find('[data-form="work-areas"]').elements;
  assert.equal(fields.workAreas.value,'场地\nProgram\n活动流程\nOpen\n自定义');
  fields.workAreas.value+='\n餐饮';
  change(fields.typePreset,'Construction');
  assert.match(fields.workAreas.value,/结构工程/);
  change(fields.typePreset,'Event planning');
  assert.equal(fields.workAreas.value,'场地\nProgram\n活动流程\nOpen\n自定义\n餐饮');
  await submit();
  assert.deepEqual(workAreas,['General','Venue','Program','活动流程','Open','自定义','餐饮']);
  await action('workspace-settings');
  await action('reset-areas');
  const areas=find('[name=workAreas]');
  assert.equal(areas.value,'场地\n登记\n活动流程\n餐饮\n音响和灯光');
  areas.value=areas.value.replace('活动流程','日程安排');
  await submit();
  assert.deepEqual(JSON.parse(calls.at(-1).body).workAreas,['Venue','Registration','日程安排','Catering','Audio and lighting']);
  await action('new');
  const field=find('[name=area]');
  assert.equal(field.querySelector('[value="Audio and lighting"]').text,'音响和灯光');
  assert.equal(field.querySelector('[value="日程安排"]').text,'日程安排');
});

test('project settings let admins edit multiple assignment roles and retain custom roles', async t=>{
  const roster=[{id:1,name:'Dev',assignment_roles:['Tester','Release engineer']},{id:2,name:'Lee',assignment_roles:[]}];
  const {action,find,change,submit,calls}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},(route,method,body)=>{
    if(route==='workspaces/mobile/settings') return {name:'Mobile QA',members:roster};
    if(route==='workspaces/mobile/member-roles') return JSON.parse(body);
  });
  await action('workspace-settings');
  const form=find('[data-form="member-roles"]');
  assert.ok(form.querySelector('button').disabled);
  change(form.elements.member,'1');
  const testerRole=form.querySelector('[value="Tester"]');
  assert.ok(testerRole.checked);
  assert.equal(form.elements.custom_roles.value,'Release engineer');
  testerRole.checked=false;
  form.querySelector('[value="iOS developer"]').checked=true;
  await submit();
  assert.deepEqual(JSON.parse(calls.at(-1).body),{
    id:1,previous_roles:['Tester','Release engineer'],assignment_roles:['iOS developer','Release engineer'],
  });
  change(form.elements.member,'2');
  assert.equal(form.elements.custom_roles.value,'');
  change(form.elements.member,'1');
  assert.ok(form.querySelector('[value="iOS developer"]').checked);
  assert.ok(!testerRole.checked);
});

test('reporters request access in the named workspace without entering it',async t=>{
  const {action,find,submit,calls}=await app(t,'/login?workspace=mobile',null,route=>route==='register'?{pending:true}:undefined);
  assert.equal(find('[data-action=nav-workspaces]'),null);
  await action('register');
  for(const [name,value] of Object.entries({name:'Dev',email:'a@b.test',password:'test-only-password'}))find('[name='+name+']').value=value;
  await submit();
  assert.match(find('.form-intro').textContent,/approve/);
  assert.match(find('.form-intro').textContent,/already registered/);
  assert.equal(find('.auth-workspace b').textContent,'mobile');
  assert.ok(find('.auth-workspace [data-action="switch-workspace"]'));
  assert.equal(find('form').dataset.form,'login');
  assert.ok(calls.every(c=>c.workspace==='mobile'));
  assert.ok(!calls.some(c=>c.route==='issues'));
});

test('a request in a project that verifies email asks for no password and tells the requester to open the emailed link',async t=>{
  const {action,find,submit,calls}=await app(t,'/login?workspace=mobile',null,route=>route==='session'?{user:null,workspace:{name:'Mobile',code:'mobile'},requestEmailVerification:true}
    :route==='register'?{pending:true,verifyEmail:true}:undefined);
  await action('register');
  assert.equal(find('[name=password]'),null);
  for(const [name,value] of Object.entries({name:'Dev',email:'a@b.test'}))find('[name='+name+']').value=value;
  await submit();
  assert.deepEqual(JSON.parse(calls.find(call=>call.route==='register').body),{name:'Dev',email:'a@b.test'});
  assert.match(find('.form-intro').textContent,/verification link we emailed you within 24 hours/);
  assert.match(find('.form-intro').textContent,/already registered/);
});

test('report submission includes multiple files, shows Open even with an older Worker and returns directly to the issue list',async t=>{
  const {action,find,submit,drag,window,calls}=await app(t,'/?workspace=mobile',tester,(route,method)=>route==='issues' && method==='POST'?{...ticket,id:2,status:'New'}:undefined);
  await action('new');
  find('[name=title]').value='Example';find('[name=description]').value='Details';
  drag(find('.attachment-drop'),'drop',[new window.File(['a'],'one.txt'),new window.File(['b'],'two.txt')]);
  await submit();
  const request=calls.find(c=>c.route==='issues' && c.method==='POST');
  assert.deepEqual(request.body.getAll('files').map(f=>f.name),['one.txt','two.txt']);
  assert.equal(find('dialog').open,false);assert.match(find('.toast').textContent,/MOBILE-002 reported as Open/);
});

test('a video upload shows byte progress and saving feedback, and retains the selection after failure',async t=>{
  const result=deferred();
  const {action,find,window,drag,submit,getUpload}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='issues/1')return method==='GET'?{...ticket,status:'Fixed',history:[],files:[]}:result.promise;
  });
  await action('issue-1');
  const panel=find('.upload-progress'),bar=panel.querySelector('progress');
  assert.ok(panel.hidden);
  drag(find('.attachment-drop'),'drop',[new window.File(['frame'],'recording.mp4',{type:'video/mp4'})]);
  await submit();
  assert.equal(panel.hidden,false);
  const xhr=getUpload();
  xhr.upload.onprogress({lengthComputable:false});
  assert.equal(bar.hasAttribute('value'),false);
  xhr.upload.onprogress({lengthComputable:true,loaded:2,total:5});
  assert.equal(bar.value,40);assert.equal(panel.querySelector('[data-percent]').textContent,'40%');
  assert.ok(find('.attachment-list button').disabled);
  xhr.upload.onload();
  assert.equal(panel.querySelector('[role=status]').textContent,'Saving ticket…');
  assert.equal(bar.hasAttribute('value'),false);
  result.reject(Error('offline'));await settle();
  assert.ok(panel.hidden);assert.match(find('[data-form=update] .form-error').textContent,/Upload interrupted/);
  assert.equal(find('.attachment-list li span').textContent,'recording.mp4');
  assert.equal(find('.attachment-list button').disabled,false);
  assert.equal(find('form[data-form=update] button.primary').disabled,false);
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
  assert.deepEqual(JSON.parse(post.body),{name:values.name,code:'orders',projectType:defaultProjectType,admin:{name:values.adminName,email:values.adminEmail,password:values.adminPassword}});
  assert.equal(post.workspace,'uat');
  assert.ok(find('a[href="/projects/orders/login"]'));assert.ok(find('a[href="/projects/orders/admin"]'));
});

test('a project-admin sees only the project membership controls and approves a pending reporter',async t=>{
  const person={id:15,name:'Applicant',email:'applicant@example.invalid',role:'reporter',pending:true,blocked:false};
  const {action,find,calls,submit}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},(route,method)=>{
    if(route==='users')return [person];
    if(route==='users/15' && method==='PATCH'){person.pending=false;return {ok:true};}
  });
  assert.equal(find('[data-action="nav-workspaces"]'),null);
  await action('nav-users');assert.match(find('tbody').textContent,/Pending approval/);
  assert.equal(find('.storage'),null);
  assert.equal(find('.traffic'),null);
  assert.ok(!calls.some(c=>c.route==='admin/storage'||c.route==='admin/site-storage'||c.route==='admin/traffic-logs'));
  assert.ok(find('a[href="/projects/mobile/login"]'));
  await action('invite-reporters');
  assert.equal(find('[aria-label="Project sign-in link"]').value,'https://tracker.test/projects/mobile/login');
  await action('dismiss');
  await action('approve-15');
  const approval=calls.find(c=>c.route==='users/15');
  assert.equal(approval.workspace,'mobile');assert.deepEqual(JSON.parse(approval.body),{approve:true});
  assert.match(find('tbody').textContent,/Active/);assert.equal(find('[data-action="approve-15"]'),null);
  await action('nav-api');assert.match(find('.docs').textContent,/\/api\/v2\/login\?workspace=mobile/);
  await action('switch-workspace');find('[name=code]').value='bad/code';await submit();
  assert.match(find('.form-error').textContent,/valid workspace code/);
});

test('API access documents Knowledge endpoints, team defaults and valid JSON without reading private data',async t=>{
  const {action,find,calls}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {user:tester,knowledge:true,knowledgeSharing:true,knowledgeImport:true};
    if(route==='tokens')return [];
  });
  await action('nav-api');
  const docs=find('.docs .kb-api');
  assert.equal(docs.querySelector('summary').textContent,'Knowledge API');
  docs.querySelector('summary').click();
  assert.ok(docs.open);
  const routes=new Set([...docs.querySelectorAll('dt')].map(node=>node.textContent));
  for(const route of ['GET /api/knowledge','GET /api/knowledge/{id}','POST /api/knowledge','PATCH /api/knowledge/{id}',
    'GET /api/knowledge/{id}/versions','GET /api/knowledge/{id}/versions/{version}','GET /api/knowledge/{id}/issues',
    'GET /api/knowledge?issue=15','GET /api/knowledge/{id}/share','PATCH /api/knowledge/{id}/share',
    'GET /api/knowledge/{id}/comments','POST /api/knowledge/{id}/comments','DELETE /api/knowledge/{id}/comments/{commentId}',
    'GET /api/knowledge/{id}/comments?notification={notificationId}','GET /api/knowledge/notifications','PATCH /api/knowledge/notifications',
    'PATCH /api/knowledge/{id}/readership','PATCH /api/knowledge/{id}/labels','PATCH /api/knowledge/{id}/reactions',
    'POST /api/knowledge/resolve-share','POST /api/v2/shared-knowledge','POST /api/knowledge/import'])assert.ok(routes.has(route),route);
  const [page,links,access,batch]=[...docs.querySelectorAll('pre')].map(node=>node.textContent);
  assert.match(JSON.parse(page).body,/\(\?issue=15\)/);
  assert.match(links,/\(\?knowledge=[a-f0-9]{32}\)/);
  assert.match(links,/\(\?knowledge=all\)/);
  assert.deepEqual(access.split('\n').map(line=>JSON.parse(line).audience),['anyone','team']);
  assert.match(JSON.parse(batch).requestId,/^[a-f0-9]{32}$/);
  const examples=[...docs.querySelectorAll('dd code')].map(node=>node.textContent).filter(line=>line.startsWith('{')).map(line=>JSON.parse(line));
  const {anchor}=examples.find(example=>example.anchor);
  assert.deepEqual(anchor,{start:4,quote:'Issue 15'});
  assert.deepEqual(examples.filter(example=>example.id||example.through),[{id:42},{through:42}]);
  assert.match(docs.textContent,/New pages are team-only/);
  assert.match(docs.textContent,/shared=true/);
  assert.match(docs.textContent,/conversion runs in the browser/);
  assert.ok(!calls.some(call=>call.route.includes('knowledge')));
});

test('a reporter creates a named token with a custom expiry date and revokes it from API access',async t=>{
  const existing={id:11,name:'CI smoke tests',last_used:new Date(2026,11,17,12).getTime(),created:Date.now()-86400000,expires:Date.now()+7*86400000};
  const created={id:12,name:'Release assistant',created:Date.now(),expires:Date.now()+30*86400000,access_token:'b'.repeat(64)};
  let tokens=[existing];
  const {action,find,change,submit,calls}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='tokens'&&method==='GET')return tokens;
    if(route==='tokens'&&method==='POST'){tokens=[created,...tokens];return created;}
    if(route==='tokens/12'&&method==='DELETE'){tokens=tokens.filter(token=>token.id!==12);return {ok:true};}
  });
  await action('nav-api');
  assert.match(find('.token-list').textContent,/CI smoke tests.*Last used Dec 17, 2026/);
  await action('create-api-token');
  assert.equal(find('[name=validity_days]').disabled,false);
  assert.equal(find('[name=expiry_date]').disabled,true);
  assert.equal(find('[data-token-date]').classList.contains('is-disabled'),true);
  assert.equal(find('[data-token-date]').getAttribute('aria-disabled'),'true');
  find('[name=name]').value='Release assistant';
  change(find('#token-expiry-mode'),'date');
  assert.equal(find('[name=validity_days]').disabled,true);
  assert.equal(find('[data-token-validity]').classList.contains('is-disabled'),true);
  assert.equal(find('[data-token-validity]').getAttribute('aria-disabled'),'true');
  assert.equal(find('[name=expiry_date]').disabled,false);
  assert.equal(find('[data-token-date]').classList.contains('is-disabled'),false);
  assert.equal(find('[data-token-date]').getAttribute('aria-disabled'),'false');
  find('[name=expiry_date]').value='2027-01-31';
  await submit();
  assert.equal(find('[aria-label="New API access token"]').value,created.access_token);
  const create=calls.find(call=>call.route==='tokens'&&call.method==='POST');
  assert.deepEqual(JSON.parse(create.body),{name:'Release assistant',expiry_date:'2027-01-31'});
  await action('dismiss');assert.match(find('.token-list').textContent,/Release assistant/);
  assert.match(find('.token-row').textContent,/Last used: Not recorded/);
  await action('revoke-token-12');await submit();
  assert.ok(calls.some(call=>call.route==='tokens/12'&&call.method==='DELETE'));
  assert.doesNotMatch(find('.token-list').textContent,/Release assistant/);
});

test('named API token management localizes labels, dates, guidance and revocation while preserving names',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['ja']}));
  const token={id:11,name:'Release assistant',created:Date.now()-86400000,expires:Date.now()+7*86400000};
  const {action,find}=await app(t,'/?workspace=mobile',tester,route=>route==='tokens'?[token]:undefined);
  await action('nav-api');
  assert.equal(find('.token-manager h2').textContent,'API アクセストークン');
  assert.match(find('.token-manager .panel-head p').textContent,/Mobile <QA>.*シークレットは作成時に一度だけ表示/);
  assert.match(find('.token-row').textContent,/Release assistant.*作成日:.*最終使用日: 記録なし.*有効期限:/);
  assert.equal(find('[data-action="create-api-token"]').textContent.trim(),'トークンを作成');
  assert.equal(find('[data-action="revoke-token-11"]').textContent,'無効化');

  await action('create-api-token');
  assert.equal(find('#dialog-title').textContent,'API アクセストークンを作成');
  assert.equal(find('[name=name]').closest('label').childNodes[0].textContent,'トークン名');
  assert.equal(find('[name=name]').placeholder,'例: リリースアシスタント');
  assert.equal(find('[name=expiryMode]').closest('label').childNodes[0].textContent,'有効期限の指定方法');
  assert.equal(find('[name=validity_days]').options[0].textContent,'1 日');
  assert.match(find('dialog').textContent,/アカウントのブロック.*すべての場所からサインアウト/);
  await action('dismiss');

  await action('revoke-token-11');
  assert.equal(find('#dialog-title').textContent,'API アクセストークンを無効化しますか？');
  assert.match(find('dialog').textContent,/Release assistant.*直ちに機能しなくなります/);
  assert.equal(find('dialog button.primary').textContent,'トークンを無効化');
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

test('the first project admin can confirm promotions for four active reporters',async t=>{
  const lead={...tester,role:'admin'};
  const people=[lead,
    {id:2,name:'Morgan',role:'reporter'}, {id:3,name:'Sam',role:'reporter'},
    {id:4,name:'Pending tester',role:'reporter',pending:1},{id:5,name:'Blocked tester',role:'reporter',blocked:1},
    {id:6,name:'Taylor',role:'reporter'},{id:7,name:'Casey',role:'reporter'},{id:8,name:'Lee',role:'reporter'}];
  const {action,submit,find,calls}=await app(t,'/?workspace=mobile',lead,(route,method)=>{
    if(route==='users')return people;
    const promotion=route.match(/^users\/(\d+)\/promote$/);
    if(promotion && method==='POST'){people.find(u=>u.id===Number(promotion[1])).role='admin';return {ok:true};}
  });
  await action('nav-users');assert.match(find('.admin-seat-count').textContent,/1 of 5/);
  assert.equal(find('.profile small').textContent,'project-admin');
  assert.equal(find('tbody tr td:nth-child(3)').textContent,'project-admin');
  assert.equal(find('[data-action="promote-4"]'),null);assert.equal(find('[data-action="promote-5"]'),null);
  await action('promote-2');assert.match(find('dialog').textContent,/Morgan.*Mobile <QA>/);
  assert.equal(find('dialog button.primary').textContent,'Make project-admin');
  await action('dismiss');assert.ok(!calls.some(c=>c.route.endsWith('/promote')));
  await action('promote-2');await submit();assert.match(find('.admin-seat-count').textContent,/2 of 5/);
  await action('promote-3');await submit();assert.match(find('.admin-seat-count').textContent,/3 of 5/);
  await action('promote-6');await submit();assert.match(find('.admin-seat-count').textContent,/4 of 5/);
  await action('promote-7');await submit();assert.match(find('.admin-seat-count').textContent,/5 of 5/);
  assert.equal(find('[data-action^="promote-"]'),null);
  assert.ok(calls.filter(c=>c.route.endsWith('/promote')).every(c=>c.workspace==='mobile'&&c.method==='POST'));
  // The first administrator hands over instead, which the other person must accept.
  assert.equal(find('[data-action^="transfer-"]'),null);
  assert.ok(find('[data-action="handover-8"]'));assert.equal(find('[data-action="handover-1"]'),null);
});

test('UAT /admin shows the slots and role actions for existing reporters',async t=>{
  const owner={...tester,id:15,role:'admin',workspace:'uat'};
  const people=[{...tester,id:2,workspace:'uat'},owner,{...tester,id:16,workspace:'uat'}];
  const {action,submit,find,calls}=await app(t,'/admin',owner,(route,method)=>{
    if(route==='users')return people;
    // A previously deployed API can still return the old spelling.
    if(route==='users/2/promote'){people[0].role='sub-admin';return {ok:true};}
    if(route==='users/2' && method==='PATCH'){people[0].role='reporter';return {ok:true};}
  });
  assert.ok(find('[data-action="nav-workspaces"]'));
  assert.equal(find('main section'),find('.member-list'));
  assert.match(find('.member-list').textContent,/1 of 5/);assert.match(find('.member-list').textContent,/Site owner/);
  assert.equal(find('[data-action="promote-2"]').textContent,'Make project-admin');assert.ok(find('[data-action="promote-16"]'));
  assert.ok(find('[data-action="member-password-2"]'));assert.ok(find('[data-action="member-password-16"]'));
  assert.equal(find('[data-action="member-password-15"]'),null);
  await action('promote-2');await submit();
  assert.match(find('.member-list').textContent,/2 of 5/);
  assert.equal(find('tbody tr td:nth-child(3)').textContent,'project-admin');
  assert.ok(find('[data-action="promote-16"]'));assert.equal(find('[data-action="demote-15"]'),null);
  await action('demote-2');await submit();
  assert.ok(calls.some(c=>c.route==='users/2'&&c.method==='PATCH'&&JSON.parse(c.body).role==='reporter'));
  assert.match(find('.member-list').textContent,/1 of 5/);
});

test('a UAT project-admin can open User management and export statistics without seeing owner controls',async t=>{
  const delegated={...tester,id:2,role:'project-admin',workspace:'uat'};
  const policy={minLength:14,requireUpper:true,requireLower:true,requireNumber:true,requireSymbol:true};
  const people=[delegated,{id:9,role:'admin',name:'Owner',email:'owner@example.invalid'},
    {id:10,role:'reporter',name:'Reporter',email:'reporter@example.invalid'},
    {id:11,role:'project-admin',name:'Peer admin',email:'peer@example.invalid'}];
  const {find,action,submit,calls}=await app(t,'/admin',delegated,(route,method)=>{
    if(route==='session')return {user:delegated,workspace:{name:'UAT workspace',code:'uat'},passwordPolicy:policy};
    if(route==='users')return people;
    if(route==='users/10' && method==='PATCH')return {ok:true};
  });
  assert.match(find('h1').textContent,/User management/);
  assert.equal(find('.profile small').textContent,'project-admin');
  assert.match(find('.member-list').textContent,/3 of 5/);
  assert.ok(find('[data-action="export-stats"]'));
  for(const selector of ['[data-action="nav-workspaces"]','[data-action^="promote-"]','[data-action^="demote-"]','[data-action="block-9"]'])
    assert.equal(find(selector),null);
  assert.equal(find('[data-action="member-password-2"]'),null);
  assert.equal(find('[data-action^="member-sessions-"]'),null);
  assert.equal(find('[data-action="member-password-9"]'),null);
  assert.ok(find('[data-action="member-password-10"]'));
  assert.ok(find('[data-action="member-password-11"]'));
  await action('member-password-10');
  assert.match(find('dialog').textContent,/Reporter.*UAT workspace/);
  assert.equal(find('[name=password]').minLength,14);
  assert.match(find('.password-help').textContent,/uppercase, lowercase, number, symbol/);
  find('[name=password]').value='New-reporter-password-1!';await submit();
  const reset=calls.find(c=>c.route==='users/10'&&c.method==='PATCH');
  assert.deepEqual(JSON.parse(reset.body),{password:'New-reporter-password-1!'});
});

test('an additional project admin cannot offer promotion, or a password reset for the first admin',async t=>{
  const second={...tester,id:2,role:'admin'};
  const {action,find}=await app(t,'/?workspace=mobile',second,route=>route==='users'
    ?[second,{id:1,role:'admin',name:'First'},{id:3,role:'reporter',name:'Reporter'},{id:4,role:'admin',name:'Peer'}]:undefined);
  await action('nav-users');assert.match(find('.admin-seat-count').textContent,/3 of 5/);
  assert.equal(find('[data-action^="promote-"]'),null);
  assert.equal(find('[data-action="member-password-1"]'),null);
  assert.ok(find('[data-action="member-password-3"]'));assert.ok(find('[data-action="member-password-4"]'));
});

test('an additional project admin can transfer their role to an active reporter',async t=>{
  const second={...tester,id:2,role:'admin'};
  const people=[second,{id:1,role:'admin',name:'First'},{id:6,role:'reporter',name:'Taylor'},
    {id:7,role:'reporter',name:'Pending tester',pending:1},{id:8,role:'reporter',name:'Blocked tester',blocked:1}];
  const {action,submit,find,calls}=await app(t,'/?workspace=mobile',second,(route,method)=>{
    if(route==='users')return people;
    if(route==='users/6/transfer' && method==='POST')return {ok:true};
  });
  await action('nav-users');
  assert.equal(find('[data-action="transfer-7"]'),null);
  assert.equal(find('[data-action="transfer-8"]'),null);
  await action('transfer-6');
  assert.match(find('dialog').textContent,/Mobile <QA>.*Taylor/);
  await action('dismiss');assert.ok(!calls.some(c=>c.route.endsWith('/transfer')));
  await action('transfer-6');await submit();
  assert.ok(!calls.some(c=>c.route.endsWith('/transfer')));
  assert.match(find('dialog').textContent,/Mobile <QA>.*Taylor/);
  assert.match(find('dialog').textContent,/Clicking “Transfer my admin role” will log you out immediately.*sign in again.*still have access to User management.*no longer have administrator privileges/);
  assert.equal(find('form[data-form="transfer"] .primary').textContent,'Transfer my admin role');
  await action('dismiss');
  assert.ok(!calls.some(c=>c.route.endsWith('/transfer')));
  await action('transfer-6');
  assert.equal(find('form[data-form="review-transfer"] .primary').textContent,'Continue');
  await submit();
  await submit();
  assert.equal(calls.filter(c=>c.route.endsWith('/transfer')).length,1);
  assert.ok(calls.some(c=>c.route==='users/6/transfer' && c.method==='POST' && c.workspace==='mobile'));
  assert.ok(find('form[data-form="login"]'));
});

test('the first administrator asks an active member to take over and can cancel the request',async t=>{
  const lead={...tester,id:20,role:'admin'};
  // After an earlier handover the first administrator need not have the lowest ID.
  const people=[{...lead,firstAdmin:true},{id:3,role:'admin',name:'Original'},{id:6,role:'reporter',name:'Taylor <QA>'},
    {id:7,role:'reporter',name:'Pending tester',pending:1},{id:8,role:'reporter',name:'Blocked tester',blocked:1}];
  const {action,submit,find,calls}=await app(t,'/?workspace=mobile',lead,(route,method)=>{
    if(route==='users')return people;
    if(route==='users/6/handover'){
      if(method==='POST')people[2].handoverExpires=Date.now()+604800000;else delete people[2].handoverExpires;
      return {ok:true};
    }
  });
  await action('nav-users');
  assert.match(find('tbody tr td:nth-child(3)').textContent,/First project administrator/);
  for(const id of [20,7,8])assert.equal(find('[data-action="handover-'+id+'"]'),null);
  assert.ok(find('[data-action="handover-3"]'));assert.ok(find('[data-action="promote-6"]'));
  await action('handover-6');
  assert.match(find('dialog').textContent,/Ask Taylor <QA> to become the first project administrator of Mobile <QA>/);
  assert.match(find('dialog').textContent,/Nothing changes until they accept/);
  await action('dismiss');assert.ok(!calls.some(c=>c.route.endsWith('/handover')));
  await action('handover-6');await submit();
  assert.ok(calls.some(c=>c.route==='users/6/handover'&&c.method==='POST'&&c.workspace==='mobile'));
  assert.match(find('.member-list').textContent,/Awaiting handover acceptance/);
  assert.equal(find('[data-action^="handover-"]'),null);
  await action('cancel-handover-6');
  assert.ok(calls.some(c=>c.route==='users/6/handover'&&c.method==='DELETE'));
  assert.ok(find('[data-action="handover-6"]'));
});

for(const signInRequired of [true,false])test('a member asked to take over can review and accept the role'+(signInRequired?', then signs in again':' without signing in again'),async t=>{
  const member={...tester,id:6,role:signInRequired?'reporter':'admin'};
  let accepted=false;
  const {action,submit,find,calls}=await app(t,'/?workspace=mobile',member,(route,method)=>{
    if(route==='session')return {user:member,workspace:{name:'Mobile',code:'mobile'},...(accepted?{firstAdmin:true}:{adminHandover:{name:'Lead <QA>',expires:Date.now()+60000}})};
    if(route==='users')return [{...member,firstAdmin:accepted}];
    if(route==='admin-handover/accept'&&method==='POST'){accepted=true;return {ok:true,signInRequired};}
  });
  assert.match(find('.handover-notice').textContent,/take over from Lead <QA>/);
  await action('review-handover');
  assert.match(find('dialog').textContent,/Lead <QA> becomes a reporter and you take their place/);
  assert.equal(/You will need to sign in again/.test(find('dialog').textContent),signInRequired);
  await submit();
  assert.equal(calls.filter(c=>c.route==='admin-handover/accept').length,1);
  assert.equal(find('.handover-notice'),null);
  assert.match(find('.toast').textContent,/You are now the first project administrator/);
  assert.equal(Boolean(find('form[data-form="admin"]')),signInRequired);
  assert.equal(Boolean(find('.member-list')),!signInRequired);
});

test('a member can decline a handover, and an expired request is not shown',async t=>{
  const session=expires=>route=>route==='session'?{user:tester,workspace:{name:'Mobile',code:'mobile'},adminHandover:{name:'Lead',expires}}
    :route==='admin-handover/decline'?{ok:true}:undefined;
  const {action,find,calls}=await app(t,'/?workspace=mobile',tester,session(Date.now()+60000));
  await action('review-handover');await action('decline-handover');
  assert.ok(calls.some(c=>c.route==='admin-handover/decline'&&c.method==='POST'));
  assert.equal(find('.handover-notice'),null);assert.equal(find('dialog').open,false);
  const expired=await app(t,'/?workspace=mobile',tester,session(Date.now()-1));
  assert.equal(expired.find('.handover-notice'),null);
});

test('a member leaves a project with their password, and the first administrator must hand over first',async t=>{
  const {action,submit,find,calls}=await app(t,'/?workspace=mobile',tester,(route,method)=>
    route==='account/leave'&&method==='POST'?{ok:true}:undefined);
  await action('account-security');await action('leave-project');
  assert.match(find('dialog').textContent,/Leave Mobile <QA>\?.*cannot rejoin with this email address/s);
  assert.ok(!calls.some(c=>c.route==='account/leave'));
  find('[name=currentPassword]').value='member-password';await submit();
  assert.deepEqual(JSON.parse(calls.find(c=>c.route==='account/leave').body),{currentPassword:'member-password'});
  assert.ok(find('form[data-form="login"]'));
  assert.equal(find('.toast').textContent,'You have left the project.');
  const lead={...tester,role:'admin'};
  const first=await app(t,'/?workspace=mobile',lead,route=>route==='session'?{user:lead,workspace:{name:'Mobile',code:'mobile'},firstAdmin:true}:undefined);
  await first.action('account-security');await first.action('leave-project');
  assert.match(first.find('dialog').textContent,/first hand over the first admin role/);
  assert.equal(first.find('dialog form'),null);
  const owner=await app(t,'/',{...tester,role:'admin',workspace:'uat'});
  await owner.action('account-security');
  assert.equal(owner.find('[data-action="leave-project"]'),null);
});

test('the owner can return an additional admin to reporter to free a full slot',async t=>{
  const directory='workspaces/web/admins';
  let admins=[{id:5,name:'Additional',blocked:true},{id:2,name:'First'},{id:9,name:'Third'},{id:10,name:'Fourth'},{id:11,name:'Fifth'}];
  const {action,submit,find,calls}=await app(t,'/',{...tester,role:'admin',workspace:'uat'},(route,method)=>{
    if(route==='workspaces')return [{code:'web',name:'Web project'}];
    if(route==='workspaces/web/settings')return {minLength:10,requireUpper:false,requireLower:false,requireNumber:false,requireSymbol:false};
    if(route===directory)return admins;
    if(route===directory+'/5' && method==='PATCH'){admins=admins.filter(u=>u.id!==5);return {ok:true};}
  });
  await action('nav-workspaces');await action('admins-web');
  assert.equal(find('[data-action="admin-demote-2"]'),null);
  assert.equal(find('[data-action="add-project-admin"]'),null);
  await action('admin-demote-5');assert.equal(find('dialog [name=password]'),null);
  await submit();assert.ok(calls.some(c=>c.method==='PATCH'&&JSON.parse(c.body).role==='reporter'));
  assert.ok(find('[data-action="add-project-admin"]'));
});

test('owner can manage project administrators from the directory',async t=>{
  const endpoint='workspaces/web/admins';
  const admin={name:'Lead',email:'lead@example.invalid',id:42,blocked:false};
  const {action,submit,find,calls}=await app(t,'/',{...tester,role:'admin',workspace:'uat'},(route,method)=>{
    if(route==='workspaces')return [{code:'web',name:'Web project'}];
    if(route==='workspaces/web/settings')return {minLength:10,requireUpper:false,requireLower:false,requireNumber:false,requireSymbol:false};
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
    assert.equal(find('form[data-form=update] button.primary').disabled,true);
    assert.equal(find('[data-evidence]').hidden,false);assert.equal(find('[name=comment]').required,false);
    drag(find('.attachment-drop'),'drop',[new window.File(['proof'],'proof.log')]);
    assert.equal(find('form[data-form=update] button.primary').disabled,false);
    await submit();
    assert.equal(calls.at(-1).body.get('status'),status);
    assert.equal(calls.at(-1).body.get('files').name,'proof.log');
    change(find('[name=status]'),'Open');await submit();
    assert.deepEqual(JSON.parse(calls.at(-1).body),{status:'Open',version:1});
  });
}

test('ticket shows the workspace name and scoped media, and resolution controls enforce a fix comment and retain evidence on retry',async t=>{
  const files=[['p','proof.png','image/png'],['v','clip.mp4','video/mp4'],['d','notes.txt','application/octet-stream']].map(([id,name,type])=>({id,name,type,event_version:1}));
  const activityAt=new Date(2026,10,19,4,5).getTime();
  let saved=false;
  const {action,find,window,drag,submit,change,calls}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route!=='issues/1')return;
    if(method==='PATCH')return saved?{ok:true}:{error:'Try again'};
    return {...ticket,files,history:[{version:1,actor:'Dev',status:'New',created:activityAt},{version:2,kind:'evidence',actor:'Dev',status:'Closed',created:2}]};
  });
  await action('issue-1');
  assert.equal(find('#dialog-title').textContent,'MOBILE-001 · Mobile <QA>');
  assert.equal(find('#dialog-title').children.length,0);
  assert.match(find('.media img').src,/\/api\/v2\/files\/p\/thumbnail\?workspace=mobile/);
  assert.match(find('.media video').src,/\/api\/v2\/files\/v\?workspace=mobile/);
  for(const tag of ['img','video']){
    const opener=find('.media '+tag).closest('button');
    opener.click();
    const viewer=find('.attachment-viewer[open]');
    assert.equal(viewer.querySelector(tag).src,opener.querySelector(tag).src.replace('/thumbnail?', '?'));
    assert.equal(viewer.querySelector('h2').textContent,opener.textContent);
    if(tag==='img')viewer.querySelector('[autofocus]').click();
    else viewer.dispatchEvent(new window.Event('cancel',{cancelable:true}));
    assert.ok(find('#modal').open);
    assert.equal(viewer.isConnected,false);
    assert.equal(window.document.activeElement,opener);
    await settle();
  }
  assert.ok(find('.media a[download]'));assert.match(find('.history').textContent,/3 attachments/);
  assert.match(find('.history').textContent,/added resolution evidence/);
  assert.equal(find('.history').getAttribute('role'),'region');
  assert.equal(find('.history').getAttribute('aria-labelledby'),'activity-history-title');
  assert.equal(find('.history').tabIndex,0);
  assert.equal(window.getComputedStyle(find('.history')).maxHeight,'min(35dvh,320px)');
  assert.equal(window.getComputedStyle(find('.history')).overflowY,'auto');
  assert.equal(window.getComputedStyle(find('.history')).overscrollBehavior,'contain auto');
  assert.equal(window.getComputedStyle(find('#modal')).overscrollBehaviorY,'contain');
  assert.equal(find('.history-time').textContent,'Nov 19 · 04:05');
  const select=find('[name=status]'),note=find('[name=comment]'),panel=find('[data-evidence]');
  const save=find('form[data-form=update] button.primary');
  assert.equal(save.disabled,true);
  await submit();assert.equal(calls.filter(c=>c.method==='PATCH').length,0);assert.equal(save.disabled,true);
  assert.ok(panel.hidden);change(select,'Fixed');assert.ok(!panel.hidden && note.required);
  assert.equal(save.disabled,false);
  await submit();assert.equal(calls.filter(c=>c.method==='PATCH').length,0);
  note.value='   ';await submit();assert.match(find('[data-form=update] .form-error').textContent,/Explain/);
  const fixBuild=find('[name=fixed_in_build_version]');
  assert.ok(!fixBuild.disabled&&!fixBuild.required);
  fixBuild.value='2.1 (25)';
  note.value='Corrected validation';
  drag(find('.attachment-drop'),'drop',[new window.File(['trace'],'trace.log')]);
  change(select,'Open');assert.ok(panel.hidden && note.disabled);
  change(select,'Closed');assert.ok(!panel.hidden && !note.disabled && !note.required);
  change(select,'Fixed');await submit();
  const request=calls.find(c=>c.method==='PATCH');
  assert.equal(request.workspace,'mobile');assert.equal(request.body.get('version'),'1');
  assert.equal(request.body.get('fixed_in_build_version'),'2.1 (25)');
  assert.equal(request.body.get('comment'),'Corrected validation');
  assert.equal(request.body.get('files').name,'trace.log');assert.match(find('[data-form=update] .form-error').textContent,/Try again/);
  saved=true;await submit();assert.match(find('.toast').textContent,/Status saved/);
  assert.equal(find('dialog').open,false);
});

test('members can reassign and unassign from issue details, refreshing history, list and handoff rules',async t=>{
  const ui=await handoffApp(t,tester,true,(route,method,body)=>{
    if(route==='assignees')return [{...tester,assignment_roles:['Backend developer']}];
    if(route==='issues/4')return {...handoffIssues[3],assignee_id:8,assignee:'Former <QA>',files:[],history:[]};
    if(route==='issues/4/triage'){
      const {assignee_id,version}=JSON.parse(body);
      return {...handoffIssues[3],assignee_id,assignee:assignee_id?tester.name:null,version:version+1,
        historyEntry:{kind:'triage',actor:'Dev',version:version+1,status:'Open',created:2,comment:'Assignee changed'}};
    }
  });
  const {find,action,change,calls}=ui;
  await action('nav-issues');await action('issue-4');
  const picker=()=>find('dialog [name=assignee_id]'), save=()=>find('[data-form=update] .primary');
  const updates=find('dialog .history + .issue-updates');
  assert.equal(updates,picker().form);
  assert.equal(picker().form,find('dialog [name=status]').form);
  assert.equal(updates.querySelectorAll('button.primary').length,1);
  assert.equal(save().textContent,'Save changes');
  assert.equal(find('dialog .properties select'),null);
  assert.match(find('dialog .properties').textContent,/Former <QA>/);
  assert.equal(picker().value,'8');
  assert.deepEqual([...picker().options].map(o=>o.text),['Not assigned','Dev · Backend developer','Former <QA>']);
  assert.ok(save().disabled);
  assert.deepEqual(statusChoices(find),['Open']);
  change(picker(),'1');
  assert.equal(save().disabled,false);
  save().click();await settle();
  assert.equal(picker().value,'1');
  assert.equal(find('dialog .properties > div:nth-child(2) span').textContent,'Dev');
  assert.ok(save().disabled);
  assert.match(find('.history').textContent,/Assignee changed/);
  assert.equal(find('main [data-action=issue-4]').closest('tr').cells[4].textContent,'Dev');
  assert.deepEqual(statusChoices(find),['Open','In progress',clarificationStatus,'Fixed']);
  change(picker(),'');
  await keyboard(ui)('Enter',{ctrlKey:true},picker());
  assert.equal(picker().value,'');
  assert.deepEqual(statusChoices(find),['Open']);
  assert.deepEqual(calls.filter(c=>c.method==='PATCH').map(c=>JSON.parse(c.body)),[
    {version:1,assignee_id:1},{version:2,assignee_id:null},
  ]);
});

test('one save takes ownership and starts work under the handoff rule',async t=>{
  const {find,action,change,calls}=await handoffApp(t,tester,true,route=>{
    if(route==='assignees')return [tester];
    if(route==='issues/4/update')return {...handoffIssues[3],assignee_id:1,assignee:'Dev',status:'In progress',version:3};
  });
  await action('nav-issues');await action('issue-4');
  const save=find('[data-form=update] .primary');
  const select=find('dialog [name=assignee_id]');
  change(select,'1');
  assert.ok(statusChoices(find).includes('In progress'));
  change(select,'');
  assert.equal(save.disabled,true);
  change(select,'1');
  change(find('dialog [name=status]'),'In progress');
  save.click();await settle();
  assert.deepEqual(calls.filter(c=>c.method==='PATCH').map(c=>[c.route,JSON.parse(c.body)]),[
    ['issues/4/update',{version:1,assignee_id:1,status:'In progress'}],
  ]);
  assert.equal(find('dialog').open,false);
});

test('one save can update the fix build when taking ownership of a fixed issue',async t=>{
  const {find,action,change,submit,calls}=await handoffApp(t,tester,true,route=>{
    if(route==='assignees')return [tester];
    if(route==='issues/5/update')return {...handoffIssues[4],assignee_id:1,assignee:'Dev',fixed_in_build_version:'42',version:3};
  });
  await action('nav-issues');await action('issue-5');
  const build=find('[name=fixed_in_build_version]');
  assert.equal(build.readOnly,true);
  change(find('[name=assignee_id]'),'1');
  assert.equal(build.readOnly,false);
  build.value='42';
  await submit();
  assert.deepEqual(calls.filter(c=>c.method==='PATCH').map(c=>[c.route,JSON.parse(c.body)]),[
    ['issues/5/update',{version:1,assignee_id:1,status:'Fixed',fixed_in_build_version:'42'}],
  ]);
});

test('saving just the assignment preserves a hidden fix draft without sending it',async t=>{
  const {find,change,window,drag,submit,calls}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='assignees')return [tester];
    if(route==='issues/1')return {...ticket,files:[],history:[]};
    if(route==='issues/1/triage')return {...ticket,assignee_id:1,assignee:'Dev',version:2,
      historyEntry:{kind:'triage',actor:'Dev',version:2,created:2,status:'Open'}};
  });
  change(find('[name=status]'),'Fixed');
  find('[name=comment]').value='Still investigating';
  drag(find('.attachment-drop'),'drop',[new window.File(['log'],'log.txt')]);
  change(find('[name=status]'),'Open');
  change(find('[name=assignee_id]'),'1');
  await submit();
  assert.deepEqual(calls.filter(c=>c.method==='PATCH').map(c=>JSON.parse(c.body)),[{version:1,assignee_id:1}]);
  assert.equal(find('[data-form=update] .primary').disabled,true);
  change(find('[name=status]'),'Fixed');
  assert.equal(find('[name=comment]').value,'Still investigating');
  assert.match(find('.attachment-list').textContent,/log.txt/);
});

test('a combined save keeps both edits, fix details and evidence after a conflict',async t=>{
  let version=1;
  const {find,change,window,drag,submit,calls}=await app(t,'/?issue=1&workspace=mobile',tester,(route,method)=>{
    if(route==='assignees')return [tester];
    if(route==='issues/1'&&method==='GET')return {...ticket,version,files:[],history:[]};
    if(route==='issues/1/update'){
      if(version===1)return {error:'Issue changed',httpStatus:409};
      return {...ticket,assignee_id:1,assignee:'Dev',status:'Fixed',version:4};
    }
  });
  change(find('[name=status]'),'Fixed');
  find('[name=comment]').value='Keep this fix';
  find('[name=fixed_in_build_version]').value='42';
  drag(find('.attachment-drop'),'drop',[new window.File(['log'],'log.txt')]);
  change(find('[name=assignee_id]'),'1');
  window.confirm=()=>false;
  await submit();
  assert.equal(find('[data-form=update] .primary').disabled,false);
  version=2;
  find('[data-form=update] [data-action=issue-1]').click();await settle();
  assert.equal(find('[name=assignee_id]').value,'1');
  assert.equal(find('[name=status]').value,'Fixed');
  assert.equal(find('[name=comment]').value,'Keep this fix');
  await submit();
  const writes=calls.filter(c=>c.method==='PATCH');
  assert.equal(writes.length,2);
  for(const [index,{route,body}] of writes.entries()){
    assert.equal(route,'issues/1/update');
    assert.equal(body.get('version'),String(index+1));
    assert.equal(body.get('assignee_id'),'1');
    assert.equal(body.get('status'),'Fixed');
    assert.equal(body.get('files').name,'log.txt');
    assert.equal(body.get('comment'),'Keep this fix');
    assert.equal(body.get('fixed_in_build_version'),'42');
  }
  assert.equal(find('dialog').open,false);
});

test('a failed roster load leaves the issue usable and can be retried in place',async t=>{
  let failed=true;
  const {find}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='assignees')return failed?{error:'Try again'}:[tester];
    if(route==='issues/1')return {...ticket,assignee:'Dev',assignee_id:1,files:[],history:[]};
  });
  assert.ok(find('[name=assignee_id]').disabled);
  assert.equal(find('[name=assignee_id] option').text,'Dev');
  assert.equal(find('[name=status]').disabled,false);
  failed=false;
  find('[data-assignment-error] button').click();await settle();
  assert.equal(find('[name=assignee_id]').disabled,false);
  assert.equal(find('[name=assignee_id]').value,'1');
});

test('members can edit issues they did not report, reload after conflicts, and post Markdown comments',async t=>{
  let version=1, note='', conflict=true;
  const eligible={id:9,name:'Alex <QA>'};
  const {action,find,submit,calls,window}=await app(t,'/?issue=1&workspace=mobile',tester,(route,method,body)=>{
    if(route==='assignees') return [eligible];
    if(route==='issues/1') return {...ticket,reporter_id:8,version,assignee_id:null,files:[],history:note?[{kind:'comment',comment:note,actor:'Dev',status:'Open',version,created:1}]:[]};
    if(route==='issues/1/triage'){
      const data=JSON.parse(body);
      if(conflict){conflict=false;version++;return {error:'Issue changed',httpStatus:409};}
      assert.equal(data.version,version);
      // Only the reporter or an administrator changes the title and description.
      assert.equal(Object.hasOwn(data,'title'),false);
      assert.equal(Object.hasOwn(data,'description'),false);
      assert.equal(data.area,'Custom mobile area');
      assert.equal(data.due_date,'2028-02-29');
      assert.equal(data.priority,'Low');
      assert.equal(Object.hasOwn(data,'assignee_id'),false);version++;return {ok:true};
    }
    if(route==='issues/1/comments'){const data=JSON.parse(body);assert.equal(data.version,version);note=data.comment;version++;return {ok:true};}
  });
  assert.deepEqual([...find('[name=assignee_id]').options].map(o=>o.textContent),['Not assigned',eligible.name]);
  await action('triage');
  assert.equal(find('[name=assignee_id]'),null);
  await submit();assert.match(find('.form-error').textContent,/Reload issue/);
  find('.form-error button').click();await settle();
  await action('triage');
  assert.equal(find('[name=title]'),null);
  assert.equal(find('[name=description]'),null);
  find('[name=priority]').value='Low';
  find('[name=due_date]').value='2028-02-29';
  const area=find('[name=area]');
  assert.equal(area.value,ticket.area);
  area.value='';
  area.dispatchEvent(new window.Event('change',{bubbles:true}));
  find('[name=custom_area]').value='Custom mobile area';
  await submit();
  assert.equal(find('[name=assignee_id]').value,'');
  await action('comment');find('[name=comment]').value='**See** <b>notes</b>';await submit();
  assert.equal(find('.fix-note').textContent,'See <b>notes</b>');
  assert.equal(find('.fix-note strong').textContent,'See');
  assert.equal(find('.fix-note b'),null);
  await action('share-issue');
  assert.ok(find('dialog').classList.contains('share-modal'));
  assert.match(find('.share-intro').textContent,/Mobile <QA>/);
  assert.ok(find('[data-action="copy-issue-link"] .icon'));
  const url=new URL(find('[aria-label="Issue link"]').value);
  assert.equal(url.searchParams.get('issue'),'1');assert.equal(url.searchParams.get('workspace'),'mobile');
  assert.ok(calls.every(c=>c.workspace==='mobile'));
});

test('the reporter can edit the title and description, and only changed text is sent',async t=>{
  const sent=[];
  const {action,find,submit}=await app(t,'/?issue=1&workspace=mobile',tester,(route,method,body)=>{
    if(route==='assignees') return [];
    if(route==='issues/1') return {...ticket,description:'**Save**\r\nTry again',files:[],history:[]};
    if(route==='issues/1/triage'){sent.push(JSON.parse(body));return {...ticket,version:ticket.version+1};}
  });
  await action('triage');
  assert.equal(find('[name=title]').value,ticket.title);
  assert.equal(find('[name=description]').value,'**Save**\nTry again');
  find('#preview-tab').click();
  assert.ok(find('#preview-panel br'));
  find('[name=title]').value='Revised title';
  await submit();
  assert.equal(sent.length,1);
  assert.equal(sent[0].title,'Revised title');
  assert.equal(Object.hasOwn(sent[0],'description'),false);
});

test('adding media to an open issue preserves its existing attachments and shows the new activity',async t=>{
  const original={id:'original',name:'original.txt',type:'text/plain',event_version:1};
  const added={id:'added',name:'login.png',type:'image/png',event_version:2};
  const {action,find,submit,drag,window,calls}=await app(t,'/?issue=1&workspace=mobile',tester,(route,method,body)=>{
    if(route==='issues/1') return {...ticket,files:[original],history:[]};
    if(route==='issues/1/triage'){
      assert.equal(method,'PATCH');
      assert.equal(body.get('version'),'1');
      assert.equal(body.has('assignee_id'),false);
      assert.deepEqual(body.getAll('files').map(file=>file.name),[added.name]);
      return {...ticket,version:2,addedFiles:[added],historyEntry:{kind:'triage',actor:'Dev',status:'Open',version:2,created:2}};
    }
  });
  await action('triage');
  drag(find('.attachment-drop'),'drop',[new window.File(['image'],added.name,{type:added.type})]);
  await submit();
  assert.match(find('.media').textContent,/original.txt/);
  assert.equal(find('.attachment-preview span').textContent,added.name);
  assert.match(find('.history').textContent,/1 attachment/);
  assert.equal(find('[name=status]').value,'Open');
  assert.equal(calls.filter(call=>call.route==='issues/1').length,1);
});

test('Created date presets use local days, roll over at midnight and reset to Any time',async t=>{
  const now=new Date(2026,2,10,15);
  t.mock.method(Date,'now',()=>now.getTime());
  const rows=[0,1,6,7,29,30,-1].map((age,index)=>({
    ...ticket,id:index+1,created:new Date(2026,2,10-age,23,59,59,999).getTime(),
  }));
  const {action,find,document,window}=await app(t,'/?workspace=mobile',tester,route=>route==='issues'?rows:undefined);
  await action('nav-issues');
  const count=()=>find('.issue-result-count').textContent;
  const choose=mode=>{
    find('#created-filter').click();
    find('[data-date-mode="'+mode+'"]').click();
  };
  assert.equal(find('#created-filter').textContent,'Created date');
  for(const [mode,label,n] of [['week','Last 7 days',3],['month','Last 30 days',5],['yesterday','Yesterday',1],['today','Today',1]]){
    choose(mode);
    assert.equal(find('#created-filter').textContent,label);
    assert.equal(count(),'Total issues '+n);
    assert.equal(find('#created-options').hidden,true);
  }
  assert.ok(find('#results [data-action=issue-1]'));
  now.setDate(11);
  Object.defineProperty(document,'hidden',{value:false,configurable:true});
  window.dispatchEvent(new window.Event('focus'));
  assert.ok(find('#results [data-action=issue-7]'));
  choose('any');
  assert.equal(count(),'Total issues 7');
  assert.equal(find('#created-filter').textContent,'Created date');
});

test('custom date range includes both endpoints, validates order and switches to specific dates',async t=>{
  const rows=[15,16,18,20,21].map((day,index)=>({
    ...ticket,id:index+1,created:new Date(2026,11,day,day===20?23:0,day===20?59:0,day===20?59:0,day===20?999:0).getTime(),
  }));
  const {action,find}=await app(t,'/?workspace=mobile',tester,route=>route==='issues'?rows:undefined);
  await action('nav-issues');
  const count=()=>find('.issue-result-count').textContent;
  find('#created-filter').click();
  find('[data-date-mode=range]').click();
  find('#created-from').value='2026-12-16';
  find('[data-apply-range]').click();
  assert.equal(count(),'Total issues 5');
  find('#created-to').value='2026-12-15';
  find('[data-apply-range]').click();
  assert.equal(find('#created-to').validity.rangeUnderflow,true);
  assert.equal(count(),'Total issues 5');
  find('#created-to').value='2026-12-20';
  find('[data-apply-range]').click();
  assert.equal(count(),'Total issues 3');
  assert.match(find('#created-filter').textContent,/16.*20/);
  find('#created-filter').click();
  find('[data-date-mode=range]').click();
  assert.equal(find('#created-to').value,'2026-12-20');
  find('#created-from').value='2026-12-20';
  find('[data-apply-range]').click();
  assert.equal(count(),'Total issues 1');
  find('#created-filter').click();
  find('[data-date-mode=specific]').click();
  for(const day of ['2026-12-16','2026-12-20']){
    find('.date-entry input').value=day;
    find('[data-add-date]').click();
  }
  assert.equal(count(),'Total issues 2');
  find('[data-date-mode=menu]').click();
  find('[data-date-mode=any]').click();
  assert.equal(count(),'Total issues 5');
});

test('people filters combine with separate local creation days and can be cleared',async t=>{
  const rows=['Vineet','Nagendra','William','Evan','William'].map((name,index)=>({
    ...ticket,id:index+1,title:'Ticket '+index,reporter:name,reporter_id:index===4?4:index+2,
    assignee:index%2?'William':'Evan',assignee_id:index%2?4:5,
    created:new Date(2026,11,[16,17,20,20,16][index],index===0?0:23,59).getTime(),
  }));
  const {action,find,change}=await app(t,'/?workspace=mobile',tester,route=>route==='issues'?rows:undefined);
  await action('nav-issues');
  const count=()=>find('.issue-result-count').textContent;
  const check=(group,value)=>find('#'+group+'-options input[value="'+value+'"]').click();
  assert.equal(find('#reporter-filter').textContent,'Created by');
  assert.equal(find('#reporter-options label').textContent,'Anyone');
  for(const id of [2,3,4])check('reporter',id);
  assert.equal(count(),'Total issues 4');
  check('reporter','');
  change(find('#reporter-mode'),'exclude');
  check('reporter',5);
  assert.equal(count(),'Total issues 4');
  check('assignment',5);
  assert.equal(count(),'Total issues 3');
  check('assignment',4);
  assert.equal(count(),'Total issues 4');
  find('#created-filter').click();
  find('[data-date-mode=specific]').click();
  for(const day of ['2026-12-20','2026-12-16','2026-12-16']){
    find('#created-options input[type=date]').value=day;
    find('[data-add-date]').click();
  }
  assert.equal(count(),'Total issues 3');
  assert.doesNotMatch(find('#results').textContent,/Ticket [13]/);
  check('created','2026-12-16');
  assert.equal(count(),'Total issues 1');
  assert.match(find('#results').textContent,/Ticket 2/);
  check('priority','Low');
  await action('clear-filters');
  assert.equal(count(),'Total issues 5');
  assert.equal(find('#reporter-mode').value,'include');
  assert.equal(find('[data-date-choices] input'),null);
});

test('name suggestions are live, keyboard accessible and tolerate missing letters only in names',async t=>{
  const rows=[{...ticket,assignee:'William Lee',assignee_id:2},{...ticket,id:2,title:'William in title'}];
  const {action,find,window}=await app(t,'/?workspace=mobile',tester,route=>route==='issues'?rows:undefined);
  await action('nav-issues');
  const field=find('#query');
  const type=value=>{field.value=value;field.dispatchEvent(new window.Event('input',{bubbles:true}));};
  const press=key=>field.dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true}));
  field.focus();
  type('w');
  assert.equal(find('#name-suggestions [role=option]').textContent,'William Lee');
  press('Escape');
  assert.ok(find('#name-suggestions').hidden);
  for(const q of ['wilam','WILLAM']){
    type(q);
    assert.equal(find('.issue-result-count').textContent,'Total issues 1');
    assert.equal(field.getAttribute('aria-expanded'),'true');
  }
  press('ArrowDown');
  assert.equal(field.getAttribute('aria-activedescendant'),find('[aria-selected=true]').id);
  press('Enter');
  assert.equal(field.value,'William Lee');
  assert.ok(find('#name-suggestions').hidden);
  type('william');
  assert.equal(find('.issue-result-count').textContent,'Total issues 2');
  find('#name-suggestions [role=option]').click();
  assert.equal(find('.issue-result-count').textContent,'Total issues 1');
});

test('a word that an issue contains is not treated as a misspelled name',async t=>{
  const logan={reporter:'Logan Reyes',reporter_id:4}, rows=[{...ticket,title:'Login button does nothing'},
    {...ticket,...logan,id:2,title:'Receipt totals'},{...ticket,...logan,id:3,title:'Slow report',status:'Closed'}];
  const {action,find,window}=await app(t,'/?workspace=mobile',tester,route=>route==='issues'?rows:undefined);
  await action('nav-issues');
  const search=value=>{
    const field=find('#query');field.value=value;field.dispatchEvent(new window.Event('input',{bubbles:true}));
    return find('.issue-result-count').textContent;
  };
  assert.equal(search('login'),'Total issues 1');
  assert.match(find('#results').textContent,/Login button/);
  // The person is still suggested, and a misspelling no issue contains still finds their issues.
  assert.equal(find('#name-suggestions [role=option]').textContent,'Logan Reyes');
  assert.equal(search('lofan'),'Total issues 2');
  // A filter that hides the only literal match does not turn the word into a name.
  find('#status-options input[value="Closed"]').click();
  assert.equal(search('login'),'Total issues 0');
});

test('paged searches preserve person IDs, excluded reporters and local midnight boundaries',async t=>{
  const requests=[];
  const {action,find,change}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='session')return {user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Open:100},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-search'){
      requests.push(url.searchParams);
      const people=[{id:2,name:'Evan',role:'reporter'},{id:3,name:'William',role:'assignment'}];
      return {items:[ticket],next:'[1,1]',people:url.searchParams.has('people')?people:undefined};
    }
  });
  await action('nav-issues');
  change(find('#reporter-mode'),'exclude');
  find('#reporter-options input[value="2"]').click();
  find('#assignment-options input[value="3"]').click();
  find('#assignment-options input[value=none]').click();
  find('#created-filter').click();
  find('[data-date-mode=specific]').click();
  find('#created-options input[type=date]').value='2026-03-08';
  find('[data-add-date]').click();
  await settle();
  await action('more-issues');
  const params=requests.at(-1);
  assert.equal(params.get('after'),'[1,1]');
  assert.equal(params.get('excludeReporter'),'2');
  assert.deepEqual(params.getAll('assignment'),['none','3']);
  assert.equal(params.get('created'),[new Date(2026,2,8).getTime(),new Date(2026,2,9).getTime()].join(','));
  find('#created-filter').click();
  find('[data-date-mode=range]').click();
  find('#created-from').value='2026-03-06';
  find('#created-to').value='2026-03-10';
  find('[data-apply-range]').click();
  await settle();
  assert.equal(requests.at(-1).has('after'),false);
  await action('more-issues');
  assert.deepEqual(requests.at(-1).getAll('created'),[[new Date(2026,2,6).getTime(),new Date(2026,2,11).getTime()].join(',')]);
  assert.equal(requests.at(-1).get('excludeReporter'),'2');
});

test('assignment filtering combines with full-text search and priority sorting',async t=>{
  const {find,action,change,window}=await app(t,'/?workspace=mobile',tester,route=>route==='issues'?[
    {...ticket,title:'Older urgent',assignee_id:tester.id,description:'needle',created:1},
    {...ticket,id:2,title:'Recent minor',priority:'Low',assignee_id:tester.id,description:'needle',created:3},
    {...ticket,id:3,title:'Unowned',assignee_id:null,created:2}
  ]:undefined);
  await action('nav-issues');find('#assignment-options input[value=mine]').click();
  find('#query').value='needle';find('#query').dispatchEvent(new window.Event('input',{bubbles:true}));
  assert.match(find('#results').textContent,/Recent minor.*Older urgent/);
  change(find('#issue-order'),'priority');assert.match(find('#results').textContent,/Older urgent.*Recent minor/);
  find('#assignment-options input[value=mine]').click();
  find('#assignment-options input[value=none]').click();assert.match(find('#results').textContent,/No issues found/);
});

test('an expired session clears private page data and shows the sign-in form',async t=>{
  const {find,action}=await app(t,'/?workspace=mobile',tester,route=>route==='issues/1'?{error:'Sign in',httpStatus:401}:undefined);
  await action('issue-1');
  assert.match(find('.profile').textContent,/Guest user/);
  assert.doesNotMatch(find('main').textContent,/Save failed/);assert.ok(find('form[data-form=login]'));
});

test('paged issues and daily resolution summaries drive complete dashboard totals',async t=>{
  let pages=0;
  const {find,action}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='activity')return [{created:Date.now(),resolutions:4}];
    if(route==='issues'){
      pages++;
      return pages===1?{items:[{...ticket,id:2}],nextBefore:2}:{items:[ticket],nextBefore:null};
    }
  });
  assert.equal(pages,2);assert.equal(find('.metric strong').textContent,'2');
  assert.match(find('.chart').getAttribute('aria-label'),/Daily resolutions: 0, 0, 0, 0, 0, 0, 4\./);
  await action('nav-issues');assert.equal(find('#results').querySelectorAll('tbody tr').length,2);
});

for(const lateResult of [
  [{id:90,name:'Old UAT member',role:'reporter'}],
  {error:'Stale sign-in error',httpStatus:401},
  {error:'Stale server error',httpStatus:500},
]){
  test(`initial /admin roster cannot replace a newer Manage members page (late ${lateResult.httpStatus??200})`,async t=>{
    const initial=deferred();
    const {find,action,calls}=await app(t,'/admin',{...tester,role:'admin',workspace:'uat'},route=>{
      if(route==='users')return initial.promise;
      if(route==='workspaces')return [{code:'mobile',name:'Mobile QA'}];
      if(route==='workspaces/mobile/members')return [{id:91,name:'Current mobile member',role:'reporter'}];
      if(route==='workspaces/mobile/settings')return {minLength:14};
    });
    assert.ok(calls.some(({route})=>route==='users'),'boot is waiting on the initial UAT roster');
    await action('nav-workspaces');assert.equal(find('h1').textContent,'Site management');
    await action('members-mobile');assert.equal(find('h1').textContent,'Manage members');
    assert.match(find('.member-list').textContent,/Current mobile member/);
    initial.resolve(lateResult);await settle();
    assert.equal(find('h1').textContent,'Manage members');
    assert.match(find('.member-list').textContent,/Current mobile member/);
    assert.doesNotMatch(find('.member-list').textContent,/Old UAT member/);
    assert.equal(find('dialog').open,false);
    assert.doesNotMatch(find('.toast')?.textContent??'',/Stale/);
    assert.equal(find('.storage'),null);
    assert.equal(calls.filter(({route})=>route==='admin/site-storage').length,1);
  });
}

test('an expired roster request still signs out when the /admin navigation is current',async t=>{
  const {find}=await app(t,'/admin',{...tester,role:'admin',workspace:'uat'},route=>
    route==='users'?{error:'Sign in',httpStatus:401}:undefined);
  assert.match(find('.profile').textContent,/Guest user/);
  assert.ok(find('form[data-form=login]'));
});

test('workspace deletion needs three confirmations and a completed local archive',async t=>{
  const receipt=crypto.randomUUID(), archive=new Uint8Array(2560);
  const sha256=createHash('sha256').update(archive.subarray(0,512)).digest('hex');
  archive.set(new TextEncoder().encode('integrity.json'),512);
  archive.set(new TextEncoder().encode(JSON.stringify({length:512,sha256,housekeepingReceipt:receipt})),1024);
  const deleted=[];
  const {window,find,action,submit,calls}=await app(t,'/',{...tester,role:'admin',workspace:'uat'},(route,method,body)=>{
    if(route==='workspaces')return [{code:'uat',name:'Site owner'},{code:'mobile',name:'Mobile QA',lifecycleId:7}];
    if(route==='workspaces/mobile/lifecycle'){assert.equal(method,'PATCH');assert.deepEqual(JSON.parse(body),{status:'Archive',lifecycleId:7});return {status:'Archive'};}
    if(route==='workspaces/mobile/export')return new Response(archive,{headers:{'Content-Type':'application/x-tar'}});
    if(route==='workspaces/mobile/housekeeping'){deleted.push(JSON.parse(body));return {ok:true};}
  });
  let saved;
  window.showSaveFilePicker=async()=>({
    createWritable:async()=>new WritableStream({write(bytes){saved=new Blob([bytes]);}}),
    getFile:async()=>saved,
  });
  await action('nav-workspaces');
  assert.equal(find('[data-action="housekeep:uat"]'),null);
  await action('housekeep:mobile');
  await submit();await action('dismiss');
  assert.equal(calls.some(c=>c.route.endsWith('/export')),false);
  await action('housekeep:mobile');
  await submit();await submit();
  find('dialog [name=code]').value='wrong';await submit();
  assert.match(find('.form-error').textContent,/exact workspace code/);
  find('dialog [name=code]').value='mobile';
  const picker=window.showSaveFilePicker;
  window.showSaveFilePicker=async()=>{throw Error('Save canceled');};
  await submit();
  // Cancelling the save dialog leaves the workspace active.
  assert.equal(calls.some(c=>c.route.endsWith('/export')||c.route.endsWith('/lifecycle')),false);
  window.showSaveFilePicker=picker;
  archive[0]=1;
  await submit();
  // The workspace is archived before its archive is exported.
  const routes=calls.map(c=>c.route);
  assert.ok(routes.indexOf('workspaces/mobile/lifecycle')>=0);
  assert.ok(routes.indexOf('workspaces/mobile/lifecycle')<routes.indexOf('workspaces/mobile/export'));
  assert.match(find('.form-error').textContent,/saved archive is damaged/);
  assert.deepEqual(deleted,[]);
  archive[0]=0;
  await submit();
  assert.equal(saved.size,archive.length);
  assert.deepEqual(deleted,[{receipt}]);
  // A second attempt does not archive again.
  assert.equal(calls.filter(c=>c.route==='workspaces/mobile/lifecycle').length,1);
});

test('a stale deletion confirmation stops before export and never assumes the replacement was archived',async t=>{
  const {find,action,submit,calls}=await app(t,'/',{...tester,role:'admin',workspace:'uat'},route=>{
    if(route==='workspaces')return [{code:'mobile',name:'Mobile QA',lifecycleId:7}];
    if(route==='workspaces/mobile/lifecycle')return {error:'The workspace changed. Reload Site management.',httpStatus:409};
  });
  await action('nav-workspaces');
  await action('housekeep:mobile');
  await submit();
  await submit();
  find('dialog [name=code]').value='mobile';
  await submit();
  assert.match(find('.form-error').textContent,/workspace changed/);
  await submit();
  assert.equal(calls.filter(c=>c.route.endsWith('/lifecycle')).length,2);
  assert.equal(calls.some(c=>c.route.endsWith('/export')||c.route.endsWith('/housekeeping')),false);
});

test('deleting an archived workspace exports it without archiving it again',async t=>{
  const deleteAt=Date.now()+86400000;
  const {window,find,action,submit,calls}=await app(t,'/',{...tester,role:'admin',workspace:'uat'},route=>{
    if(route==='workspaces')return [{code:'uat',name:'Site owner'},{code:'mobile',name:'Mobile QA',lifecycleId:7,deleteAt}];
    if(route==='workspaces/mobile/export')return {error:'Stop here',httpStatus:409};
  });
  window.showSaveFilePicker=async()=>({createWritable:async()=>new WritableStream(),getFile:async()=>new window.Blob([])});
  await action('nav-workspaces');
  await action('housekeep:mobile');
  await submit();await submit();
  find('dialog [name=code]').value='mobile';await submit();
  assert.ok(calls.some(c=>c.route==='workspaces/mobile/export'));
  assert.equal(calls.some(c=>c.route.endsWith('/lifecycle')),false);
});

test('the owner updates workspace limits and confirms the named attachment before cleanup',async t=>{
  const file={id:'4789ee4d-311c-46c6-be0e-bcdabddb41dc',name:'clip <2>.mp4',size:1024,number:3,title:'Player'};
  let items=[file];
  const {find,action,submit,calls}=await app(t,'/',{...tester,role:'admin',workspace:'uat'},(route,method)=>{
    if(route==='workspaces')return [{code:'mobile',name:'Mobile QA'}];
    if(route==='workspaces/mobile/settings')return method==='PATCH'?{ok:true}:{name:'Mobile QA',storageMiB:null,videoMiB:20,usedBytes:1024,fileCount:1};
    if(route==='workspaces/mobile/attachments')return {items,hasMore:false};
    if(route.endsWith('/'+file.id)&&method==='DELETE'){items=[];return {ok:true};}
  });
  await action('nav-workspaces');assert.equal(find('h1').textContent,'Site management');
  await action('settings-mobile');
  find('[name="storageMiB"]').value='512';find('[name="videoMiB"]').value='30';
  await submit();
  assert.deepEqual(JSON.parse(calls.find(c=>c.method==='PATCH').body),{name:'Mobile QA',deadline:null,requireReporterVerification:true,storageMiB:512,videoMiB:30,
    minLength:10,requireUpper:false,requireLower:false,requireNumber:false,requireSymbol:false});
  await action('cleanup-mobile');await action('remove-file-'+file.id);
  assert.match(find('dialog form').textContent,/clip <2>.mp4/);
  await action('files-page-back');assert.equal(calls.some(c=>c.method==='DELETE'),false);
  await action('remove-file-'+file.id);await submit();
  assert.ok(calls.some(c=>c.method==='DELETE'&&c.route==='workspaces/mobile/attachments/'+file.id));
  assert.match(find('dialog').textContent,/No attachments/);
});

test('a saved status, triage or comment updates the list row from the response instead of reloading every issue',async t=>{
  let version=1,priority='High',status='Open';
  const stored=()=>({...ticket,version,priority,status});
  const {action,find,submit,change,calls}=await app(t,'/?issue=1&workspace=mobile',{...tester,role:'admin'},(route,method,body)=>{
    if(route==='users') return [{id:9,name:'Alex'}];
    if(route==='issues/1' && method==='GET') return {...stored(),files:[],history:[]};
    if(route==='issues/1/triage'){priority=JSON.parse(body).priority;version++;return stored();}
    if(route==='issues/1/comments'){version++;return stored();}
    if(route==='issues/1' && method==='PATCH'){status=JSON.parse(body).status;version++;return stored();}
  });
  const count=route=>calls.filter(c=>c.route===route && c.method==='GET').length;
  const listReads=count('issues'), sessionReads=count('session'), activityReads=count('activity');
  await action('triage');find('[name=priority]').value='Low';await submit();
  assert.match(find('.detail-tags').textContent,/Low priority/);
  await action('comment');find('[name=comment]').value='Checked';
  const commentDialog=find('dialog'),nativeClose=commentDialog.close.bind(commentDialog),nativeShow=commentDialog.showModal.bind(commentDialog);
  let dialogCloses=0,dialogShows=0;
  commentDialog.close=()=>{dialogCloses++;nativeClose();};
  commentDialog.showModal=()=>{dialogShows++;nativeShow();};
  await submit();
  assert.equal(dialogCloses,0);assert.equal(dialogShows,0);
  assert.equal(find('dialog').open,true);assert.equal(find('#dialog-title').textContent,'MOBILE-001 · Mobile <QA>');
  assert.match(find('.toast').textContent,/Comment posted/);
  change(find('[name=status]'),'In progress');await submit();
  assert.equal(find('dialog').open,false);
  assert.equal(count('issues'),listReads);assert.equal(count('session'),sessionReads);
  assert.equal(count('activity'),activityReads+1);
  assert.match(find('#results').textContent,/In progress/);assert.match(find('#results .pri').textContent,/Low/);
});

test('posting a comment reorders the recently updated issue list behind the open dialog',async t=>{
  let commented=false;
  const first={...ticket,id:1,title:'Older issue',updated:1};
  const second={...ticket,id:2,title:'Newer issue',updated:2};
  const current=()=>({...first,updated:commented?3:1,version:commented?2:1,files:[],history:[]});
  const {action,find,submit,change}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='issues')return [first,second];
    if(route==='issues/1'&&method==='GET')return current();
    if(route==='issues/1/comments'){commented=true;return current();}
  });
  await action('nav-issues');
  change(find('#issue-order'),'updated');
  assert.match(find('#results tbody tr:first-child').textContent,/Newer issue/);
  await action('issue-1');
  await action('comment');find('[name=comment]').value='Fresh update';await submit();
  assert.equal(find('dialog').open,true);
  assert.match(find('#results tbody tr:first-child').textContent,/Older issue/);
});

test('names people chose for accounts, tokens and files are shown as typed, never translated as UI words',async t=>{
  // Every name below is also a UI word with a Chinese translation.
  const admin={...tester,role:'admin',locale:'zh-CN'};
  const people=[{id:21,name:'Open',email:'open@example.invalid',role:'reporter',pending:true,blocked:false},
    {id:22,name:'Closed',email:'closed@example.invalid',role:'reporter',pending:false,blocked:false}];
  const files=[['p','Overview','image/png'],['v','Reporter','video/mp4'],['d','Remove','application/octet-stream']].map(([id,name,type])=>({id,name,type,event_version:1}));
  const {action,find,document}=await app(t,'/?workspace=mobile',admin,route=>{
    if(route==='users')return people.map(person=>({...person}));
    if(route==='tokens')return [{id:31,name:'Settings',created:Date.now(),expires:Date.now()+86400000}];
    if(route==='issues/1')return {...ticket,title:'Closed',files,history:[{version:1,actor:'Dev',status:'Open',created:1}]};
  });
  assert.notEqual(find('[data-action="nav-users"]').textContent.trim(),'User management','the page is in Chinese');
  await action('nav-users');
  await action('reject-21');assert.equal(find('dialog p b').textContent,'Open');
  await action('dismiss');await action('block-22');assert.equal(find('dialog p b').textContent,'Closed');
  await action('dismiss');await action('nav-api');
  await action('revoke-token-31');assert.equal(find('dialog p b').textContent,'Settings');
  await action('dismiss');await action('nav-issues');await action('issue-1');
  assert.deepEqual([...document.querySelectorAll('.media .attachment-preview span,.media a[download] bdi')].map(e=>e.textContent),['Overview','Reporter','Remove']);
  await action('delete-issue');assert.equal(find('dialog p b').textContent,'Closed');
});

test('an administrator rejects a pending request, which deletes it and leaves active members alone',async t=>{
  const people=[{id:15,name:'Applicant <QA>',email:'applicant@example.invalid',role:'reporter',pending:true,blocked:false},
    {id:16,name:'Member',email:'member@example.invalid',role:'reporter',pending:false,blocked:false}];
  const {action,find,calls,submit}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},(route,method)=>{
    if(route==='users') return people.map(person=>({...person}));
    if(route==='users/15' && method==='DELETE'){people.splice(0,1);return {ok:true};}
  });
  await action('nav-users');
  assert.equal(find('[data-action="reject-16"]'),null);
  await action('reject-15');
  assert.match(find('dialog').textContent,/Applicant <QA>/);assert.equal(find('dialog b').children.length,0);
  await submit();
  const removal=calls.find(c=>c.route==='users/15' && c.method==='DELETE');
  assert.equal(removal.workspace,'mobile');
  assert.doesNotMatch(find('tbody').textContent,/Applicant/);assert.match(find('tbody').textContent,/Member/);
  assert.match(find('.toast').textContent,/Request rejected/);
});

test('the site owner can reset a forgotten password with the setup key, and projects offer no such reset',async t=>{
  const {action,find,submit,calls}=await app(t,'/admin',null,(route,method)=>route==='admin/recover' && method==='POST'?{ok:true}:undefined);
  await action('recover');
  assert.equal(find('dialog form').dataset.form,'recover');
  for(const [name,value] of Object.entries({identity:'Owner',password:'new-password-fixture',setupKey:'key-fixture'})) find('[name='+name+']').value=value;
  await submit();
  const request=calls.find(c=>c.route==='admin/recover');
  assert.equal(request.workspace,'uat');
  assert.deepEqual(JSON.parse(request.body),{identity:'Owner',password:'new-password-fixture',setupKey:'key-fixture'});
  assert.equal(find('dialog form').dataset.form,'admin');assert.match(find('.form-intro').textContent,/Password reset/);
  assert.ok(find('[data-action=recover]'));
  const project=await app(t,'/projects/mobile/admin',null);
  assert.equal(project.find('[data-action=recover]'),null);
});

test('a gateway error page is reported in plain words instead of a parse error',async t=>{
  const gateway=()=>new Response('<html>Bad gateway</html>',{status:502,headers:{'Content-Type':'text/html'}});
  const {find,submit}=await app(t,'/login?workspace=mobile',null,(route,method)=>route==='login' && method==='POST'?gateway():undefined);
  find('[name=identity]').value='Dev';find('[name=password]').value='fixture';
  await submit();
  assert.match(find('.form-error').textContent,/server could not complete/i);
  assert.doesNotMatch(find('.form-error').textContent,/JSON|Unexpected/);
});

test('the delete confirmation localizes its full explanation while preserving the issue and actor names',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['zh-CN']}));
  const {action,find}=await app(t,'/?issue=1&workspace=mobile',tester,route=>
    route==='issues/1'?{...ticket,files:[],history:[]}:undefined);
  await action('delete-issue');
  assert.equal(find('#dialog-title').textContent,'删除 MOBILE-001');
  assert.match(find('dialog').textContent,/该问题将被关闭，并自动添加评论/);
  assert.match(find('dialog').textContent,/历史记录和附件会保留，活动历史也会记录删除者/);
  assert.deepEqual([...find('dialog').querySelectorAll('b[data-no-i18n]')].map(node=>node.textContent),['Save failed','Dev']);
  assert.doesNotMatch(find('dialog').textContent,/It is closed|Its history and attachments/);
  assert.equal(find('dialog [data-action="issue-1"]').textContent,'返回');
  assert.equal(find('dialog button.primary').textContent,'删除问题');
});

test('an issue is deleted by closing it with an automatic comment, offered only to its reporter or an administrator',async t=>{
  let stored={...ticket,version:1};
  let history=[{version:1,actor:'Dev',status:'Open',created:1}];
  const {action,find,submit,calls}=await app(t,'/?issue=1&workspace=mobile',tester,(route,method)=>{
    if(route==='issues/1/delete' && method==='POST'){
      stored={...stored,status:'Closed',version:2};
      history=[{version:2,kind:'deletion',actor:'Dev',status:'Closed',created:2,
        comment:'This issue does not need a fix because it was deleted by Dev.'},...history];
      return stored;
    }
    if(route==='issues/1') return {...stored,files:[],history};
  });
  await action('delete-issue');
  assert.match(find('dialog').textContent,/deleted by Dev/);
  await submit();
  const request=calls.find(c=>c.route==='issues/1/delete');
  assert.deepEqual(JSON.parse(request.body),{version:1});assert.equal(request.workspace,'mobile');
  assert.match(find('.toast').textContent,/Issue deleted/);
  assert.match(find('.detail-tags').textContent,/Closed/);
  assert.match(find('.history').textContent,/Dev deleted the issue/);
  assert.match(find('.fix-note').textContent,/does not need a fix because it was deleted by Dev/);
  assert.equal(find('[data-action="delete-issue"]'),null);
  const stranger=await app(t,'/?issue=1&workspace=mobile',{...tester,id:2},route=>route==='issues/1'?{...ticket,files:[],history:[]}:undefined);
  assert.equal(stranger.find('[data-action="delete-issue"]'),null);
  const lead=await app(t,'/?issue=1&workspace=mobile',{...tester,id:2,role:'admin'},route=>route==='issues/1'?{...ticket,files:[],history:[]}:undefined);
  assert.ok(lead.find('[data-action="delete-issue"]'));
});

test('members generate a contextual review once and can reopen its saved history',async t=>{
  const saved={id:4,author:'Dev',created:Date.now(),context:'Retail launch',snapshot:{total:1},
    report:{health:'Test <script> text',progress:'Testing started',recommendations:'Verify checkout'}};
  let generated=false;
  const {action,find,submit,calls}=await app(t,'/?workspace=mobile',{...tester,locale:'zh-CN'},(route,method,body)=>{
    if(route==='project-reviews/daily')return {review:generated?saved:null,pending:false};
    if(route!=='project-reviews')return;
    if(method==='GET')return {items:generated?[saved]:[],nextBefore:null};
    assert.deepEqual(JSON.parse(body),{context:saved.context,language:'zh-CN'});
    generated=true;
    return {review:saved,reused:false};
  });
  await action('nav-reviews');
  assert.equal(find('[data-action="nav-reviews"]').textContent.trim(),'AI 项目评估');
  assert.equal(find('main h1').textContent,'AI 项目评估');
  assert.equal(find('[data-action="new-review"]').textContent.trim(),'生成评估');
  assert.equal(find('.page-heading p').textContent,'持续跟踪项目健康状况、进展和建议措施。');
  assert.equal(find('.review-log h2').textContent,'评估日志');
  assert.match(find('main').textContent,/暂无评估/);
  await action('new-review');
  assert.equal(find('dialog button.primary').textContent,'生成评估');
  assert.equal(find('dialog h2').textContent,'生成项目评估');
  assert.equal(find('[name=context]').placeholder,'行业、项目类型、当前里程碑或评估重点');
  find('[name=context]').value=saved.context;
  await submit();
  assert.match(find('.review-card[open]').textContent,/Verify checkout/);
  assert.deepEqual([...find('.review-body').querySelectorAll('h3')].map(h=>h.textContent),
    ['项目背景','项目健康状况','项目进展','建议措施']);
  assert.equal(find('.review-body p').textContent,saved.context);
  assert.equal(find('.review-count').textContent.trim(),'1 个问题');
  assert.equal(find('.review-body script'),null);
  assert.ok(find('.toast[data-kind="success"]'));
  await action('nav-overview');await action('nav-reviews');await action('new-review');
  assert.ok(find('.toast[data-kind="info"] > svg[aria-hidden="true"]'));
  assert.equal(find('dialog').open,false);
  assert.match(find('.review-card[open]').textContent,/Verify checkout/);
  assert.equal(calls.filter(c=>c.route==='project-reviews' && c.method==='POST').length,1);
});

test('the Chinese sample review translates the full assessment, counts and scenario picker',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['zh-CN']}));
  const {action,find}=await app(t,'/',null);
  await action('nav-reviews');
  const card=find('.review-card[open]');
  assert.equal(find('.review-log h2').textContent,'评估日志');
  assert.match(find('.page-heading p').textContent,/虚构问题/);
  assert.match(card.querySelector('.review-count').textContent,/\d+ 个问题/);
  assert.equal(card.querySelector('small').textContent,'示例团队');
  assert.deepEqual([...card.querySelectorAll('h3')].map(h=>h.textContent),['项目背景','项目健康状况','项目进展','建议措施']);
  assert.match(card.textContent,/报表功能发布/);
  assert.match(card.textContent,/仍需处理的 \d+ 个问题/);
  assert.match(card.textContent,/\d+ 个已修复或关闭/);
  assert.match(card.textContent,/检查是否有重复行/);
  assert.doesNotMatch(card.textContent,/[a-zA-Z{}]/);
  await action('new-review');
  assert.equal(find('dialog h2').textContent,'生成示例评估');
  assert.deepEqual([...find('dialog select').options].map(o=>o.text),['零售结账功能上线','账户访问功能分批上线','报表功能发布']);
});

test('signed-out sample visitors can read, try, reopen and export reviews without using workspace APIs',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['fr-CA']}));
  let downloaded;
  const {action,find,submit,window,calls}=await app(t,'/',null,(route,method,body,url)=>{
    if(route==='sample/statistics'){
      assert.equal(url.searchParams.get('language'),'fr');
      return new Response('sample export',{headers:{'Content-Type':'application/zip'}});
    }
  });
  t.mock.method(window.HTMLAnchorElement.prototype,'click',function(){downloaded=this.download;});
  await action('nav-reviews');
  assert.equal(find('main h1').textContent,'Évaluations de projet par l’IA');
  assert.equal(find('[data-action="new-review"]').textContent.trim(),'Générer une évaluation');
  assert.equal(find('main').querySelectorAll('.review-card').length,2);
  await action('new-review');
  assert.equal(find('dialog button.primary').textContent,'Générer une évaluation');
  find('[name=scenario]').value='1';
  await submit();
  assert.match(find('.review-card[open]').textContent,/Déploiement de l’accès aux comptes/);
  await action('nav-overview');await action('nav-reviews');
  await action('new-review');
  assert.equal(find('dialog').open,false);
  assert.match(find('.review-card[open]').textContent,/Déploiement de l’accès aux comptes/);
  assert.equal(find('main').querySelectorAll('.review-card').length,3);
  await action('export-stats');await action('download-csv');
  assert.ok(downloaded);
  assert.equal(calls.at(-1).route,'sample/statistics');
  assert.equal(calls.at(-1).format,'csv');
  assert.ok(!calls.some(c=>['project-reviews','statistics','login'].includes(c.route)));
});

test('a member sees a teammate’s completed review when generation finishes',async t=>{
  const saved={id:9,author:'Teammate',created:Date.now(),context:'',snapshot:{total:1},
    report:{health:'On track',progress:'Testing',recommendations:'Retest checkout'}};
  let pending=true;
  const {action,find,calls}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='project-reviews')return {items:[],nextBefore:null};
    if(route==='project-reviews/daily')return {day:'2026-11-19',pending,review:pending?null:saved};
  });
  await action('nav-reviews');
  t.mock.timers.enable({apis:['setTimeout']});
  await action('new-review');
  assert.ok(find('[data-pending-review]'));
  pending=false;
  t.mock.timers.tick(2000);await settle();
  assert.match(find('.review-card[open]').textContent,/Teammate/);
  assert.equal(calls.filter(c=>c.method==='POST').length,0);
});

async function expandDueIssue(find,id) {
  find(`[data-due-issues] [data-due-id="${id}"] summary`).click();
  await delay(0); // Native details dispatches toggle in a queued task.
}

test('sign-in alerts reporters and assignees to due and overdue issues, with status updates on the home page',async t=>{
  const today=new Date();
  const localDay=new Date(today.getTime()-today.getTimezoneOffset()*60000).toISOString().slice(0,10);
  const reported={...ticket,id:4,title:'Reported issue',due_date:localDay,due_time:'23:59'};
  const assigned={...ticket,id:3,title:'Assigned issue',due_date:'2000-01-01',reporter_id:8,assignee_id:tester.id};
  const unrelated={...ticket,id:2,due_date:localDay,reporter_id:8};
  const fixed={...ticket,id:1,due_date:localDay,status:'Fixed'};
  const future={...ticket,id:5,due_date:'9999-12-31'};
  const unscheduled={...ticket,id:6,due_time:'08:00'};
  const older=deferred();
  let signedIn=false, concurrentEdit=true;
  const {find,action,change,submit,calls}=await app(t,'/projects/mobile/login',null,(route,method,_body,url)=>{
    if(route==='login'){signedIn=true;return {ok:true};}
    if(route==='session'&&signedIn)return {user:tester,workspace:{name:'Mobile',code:'mobile'}};
    if(route==='issues')return url.searchParams.has('before')?older.promise:{items:[unscheduled,future,reported],nextBefore:4};
    if(route==='issues/3'){
      if(method==='GET')return {...assigned,status:'In progress',version:2};
      if(concurrentEdit){
        concurrentEdit=false;
        return {error:'This issue changed. Reopen it to get the latest version.',httpStatus:409};
      }
      return {...assigned,status:'Fixed',version:3};
    }
  });
  find('[name="identity"]').value=tester.name;
  find('[name="password"]').value='example-password';
  await submit();
  assert.equal(find('dialog').open,false);
  older.resolve({items:[assigned,unrelated,fixed],nextBefore:null});
  await settle();

  const ids=selector=>[...find(selector).querySelectorAll('[data-due-id]')].map(row=>row.dataset.dueId);
  assert.equal(find('dialog').open,true);
  assert.equal(find('#dialog-title').textContent,'Issues due today');
  assert.deepEqual(ids('dialog'),['3','4']);
  assert.match(find('dialog [data-due-id="3"]').textContent,/Overdue/);
  assert.match(find('dialog [data-due-id="4"]').textContent,/Due today/);
  assert.equal(find('dialog form, dialog select, dialog textarea, dialog input, dialog .issue-link'),null);
  await action('go-to-due-issues');
  assert.equal(find('dialog').open,false);
  assert.equal(document.activeElement,find('#due-issues-title'));
  assert.deepEqual(ids('[data-due-issues]'),['3','4']);
  await expandDueIssue(find,3);
  const draft='Verified <the fix> & replayed the steps.\n  Second line.';
  const formForIssue=()=>find('[data-form="due-update"][data-id="3"]');
  let form=formForIssue();
  change(form.elements.status,'Fixed');
  assert.equal(form.elements.comment.required,true);
  form.elements.comment.value=draft;
  form.requestSubmit();
  await settle();
  assert.match(find('[data-due-feedback]').textContent,/This issue changed/);
  form=formForIssue();
  assert.equal(form.dataset.currentStatus,'In progress');
  assert.equal(form.dataset.version,'2');
  assert.equal(form.elements.status.value,'Fixed');
  assert.equal(form.elements.comment.value,draft);
  assert.equal(form.elements.comment.required,true);
  assert.deepEqual(calls.filter(call=>call.method==='PATCH').map(call=>JSON.parse(call.body)),[
    {status:'Fixed',version:1,comment:draft},
  ]);
  form.requestSubmit();
  await settle();
  assert.deepEqual(calls.filter(call=>call.method==='PATCH').map(call=>JSON.parse(call.body)),[
    {status:'Fixed',version:1,comment:draft},
    {status:'Fixed',version:2,comment:draft},
  ]);
  assert.equal(find('dialog').open,false);
  assert.deepEqual(ids('[data-due-issues]'),['4']);
});

test('an acknowledgement-only due-board save reloads only the saved issue',async t=>{
  const overdue={...ticket,due_date:'2000-01-01',reporter_id:tester.id};
  const {find,calls,change,action}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='issues')return [overdue];
    if(route===`issues/${overdue.id}`)return method==='PATCH'
      ? {ok:true}
      : {...overdue,status:'In progress',version:2};
  });
  await action('go-to-due-issues');
  await expandDueIssue(find,overdue.id);
  const row=()=>find('[data-form="due-update"]');
  change(row().elements.status,'In progress');
  row().requestSubmit();
  await settle();
  await expandDueIssue(find,overdue.id);
  assert.equal(row().dataset.version,'2');
  assert.equal(row().dataset.currentStatus,'In progress');
  assert.match(find('[data-due-feedback]').textContent,/Status saved/);
  assert.deepEqual(calls.filter(c=>c.route===`issues/${overdue.id}`).map(c=>c.method),['PATCH','GET']);
  assert.equal(calls.filter(c=>c.route==='issues').length,1);
});

test('the due board does not cache an unrelated issue from an acknowledgement fallback',async t=>{
  const overdue={...ticket,due_date:'2000-01-01',reporter_id:tester.id};
  const {find,calls,change,action}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='issues')return [overdue];
    if(route===`issues/${overdue.id}`)return method==='PATCH'
      ? {ok:true}
      : {...overdue,id:99,status:'In progress',version:2};
  });
  await action('go-to-due-issues');
  await expandDueIssue(find,overdue.id);
  const form=find('[data-form="due-update"]');
  change(form.elements.status,'In progress');
  form.requestSubmit();
  await settle();
  assert.match(form.querySelector('.form-error').textContent,/Issue unavailable/);
  assert.equal(form.dataset.version,'1');
  assert.equal(find('[data-due-id="99"]'),null);
  assert.deepEqual(calls.filter(c=>c.route===`issues/${overdue.id}`).map(c=>c.method),['PATCH','GET']);
});

test('a due-board conflict leaves an unsent fix comment available to copy when the issue drops out',async t=>{
  const overdue={...ticket,due_date:'2000-01-01',reporter_id:tester.id,version:1};
  const {find,calls,change,action}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='issues')return [overdue];
    if(route===`issues/${overdue.id}`)return method==='PATCH'
      ? {error:'This issue changed. Reopen it to get the latest version.',httpStatus:409}
      : {...overdue,status:'Fixed',version:2};
  });
  await action('go-to-due-issues');
  await expandDueIssue(find,overdue.id);
  const form=find('[data-form="due-update"]');
  const draft='  Keep this detail.\n  Another line.  ';
  change(form.elements.status,'Fixed');
  form.elements.comment.value=draft;
  form.requestSubmit();
  await settle();
  assert.equal(find('[data-form="due-update"]'),null);
  assert.match(find('[data-due-issues]').textContent,/No issues you reported or that are assigned to you are due today or overdue/);
  const recovery=find('[data-due-issues] textarea[readonly]');
  assert.match(recovery.labels[0].textContent,/Unsent comment/);
  assert.equal(recovery.value,draft);
  assert.equal(calls.filter(call=>call.method==='PATCH').length,1);
});

test('navigating away during a due issue conflict keeps the old draft out of the next view',async t=>{
  const overdue={...ticket,due_date:'2000-01-01',reporter_id:tester.id,version:1};
  const latest=deferred();
  const {find,calls,change,action,window}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='issues')return [overdue];
    if(route===`issues/${overdue.id}`)return method==='PATCH'
      ? {error:'This issue changed. Reopen it to get the latest version.',httpStatus:409}
      : latest.promise;
  });
  const prompts=[];
  window.confirm=message=>{prompts.push(message);return true;};
  await action('go-to-due-issues');
  await expandDueIssue(find,overdue.id);
  const form=find('[data-form="due-update"]');
  change(form.elements.status,'Fixed');
  form.elements.comment.value='Do not leak this into another dialog';
  form.requestSubmit();
  await settle();
  await action('nav-issues');
  latest.resolve({...overdue,status:'In progress',version:2});
  await settle();
  assert.equal(find('dialog').open,false);
  await action('nav-overview');
  assert.deepEqual(prompts,['Discard unsaved changes and close this form?']);
  await expandDueIssue(find,overdue.id);
  const replacement=find('[data-form="due-update"]');
  assert.notEqual(replacement,form);
  assert.equal(replacement.dataset.version,'2');
  assert.equal(replacement.elements.comment.value,'');
  assert.equal(calls.filter(call=>call.method==='PATCH').length,1);
});

test('the project summary includes other members and counts resolved issues only for priority',async t=>{
  const rows=[{...ticket,reporter_id:8},{...ticket,id:2,status:'Fixed',priority:'Medium'},
    {...ticket,id:3,status:'Closed',priority:'Low'},{...ticket,id:4,due_date:'2099-12-31'}];
  const {find}=await app(t,'/?workspace=mobile',{...tester,role:'project-admin'},route=>route==='issues'?rows:undefined);
  assert.match(find('[data-due-issues]').textContent,/No issues in this project are due today or overdue/);
  assert.deepEqual([...find('.project-summary').querySelectorAll('strong')].map(el=>el.textContent),['1','2','1','1']);
});

test('project administrators see overdue issues reported and assigned to other members',async t=>{
  const admin={...tester,role:'project-admin'};
  const overdue={...ticket,due_date:'2000-01-01',reporter_id:8,assignee_id:9};
  const {find,action}=await app(t,'/projects/mobile/admin',admin,route=>route==='issues'?[overdue]:undefined);
  assert.equal(find('dialog').open,true);
  assert.match(find('dialog').textContent,/Overdue/);
  assert.equal(find('[data-due-issues]'),null);
  await action('go-to-due-issues');
  assert.equal(document.activeElement,find('#due-issues-title'));
  assert.match(find('[data-due-issues]').textContent,/Save failed/);
  assert.equal(find('dialog').open,false);
});

for(const status of ['Fixed','Closed']){
  test('a due issue can be marked '+status+' with a comment and media on the home page',async t=>{
    const overdue={...ticket,due_date:'2000-01-01'};
    const {find,calls,change,action,window,drag}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
      if(route==='issues')return [overdue];
      if(route==='issues/1'&&method==='PATCH')return {...overdue,status,version:2};
    });
    await action('go-to-due-issues');
    await expandDueIssue(find,overdue.id);
    const form=find('[data-due-issues] form');
    change(form.elements.status,status);
    assert.equal(form.elements.comment.required,status==='Fixed');
    form.elements.comment.value='Verified on mobile.';
    drag(form.querySelector('.attachment-drop'),'drop',[
      new window.File(['image'],'screen.png',{type:'image/png'}),
      new window.File(['video'],'retest.mp4',{type:'video/mp4'}),
    ]);
    form.requestSubmit();await settle();
    const request=calls.find(call=>call.method==='PATCH');
    assert.equal(request.body.get('status'),status);
    assert.equal(request.body.get('comment'),'Verified on mobile.');
    assert.deepEqual(request.body.getAll('files').map(file=>file.name),['screen.png','retest.mp4']);
    assert.equal(find('[data-due-issues] .due-row'),null);
    assert.equal(find('dialog').open,false);
  });
}

test('saving a due issue keeps another open editor’s comment and attachments',async t=>{
  const first={...ticket,due_date:'2000-01-01'};
  const second={...first,id:2,title:'Other due issue'};
  const {action,find,change,window,drag,FormData}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='issues')return [first,second];
    if(route==='issues/1'&&method==='PATCH')return {...first,status:'Closed',version:2};
  });
  await action('go-to-due-issues');
  await expandDueIssue(find,first.id);
  await expandDueIssue(find,second.id);
  const pending=find('[data-form="due-update"][data-id="2"]');
  change(pending.elements.status,'Fixed');
  pending.elements.comment.value='Retest notes';
  drag(pending.querySelector('.attachment-drop'),'drop',[new window.File(['media'],'retest.mp4',{type:'video/mp4'})]);
  const closing=find('[data-form="due-update"][data-id="1"]');
  change(closing.elements.status,'Closed');
  closing.requestSubmit();await settle();
  assert.equal(find('[data-due-issues] form'),pending);
  assert.equal(pending.closest('details').open,true);
  assert.equal(pending.elements.comment.value,'Retest notes');
  assert.equal(new FormData(pending).get('files').name,'retest.mp4');
});

test('a project admin can choose a suggested code and keep working in the renamed project',async t=>{
  const admin={...tester,role:'admin'};
  const {find,action,submit,window,calls}=await app(t,'/projects/mobile/admin',admin,(route,method,body)=>{
    if(route!=='workspaces/mobile/settings')return;
    if(method==='GET')return {code:'mobile',name:'Mobile',minLength:10};
    const {code,name}=JSON.parse(body);
    if(code==='sales')return {error:'This workspace code is already in use.',httpStatus:409,suggestions:['sales-1','sales-2','sales-3']};
    return {ok:true,code,name};
  });
  await action('workspace-settings');
  find('[name=name]').value='Sales QA';
  find('[name=code]').value='sales';
  await submit();
  const suggestions=[...find('.form-error').querySelectorAll('button')];
  assert.deepEqual(suggestions.map(button=>button.textContent),['sales-1','sales-2','sales-3']);
  suggestions[1].click();
  assert.equal(find('[name=code]').value,'sales-2');
  assert.equal(find('[name=name]').value,'Sales QA');
  await submit();
  assert.equal(window.location.pathname,'/projects/sales-2/admin');
  assert.equal(find('.space b').textContent,'Sales QA');
  assert.equal(find('[data-action="nav-workspaces"]'),null);
  await action('nav-issues');
  assert.match(find('main').textContent,/SALES-2-001/);
  assert.equal(JSON.parse(calls.filter(c=>c.method==='PATCH').at(-1).body).code,'sales-2');
});

test('a project administrator can export, confirm archiving and explicitly reactivate',async t=>{
  const admin={...tester,role:'admin'};
  let deleteAt=null,tokens=[{id:3,name:'Archived integration',created:Date.now(),expires:Date.now()+86400000}];
  const {find,action,submit,calls}=await app(t,'/projects/mobile/admin',admin,(route,method,body)=>{
    if(route==='session')return {user:admin,workspace:{code:'mobile',name:'Mobile QA',deleteAt,...(deleteAt?{lifecycleId:82}:{})}};
    if(route==='tokens')return tokens;
    if(route==='tokens/3' && method==='DELETE'){tokens=[];return {ok:true};}
    if(route==='workspaces/mobile/settings')return {name:'Mobile QA',lifecycle:{id:82,status:'Active',protected:false}};
    if(route==='workspaces/mobile/lifecycle' && method==='PATCH'){
      deleteAt=JSON.parse(body).status==='Archive'?Date.now()+86400000:null;
      return {ok:true};
    }
  });
  await action('workspace-settings');
  assert.equal(find('dialog a[download]').getAttribute('href'),'/api/v2/workspaces/mobile/export?workspace=mobile');
  await action('archive-project:mobile');
  assert.match(find('dialog form').textContent,/permanently deleted in three months/);
  assert.equal(calls.some(c=>c.method==='PATCH'),false);
  await submit();
  assert.equal(find('main h2').textContent,'Archived project');
  assert.ok(find('main a[download]'));assert.ok(find('main time'));
  await action('account-security');
  assert.ok(find('dialog [name=currentPassword]'));assert.ok(find('dialog [data-action=confirm-logout-all]'));
  await action('dismiss');
  await action('archived-tokens');assert.match(find('dialog').textContent,/Archived integration/);
  assert.equal(find('dialog [data-action=create-api-token]'),null);
  await action('revoke-token-3');await submit();
  assert.match(find('dialog').textContent,/No API access tokens/);
  await action('dismiss');
  await action('activate-project:mobile');await submit();
  assert.ok(find('[data-action="workspace-settings"]'));
  // Reactivation restores what a sign-in shows: the session is read with its fix summary and the
  // sign-in reminders start again.
  const reactivated=calls.findIndex(c=>c.method==='PATCH' && JSON.parse(c.body).status==='Active');
  assert.ok(calls.slice(reactivated).some(c=>c.route==='session' && c.search.includes('includeFixSummary=1')));
  assert.deepEqual(calls.filter(c=>c.method==='PATCH').map(c=>JSON.parse(c.body)),[{status:'Archive',lifecycleId:82},{status:'Active',lifecycleId:82}]);
});

const healthFixture={unresolvedDays:30,nextBefore:null,items:[{id:1,attachment_count:2,status:'Open',title:'Save <failed>',
  inactiveReporter:1,inactiveAssignee:1,unresolvedAgeDays:31}]};

function idleClock(t,{window,document},now){
  t.mock.timers.enable(now===undefined?{apis:['setTimeout']}:{apis:['setTimeout','Date'],now});
  Object.defineProperty(document,'hidden',{configurable:true,value:false});
  document.hasFocus=()=>true;
  document.dispatchEvent(new window.Event('visibilitychange'));
  return async ms=>{t.mock.timers.tick(ms);await settle();};
}

test('health reminder waits for idle, gives the due dialog priority, and opens the issue report',async t=>{
  const admin={...tester,role:'project-admin'};
  const ui=await app(t,'/?workspace=mobile',admin,(route,method,body,url)=>{
    if(route==='session')return {user:admin,sessionExpires:123,workspace:{code:'mobile',name:'Mobile'}};
    if(route==='issues')return [{...ticket,due_date:'2020-01-01'}];
    if(route==='project-health')return url.searchParams.has('before')?{...healthFixture,items:[{...healthFixture.items[0],id:2,title:'Second issue'}]}:{...healthFixture,nextBefore:1};
    if(route==='issues/1')return {...ticket,files:[],history:[]};
  });
  const {find,window,action,calls}=ui, tick=idleClock(t,ui);
  const reads=()=>calls.filter(c=>c.route==='project-health').length;
  assert.equal(find('#dialog-title').textContent,'Issues due today');
  await tick(120000);assert.equal(reads(),0);
  await action('dismiss');
  await tick(119999);
  ui.document.dispatchEvent(new window.Event('pointermove'));
  await tick(119999);assert.equal(reads(),0);
  await tick(1);assert.equal(reads(),1);
  assert.equal(find('#dialog-title').textContent,'Project health');
  assert.equal(window.localStorage.getItem('project-health-seen:'+admin.id),'123');
  await action('nav-health');
  assert.equal(find('main h1').textContent,'Project health');
  assert.match(find('main').textContent,/assignee cannot sign in/);
  assert.match(find('main').textContent,/reporter cannot sign in/);
  assert.equal(find('main .health-warnings .file-tally').textContent,'2');
  assert.equal(ui.document.querySelectorAll('main .health-warnings li[data-message="warning"]').length,3);
  assert.match(find('main').textContent,/Unresolved for 31 days/);
  assert.equal(find('main .issue-link b').textContent,'Save <failed>');
  await action('more-health');assert.match(find('main').textContent,/Second issue/);
  await action('issue-1');assert.match(find('#dialog-title').textContent,/MOBILE-001/);
  await action('dismiss');await action('nav-overview');
  await tick(120000);assert.equal(reads(),3);
});

test('late idle checks cannot interrupt resumed work or restore a signed-out account',async t=>{
  const first=deferred(), second=deferred();let reads=0;
  const ui=await app(t,'/?workspace=mobile',{...tester,role:'admin'},route=>{
    if(route==='project-health')return ++reads===1?first.promise:second.promise;
    if(route==='logout')return {ok:true};
  });
  const tick=idleClock(t,ui);
  await tick(120000);assert.equal(reads,1);
  ui.document.dispatchEvent(new ui.window.Event('keydown'));
  first.resolve(healthFixture);await settle();assert.equal(ui.find('dialog').open,false);
  await tick(120000);assert.equal(reads,2);
  await ui.action('logout');
  second.resolve(healthFixture);await settle();
  assert.equal(ui.find('dialog').open,false);assert.equal(ui.find('[data-action=nav-health]'),null);
});

test('members can open a clean report without an idle reminder',async t=>{
  const ui=await app(t,'/?workspace=mobile',tester,route=>route==='project-health'?{...healthFixture,items:[]}:undefined);
  await idleClock(t,ui)(120000);
  assert.ok(!ui.calls.some(c=>c.route==='project-health'));
  await ui.action('nav-health');
  assert.match(ui.find('main').textContent,/No issue warnings/);
});

test('deadline milestones prompt even after a health check was acknowledged on an otherwise healthy project',async t=>{
  const admin={...tester,role:'admin'},deadline='2032-03-01';
  let notice=null;
  const ui=await app(t,'/?workspace=mobile',admin,(route,_method,_body,url)=>{
    if(route==='session')return {user:admin,sessionExpires:321,workspace:{code:'mobile',name:'Mobile'}};
    if(route==='project-health')return url.searchParams.get('view')==='deadline'
      ? {deadlineNotice:notice}:{...healthFixture,items:[],deadlineNotice:notice};
  });
  const tick=idleClock(t,ui,Date.parse('2032-02-28T23:50:00Z'));
  await ui.action('nav-health');
  assert.match(ui.find('main').textContent,/No issue warnings/);
  await ui.action('nav-overview');
  notice={deadline,days:1};
  await tick(599999);assert.equal(ui.find('dialog').open,false);
  await tick(1);
  assert.match(ui.find('dialog').textContent,/Project deadline tomorrow \(2032-03-01 UTC\)/);
  assert.doesNotMatch(ui.find('dialog').textContent,/Some issues need attention/);
  await ui.action('nav-health');
  assert.match(ui.find('[data-health-deadline]').textContent,/Project deadline tomorrow/);
  await tick(15*60000);assert.equal(ui.find('dialog').open,false);
  notice={deadline:'2032-03-05',days:5};
  await tick(15*60000);
  assert.match(ui.find('dialog').textContent,/Project deadline in 5 days \(2032-03-05 UTC\)/);
  assert.match(ui.find('[data-health-deadline]').textContent,/2032-03-05/);
  await ui.action('dismiss');
  notice=null;
  await tick(15*60000);assert.equal(ui.find('[data-health-deadline]').textContent,'');
});


test('reporter fix summary waits for due issues, acknowledges displayed counts and links to My reports',async t=>{
  const fixes=[{day:'2026-11-21',count:1},{day:'2026-11-20',count:3}];
  const ui=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='session')return {user:tester,workspace:{code:'mobile'},fixSummary:url.searchParams.has('includeFixSummary')?fixes:[]};
    if(route==='issues')return [{...ticket,due_date:'2020-01-01'}];
    if(route==='reporter-fixes/seen')return {ok:true};
  });
  assert.equal(ui.find('#dialog-title').textContent,'Issues due today');
  assert.ok(!ui.calls.some(c=>c.route==='reporter-fixes/seen'));
  await ui.action('dismiss');
  ui.find('dialog').dispatchEvent(new ui.window.Event('close'));
  await settle();
  assert.equal(ui.find('#dialog-title').textContent,'Fixes to your reports');
  assert.match(ui.find('dialog').textContent,/1 issue fixed on 2026-11-21/);
  assert.match(ui.find('dialog').textContent,/3 issues fixed on 2026-11-20/);
  assert.deepEqual(JSON.parse(ui.calls.find(c=>c.route==='reporter-fixes/seen').body),{reporterId:tester.id,days:fixes});
  ui.find('dialog [data-action=nav-mine]').click();await settle();
  assert.equal(ui.find('main h1').textContent,'My work');
});

test('feedback submits pasted screenshots and dropped files together',async t=>{
  const {action,find,window,drag,submit,calls}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='feedback')return {ok:true};
  });
  await action('feedback');
  const {elements}=find('dialog form');
  elements.title.value='Menu';
  elements.description.value='**Tab** skips the menu.';
  const paste=new window.Event('paste',{bubbles:true,cancelable:true});
  paste.clipboardData={files:[new window.File(['image'],'menu.png',{type:'image/png'})]};
  elements.description.dispatchEvent(paste);
  assert.ok(paste.defaultPrevented);
  drag(find('.attachment-drop'),'drop',[new window.File(['log'],'details.txt')]);
  find('#preview-tab').click();
  assert.equal(find('#preview-panel strong').textContent,'Tab');
  await submit();
  const {body}=calls.find(call=>call.route==='feedback');
  assert.equal(body.get('type'),'Feature request');
  assert.equal(body.get('description'),'**Tab** skips the menu.');
  assert.deepEqual(body.getAll('files').map(file=>file.name),['menu.png','details.txt']);
  assert.equal(find('dialog h2').textContent,'Thank you for improving the Issue-tracker.');
});

test('feedback above the profile keeps the draft on failure and dismisses only its own confirmation',async t=>{
  let reject=true;
  const {action,find,submit,window,calls}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='feedback')return reject?{error:'Could not save feedback'}:{ok:true};
  });
  const button=find('.feedback-link');
  assert.equal(button.textContent,'Improve Issue-tracker');
  assert.ok(button.nextElementSibling.matches('.side-foot'));
  let dismissLater;
  t.mock.method(window,'setTimeout',(callback,delay)=>{assert.equal(delay,4000);dismissLater=callback;});
  async function fill(){
    await action('feedback');
    const {elements}=find('dialog form');
    elements.type.value='Bug report';
    assert.equal(elements.contact.required,false);
    elements.contact.value='@sam';
    elements.title.value='Keyboard navigation';
    elements.description.value='Tab skips the menu.';
  }
  await fill();
  await submit();
  assert.equal(find('dialog .form-error').textContent,'Could not save feedback');
  assert.equal(find('dialog textarea').value,'Tab skips the menu.');
  assert.equal(dismissLater,undefined);
  reject=false;
  await submit();
  const post=calls.filter(c=>c.route==='feedback').at(-1);
  assert.equal(post.workspace,'mobile');
  assert.deepEqual(JSON.parse(post.body),{type:'Bug report',title:'Keyboard navigation',description:'Tab skips the menu.',contact:'@sam'});
  assert.equal(find('dialog h2').textContent,'Thank you for improving the Issue-tracker.');
  assert.equal(find('dialog .primary').textContent,'Close');
  assert.equal(find('[data-issue-total]').textContent,'1');
  dismissLater();
  assert.equal(find('dialog').open,false);

  await fill();
  await submit();
  await action('dismiss');
  await action('settings');
  dismissLater();
  assert.equal(find('dialog').open,true);
  assert.equal(find('dialog h2').textContent,'Settings');
});

test('UAT feedback appears in the current issue list after submission',async t=>{
  const issue={...ticket,id:2,title:'Keyboard navigation',area:'Feature request'};
  const {action,find,submit}=await app(t,'/?workspace=uat',{...tester,workspace:'uat'},route=>{
    if(route==='feedback')return issue;
  });
  await action('feedback');
  find('dialog input[name=title]').value=issue.title;
  find('dialog textarea').value='Support arrow keys.';
  await submit();
  assert.equal(find('[data-issue-total]').textContent,'2');
  assert.match(find('[data-recent-issues]').textContent,/Keyboard navigation/);
});

test('a legacy UAT link opens the renamed workspace and generates links with its public code',async t=>{
  const {find,window,action,calls}=await app(t,'/projects/uat/login',null,route=>{
    if(route==='session')return {user:null,workspace:{name:'Issue tracker',code:'issue-tracker',isDefaultWorkspace:true}};
  });
  assert.equal(window.location.pathname,'/projects/issue-tracker/login');
  assert.equal(find('.brand').textContent,'Issue tracker');
  assert.equal(find('.space b').textContent,'Issue tracker');
  assert.equal(find('.hero h1').textContent,'Issue tracker overview');
  assert.equal(find('.auth-workspace b').textContent,'Issue tracker');
  await action('dismiss');
  await action('free-signup');
  const name=find('dialog input[name=name]');
  name.value='Issue tracker';name.dispatchEvent(new window.Event('input',{bubbles:true}));
  assert.equal(find('dialog input[name=code]').value,'project-issue-tracker');
  assert.equal(calls[0].workspace,'uat');
});

test('mobile menu exposes its state, focuses navigation and returns focus on Escape',async t=>{
  const {action,find,document,window}=await app(t);
  const toggle=find('[data-action="menu"]');
  assert.equal(toggle.getAttribute('aria-controls'),find('.sidebar').id);
  assert.equal(toggle.getAttribute('aria-expanded'),'false');
  await action('menu');
  assert.equal(toggle.getAttribute('aria-expanded'),'true');
  assert.equal(document.activeElement,find('.sidebar nav button'));
  document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(toggle.getAttribute('aria-expanded'),'false');
  assert.equal(document.activeElement,toggle);
});

const pagedSession={workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true};

test('signed-in issue lists show accessible paperclip counts without opening issues or fetching files',async t=>{
  const attached={...ticket,attachment_count:2,assignee_id:tester.id,assignee:tester.name};
  const empty={...ticket,id:2,attachment_count:0};
  const older={...ticket,id:3};
  const {action,find,calls}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='session')return {...pagedSession,user:tester,browserAccounts:[tester]};
    if(route==='as/1/dashboard')return {counts:{Open:3},recent:[attached,empty,older],reported:[],due:{items:[],next:null}};
    if(route==='as/1/activity')return [];
    if(route==='as/1/issue-search'){
      if(url.searchParams.has('after'))return {items:[{...older,attachment_count:1}],next:null};
      return {items:[attached,empty],next:'[1,2]',total:3};
    }
    if(route==='as/1/project-health')return {items:[{...attached,unresolvedAgeDays:40}],unresolvedDays:30};
  });
  const tally=id=>find('main [data-action="issue-'+id+'"] small .file-tally');
  assert.equal(tally(1).textContent,'2');
  assert.ok(tally(1).querySelector('svg'));
  assert.equal(tally(1).getAttribute('aria-label'),'2 attachments');
  assert.equal(tally(2),null);
  assert.equal(tally(3),null);
  for(const view of ['issues','assigned','mine']){
    await action('nav-'+view);
    assert.equal(tally(1).textContent,'2');
    assert.equal(tally(2),null);
    await action('more-issues');
    assert.equal(tally(3).title,'1 attachment');
    assert.equal(tally(1).textContent,'2');
  }
  await action('nav-health');
  assert.equal(tally(1).textContent,'2');
  assert.ok(!calls.some(c=>/\b(?:issues|files)\//.test(c.route)));
});

test('attachment cleanup refreshes recent and due issue counts without changing the version or dropping a draft',async t=>{
  let count=1;
  const {action,find,document,window}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {...pagedSession,user:{...tester,locale:'zh-CN'}};
    if(route==='dashboard'){
      const issue={...ticket,due_date:'2020-01-01',attachment_count:count};
      return {counts:{Open:1},recent:[issue],reported:[],due:{items:[issue],next:null}};
    }
  });
  Object.defineProperty(document,'hidden',{value:false});
  assert.match(find('dialog .file-tally').title,/1.*附件/);
  await action('go-to-due-issues');
  assert.equal(find('.due-panel .file-tally').textContent,'1');
  assert.equal(find('.recent .file-tally').textContent,'1');
  const editor=find('[data-due-editor]');
  editor.open=true;editor.dispatchEvent(new window.Event('toggle'));
  const draft=editor.querySelector('textarea');
  draft.value='My work in progress';
  count=0;
  window.dispatchEvent(new window.Event('focus'));await settle();
  assert.equal(find('main .file-tally'),null);
  assert.equal(find('[data-due-editor] textarea').value,draft.value);
  assert.ok(draft.isConnected);
});

test('saving an issue from a later page keeps the loaded pages and the reader in place',async t=>{
  const admin={...tester,role:'admin'}, refreshed=deferred(), searches=[];
  const later={...ticket,id:8,title:'Second match'}, saved={...later,version:2,priority:'Low'};
  let edited=false;
  const {action,find,submit}=await app(t,'/?workspace=mobile',admin,(route,method,_body,url)=>{
    if(route==='session')return {...pagedSession,user:admin};
    if(route==='dashboard')return {counts:{Open:2},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issues/8'&&method==='GET')return {...(edited?saved:later),files:[],history:[]};
    if(route==='issues/8/triage'){edited=true;return {...saved,historyEntry:{kind:'triage',actor:'Dev',version:2,created:2,status:'Open',comment:'Priority: High → Low'}};}
    if(route==='issue-search'){
      searches.push(url.searchParams);
      const page=url.searchParams.has('after')?{items:[edited?saved:later],next:null}:
        {items:[{...ticket,id:7,title:'First match'}],next:'[1,7]',areas:['UI'],nextArea:null};
      return edited&&!url.searchParams.has('after')?refreshed.promise.then(()=>page):page;
    }
  });
  const rows=()=>[...find('#results').querySelectorAll('tbody tr')];
  await action('nav-issues');await action('more-issues');
  assert.equal(rows().length,2);
  await action('issue-8');await action('triage');
  find('[name=priority]').value='Low';await submit();
  // The saved row changes at once, and the second page stays while the refresh runs.
  assert.equal(rows().length,2);
  assert.match(rows()[1].querySelector('.pri').textContent,/Low/);
  assert.doesNotMatch(find('#results').textContent,/Loading/);
  refreshed.resolve();await settle();await settle();
  assert.equal(rows().length,2);
  assert.match(rows()[0].textContent,/First match/);
  assert.match(rows()[1].textContent,/Second match/);
  assert.match(rows()[1].querySelector('.pri').textContent,/Low/);
  const afterEdit=searches.slice(2);
  assert.ok(afterEdit.some(p=>!p.has('after')) && afterEdit.some(p=>p.get('after')==='[1,7]'));
});

test('Show more issues keeps keyboard focus on the results and the due list',async t=>{
  const today=new Date().toISOString().slice(0,10), nextIssues=deferred(), nextDue=deferred();
  const {action,find,document}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{Open:4},recent:[],reported:[],
      due:{items:[{...ticket,id:5,title:'Due first',due_date:today}],next:JSON.stringify([today,'',5])}};
    if(route==='issue-due')return nextDue.promise;
    if(route==='issue-search')return url.searchParams.has('after')?nextIssues.promise:
      {items:[{...ticket,id:7,title:'First match'}],next:'[1,7]',areas:[],nextArea:null};
  });
  find('dialog').open=false;
  const press=key=>{const button=find('[data-action="'+key+'"]');button.focus();button.click();};
  press('more-due');await settle();
  assert.equal(document.activeElement,find('.due-panel [data-more-pending]'));
  nextDue.resolve({items:[{...ticket,id:6,title:'Due second',due_date:today}],next:null});await settle();
  assert.ok(find('[data-due-id="6"]').contains(document.activeElement));
  await action('nav-issues');
  press('more-issues');await settle();
  assert.equal(document.activeElement,find('#results [data-more-pending]'));
  nextIssues.resolve({items:[{...ticket,id:8,title:'Second match'}],next:null});await settle();
  assert.equal(document.activeElement,find('[data-action="issue-8"]'));
});

test('moving focus to a field outside the open mobile menu closes it and keeps focus in the field',async t=>{
  const {action,find,document}=await app(t,'/?workspace=mobile',tester);
  await action('nav-issues');
  const toggle=find('[data-action="menu"]'), query=find('#query');
  await action('menu');
  assert.equal(document.activeElement,find('.sidebar nav button'));
  query.focus();query.click();await settle();
  assert.equal(toggle.getAttribute('aria-expanded'),'false');
  assert.equal(document.activeElement,query);
});

test('a tap outside the open mobile menu only closes the menu',async t=>{
  const {action,find,document,window}=await app(t,'/?workspace=mobile',tester);
  find('dialog').open=false;
  const toggle=find('[data-action="menu"]'), backdrop=find('.menu-backdrop');
  assert.equal(backdrop.previousElementSibling,find('#workspace-navigation'));
  await action('menu');
  const page=find('main').innerHTML;
  backdrop.dispatchEvent(new window.MouseEvent('click',{bubbles:true}));await settle();
  assert.equal(toggle.getAttribute('aria-expanded'),'false');
  assert.equal(find('#workspace-navigation').classList.contains('shown'),false);
  assert.equal(document.activeElement,toggle);
  assert.equal(find('main').innerHTML,page);
  assert.equal(find('dialog').open,false);
});

test('a refused search explains why instead of offering a retry',async t=>{
  const {action,find,window}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{Open:1},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-search')return url.searchParams.get('q')?{error:'Search for a shorter phrase.',httpStatus:400}:
      {items:[{...ticket,id:7,title:'First match'}],next:null,areas:[],nextArea:null};
  });
  await action('nav-issues');
  const query=find('#query');query.value='ЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ';query.dispatchEvent(new window.Event('input',{bubbles:true}));
  await delay(220);await settle();
  assert.match(find('#results').textContent,/Search for a shorter phrase\./);
  assert.equal(find('#results [data-action="more-issues"]'),null);
});

test('refresh revalidates every loaded page and keeps the reader\'s place',async t=>{
  const pages=22, focused=2000-21*50-3;
  let revision=0;
  const original=Array.from({length:pages*50},(_,k)=>({...ticket,id:2000-k,title:'Row '+(2000-k)}));
  const {action,find,document,window,calls}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,url)=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{Open:original.length},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-latest')return {latestNumber:2000,issueRevision:revision};
    if(route==='issue-search'){
      const offset=Number(url.searchParams.get('after')?.split(':')[1]??0);
      return {items:original.slice(offset,offset+50).map(row=>revision&&[2000,1001].includes(row.id)?{...row,title:'Edited'}:row),
        next:offset+50<original.length?revision+':'+(offset+50):null,
        total:original.length,latestNumber:2000,issueRevision:revision,areas:[],nextArea:null};
    }
  });
  Object.defineProperty(document,'hidden',{value:false});
  const rows=()=>find('#results').querySelectorAll('tbody tr');
  await action('nav-issues');
  for(let n=1;n<pages;n++)await action('more-issues');
  assert.equal(rows().length,pages*50);
  const deep=find('[data-action="issue-'+focused+'"]');
  deep.focus();
  const searches=()=>calls.filter(c=>c.route==='issue-search').length;
  const before=searches();
  // Someone edits issues at both ends. The refresh re-reads every loaded page, so the last rows
  // are current too, and keeps the reader's place.
  revision=1;
  window.dispatchEvent(new window.Event('focus'));
  await delay(120);await settle();
  assert.equal(searches()-before,pages);
  assert.equal(rows().length,pages*50);
  assert.match(find('[data-action="issue-2000"]').closest('tr').textContent,/Edited/);
  assert.match(find('[data-action="issue-1001"]').closest('tr').textContent,/Edited/);
  assert.equal(document.activeElement?.dataset.action,'issue-'+focused);
});

function keyboard(ui){
  return async (key,options={},target=ui.document.activeElement)=>{
    const event=new ui.window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...options});
    target.dispatchEvent(event);
    await settle();
    return event.defaultPrevented;
  };
}

test('Escape dismisses reporter sign in and related account dialogs from their fields',async t=>{
  const ui=await app(t,'/?workspace=uat',null);
  const {action,find,calls}=ui,press=keyboard(ui);
  for(const [path,field] of [
    [['new'],'title'],[['login'],'identity'],[['login'],'password'],[['login','register'],'email'],
    [['login','admin'],'identity'],[['login','admin','setup'],'setupKey'],
    [['login','admin','recover'],'password'],[['login','switch-workspace'],'code'],
  ]){
    for(const step of path)await action(step);
    const input=find(`#modal[open] input[name="${field}"]`);
    input.focus();
    assert.equal(await press('Escape',{isComposing:true}),false);
    assert.ok(find('#modal[open]'));
    assert.equal(await press('Escape'),true,path.join(' → '));
    assert.equal(find('#modal').open,false);
  }
  assert.equal(calls.some(call=>call.method==='POST'),false);
});

test('Escape closes untouched forms and native cancellation respects a draft',async t=>{
  const ui=await app(t,'/?workspace=mobile',tester);
  const {action,find,window}=ui,press=keyboard(ui);
  for(const step of ['new','feedback','settings']){
    await action(step);
    assert.ok(find('#modal[open]'));
    await press('Escape',{},ui.document.body);
    assert.equal(find('#modal').open,false);
  }
  await action('new');
  find('[name=title]').value='Keep this draft';
  window.confirm=()=>false;
  const cancel=new window.Event('cancel',{cancelable:true});
  find('#modal').dispatchEvent(cancel);
  assert.ok(cancel.defaultPrevented);
  assert.equal(find('#modal[open] [name=title]').value,'Keep this draft');
});

test('navigation scrolls the active page, sidebar, form and help independently',async t=>{
  const ui=await app(t,'/?workspace=mobile',tester);
  const {find,action,document}=ui,press=keyboard(ui);
  await action('nav-api');
  const page=document.documentElement,sidebar=find('.sidebar');
  Object.defineProperty(page,'clientHeight',{value:640});
  await press('j');
  await press('ArrowRight');
  assert.equal(page.scrollTop,640);
  await press('h');
  await press('ArrowUp');
  assert.equal(page.scrollTop,0);
  const summary=find('main details summary');
  await press('l',{},summary);
  assert.ok(summary.parentElement.open);
  await press('ArrowLeft',{},summary);
  assert.equal(summary.parentElement.open,false);
  await press('ArrowDown',{},sidebar.querySelector('button'));
  assert.equal(sidebar.scrollTop,40);
  assert.equal(page.scrollTop,0);
  await action('new');
  const dialog=find('#modal');
  await press('j',{},document.body);
  assert.equal(dialog.scrollTop,40);
  assert.equal(page.scrollTop,0);
  for(const key of ['h','j','k','l','ArrowLeft','ArrowDown','ArrowUp','ArrowRight']){
    assert.equal(await press(key,{},dialog.querySelector('textarea')),false);
  }
  await press('?',{shiftKey:true},dialog);
  assert.equal(find('.shortcut-help h3').textContent,'Pages and dialogs');
  await press('l',{},find('.shortcut-help button'));
  assert.equal(find('.shortcut-help').scrollTop,40);
  assert.equal(dialog.scrollTop,40);
});

test('arrow keys select issues and activity history scrolls without changing issues',async t=>{
  const rows=[1,2].map(id=>({...ticket,id}));
  const ui=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues')return rows;
    if(route==='issues/2')return {...rows[1],files:[],history:[]};
  });
  const {action,find,document}=ui,press=keyboard(ui);
  await action('nav-issues');
  await press('ArrowDown');
  await press('ArrowDown');
  assert.equal(document.activeElement.dataset.action,'issue-1');
  await press('ArrowUp');
  assert.equal(document.activeElement.dataset.action,'issue-2');
  const table=document.activeElement.closest('.table-scroll');
  Object.defineProperty(table,'scrollWidth',{value:900});
  await press('l');
  assert.equal(table.scrollLeft,40);
  await press('ArrowLeft');
  assert.equal(table.scrollLeft,0);
  await press('Enter');
  const history=find('.history');
  // jsdom has no layout, so emulate the browser clamping the history at each end.
  let top=0;
  Object.defineProperty(history,'scrollTop',{get:()=>top,set:value=>{top=Math.max(0,Math.min(80,value));}});
  history.focus();
  await press('j');
  await press('ArrowRight');
  assert.equal(history.scrollTop,80);
  assert.equal(find('#modal').scrollTop,0);
  await press('ArrowDown');
  assert.equal(find('#modal').scrollTop,40);
  await press('k');
  await press('ArrowUp');
  assert.equal(history.scrollTop,0);
  assert.equal(find('#modal').scrollTop,40);
  await press('k');
  assert.equal(find('#modal').scrollTop,0);
  assert.equal(find('.issue-navigation span').textContent,'1 / 2');
  await press('j',{},find('#modal'));
  assert.equal(find('#modal').scrollTop,40);
  await press('Escape');
  await press('r',{},document.body);
  assert.ok(find('#modal [data-form="new"]'));
  assert.equal(find('#modal').scrollTop,0);
});

test('shortcut help explains J and K separately for the list and the open issue',async t=>{
  const ui=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,files:[],history:[]};
  });
  const {action,find}=ui,press=keyboard(ui);
  await action('nav-issues');
  await action('shortcuts');
  const sections=()=>[...find('.shortcut-help[open]').querySelectorAll('section')];
  const headings=()=>sections().map(section=>section.querySelector('h3').textContent);
  const bindings=section=>Object.fromEntries([...section.querySelectorAll('dt')].map(term=>
    [term.textContent,term.nextElementSibling.textContent]));
  assert.deepEqual(headings(),['Issue list','Issue dialog','Image preview','Pages and dialogs','Workspace','Forms and help']);
  const list=bindings(sections()[0]);
  assert.equal(list['Select next issue'],'J / ↓');
  assert.equal(list['Select previous issue'],'K / ↑');
  await press('Escape',{},find('.shortcut-help button'));
  await action('issue-1');
  await press('?',{shiftKey:true},find('#modal'));
  assert.deepEqual(headings(),['Issue dialog','Issue list','Image preview','Pages and dialogs','Workspace','Forms and help']);
  const issue=bindings(sections()[0]);
  assert.equal(issue['Scroll issue down'],'J / ↓');
  assert.equal(issue['Scroll issue up'],'K / ↑');
  assert.equal(issue['Previous issue'],'H / ←');
  assert.equal(issue['Next issue'],'L / →');
  assert.deepEqual(bindings(sections()[1]),list);

  const help=find('.shortcut-help[open]');
  const close=help.querySelector('button');
  assert.equal(await press('j',{ctrlKey:true},close),false);
  assert.equal(help.scrollTop,0);
  assert.equal(await press('j',{},close),true);
  assert.equal(help.scrollTop,40);
  assert.equal(find('#modal').scrollTop,0);
  assert.equal(await press('k',{},close),true);
  assert.equal(help.scrollTop,0);
});

test('keyboard navigation follows visible rows, sequences and search controls',async t=>{
  const rows=[1,2].map(id=>({...ticket,id,title:'Issue '+id}));
  const ui=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues')return rows;
    const issue=rows.find(row=>route==='issues/'+row.id);
    if(issue)return {...issue,files:[],history:[]};
  });
  const {find,document}=ui,press=keyboard(ui);
  await press('g');await press('m');
  assert.ok(find('[aria-current="page"][data-action="nav-mine"]'));
  await press('g');await press('o');
  assert.ok(find('[aria-current="page"][data-action="nav-overview"]'));
  await press('/');
  assert.equal(document.activeElement.id,'query');
  assert.equal(await press('?',{shiftKey:true}),false);
  document.activeElement.blur();
  await press('f');
  assert.equal(document.activeElement.id,'status-filter');
  document.activeElement.blur();
  await press('g');await press('i');
  assert.ok(find('[aria-current="page"][data-action="nav-issues"]'));
  await press('j');
  assert.equal(document.activeElement.dataset.action,'issue-2');
  await press('j');await press('j');
  assert.equal(document.activeElement.dataset.action,'issue-1');
  await press('k');await press('Enter');
  assert.equal(find('.details h3').textContent,'Issue 2');
  await press('?',{shiftKey:true},find('#modal'));
  assert.match(find('.shortcut-help[open]').textContent,/G → O/);
  await press('Escape',{},find('.shortcut-help button'));
  await press('Escape',{repeat:true},find('#modal'));
  assert.ok(find('.issue-detail-modal[open]'));
  assert.equal(find('.shortcut-help'),null);
});

test('closing issue details resumes list navigation from the last viewed issue',async t=>{
  const rows=[1,2,3,4].map(id=>({...ticket,id,title:'Issue '+id}));
  const ui=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues')return rows;
    const issue=rows.find(row=>route==='issues/'+row.id);
    if(issue)return {...issue,files:[],history:[]};
  });
  const {action,document,find}=ui,press=keyboard(ui);
  await action('nav-issues');
  const link=id=>find(`#results [data-action="issue-${id}"]`);
  link(4).focus();
  await press('Enter');
  await press('ArrowRight',{},find('#modal'));
  await press('Escape');
  assert.equal(document.activeElement,link(3));
  await press('j');
  assert.equal(document.activeElement,link(2));
  await press('Enter');
  await action('previous-issue');
  await action('dismiss');
  assert.equal(document.activeElement,link(3));
  await press('k');
  assert.equal(document.activeElement,link(4));
});

test('focus returns to the originating overview list and reveals a collapsed due row',async t=>{
  const today=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
  const due=Array.from({length:6},(_,k)=>({...ticket,id:k+1,title:'Due '+(k+1),due_date:today}));
  const {find,action,document,window}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{Open:6},recent:due.slice(4),reported:[],due:{items:due,next:null}};
    const issue=due.find(row=>route==='issues/'+row.id);
    if(issue)return {...issue,files:[],history:[]};
  });
  await action('go-to-due-issues');
  const recent=find('[data-recent-issues] [data-action="issue-5"]');
  recent.click();await settle();
  await action('next-issue');
  find('#modal').dispatchEvent(new window.Event('cancel',{cancelable:true}));
  assert.equal(document.activeElement,find('[data-recent-issues] [data-action="issue-6"]'));
  find('[data-due-id="5"] .issue-link').click();await settle();
  await action('next-issue');
  await action('dismiss');
  const last=find('[data-due-id="6"]');
  assert.equal(last.hidden,false);
  assert.equal(document.activeElement,last.querySelector('.issue-link'));
});

test('issue keys focus permitted fields, protect drafts and submit a valid comment',async t=>{
  const ui=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,files:[],history:[]};
  });
  const {find,action,document,window}=ui,press=keyboard(ui);
  await action('issue-1');
  const command=key=>press(key,{},find('#modal'));
  await command('a');
  assert.equal(document.activeElement,find('[data-form=update] [name=assignee_id]'));
  assert.equal(find('[data-form=triage]'),null);
  for(const [key,field] of [['p','priority'],['e',null]]){
    await command(key);
    assert.ok(find('[data-form="triage"]'));
    if(field)assert.equal(document.activeElement.name,field);
    await action('issue-1');
  }
  await command('s');
  assert.equal(document.activeElement.name,'status');
  assert.equal(await press('Enter',{ctrlKey:true}),false);
  let copied;
  window.navigator.clipboard={writeText:async value=>{copied=value;}};
  await command('y');
  assert.equal(new URL(copied).searchParams.get('issue'),'1');
  const select=find('[name=status]');
  select.value='In progress';
  window.confirm=()=>false;
  await command('c');
  assert.ok(find('.issue-detail-modal[open]'));
  select.value=ticket.status;
  await command('c');
  assert.equal(document.activeElement.name,'comment');
  const form=find('[data-form="comment"]');
  let submissions=0;
  form.addEventListener('submit',event=>{event.preventDefault();event.stopPropagation();submissions++;});
  await press('Enter',{ctrlKey:true});
  assert.equal(submissions,0);
  document.activeElement.value='Confirmed';
  await press('Enter',{ctrlKey:true});
  assert.equal(submissions,1);
});

test('issue shortcuts ask once only when replacing a status draft',async t=>{
  const ui=await app(t,'/?workspace=mobile&issue=1',tester,route=>{
    if(route==='issues/1')return {...ticket,files:[],history:[]};
  });
  const {find,window,change}=ui,press=keyboard(ui);
  const command=key=>press(key,{},find('#modal'));
  const form=find('[data-form="update"]');
  change(form.elements.status,'Fixed');
  form.elements.comment.value='Keep the fix note';
  let copied,prompts=0;
  window.confirm=()=>{prompts++;return false;};
  window.navigator.clipboard={writeText:async value=>{copied=value;}};
  await command('y');
  assert.equal(new URL(copied).searchParams.get('issue'),'1');
  assert.equal(prompts,0);
  window.navigator.clipboard.writeText=async()=>{throw Error('Clipboard unavailable');};
  await command('y');
  assert.equal(prompts,1);
  assert.equal(find('[data-form="update"]'),form);
  assert.equal(form.elements.comment.value,'Keep the fix note');
  window.confirm=()=>{prompts++;return true;};
  await command('p');
  assert.equal(prompts,2);
  assert.equal(ui.document.activeElement,find('[data-form="triage"] [name=priority]'));
});

test('the signed-out default home reports, assigns, edits and resets issues without project access',async t=>{
  const {action,find,calls,submit,change}=await app(t,'/?workspace=issue-tracker',null,route=>
    route==='session'?{user:null,workspace:{name:'Issue tracker',code:'issue-tracker',isDefaultWorkspace:true}}:undefined);
  assert.ok(find('.demo-hero [data-action="new"]'));
  assert.ok(find('.demo-hero [data-action="free-signup"]'));
  assert.equal(find('.recent [data-action="issue-61"] .file-tally').textContent,'2');
  assert.equal(find('.recent [data-action="issue-57"] .file-tally'),null);
  // jsdom has no IndexedDB. This also exercises the visible, usable fallback.
  assert.match(find('main [role=status]').textContent,/Browser storage is unavailable/);
  await action('new');
  assert.ok(!find('[name=email]')&&!find('[data-analyze]'));
  const form=find('form[data-form=new]');
  form.elements.title.value='Receipt misses shipping';
  form.elements.description.value='Choose express delivery. Its cost is missing from the final receipt.';
  const self=[...form.elements.assignee_id.options].find(o=>o.text.includes('Guest user'));
  form.elements.assignee_id.value=self.value;
  await submit();
  assert.equal(find('[data-issue-total]').textContent,'62');
  for(const filter of ['assigned','mine']){
    await action('nav-'+filter);
    assert.ok(find('#results [data-action="issue-62"]'));
    assert.ok(!find('dialog[open]'));
  }
  await action('issue-62');
  assert.ok(!find('.details .demo-note'));
  await action('triage');
  find('[name=title]').value='test';
  change(find('[name=priority]'),'High');
  find('[name=due_date]').value='2020-01-01';
  await submit();
  assert.match(find('.details .demo-note').textContent,/Removed on/);
  assert.match(find('.history').textContent,/updated triage/);
  assert.equal(find('[name=assignee_id]').value,self.value);
  change(find('[name=assignee_id]'),'');
  find('[data-form=update] .primary').click();await settle();
  assert.equal(find('[name=assignee_id]').value,'');
  assert.match(find('.history').textContent,/Unassigned/);
  await action('dismiss');
  await action('nav-overview');
  assert.equal(find('[data-due-issues]').hidden,false);
  assert.ok(find('[data-due-id="62"]'));
  await action('workspace-settings');
  await action('reset-demo');
  assert.equal(find('[data-issue-total]').textContent,'62');
  await submit();
  assert.equal(find('[data-issue-total]').textContent,'61');
  assert.ok(!find('[data-action="issue-62"]'));
  assert.deepEqual(calls.map(c=>c.route),['session']);
});

test('the guest can manage a fictional team and try API requests with non-working tokens',async t=>{
  const {action,find,calls,submit,change}=await app(t,'/',null);
  await action('nav-users');
  assert.ok(!find('[data-action="invite-reporters"]'));
  assert.ok(!find('[data-action^="member-password-"]'));
  await action('add-member');
  assert.equal(find('dialog [name=email]').required,false);
  find('dialog [name=name]').value='Jean <QA>';
  await submit();
  assert.match(find('.member-list').textContent,/Jean <QA>/);
  assert.equal(find('.member-list qa'),null);
  await action('promote-8');await submit();
  await action('demote-8');await submit();
  await action('block-8');await submit();
  assert.ok(find('[data-action="block-8"]').textContent.includes('Unblock'));
  await action('new');
  assert.equal(find('[name=assignee_id] [value="8"]'),null);
  await action('dismiss');
  await action('nav-api');
  await action('create-api-token');
  find('dialog [name=name]').value='Pretend script';
  await submit();
  assert.match(find('.token-created input').value,/^demo_only_/);
  await action('dismiss');
  const request=find('[data-form=demo-request]');
  change(request.elements.endpoint,'assignees');
  request.requestSubmit();await settle();
  const names=JSON.parse(find('.demo-response pre').textContent);
  assert.ok(names.length>0 && names.every(m=>m.id!==8 && !Object.hasOwn(m,'email')));
  await action('dismiss');
  await action('revoke-token-2');await submit();
  assert.doesNotMatch(find('.token-list').textContent,/Pretend script/);
  await action('nav-health');
  assert.ok(find('main .health-warnings'));
  await action('workspace-settings');
  const settings=find('[data-form=workspace-settings]');
  settings.elements.name.value='My saved demo';
  settings.requestSubmit();await settle();
  await action('nav-overview');
  assert.match(find('main h1').textContent,/My saved demo/);
  assert.deepEqual(calls.map(c=>c.route),['session']);
});

test('demo covers open the matching evidence, and titles open editable example issues',async t=>{
  const {action,find,window,calls}=await app(t,'/',null);
  const play=t.mock.method(window.HTMLMediaElement.prototype,'play',async()=>{});
  assert.equal(find('.example-list').children.length,3);
  assert.equal(find('main video'),null);
  await action('watch-demo');
  assert.match(find('.tour-modal video').src,/\/demo\/report-issue\.mp4$/);
  assert.ok(find('.tour-modal video').controls);
  await action('dismiss');
  await action('preview-sample-61');
  assert.match(find('.attachment-viewer video').src,/\/demo\/checkout-taps\.mp4$/);
  assert.ok(find('.attachment-viewer video').controls);
  assert.equal(play.mock.callCount(),2);
  find('.attachment-viewer [autofocus]').click();
  assert.match(find('.details h3').textContent,/Checkout/);
  await action('next-issue');
  assert.match(find('.details h3').textContent,/Dashboard/);
  await action('dismiss');
  await action('preview-sample-58');
  assert.match(find('.attachment-viewer img').src,/\/demo\/report-total\.webp$/);
  find('.attachment-navigation button:last-child').click();
  assert.match(find('.attachment-viewer img').src,/\/demo\/corrected-total\.webp$/);
  find('.attachment-viewer [autofocus]').click();
  await action('dismiss');
  await action('issue-59');
  assert.ok(!find('.attachment-viewer')&&find('[data-action="triage"]'));
  assert.equal(find('.attachment-preview video').preload,'none');
  assert.deepEqual(calls.map(c=>c.route),['session']);
});

test('real issue deep links and other workspaces never enter the writable demo',async t=>{
  for(const path of ['/?issue=61','/?workspace=mobile','/projects/uat/login']){
    const {action,find,calls}=await app(t,path,null);
    assert.ok(find('dialog[open] [name=identity]'),path);
    assert.equal(find('.demo-hero'),null);
    assert.ok(!find('[data-action="workspace-settings"]'));
    await action('dismiss');await action('new');
    assert.ok(find('dialog[open] [name=identity]'));
    assert.deepEqual(calls.map(c=>c.route),['session']);
  }
});

test('signing into the default project isolates live and demo data in both directions',async t=>{
  let user=null;
  const {action,find,submit,calls}=await app(t,'/',null,route=>{
    if(route==='session')return {user,workspace:{code:'uat',name:'Issue tracker',isDefaultWorkspace:true}};
    if(route==='login'){user={...tester,workspace:'uat'};return {user};}
    if(route==='logout'){user=null;return {};}
  });
  await action('new');
  find('dialog [name=title]').value='Local report';
  find('dialog [name=description]').value='This report belongs only to the demo browser.';
  await submit();
  assert.ok(find('[data-action="issue-62"]'));
  await action('login');
  find('[name=identity]').value='Dev';
  find('[name=password]').value='sample-password';
  await submit();
  assert.equal(find('.demo-hero'),null);
  assert.match(find('main').textContent,/Save failed/);
  assert.doesNotMatch(find('main').textContent,/Local report/);
  assert.ok(!find('[data-action=workspace-settings]'));
  await action('logout');
  assert.ok(find('.demo-hero'));
  assert.doesNotMatch(find('main').textContent,/Save failed/);
  assert.deepEqual(calls.filter(c=>c.method==='POST').map(c=>c.route),['login','logout']);
});

test('the demo supports issue shortcuts without copying private links or writing to a project',async t=>{
  const ui=await app(t,'/?workspace=uat',null);
  await ui.action('nav-issues');
  await ui.action('issue-56');
  const press=keyboard(ui);
  const command=key=>press(key,{},ui.find('#modal'));
  assert.equal(await command('y'),false);
  assert.equal(ui.find('[data-action="share-issue"]'),null);
  assert.equal(await command('c'),true);
  ui.find('textarea[name=comment]').value='Tested again in the mobile browser.';
  await ui.submit();
  assert.match(ui.find('.history').textContent,/Tested again/);
  assert.equal(await command('s'),true);
  ui.change(ui.find('select[name=status]'),'In progress');
  await ui.submit();
  assert.equal(ui.find('#modal').open,false);
  await ui.action('issue-56');
  assert.equal(ui.find('select[name=status]').value,'In progress');
  await ui.action('dismiss');
  await ui.action('nav-mine');await delay(5);
  const row=ui.find('.work-results [data-action="issue-56"]').closest('li');
  assert.match(row.textContent,/Added a comment/);
  assert.match(row.textContent,/Changed status to In progress/);
  assert.equal(ui.find('#results [data-action="issue-56"]'),null);
  assert.deepEqual(ui.calls.map(c=>c.route),['session']);
});

test('a slow demo save never reopens an issue the visitor closed',async t=>{
  // A browser database whose write finishes only when the test allows it.
  let gate=null;
  const store={};
  const db={close(){},transaction(){
    const tx={objectStore:()=>({
      get(){
        const request={};
        queueMicrotask(()=>{
          request.result=store.value;request.onsuccess();
          const done=()=>tx.oncomplete();
          if(gate)gate.promise.then(done);else queueMicrotask(done);
        });
        return request;
      },
      put(value){store.value=value;},
    })};
    return tx;
  }};
  const ui=await app(t,'/?workspace=uat',null,()=>undefined,{prepare:window=>{
    window.indexedDB={open(){const request={result:db};queueMicrotask(()=>request.onsuccess());return request;}};
  }});
  await ui.action('nav-issues');
  await ui.action('issue-56');
  const press=keyboard(ui);
  await press('c',{},ui.find('#modal'));
  ui.find('textarea[name=comment]').value='Saved while the dialog closes.';
  gate=deferred();
  ui.find('dialog form').requestSubmit();
  await settle();
  // The visitor closes the issue while the save is still running.
  ui.window.confirm=()=>true;
  await press('Escape',{},ui.find('#modal'));
  assert.equal(ui.find('#modal').open,false);
  gate.resolve();
  await settle();await settle();
  assert.equal(ui.find('#modal').open,false);
});

test('a signed-out project login page has no issue changes or private links',async t=>{
  const ui=await app(t,'/login?workspace=uat',null);
  await ui.action('dismiss');
  await ui.action('nav-issues');
  await ui.action('issue-56');
  const press=keyboard(ui);
  for(const key of ['a','c','e','p','s','y']){
    assert.equal(await press(key,{},ui.find('#modal')),false);
  }
  assert.ok(ui.find('.issue-detail-modal[open]'));
  assert.equal(ui.find('#modal form'),null);
});

test('Mac shortcuts leave Command+R and Command+N to the browser',async t=>{
  const ui=browser(t);
  Object.defineProperty(ui.window.navigator,'platform',{value:'MacIntel'});
  const {trackerShortcuts}=await import('../public/shortcuts.js');
  const root=ui.find('#tracker');
  const {hint}=trackerShortcuts(root,{isBusy:()=>false});
  root.innerHTML=`<main class="shell"><button data-action="new"${hint('new')}></button>
    <button class="issue-link"${hint('open')}></button>
    <form><textarea></textarea><button${hint('submit')}>Submit</button></form></main>`;
  const press=keyboard(ui);
  const report=ui.find('[data-action="new"]');

  assert.equal(report.title,'R / N');
  assert.equal(report.getAttribute('aria-keyshortcuts'),'r n');

  let reported=0;
  report.onclick=()=>{reported++;};

  for(const key of ['n','r']){
    assert.equal(await press(key,{metaKey:true}),false);
    assert.equal(await press(key,{metaKey:true,repeat:true}),false);
    assert.equal(reported,0);
  }

  for(const key of ['n','r']){
    assert.equal(await press(key),true);
  }
  assert.equal(reported,2);

  assert.equal(await press('i',{metaKey:true}),true);

  let submitted=false;
  ui.find('form').onsubmit=event=>{event.preventDefault();submitted=true;};
  await press('Enter',{metaKey:true},ui.find('textarea'));
  assert.equal(submitted,true);

});

test('issue shortcuts use the displayed list and leave typing and dialogs alone',async t=>{
  const rows=[1,2].map(id=>({...ticket,id,title:'Issue '+id}));
  const {action,find,window,document}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues')return rows;
    const issue=rows.find(row=>route==='issues/'+row.id);
    if(issue)return {...issue,files:[],history:[]};
  });
  await action('nav-issues');
  async function press(key,options={},target=document.body){
    const event=new window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...options});
    target.dispatchEvent(event);
    await settle();
    return event.defaultPrevented;
  }
  for(const button of document.querySelectorAll('[data-action="new"]')){
    assert.equal(button.title,'R / N');
    assert.equal(button.getAttribute('aria-keyshortcuts'),'r n');

  }
  for(const key of ['r','n','i'])assert.equal(await press(key,{},find('#query')),false);
  for(const options of [{altKey:true},{metaKey:true},{shiftKey:true},{isComposing:true}]){
    assert.equal(await press('r',options),false);
  }
  // Layouts such as German type / with Shift, and Shift still leaves letter shortcuts alone.
  assert.equal(await press('/',{shiftKey:true}),true);
  assert.equal(document.activeElement,find('#query'));
  find('#query').blur();
  assert.equal(await press('R',{shiftKey:true}),false);
  assert.equal(await press('Enter',{shiftKey:true}),false);
  for(const key of ['r','n']){
    assert.equal(await press(key,{ctrlKey:true}),false);
    assert.equal(await press(key,{ctrlKey:true,repeat:true}),false);
    assert.equal(find('dialog[open] form[data-form="new"]'),null);

    assert.equal(await press(key),true);
    assert.ok(find('dialog[open] form[data-form="new"]'));
    assert.equal(await press('i'),false);
    await action('dismiss');

  }
  assert.equal(find('.issue-link').title,'I / Ctrl+I / Enter · J / K');
  assert.equal(await press('i'),true);
  assert.equal(find('.details h3').textContent,'Issue 2');
  await press('Escape',{},find('dialog'));
  const link=find('#results [data-action="issue-1"]');
  link.focus();
  assert.equal(await press('i',{ctrlKey:true},link),true);
  assert.equal(find('.details h3').textContent,'Issue 1');
  assert.equal(find('.issue-navigation span').textContent,'2 / 2');
});

test('issue dialog follows the displayed list and respects its ends and form controls',async t=>{
  const rows=['Session expires early','Login process is too long','Account settings'].map((title,index)=>({
    ...ticket,id:index+1,title,description:'It takes more than 15 seconds for the database to verify the login credentials.',
  }));
  const {action,find,window}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues')return rows;
    const issue=rows.find(row=>route==='issues/'+row.id);
    if(issue)return {...issue,files:[],history:[]};
  });
  await action('nav-issues');
  await action('issue-2');
  const key=async(key,element=find('dialog'))=>{
    element.dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
    await settle();
  };
  for(const [action,label,shortcut,aria] of [
    ['previous-issue','< Previous','H / ←','h ArrowLeft'],['next-issue','Next >','L / →','l ArrowRight'],
  ]){
    const button=find(`[data-action="${action}"]`);
    assert.equal(button.textContent,label);
    assert.equal(button.nextElementSibling.textContent,shortcut);
    assert.equal(button.title,shortcut);
    assert.equal(button.getAttribute('aria-keyshortcuts'),aria);
  }
  const position=()=>find('.issue-navigation span').textContent;
  assert.equal(position(),'2 / 3');
  const dialog=find('dialog');
  await key('j');
  assert.ok(dialog.scrollTop>0);
  assert.equal(position(),'2 / 3');
  await key('k');
  assert.equal(dialog.scrollTop,0);
  assert.equal(position(),'2 / 3');
  await key('h');
  assert.equal(position(),'1 / 3');
  await key('l');
  assert.equal(position(),'2 / 3');
  await key('j',find('dialog textarea'));
  await key('h',find('dialog select'));
  await key('ArrowDown',find('dialog select'));
  await key('ArrowRight',find('dialog textarea'));
  assert.equal(dialog.scrollTop,0);
  assert.equal(position(),'2 / 3');
  await key('ArrowDown',find('[data-action="next-issue"]'));
  assert.ok(dialog.scrollTop>0);
  assert.equal(position(),'2 / 3');
  await key('ArrowUp');
  assert.equal(dialog.scrollTop,0);
  assert.equal(position(),'2 / 3');
  await key('ArrowLeft');
  assert.equal(find('.details h3').textContent,rows[2].title);
  assert.ok(find('[data-action="previous-issue"]').disabled);
  await key('ArrowLeft');
  assert.equal(position(),'1 / 3');
  await action('next-issue');await key('ArrowRight');
  assert.equal(find('.details h3').textContent,rows[0].title);
  assert.ok(find('[data-action="next-issue"]').disabled);
  await key('ArrowRight');
  assert.equal(position(),'3 / 3');
  await action('previous-issue');
  assert.equal(position(),'2 / 3');
  await key('Escape',find('dialog select'));
  assert.equal(find('dialog').open,false);
  assert.ok(find('#results [data-action="issue-2"]'));
});

test('closing an issue with Escape or its close button asks before discarding a draft',async t=>{
  const rows=[1,2].map(id=>({...ticket,id,title:'Issue '+id,status:'Open'}));
  const ui=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues')return rows;
    const issue=rows.find(row=>route==='issues/'+row.id);
    if(issue)return {...issue,files:[],history:[]};
  });
  const {action,find,window,change}=ui;
  const prompts=[];let discard=false;
  window.confirm=message=>{prompts.push(message);return discard;};
  await action('nav-issues');
  // An untouched issue closes at once.
  await action('issue-2');
  find('[name=comment]').dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  await settle();
  assert.equal(prompts.length,0);assert.equal(find('#modal').open,false);
  await action('issue-2');
  change(find('[name=status]'),'Fixed');find('[name=comment]').value='Keep this fix note';
  find('[name=comment]').dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  await settle();
  assert.equal(prompts.length,1);assert.match(prompts[0],/Discard unsaved changes and close this issue/);
  assert.equal(find('#modal').open,true);assert.equal(find('[name=comment]').value,'Keep this fix note');
  await action('dismiss');
  assert.equal(prompts.length,2);assert.equal(find('#modal').open,true);
  discard=true;
  await action('dismiss');
  assert.equal(prompts.length,3);assert.equal(find('#modal').open,false);
});

test('closing a report or feedback form asks before discarding typed text or chosen files',async t=>{
  const ui=await app(t,'/?workspace=mobile',tester);
  const {action,find,window,drag}=ui;
  const prompts=[];let discard=false;
  window.confirm=message=>{prompts.push(message);return discard;};
  const escape=()=>find('#modal').dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  // An untouched form closes at once.
  await action('new');
  await action('dismiss');
  assert.equal(prompts.length,0);assert.equal(find('#modal').open,false);
  await action('new');
  find('[name=title]').value='Checkout fails';
  escape();await settle();
  assert.deepEqual(prompts,['Discard unsaved changes and close this form?']);
  assert.equal(find('#modal').open,true);assert.equal(find('[name=title]').value,'Checkout fails');
  await action('dismiss');
  assert.equal(prompts.length,2);assert.equal(find('#modal').open,true);
  discard=true;
  await action('dismiss');
  assert.equal(prompts.length,3);assert.equal(find('#modal').open,false);
  // A chosen file is a draft too.
  discard=false;
  await action('new');
  drag(find('.attachment-drop'),'drop',[new window.File(['proof'],'evidence.txt')]);
  await action('dismiss');
  assert.equal(prompts.length,4);assert.equal(find('#modal').open,true);
  discard=true;await action('dismiss');
  await action('feedback');
  find('dialog textarea').value='Tab skips the menu.';
  discard=false;
  escape();await settle();
  assert.equal(prompts.length,6);assert.equal(find('#modal').open,true);
});

test('closing Edit issue asks before discarding a changed work area or priority',async t=>{
  const {action,find,window,change}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='assignees')return [{id:9,name:'Alex'}];
    if(route==='issues/1')return {...ticket,reporter_id:8,assignee_id:9,files:[],history:[]};
  });
  const prompts=[];
  window.confirm=message=>{prompts.push(message);return false;};
  const focus=field=>field.dispatchEvent(new window.FocusEvent('focusin',{bubbles:true}));
  await action('triage');
  // Looking at a list without changing it is not a draft.
  focus(find('[name=priority]'));focus(find('[name=area]'));
  find('#modal').dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await settle();
  assert.equal(prompts.length,0);
  assert.equal(find('#modal').open,false);
  await action('issue-1');
  await action('triage');
  focus(find('[name=priority]'));
  change(find('[name=priority]'),'Low');
  await action('dismiss');
  assert.deepEqual(prompts,['Discard unsaved changes and close this form?']);
  assert.equal(find('#modal').open,true);assert.equal(find('[name=priority]').value,'Low');
  // Choosing the original value again leaves nothing to lose.
  change(find('[name=priority]'),'High');
  await action('dismiss');
  assert.equal(prompts.length,1);assert.equal(find('#modal').open,false);
});

test('Back from Add comment or Edit issue asks before discarding a draft',async t=>{
  const {action,find,window}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='assignees')return [];
    if(route==='issues/1')return {...ticket,reporter_id:8,files:[],history:[]};
  });
  const back=async()=>{find('#modal [data-action="issue-1"]').click();await settle();};
  const prompts=[];let discard=false;
  window.confirm=message=>{prompts.push(message);return discard;};
  // An empty comment form goes straight back to the issue.
  await action('comment');
  await back();
  assert.equal(prompts.length,0);assert.equal(find('form[data-form="comment"]'),null);
  await action('comment');
  find('[name=comment]').value='Half-written note';
  await back();
  assert.deepEqual(prompts,['Discard unsaved changes and close this form?']);
  assert.equal(find('[name=comment]').value,'Half-written note');
  discard=true;
  await back();
  assert.equal(prompts.length,2);assert.equal(find('form[data-form="comment"]'),null);assert.ok(find('form[data-form="update"]'));
  discard=false;
  await action('triage');
  find('[name=due_date]').value='2030-01-31';
  await back();
  assert.equal(prompts.length,3);assert.equal(find('[name=due_date]').value,'2030-01-31');
});

test('an empty filtered issue list offers to clear the search and filters',async t=>{
  const rows=[1,2].map(id=>({...ticket,id,title:'Issue '+id,priority:'Low'}));
  const {action,find}=await app(t,'/?workspace=mobile',tester,route=>{if(route==='issues')return rows;});
  await action('nav-issues');
  assert.equal(find('[data-action="clear-filters"]'),null);
  find('#priority-filter').click();find('#priority-options input[value="High"]').click();
  assert.match(find('#results').textContent,/No issues found/);
  await action('clear-filters');
  assert.equal(find('#priority-filter').value,'');assert.equal(find('#query').value,'');
  assert.equal(find('#results').querySelectorAll('tbody tr').length,2);
});

test('after a lapsed submission, another account signed in from the new tab never sees the previous account\'s data',async t=>{
  const admin={...tester,role:'admin'}, reporter={...tester,id:42,name:'Other reporter',role:'reporter'};
  let account=admin;
  const ui=await app(t,'/projects/mobile/admin',admin,(route,method)=>{
    if(route==='session')return {user:account,workspace:{name:'Mobile',code:'mobile'}};
    if(route==='users' && method==='GET')return [{id:9,name:'Private member',email:'private-member@example.invalid',role:'reporter',assignment_roles:[]}];
    if(route==='users' && method==='POST')return {error:'Sign in to access the testing workspace.',httpStatus:401};
  });
  const {action,find,submit}=ui;
  assert.match(find('main').textContent,/private-member@example\.invalid/);
  await action('add-member');
  for(const [name,value] of Object.entries({name:'New person',email:'new@example.invalid',password:'test-only-password'}))
    if(find('dialog [name='+name+']'))find('dialog [name='+name+']').value=value;
  await submit();
  assert.match(find('dialog .form-error').textContent,/session has expired/);
  // The person signs in as a reporter in the new tab, then closes the original dialog.
  account=reporter;
  await action('dismiss');
  assert.match(find('.profile').textContent,/Other reporter/);
  assert.doesNotMatch(document.body.textContent,/private-member@example\.invalid/);
});

test('a retry that succeeds after signing in again elsewhere settles the page on the browser\'s account',async t=>{
  const other={...tester,id:42,name:'Other reporter'};
  let account=tester, expired=true;
  const ui=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='session')return {user:account,workspace:{name:'Mobile',code:'mobile'}};
    if(route==='issues' && method==='POST')return expired?{error:'Sign in to access the testing workspace.',httpStatus:401}:{...ticket,id:5,title:'Checkout fails'};
  });
  const {action,find,submit}=ui;
  await action('new');
  find('[name=title]').value='Checkout fails';find('[name=description]').value='Steps';
  await submit();
  assert.match(find('dialog .form-error').textContent,/session has expired/);
  // Another account signs in from the new tab, and the same form is submitted again.
  account=other;expired=false;
  await submit();await settle();
  assert.match(find('.profile').textContent,/Other reporter/);
  assert.doesNotMatch(find('.profile').textContent,new RegExp(tester.name));
});

test('a session that lapses while submitting keeps the form and its draft, and offers sign-in in a new tab',async t=>{
  let signedIn=true;
  const ui=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='session')return {user:signedIn?tester:null,workspace:{name:'Mobile',code:'mobile'}};
    if(route==='issues' && method==='POST')return {error:'Sign in to access the testing workspace.',httpStatus:401};
  });
  const {action,find,submit,calls}=ui;
  await action('new');
  find('[name=title]').value='Checkout fails';find('[name=description]').value='Long reproduction notes';
  signedIn=false;
  await submit();
  const form=find('dialog form');
  assert.equal(form.dataset.form,'new');assert.equal(find('#modal').open,true);
  assert.equal(form.elements.title.value,'Checkout fails');assert.equal(form.elements.description.value,'Long reproduction notes');
  assert.match(form.querySelector('.form-error').textContent,/session has expired.*new tab/);
  const link=form.querySelector('.form-error a');
  assert.equal(link.target,'_blank');assert.equal(new URL(link.href,'https://tracker.test').pathname,'/projects/mobile/login');
  // Closing the form brings the page in line with the browser's account, which is now signed out.
  // The form still holds the draft, so closing it asks first.
  const prompts=[];
  ui.window.confirm=message=>{prompts.push(message);return true;};
  const sessionReads=calls.filter(c=>c.route==='session').length;
  await action('dismiss');
  assert.deepEqual(prompts,['Discard unsaved changes and close this form?']);
  assert.ok(calls.filter(c=>c.route==='session').length>sessionReads);
  assert.equal(find('dialog form')?.dataset.form,'login');
});

for(const [scenario,draft] of [
  ['assignment',({find,change})=>change(find('[name=assignee_id]'),'1')],
  ['status only',({find,change})=>change(find('[name=status]'),'In progress')],
  ['comment after reverting the status',({find,change})=>{
    change(find('[name=status]'),'Fixed');
    find('[name=comment]').value='Keep this fix note';
    change(find('[name=status]'),'Open');
  }],
  ['evidence with unchanged status',({find,window,drag})=>{
    drag(find('.attachment-drop'),'drop',[new window.File(['proof'],'evidence.txt')]);
  }],
]){
  test('issue navigation protects '+scenario,async t=>{
    const rows=[1,2,3].map(id=>({...ticket,id,title:'Issue '+id,status:scenario.startsWith('evidence')?'Fixed':'Open'}));
    const ui=await app(t,'/?workspace=mobile',tester,route=>{
      if(route==='issues')return rows;
      if(route==='assignees')return [tester];
      const issue=rows.find(row=>route==='issues/'+row.id);
      if(issue)return {...issue,files:[],history:[]};
    });
    const {action,find,window,calls}=ui;
    const prompts=[];
    let discard=false;
    window.confirm=message=>{prompts.push(message);return discard;};
    await action('nav-issues');
    await action('issue-2');
    draft(ui);
    const form=find('form[data-form=update]');
    const original=[form.elements.status.value,form.elements.comment.value,form.dataset.attachmentCount];
    await action('previous-issue');
    assert.equal(prompts.length,1);
    assert.match(prompts[0],/Discard unsaved changes/);
    assert.equal(find('.details h3').textContent,'Issue 2');
    assert.equal(find('form[data-form=update]'),form);
    assert.deepEqual([form.elements.status.value,form.elements.comment.value,form.dataset.attachmentCount],original);
    // Issue 3 may be read ahead in the background, but the cancelled move never shows it.
    assert.equal(find('#modal .issue-navigation').dataset.current,'2');
    await keyboard(ui)('ArrowDown',{},find('#modal'));
    assert.equal(prompts.length,1);
    await keyboard(ui)('l',{},find('#modal'));
    assert.equal(prompts.length,2);
    assert.equal(find('form[data-form=update]'),form);
    discard=true;
    find('[data-action=next-issue]').dispatchEvent(new window.KeyboardEvent('keydown',{
      key:'ArrowRight',bubbles:true,cancelable:true,
    }));
    await settle();
    assert.equal(prompts.length,3);
    assert.equal(find('.details h3').textContent,'Issue 1');
    await action('previous-issue');
    assert.equal(prompts.length,3);
    assert.equal(find('.details h3').textContent,'Issue 2');
    assert.equal(find('[name=comment]').value,'');
    assert.ok(!calls.some(call=>call.method!=='GET'));
  });
}

test('Overview refreshes counts, sidebar and activity without requiring a new issue',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let counts={Open:1}, failure=false;
  const {find,document,window,calls}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return failure?{httpStatus:503,error:'Unavailable'}:{counts,recent:[],reported:[],due:{items:[],next:null}};
  });
  Object.defineProperty(document,'hidden',{value:false,configurable:true});
  const reads=route=>calls.filter(c=>c.route===route).length;
  const total=()=>find('[data-issue-total]').textContent;
  counts={Open:2};
  t.mock.timers.tick(29999);await settle();
  assert.equal(total(),'1');
  t.mock.timers.tick(1);await settle();
  assert.equal(total(),'2');
  assert.equal(find('[data-action="metric-all"]').textContent,'2');
  assert.equal(reads('activity'),2);
  counts={Open:1,Fixed:1};
  Object.defineProperty(document,'hidden',{value:true});
  t.mock.timers.tick(30000);await settle();
  assert.equal(reads('dashboard'),2);
  Object.defineProperty(document,'hidden',{value:false});
  document.dispatchEvent(new window.Event('visibilitychange'));
  window.dispatchEvent(new window.Event('focus'));await settle();
  assert.equal(reads('dashboard'),3);
  assert.equal(find('[data-action="metric-resolved"]').textContent,'1');
  failure=true;
  t.mock.timers.tick(30000);await settle();
  assert.equal(total(),'2');
  assert.equal(find('[data-action="metric-resolved"]').textContent,'1');
});

test('Overview background refresh keeps focus and the due row being edited',async t=>{
  let due=[{...ticket,id:7,number:7,title:'Due soon',due_date:'2999-01-01',status:'Open'}];
  const {find,document,window,calls}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{Open:2},recent:[ticket],reported:[],due:{items:due,next:null}};
  });
  Object.defineProperty(document,'hidden',{value:false,configurable:true});
  const reads=()=>calls.filter(c=>c.route==='dashboard').length;
  // Close the sign-in reminder about the due issue; an open dialog pauses background checks.
  document.querySelector('dialog[open]')?.close();
  window.dispatchEvent(new window.Event('focus'));await settle();
  // An unchanged panel is not rebuilt, so a keyboard user's focus stays on the same link.
  const link=find('[data-recent-issues] [data-action]');
  link.focus();
  const before=reads();
  window.dispatchEvent(new window.Event('focus'));await settle();
  assert.equal(reads(),before+1);
  assert.ok(link.isConnected);
  assert.equal(document.activeElement,link);
  // A teammate's change drops the issue from the due list while someone is typing in its editor.
  const editor=find('[data-due-editor]');
  editor.open=true;editor.dispatchEvent(new window.Event('toggle'));
  const status=editor.querySelector('select[name=status]');
  status.focus();
  status.value='In progress';status.dispatchEvent(new window.Event('change',{bubbles:true}));
  assert.equal(document.activeElement,status);
  due=[];
  window.dispatchEvent(new window.Event('focus'));await settle();
  assert.equal(reads(),before+2);
  assert.ok(status.isConnected);
  assert.equal(document.activeElement,status);
  assert.equal(status.value,'In progress');
});

test('All issues checks for new reports every 30 seconds and keeps the selected filters',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let latestNumber=0;
  const other={...ticket,reporter_id:2,reporter:'Another tester'};
  const {action,change,find,document,window,calls}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{Open:latestNumber},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-search')return {items:latestNumber?[other]:[],total:latestNumber,latestNumber,next:null};
    if(route==='issue-latest')return {latestNumber};
  });
  Object.defineProperty(document,'hidden',{value:false,configurable:true});
  await action('nav-issues');
  find('#priority-filter').click();find('#priority-options input[value="High"]').click();
  change(find('#issue-order'),'priority');
  await settle();
  const count=route=>calls.filter(c=>c.route===route).length;
  const searches=count('issue-search');
  t.mock.timers.tick(29999);await settle();
  assert.equal(count('issue-latest'),0);
  t.mock.timers.tick(1);await settle();
  assert.equal(count('issue-latest'),1);
  assert.equal(count('issue-search'),searches);
  latestNumber=1;
  t.mock.timers.tick(30000);await settle();
  assert.match(find('#results').textContent,/Another tester/);
  assert.equal(find('.issue-result-count').textContent,'Total issues 1');
  assert.equal(find('[data-issue-total]').textContent,'1');
  const params=new URLSearchParams(calls.filter(c=>c.route==='issue-search').at(-1).search);
  assert.equal(params.get('priority'),'High');
  assert.equal(params.get('order'),'priority');
  Object.defineProperty(document,'hidden',{value:true});
  t.mock.timers.tick(30000);await settle();
  assert.equal(count('issue-latest'),2);
  Object.defineProperty(document,'hidden',{value:false});
  document.dispatchEvent(new window.Event('visibilitychange'));await settle();
  assert.equal(count('issue-latest'),3);
  assert.equal(count('issue-search'),searches+1);
  window.dispatchEvent(new window.Event('focus'));await settle();
  assert.equal(count('issue-latest'),4);
  assert.equal(count('issue-search'),searches+1);
  await action('nav-mine');
  window.dispatchEvent(new window.Event('focus'));await settle();
  t.mock.timers.tick(30000);await settle();
  assert.equal(count('issue-latest'),4);
});

test('All issues refreshes an older ticket after 30 seconds without a new report',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let older=ticket;
  const {action,document,find,calls}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{Open:2},recent:[],reported:[],due:{items:[],next:null}};
    const latest={latestNumber:2,issueRevision:older.version};
    if(route==='issue-search')return {...latest,items:[{...ticket,id:2,updated:2},older],next:null};
    if(route==='issue-latest')return latest;
  });
  Object.defineProperty(document,'hidden',{value:false});
  await action('nav-issues');
  const row=()=>find('#results tbody tr:last-child').textContent;
  assert.match(row(),/Open.*Unassigned/);
  older={...ticket,status:'Fixed',assignee:'Sam',updated:1,version:2};
  t.mock.timers.tick(30000);await settle();
  assert.match(row(),/Fixed.*Sam/);
  t.mock.timers.tick(30000);await settle();
  assert.equal(calls.filter(c=>c.route==='issue-search').length,2);
});

test('All issues retries a failed sidebar update even after the list caught up',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let latestNumber=1, fail=false;
  const {action,document,find,calls}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return fail?{httpStatus:503,error:'Unavailable'}:{counts:{Open:latestNumber},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-search')return {items:[],latestNumber,next:null};
    if(route==='issue-latest')return {latestNumber};
  });
  Object.defineProperty(document,'hidden',{value:false});
  await action('nav-issues');
  latestNumber=2;
  fail=true;
  t.mock.timers.tick(30000);await settle();
  assert.equal(find('[data-issue-total]').textContent,'1');
  fail=false;
  t.mock.timers.tick(30000);await settle();
  assert.equal(find('[data-issue-total]').textContent,'2');
  assert.equal(calls.filter(c=>c.route==='issue-search').length,2);
});

test('a text search checks for new reports at most every 10 minutes',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date']});
  let latestNumber=1;
  const {find,document,window,calls}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-search')return {items:[ticket],latestNumber,next:null};
    if(route==='issue-latest')return {latestNumber};
  });
  Object.defineProperty(document,'hidden',{value:false,configurable:true});
  find('[data-action="nav-issues"]').click();await settle();
  const query=find('#query');query.value='save';query.dispatchEvent(new window.Event('input',{bubbles:true}));
  t.mock.timers.tick(180);await settle();
  const count=route=>calls.filter(c=>c.route===route).length;
  const searches=count('issue-search');
  latestNumber=2;
  for(let i=0;i<19;i++){t.mock.timers.tick(30000);await settle();}
  window.dispatchEvent(new window.Event('focus'));await settle();
  assert.equal(count('issue-latest'),0);
  assert.equal(count('issue-search'),searches);
  t.mock.timers.tick(30000);await settle();
  assert.equal(count('issue-latest'),1);
  assert.equal(count('issue-search'),searches+1);
  assert.equal(new URLSearchParams(calls.filter(c=>c.route==='issue-search').at(-1).search).get('q'),'save');
  // The refresh restarts the 10 minutes.
  window.dispatchEvent(new window.Event('focus'));await settle();
  assert.equal(count('issue-latest'),1);
});

test('a slow automatic refresh cannot replace a newer All issues search',async t=>{
  const pending=deferred();
  let checks=0, searches=0;
  const {action,find,document,window}=await app(t,'/?workspace=mobile',tester,(route,method,body,url)=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-latest'){checks++;return {latestNumber:2};}
    if(route==='issue-search'){
      if(url.searchParams.has('priority'))return {items:[],next:null,latestNumber:2};
      return ++searches===1?{items:[ticket],next:null,latestNumber:1}:pending.promise;
    }
  });
  Object.defineProperty(document,'hidden',{value:false});
  await action('nav-issues');
  document.dispatchEvent(new window.Event('visibilitychange'));await settle();
  window.dispatchEvent(new window.Event('focus'));await settle();
  assert.equal(checks,1);
  assert.equal(searches,2);
  assert.match(find('#results').textContent,/Save failed/);
  find('#priority-filter').click();find('#priority-options input[value="Low"]').click();await settle();
  pending.resolve({items:[ticket],next:null,latestNumber:2});await settle();
  assert.match(find('#results').textContent,/No issues found/);
});

for(const actionName of ['share-issue','comment','triage','delete-issue']){
  test('leaving a status draft requires confirmation for '+actionName,async t=>{
    const {find,window,change,action,drag}=await app(t,'/?workspace=mobile&issue=1',tester,(route,method)=>{
      if(route==='issues/1')return method==='PATCH'?{error:'Changed',httpStatus:409}:{...ticket,history:[],files:[]};
    });
    const prompts=[];
    window.confirm=msg=>{prompts.push(msg);return false;};
    const form=find('dialog form[data-form=update]');
    change(form.elements.status,'Fixed');
    form.elements.comment.value='Keep this fix explanation';
    drag(form.querySelector('.attachment-drop'),'drop',[new window.File(['result'],'report.txt',{type:'text/plain'})]);
    const leave=()=>action(actionName);
    await leave();
    assert.deepEqual(prompts,['Discard unsaved changes and close this issue?']);
    assert.equal(find('dialog form[data-form=update]'),form);
    assert.equal(form.elements.comment.value,'Keep this fix explanation');
    assert.equal(form.dataset.attachmentCount,'1');
    window.confirm=()=>true;
    await leave();
    assert.equal(form.isConnected,false);
  });
}

test('Reload issue after a conflict keeps the unsent status, note, build and files',async t=>{
  let version=1;
  const {find,window,change,drag,submit}=await app(t,'/?workspace=mobile&issue=1',tester,(route,method)=>{
    if(route!=='issues/1')return;
    if(method==='PATCH'){version=2;return {error:'This issue changed. Reopen it to get the latest version.',httpStatus:409};}
    return {...ticket,version,title:'Version '+version,history:[],files:[]};
  });
  const prompts=[];
  window.confirm=msg=>{prompts.push(msg);return false;};
  const form=find('dialog form[data-form=update]');
  change(form.elements.status,'Fixed');
  form.elements.comment.value='Keep this fix explanation';
  form.elements.fixed_in_build_version.value='2.4.1';
  drag(form.querySelector('.attachment-drop'),'drop',[new window.File(['result'],'report.txt',{type:'text/plain'})]);
  await submit();
  find('.form-error [data-action="issue-1"]').click();await settle();
  assert.deepEqual(prompts,[]);
  assert.equal(find('.details h3').textContent,'Version 2');
  const next=find('dialog form[data-form=update]');
  assert.notEqual(next,form);
  assert.deepEqual([next.elements.status.value,next.elements.comment.value,next.elements.fixed_in_build_version.value,next.dataset.attachmentCount],
    ['Fixed','Keep this fix explanation','2.4.1','1']);
});

test('a normal closure after reopening a deleted issue restores the delete action during reconciliation',async t=>{
  const prior={...ticket,status:'Closed',version:2,files:[],history:[{kind:'deletion',version:2,created:2,actor:'Dev',status:'Closed'}]};
  const fresh={...prior,version:5,history:[
    {kind:'status',status:'Closed',version:5,actor:'Other',created:5},
    {kind:'status',status:'Open',version:4,actor:'Other',created:4},
    {kind:'comment',version:3,status:'Closed',actor:'Dev',created:3,comment:'ok'},...prior.history]};
  let reads=0;
  const {find,action,submit,document}=await app(t,'/?workspace=mobile&issue=1',tester,route=>{
    if(route==='issues/1')return ++reads===1?prior:fresh;
    if(route==='issues/1/comments')return {...ticket,version:5,status:'Closed',historyEntry:fresh.history[2]};
  });
  assert.equal(find('[data-action="delete-issue"]'),null);
  await action('comment');
  find('dialog textarea').value='ok';
  await submit();
  assert.equal(document.querySelectorAll('[data-action="delete-issue"]').length,1);
  await action('delete-issue');
  assert.ok(find('[data-form="delete-issue"]'));
});

test('an open preview follows refreshed attachments and restores focus to the replacement thumbnail',async t=>{
  const prior={...ticket,files:[{name:'1.png',id:'img',type:'image/png',event_version:1}],history:[]};
  const fresh={...prior,version:3,files:[...prior.files,{name:'2.png',id:'img2',type:'image/png',event_version:3}]};
  let reads=0;
  const refresh=deferred();
  const {find,action,document,submit}=await app(t,'/?workspace=mobile&issue=1',tester,route=>{
    if(route==='issues/1')return ++reads===1?prior:refresh.promise;
    if(route==='issues/1/comments')return {...ticket,version:3,historyEntry:{version:2,kind:'comment'}};
  });
  await action('comment');
  find('dialog textarea').value='ok';
  await submit();
  find('button.attachment-preview').focus();
  await action('preview-attachment');
  assert.equal(find('.attachment-navigation'),null);
  refresh.resolve(fresh);
  await settle();
  assert.equal(find('.attachment-position').textContent,'1 / 2');
  assert.equal(find('.attachment-navigation [aria-keyshortcuts="h ArrowLeft"]').title,'H / ←');
  assert.equal(find('.attachment-navigation [aria-keyshortcuts="l ArrowRight"]').title,'L / →');
  find('.attachment-navigation [aria-keyshortcuts="l ArrowRight"]').click();
  assert.equal(find('.attachment-viewer h2').textContent,'2.png');
  find('.attachment-viewer [autofocus]').click();
  assert.equal(document.activeElement,find('.media [data-file-id="img2"]'));
});

test('posting a comment after site cleanup clears deleted links and attachment counts without a reload',async t=>{
  let reads=0;
  const {find,submit,action}=await app(t,'/?workspace=mobile&issue=1',tester,route=>{
    if(route==='issues/1'){
      reads++;
      return {...ticket,files:[{id:'file',name:'trace.log',type:'application/octet-stream',event_version:1}],
        history:[{kind:'status',actor:'Dev',version:1,status:'Open',created:1}]};
    }
    if(route==='issues/1/comments')return {...ticket,version:2,files:[],
      historyEntry:{kind:'comment',actor:'Dev',version:2,created:2,status:'Open',comment:'checked'}};
  });
  assert.ok(find('.media a'));
  assert.ok(find('.history-attachments'));
  await action('comment');
  find('dialog textarea').value='checked';
  await submit();
  assert.equal(find('.media a'),null);
  assert.equal(find('.history-attachments'),null);
  assert.equal(reads,1);
});

const overdueTicket=id=>({...ticket,id,title:'Issue '+id,due_date:'2000-01-01'});
test('refreshing an expanded due list follows the new cursor and replaces stale later pages',async t=>{
  const page1=Array.from({length:50},(_,i)=>overdueTicket(i+1));
  let changed=false;
  const {find,action,document,change,calls}=await app(t,'/?workspace=mobile',tester,(route,method,_body,url)=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{Open:52},recent:[],reported:[],due:{
      items:page1.map(issue=>changed&&issue.id===1?{...issue,status:'In progress',version:2}:issue),next:changed?'fresh':'old'}};
    if(route==='issue-due'){
      assert.equal(url.searchParams.get('after'),changed?'fresh':'old');
      return {items:[overdueTicket(51),overdueTicket(changed?53:52)],next:null};
    }
    if(route==='issues/1'&&method==='PATCH'){changed=true;return {...overdueTicket(1),status:'In progress',version:2};}
  });
  await action('go-to-due-issues');
  await action('more-due-shown');
  await action('more-due');
  assert.ok(find('[data-due-id="52"]'));
  await expandDueIssue(find,51);
  const retained=find('[data-due-id="51"] form');
  change(retained.elements.status,'Closed');
  retained.elements.comment.value='Keep editing';
  await expandDueIssue(find,1);
  const first=find('[data-due-id="1"] form');
  change(first.elements.status,'In progress');
  first.requestSubmit();
  await settle();
  assert.deepEqual([...document.querySelectorAll('main [data-due-id]')].slice(-3).map(el=>el.dataset.dueId),['50','51','53']);
  assert.equal(calls.filter(call=>call.route==='issue-due').length,2);
  assert.equal(find('[data-action="more-due"]'),null);
  assert.equal(find('[data-due-id="51"] form'),retained);
  assert.equal(retained.elements.comment.value,'Keep editing');
});

test('saving one due issue keeps a displaced draft and restores its note and staged files against current data',async t=>{
  let changed=false;
  const {find,action,change,window,drag,FormData}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{Open:changed?1:2},recent:[],reported:[],due:{
      items:changed?[{...overdueTicket(1),status:'In progress',version:2}]:[overdueTicket(1),overdueTicket(2)],next:null}};
    if(route==='issues/1'&&method==='PATCH'){changed=true;return {...overdueTicket(1),status:'In progress',version:2};}
    if(route==='issues/2')return {...overdueTicket(2),due_date:null,version:3,files:[],history:[]};
  });
  await action('go-to-due-issues');
  await expandDueIssue(find,2);
  const other=find('[data-due-id="2"] form');
  change(other.elements.status,'Fixed');
  other.elements.comment.value='Fix note to preserve';
  drag(other.querySelector('.attachment-drop'),'drop',[new window.File(['test'],'report.txt',{type:'text/plain'})]);
  await expandDueIssue(find,1);
  const first=find('[data-due-id="1"] form');
  change(first.elements.status,'In progress');
  first.requestSubmit();
  await settle();
  assert.equal(find('main [data-due-id="2"]'),null);
  assert.equal(find('[data-due-drafts] textarea[readonly]').value,'Fix note to preserve');
  find('[data-due-drafts] button').click();
  await settle();
  const form=find('dialog form[data-form=update]');
  assert.equal(form.elements.status.value,'Fixed');
  assert.equal(form.elements.comment.value,'Fix note to preserve');
  assert.equal(new FormData(form).get('files').name,'report.txt');
});

test('a Fixed issue allows a build correction without another fix comment',async t=>{
  const {action,find,window,submit,calls}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route!=='issues/1')return;
    if(method==='PATCH')return {ok:true};
    return {...ticket,status:'Fixed',version:2,fixed_in_build_version:'v2 <beta>',files:[],
      history:[{version:2,actor:'Dev',status:'Fixed',created:2,fixed_in_build_version:'v2 <beta>'}]};
  });
  await action('issue-1');
  const build=find('[name=fixed_in_build_version]'), save=find('form[data-form=update] button.primary');
  assert.equal(build.value,'v2 <beta>');
  assert.equal(find('.history .issue-build-version').textContent,build.value);
  assert.ok(save.disabled && find('[name=comment]').disabled);
  build.value=' v2.1 ';
  build.dispatchEvent(new window.Event('input',{bubbles:true}));
  assert.equal(save.disabled,false);
  await submit();
  assert.deepEqual(JSON.parse(calls.find(c=>c.method==='PATCH').body),{status:'Fixed',version:2,fixed_in_build_version:'v2.1'});
});

test('sidebar switches to signed-in projects and both brand links go home',async t=>{
  const {find,action,window}=await app(t,'/projects/mobile/login',tester,route=>route==='session'?{
    user:tester,workspace:{name:'Mobile',code:'mobile',otherWorkspaces:[
      {id:22,code:'web',name:'Web <QA>'},{id:23,code:'sales',name:'Sales'}
    ]}
  }:undefined);
  let target;
  globalThis.location={origin:window.location.origin,assign:url=>{target=url;}};
  for(const selector of ['.brand','.mobilebrand'])assert.equal(find(selector).getAttribute('href'),'/');
  find('summary.space').click();
  const links=find('.workspace-switcher[open]').querySelectorAll('button');
  assert.deepEqual([...links].map(a=>a.dataset.action),['open-project-22','open-project-23']);
  assert.equal(links[0].querySelector('b').textContent,'Web <QA>');
  await action('open-project-22');
  assert.equal(target,'/?workspace=web');
  assert.equal(window.sessionStorage.getItem('tracker:account:web'),'22');
});

test('a reopened issue labels its last fix build as previous',async t=>{
  const {action,find}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,status:'Open',version:3,fixed_in_build_version:'v2',files:[],history:[]};
  });
  await action('issue-1');
  const label=[...find('dialog').querySelectorAll('small')].find(el=>/build version/.test(el.textContent));
  assert.equal(label?.textContent,'Previously fixed in build version');
});

test('the owner previews the workspace before uploading its TAR and sees the restored workspace',async t=>{
  const metadata=JSON.stringify({code:'saved',name:'Saved <QA>',formatVersion:9});
  const archive=new Blob([('project.json'.padEnd(124,'\0')+metadata.length.toString(8)).padEnd(512,'\0'),metadata]);
  const restored=[];
  const {action,find,submit}=await app(t,'/',{...tester,role:'admin',workspace:'uat'},(route,method,body)=>{
    if(route==='workspaces')return restored;
    if(route==='workspaces/restore'){
      assert.equal(method,'POST');
      assert.equal(body,archive);
      restored.push({code:'saved',name:'Saved <QA>'});
      return {code:'saved'};
    }
  });
  await action('nav-workspaces');
  await action('restore-workspace');
  const input=find('dialog input[type=file]');
  input.required=false;
  Object.defineProperty(input,'files',{value:[archive]});
  await submit();
  assert.match(find('dialog').textContent,/Saved <QA> \(saved\)/);
  assert.equal(restored.length,0);
  await submit();
  assert.equal(find('.owner-workspace h3').textContent,'Saved <QA>');
});

test('only the owner edits a project issue limit and can clear it',async t=>{
  const {find,action,submit,calls}=await app(t,'/?workspace=uat',{...tester,role:'admin',workspace:'uat'},route=>{
    if(route==='workspaces/uat/settings')return {settingsVersion:2,name:'UAT',issueCount:105,issueLimit:99,videoMiB:20,minLength:10,usedBytes:0};
  });
  await action('workspace-settings');
  assert.equal(find('[data-action=request-issue-limit]'),null);
  assert.match(find('.issue-limit').textContent,/105 \/ 99 issues.*106%/);
  assert.match(find('[name=issueLimit]').closest('label').nextElementSibling.textContent,/Fixed and closed issues count toward the limit/);
  assert.equal(find('.issue-limit meter').value,99);
  const input=find('[name=issueLimit]');
  assert.equal(input.value,'99');
  input.value='';
  await submit();
  assert.deepEqual(JSON.parse(calls.find(c=>c.method==='PATCH').body),{issueLimit:null,previous:{issueLimit:99}});
});

test('admin requests a limit change without losing unsaved settings',async t=>{
  const {find,action,calls}=await app(t,'/?workspace=mobile',{...tester,role:'project-admin'},route=>{
    if(route==='workspaces/mobile/settings')return {settingsVersion:2,name:'Mobile',issueCount:77,issueLimit:99,minLength:10,usedBytes:0,
      areaSettings:{projectType:'Operations',workAreas:['General'],revision:4}};
    if(route==='issue-limit-requests')return {emailed:true};
  });
  await action('workspace-settings');
  assert.equal(find('[name=issueLimit]'),null);
  assert.match(find('.issue-limit .usage-summary').textContent,/77 \/ 99 issues.*77%/);
  assert.match(find('.limit-actions').textContent,/Completed and closed issues count toward the limit/);
  assert.equal(find('.issue-limit meter').value,77);
  assert.equal(find('.issue-limit meter').max,99);
  assert.ok(find('[data-project-usage].usage-summary'));
  find('[name=minLength]').value='12';
  await action('request-issue-limit');
  await action('cancel-limit-request');
  assert.equal(find('.limit-request').open,false);
  find('.limit-request').dispatchEvent(new window.Event('close'));
  await action('request-issue-limit');
  const form=find('[data-form=limit-request]');
  form.elements.issueLimit.value='250';
  form.elements.reason.value='More testing';
  form.elements.contact.value='QA team';
  form.requestSubmit();await settle();
  assert.equal(find('[name=minLength]').value,'12');
  assert.match(find('[data-limit-result]').textContent,/notified/);
  assert.deepEqual(calls.filter(c=>c.route==='issue-limit-requests').map(c=>JSON.parse(c.body)),
    [{issueLimit:250,reason:'More testing',contact:'QA team'}]);
});

const secondAccount={...tester,id:42,name:'Lee <QA>',email:'lee@example.invalid'};
const mobileWorkspace={code:'mobile',name:'Mobile'};
const multiSession=user=>({workspace:mobileWorkspace,user,browserAccounts:user?[user]:[tester,secondAccount]});

test('one login enters directly and opens a separate account tab without changing this one',async t=>{
  const {action,find,calls,document,window}=await app(t,'/?workspace=mobile',tester,(route,_method,_body,_url,headers)=>{
    if(route==='session'){
      assert.equal(headers['X-Tracker-Accounts'],'auto');
      return multiSession(tester);
    }
    if(route==='as/1/issues')return [ticket];
    if(route==='as/1/activity')return [];
  });
  assert.equal(document.title,'Dev · Issue tracker');
  assert.equal(window.sessionStorage.getItem('tracker:account:mobile'),'1');
  assert.deepEqual(window.history.state.trackerAccount,{workspace:'mobile',id:1});
  assert.deepEqual(calls.map(r=>r.route),['session','as/1/issues','as/1/activity']);
  assert.match(find('.account-menu').getAttribute('aria-label'),/dev@example.invalid/);
  await action('accounts');
  const link=find('dialog a');
  assert.equal(link.target,'_blank');assert.equal(link.rel,'noopener');
  assert.equal(link.getAttribute('href'),'/projects/mobile/login?account=new');
  assert.equal(find('dialog .account-identity b').textContent,tester.name);
  link.addEventListener('click',event=>event.preventDefault());
  link.click();await settle();
  assert.equal(find('dialog').open,false);
  await action('accounts');
  await action('confirm-logout-browser');
  assert.match(find('dialog p').textContent,/Other browsers and API tokens stay active/);
  await action('dismiss');
  assert.equal(calls.length,3);
});

test('Back followed by Reload cannot switch to an earlier member in the same tab',async t=>{
  const {action,find,window,document,calls}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return multiSession(tester);
    if(route==='as/1/issues')return [ticket];
    if(route==='as/1/activity')return [];
    if(route==='as/1/logout')return {ok:true};
  });
  function backToOldEntry(){
    window.history.replaceState({trackerAccount:{workspace:'mobile',id:42},trackerView:{
      workspace:'mobile',accountId:42,target:'reports'}},'');
    window.dispatchEvent(new window.PopStateEvent('popstate',{state:window.history.state}));
  }
  backToOldEntry();await settle();
  assert.equal(window.history.state.trackerAccount.id,tester.id);
  assert.equal(document.title,'Dev · Issue tracker');
  await action('logout');
  backToOldEntry();await settle();
  assert.equal(window.history.state.trackerAccount.id,null);
  assert.equal(find('.account-menu'),null);
  assert.ok(!calls.some(c=>c.route.startsWith('as/42/')));
});

test('a tab pin is kept under the code it opened with and the canonical code',async t=>{
  // `/` opens through the permanent 'uat' alias while the session names the current code, so a
  // later visit through either one must find the same account.
  const {window}=await app(t,'/?workspace=old-mobile',tester,route=>{
    if(route==='session')return multiSession(tester);
    if(route==='as/1/issues')return [ticket];
    if(route==='as/1/activity')return [];
  });
  assert.equal(window.sessionStorage.getItem('tracker:account:old-mobile'),'1');
  assert.equal(window.sessionStorage.getItem('tracker:account:mobile'),'1');
});

test('a tab that signed out stays signed out when it opens a new link',async t=>{
  const discovery=[];
  await app(t,'/?workspace=mobile&issue=1',null,(route,_method,_body,_url,headers)=>{
    if(route==='session'){discovery.push(headers['X-Tracker-Accounts']);return multiSession(null);}
  },{prepare:window=>window.sessionStorage.setItem('tracker:account:mobile','signed-out')});
  assert.deepEqual(discovery,['new']);
});

test('signing out all accounts on the home page returns to the interactive demo',async t=>{
  let user={...tester,workspace:'uat'};
  const {action,find,submit}=await app(t,'/',null,route=>{
    if(route==='session'||route==='as/1/session')return {user,workspace:{code:'uat',name:'Issue tracker',isDefaultWorkspace:true},browserAccounts:user?[user]:[]};
    if(route==='as/1/logout-browser'){user=null;return {ok:true};}
    if(route==='as/1/issues'||route==='as/1/activity')return [];
  });
  assert.equal(find('.demo-hero'),null);
  await action('accounts');await action('confirm-logout-browser');await submit();
  assert.ok(find('.demo-hero'));
});

test('another login overrides an inherited selection only in its new tab, including MFA',async t=>{
  const {action,find,submit,calls,window,document}=await app(t,'/projects/mobile/login?account=new',null,(route,_method,body,_url,headers)=>{
    if(route==='session'){
      assert.equal(headers['X-Tracker-Accounts'],'new');
      return {...multiSession(null),browserAccounts:[tester]};
    }
    if(route==='browser/login')return JSON.parse(body).factor==='123456'?{user:secondAccount}:
      {error:'Enter an authenticator or recovery code.',httpStatus:401,secondFactorRequired:true};
    if(route==='as/42/session')return {workspace:mobileWorkspace,user:secondAccount};
    if(route==='as/42/issues'||route==='as/42/activity')return [];
    if(route==='as/42/logout-browser')return {ok:true};
  },{prepare:window=>window.sessionStorage.setItem('tracker:account:mobile','1')});
  assert.equal(find('dialog h2').textContent,'Sign in with another account');
  find('[name=identity]').value=secondAccount.email;
  find('[name=password]').value='local-fixture-only';
  await submit();
  assert.equal(find('[data-login-factor]').hidden,false);
  find('[name=factor]').value='123456';await submit();
  assert.equal(window.location.search,'');
  assert.equal(window.sessionStorage.getItem('tracker:account:mobile'),'42');
  assert.equal(document.title,'Lee <QA> · Issue tracker');
  assert.equal(find('.account-menu b').textContent,secondAccount.name);
  assert.ok(!calls.some(c=>c.route.startsWith('as/1/')));
  await action('accounts');await action('confirm-logout-browser');await submit();
  assert.equal(calls.at(-1).route,'as/42/logout-browser');
  // The tab remembers that it signed out, so a new link in it does not adopt another login.
  assert.equal(find('.account-menu'),null);assert.equal(window.sessionStorage.getItem('tracker:account:mobile'),'signed-out');
  assert.doesNotMatch(document.body.textContent,/lee@example/);
});

test('a shared issue prompts for the account before loading private data and scopes media to it',async t=>{
  const {find,calls,action,window}=await app(t,'/?workspace=mobile&issue=1',null,route=>{
    if(route==='session')return multiSession(null);
    if(route==='as/42/session')return {workspace:mobileWorkspace,user:secondAccount};
    if(route==='as/42/issues')return [ticket];
    if(route==='as/42/activity')return [];
    if(route==='as/42/issues/1')return {...ticket,history:[],files:[{name:'proof.png',id:'proof',type:'image/png',event_version:1}]};
  });
  assert.equal(find('dialog h2').textContent,'Choose an account');
  assert.equal(calls.length,1);
  assert.equal(find('[data-action="choose-account-42"] b').textContent,secondAccount.name);
  await action('choose-account-42');
  assert.ok(calls.slice(1).every(c=>c.route.startsWith('as/42/')));
  assert.equal(find('dialog img').getAttribute('src'),'/api/v2/as/42/files/proof/thumbnail?workspace=mobile');
  assert.equal(find('dialog img').dataset.original,'/api/v2/as/42/files/proof?workspace=mobile');
  assert.equal(window.location.search,'?workspace=mobile&issue=1');
});

test('an expired tab keeps its draft and cannot retry under the remaining browser account',async t=>{
  const {find,action,submit,calls}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='session')return multiSession(tester);
    if(route==='as/1/issues')return method==='GET'?[ticket]:{httpStatus:401,error:'Expired'};
    if(route==='as/1/activity'||route==='as/1/assignees')return [];
    if(route==='as/1/work-areas')return {workAreas:['General']};
  });
  await action('new');
  find('[name=title]').value='Private draft';find('[name=description]').value='Reproduction notes';
  await submit();await submit();
  assert.equal(find('[name=title]').value,'Private draft');
  assert.equal(find('.form-error a').getAttribute('href'),'/projects/mobile/login?account=new');
  assert.deepEqual(calls.filter(c=>c.method==='POST').map(c=>c.route),['as/1/issues','as/1/issues']);
});

test('a reload with a stale account ID never discovers or falls back to another session',async t=>{
  const {find,calls}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='as/42/session')return {workspace:mobileWorkspace,user:null};
  },{prepare:window=>window.sessionStorage.setItem('tracker:account:mobile','42')});
  assert.deepEqual(calls.map(r=>r.route),['as/42/session']);
  assert.ok(find('form[data-form="login"]'));
  assert.doesNotMatch(find('main').textContent,/Save failed/);
});

test('a tab using history when storage is blocked honors only its own sign-out or browser-wide sign-out',async t=>{
  const channel={};
  const {find,window}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return multiSession(tester);
    if(route==='as/1/issues')return [ticket];
    if(route==='as/1/activity')return [];
  },{prepare:window=>{
    Object.defineProperty(window,'sessionStorage',{get(){throw Error('Unavailable');}});
    window.BroadcastChannel=function(){return channel;};
  }});
  assert.equal(window.history.state.trackerAccount.id,1);
  channel.onmessage({data:42});
  assert.equal(find('.account-menu b').textContent,'Dev');
  channel.onmessage({data:1});
  assert.equal(find('.account-menu'),null);
  assert.doesNotMatch(find('main').textContent,/Save failed/);
  assert.equal(window.history.state.trackerAccount.id,null);
});

test('browser-wide sign-out removes account choices from a waiting tab',async t=>{
  const channel={};
  const {find,document,calls}=await app(t,'/projects/mobile/login',null,route=>route==='session'?multiSession(null):undefined,
    {prepare:window=>{window.BroadcastChannel=function(){return channel;};}});
  channel.onmessage({data:1});
  assert.equal(document.querySelectorAll('dialog .account-choice').length,1);
  assert.doesNotMatch(document.body.textContent,/dev@example/);
  channel.onmessage({data:'browser'});
  assert.doesNotMatch(document.body.textContent,/lee@example/);
  assert.equal(find('dialog form').dataset.form,'login');
  assert.equal(calls.length,1);
});

test('a cached tab rechecks its own login before showing a draft and hides private data after logout',async t=>{
  let live=true;
  const {find,action,window,calls}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return multiSession(tester);
    if(route==='as/1/session')return {workspace:mobileWorkspace,user:live?tester:null};
    if(route==='as/1/issues')return [ticket];
    if(route==='as/1/activity'||route==='as/1/assignees')return [];
    if(route==='as/1/work-areas')return {workAreas:['General']};
  });
  const restore=async()=>{
    window.dispatchEvent(new window.PageTransitionEvent('pagehide',{persisted:true}));
    assert.equal(find('#tracker').hidden,true);
    window.dispatchEvent(new window.PageTransitionEvent('pageshow',{persisted:true}));
    await settle();
    assert.equal(find('#tracker').hidden,false);
    assert.equal(calls.at(-1).route,'as/1/session');
  };
  await action('new');
  find('[name=title]').value='Unsubmitted draft';
  await restore();
  assert.equal(find('[name=title]').value,'Unsubmitted draft');
  live=false;
  await restore();
  assert.ok(find('dialog [name=identity]'));
  assert.equal(find('.account-menu'),null);
  assert.doesNotMatch(find('main').textContent,/Save failed/);
});

test('Create another issue retains only the assignee after success and keeps failed drafts',async t=>{
  const posts=[];
  const {action,find,submit,document}=await app(t,'/?workspace=mobile',{...tester,assignment_roles:['Tester']},(route,method,body)=>{
    if(route==='assignees')return [{id:2,name:'Lead'}];
    if(route==='issues'&&method==='POST'){
      posts.push(body);
      if(posts.length===1)return {error:'Try again'};
      return {...ticket,id:posts.length,assignee_id:2};
    }
  });
  await action('new');
  const first=find('dialog form').elements, checkbox=find('[data-report-another]');
  assert.equal(checkbox.checked,false);
  checkbox.click();
  first.title.value='First';first.description.value='Details';first.priority.value='High';
  first.status.value=clarificationStatus;first.assignee_id.value='2';first.build_version.value='123';first.due_date.value='2030-01-01';
  await submit();
  assert.equal(find('[name=title]').value,'First');
  assert.equal(first.status.value,clarificationStatus);
  assert.ok(checkbox.checked);
  await submit();
  const next=find('dialog form').elements;
  assert.equal(document.activeElement,next.title);
  assert.ok(find('[data-report-another]').checked);
  assert.equal(next.priority.value,'Medium');
  assert.equal(next.status.value,'Open');
  assert.equal(next.assignee_id.value,'2');
  for(const key of ['title','description','build_version','due_date'])assert.equal(next[key].value,'');
  next.title.value='Second';next.description.value='**Details**';
  find('#preview-tab').click();
  assert.equal(find('#preview-panel strong').textContent,'Details');
  find('#write-tab').click();
  find('[data-report-another]').click();
  await submit();
  assert.equal(find('dialog').open,false);
  const keys=posts.map(body=>body.get('idempotency_key'));
  assert.equal(keys[0],keys[1]);
  assert.notEqual(keys[1],keys[2]);
});

for(const roles of [['Developer'],['Tester','iOS developer'],['Tester']]){
  test('Save status follows assignment roles for '+roles.join(', '),async t=>{
    let issue={...ticket,history:[],files:[]};
    const {find,action,change,submit,calls}=await app(t,'/?issue=1&workspace=mobile',{...tester,assignment_roles:roles},(route,method)=>{
      if(route==='issues/1'&&method==='PATCH')issue={...issue,status:'In progress',version:2};
      if(route==='issues/1/comments')issue={...issue,version:3};
      if(route.startsWith('issues/1'))return issue;
    });
    const dialog=find('dialog');
    change(find('[name=status]'),'In progress');await submit();
    if(roles.length===1&&roles[0]==='Tester')return assert.equal(find('dialog').open,false);
    assert.equal(find('dialog'),dialog);
    assert.equal(dialog.open,true);
    assert.equal(find('[name=status]').value,'In progress');
    await action('comment');find('[name=comment]').value='Working on it';await submit();
    assert.equal(JSON.parse(calls.find(c=>c.route==='issues/1/comments').body).version,2);
    await action('triage');
    assert.ok(find('[data-form=triage]'));
  });
}

test('unlimited issue usage shows the count without a percentage or meter',async t=>{
  const {find,action}=await app(t,'/?workspace=mobile',{...tester,role:'project-admin'},route=>{
    if(route==='workspaces/mobile/settings')return {name:'Mobile',issueCount:125,issueLimit:null,minLength:10,usedBytes:0};
  });
  await action('workspace-settings');
  assert.match(find('.issue-limit').textContent,/Total issues 125.*Unlimited/);
  assert.doesNotMatch(find('.issue-limit').textContent,/%/);
  assert.equal(find('.issue-limit meter'),null);
});

test('edit Markdown in place, inspect previous revisions, and confirm deletion',async t=>{
  const post={actor:tester.name,actor_id:tester.id,created:Date.now(),version:2,kind:'comment',status:'Open',comment:'**First** <img>'};
  let version=2;
  const {find,action,submit}=await app(t,'/?issue=1&workspace=mobile',tester,(route,method,body)=>{
    if(route==='issues/1')return {...ticket,files:[],version,history:[post]};
    if(route==='issues/1/comments/2'){
      const input=JSON.parse(body);
      assert.equal(input.version,version++);
      assert.equal(method,version===3?'PATCH':'DELETE');
      return {...ticket,version,historyEntry:{...post,version,kind:method==='DELETE'?'comment-delete':'comment-edit',
        comment_version:2,created:Date.now(),comment:input.comment??null}};
    }
  });
  await action('edit-comment');
  assert.equal(find('[name=comment]').defaultValue,post.comment);
  find('[name=comment]').value='**Second**';
  await submit();
  assert.equal(find('[data-discussion] strong').textContent,'Second');
  assert.match(find('.comment-edited').textContent,/Edited/);
  assert.equal(find('.revisions p').textContent,post.comment);
  assert.equal(find('.revisions img'),null);
  await action('delete-comment');
  assert.equal(find('.comment-preview').textContent,'**Second**');
  assert.equal(find('[name=reason]'),null);
  await submit();
  assert.match(find('.comment-removed').textContent,/Deleted by Dev/);
  assert.doesNotMatch(find('.history').textContent,/First|Second/);
  assert.equal(find('.comment-actions'),null);
});

test('admins can moderate another author with a reason and cannot rewrite any other notes',async t=>{
  const history=['comment','status','evidence','triage'].map((kind,i)=>({kind,version:4-i,
    actor:'Alex',actor_id:2,created:1,status:'Fixed',comment:'Text'}));
  const {find,document,action,submit}=await app(t,'/?issue=1&workspace=mobile',{...tester,role:'admin'},(route,method,body)=>{
    if(route==='issues/1')return {...ticket,version:4,files:[],history};
    if(route==='issues/1/comments/4'){
      assert.equal(method,'DELETE');
      assert.deepEqual(JSON.parse(body),{version:4,reason:'Duplicate <img>'});
      return {...ticket,version:5,historyEntry:{actor:tester.name,kind:'comment-delete',version:5,comment_version:4,
        created:Date.now(),comment:JSON.parse(body).reason}};
    }
  });
  assert.equal(find('[data-action=edit-comment]'),null);
  assert.equal(document.querySelectorAll('[data-action=delete-comment]').length,1);
  await action('delete-comment');
  assert.ok(find('[name=reason]').required);
  find('[name=reason]').value='Duplicate <img>';
  await submit();
  assert.match(find('.comment-removed').textContent,/Duplicate <img>/);
  assert.equal(find('.comment-removed img'),null);
});

test('historical description comparisons use adjacent revisions and keep other triage changes visible',async t=>{
  const marker='Description changed. Previous description:\n';
  const history=['Priority: Low → High\n'+marker+'Header\nMiddle\nEnd',marker+'Quoted',marker+'Header\nOriginal <img>\nEnd']
    .map((comment,i)=>({kind:i===1?'comment':'triage',version:4-i,actor:'Dev',actor_id:1,created:1,status:'Open',comment}));
  const {document,find}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,version:4,files:[],history,description:'Header\nLatest\nEnd'};
  });
  assert.equal(find('[data-action=delete-comment]'),null);
  assert.ok(find('[data-action=edit-comment]'));
  assert.equal(find('.fix-note').textContent,'Priority: Low → High');
  const panels=document.querySelectorAll('.description-changes');
  assert.equal(panels.length,2);
  for(const panel of panels){
    assert.match(panel.textContent,/View changes/);
    assert.equal(panel.open,false);
    panel.open=true;
    await new Promise(resolve=>panel.addEventListener('toggle',resolve,{once:true}));
  }
  assert.equal(panels[0].querySelector('del').textContent,'- Middle');
  assert.equal(panels[0].querySelector('ins').textContent,'+ Latest');
  assert.equal(panels[1].querySelector('del').textContent,'- Original <img>');
  assert.equal(panels[1].querySelector('ins').textContent,'+ Middle');
  assert.equal(find('.description-diff img'),null);
});

test('a racing update never shows the just-deleted post during history reconciliation',async t=>{
  const refresh=deferred();
  let reads=0;
  const post={actor:'Dev',actor_id:1,created:Date.now(),version:2,kind:'comment',status:'Open',comment:'Withdrawn'};
  const {action,find,submit}=await app(t,'/?issue=1&workspace=mobile',tester,route=>{
    if(route==='issues/1')return ++reads===1?{...ticket,version:2,files:[],history:[post]}:refresh.promise;
    if(route==='issues/1/comments/2')return {...ticket,version:4,historyEntry:{
      ...post,version:3,kind:'comment-delete',comment_version:2,comment:null,
    }};
  });
  await action('delete-comment');await submit();
  assert.ok(find('[data-history-pending]'));
  assert.doesNotMatch(find('.history').textContent,/Withdrawn/);
  refresh.resolve({...ticket,version:4,files:[],history:[{...post,comment:null,deleted:{actor:'Dev',created:Date.now()}}]});
  await settle();
  assert.match(find('.history').textContent,/Deleted by Dev/);
});

test('All issues board keeps the search, workflow order and loaded pages, then saves a drop once',async t=>{
  let row={...ticket,status:'Triage',version:7};
  const statuses=['Open','QA & review','Fixed','Closed'],save=deferred();
  const {action,find,calls,drag,document}=await app(t,'/?workspace=mobile',tester,(route,method,body,url)=>{
    if(route==='session')return {user:tester,workspace:{code:'mobile',statuses,resolutionLabel:'Completed'},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{[row.status]:1,Open:1},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-search')return url.searchParams.has('after')?{items:[{...ticket,id:2}],next:null}:{items:[row],total:2,next:'second'};
    if(route==='issues/1'&&method==='PATCH')return save.promise;
  });
  await action('nav-issues');
  assert.ok(find('.issue-table'));
  await action('view-board');
  assert.deepEqual([...document.querySelectorAll('.board-column h2 span')].map(el=>el.textContent),['Open','QA & review','Completed','Closed','Triage']);
  assert.equal(find('.issue-result-count').textContent,'Showing 1 of 2');
  await action('more-issues');
  const card=find('[data-card="1"]'), destination=find('[data-column="QA & review"]');
  assert.ok(find('[data-column="Open"] [data-card="2"]'));
  drag(destination,'drop');
  drag(card,'dragstart');drag(card,'drop');
  assert.equal(calls.some(c=>c.method==='PATCH'),false);
  drag(card,'dragstart');
  assert.equal(drag(destination,'dragover').defaultPrevented,true);
  assert.ok(destination.classList.contains('drag-over'));
  drag(destination,'drop');
  drag(card,'dragstart');drag(destination,'drop');
  assert.deepEqual(calls.filter(c=>c.method==='PATCH').map(c=>JSON.parse(c.body)),[{version:7,status:'QA & review'}]);
  row={...row,status:'QA & review',version:8};
  save.resolve(row);await settle();
  assert.ok(find('[data-column="QA & review"] [data-card="1"]'));
  assert.equal(find('[data-column="Triage"]'),null);
  assert.equal(find('[data-card="1"] select option[value="Fixed"]').textContent,'Completed');
  await action('view-list');
  assert.equal(document.querySelectorAll('.issue-table tbody tr').length,2);
  assert.equal(find('.issue-table .pill').textContent,row.status);
});

test('board rejects unauthorized transitions and reloads a conflict without repeating the write',async t=>{
  const {action,find,drag,change,calls}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='session')return {user:tester,workspace:{code:'mobile',handoffRule:true}};
    if(route==='issues')return [{...ticket,assignee_id:tester.id}];
    if(route==='issues/1')return method==='PATCH'?{error:'This issue changed.',httpStatus:409}:{...ticket,version:2,status:'Closed'};
  });
  await action('nav-issues');await action('view-board');
  const card=find('.issue-card');
  assert.ok(find('.card-move [value="Closed"]').disabled);
  drag(card,'dragstart');drag(find('[data-column="Closed"]'),'drop');
  assert.match(find('.toast').textContent,/reporter or an administrator/);
  assert.equal(calls.some(c=>c.method==='PATCH'),false);
  change(find('.card-move select'),'In progress');await settle();
  assert.ok(find('[data-column="Closed"] [data-version="2"]'));
  assert.match(find('.toast').textContent,/This issue changed/);
  assert.deepEqual(calls.filter(c=>c.route==='issues/1').map(c=>c.method),['PATCH','GET']);
});

test('board resolution asks for the required comment, and demo moves stay local',async t=>{
  const {action,find,change,calls,submit,window,document}=await app(t,'/',null);
  await action('nav-issues');
  const query=find('#query');
  query.value='Checkout';
  query.dispatchEvent(new window.Event('input',{bubbles:true}));
  await action('view-board');
  assert.equal(find('#query').value,'Checkout');
  const move=()=>find('[data-card="61"] select');
  change(move(),'In progress');await settle();
  assert.ok(find('[data-column="In progress"] [data-card="61"]'));
  change(move(),'Fixed');await settle();
  assert.equal(find('dialog select[name=status]').value,'Fixed');
  const comment=find('dialog textarea[name=comment]');
  assert.ok(comment.required);
  assert.equal(document.activeElement,comment);
  assert.ok(find('[data-column="In progress"] [data-card="61"]'));
  comment.value='Handled repeated taps.';
  await submit();
  assert.ok(find('[data-column="Fixed"] [data-card="61"]'));
  await action('issue-61');
  assert.match(find('dialog .history').textContent,/Handled repeated taps/);
  assert.deepEqual(calls.map(c=>c.route),['session']);
});

test('a failed board save keeps the card in place and a retry respects the active filter',async t=>{
  let fail=true;
  const {action,find,change,calls}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='issues/1'&&method==='PATCH')return fail?{error:'Try again.',httpStatus:500}:{...ticket,status:'In progress',version:2};
  });
  await action('nav-issues');
  find('[data-filter="status"] input[value="Open"]').click();
  await action('view-board');
  change(find('.card-move select'),'In progress');await settle();
  assert.equal(find('[data-column="Open"] select').value,'Open');
  assert.match(find('.toast[data-kind="error"]').textContent,/Try again/);
  fail=false;
  change(find('.card-move select'),'In progress');await settle();
  assert.equal(find('.issue-card'),null);
  assert.ok(find('[data-action="clear-filters"]'));
  await action('clear-filters');
  assert.ok(find('[data-column="In progress"] [data-card="1"]'));
  assert.equal(calls.filter(c=>c.method==='PATCH').length,2);
});

test('Repository connections require an explicit reader grant and preserve the project settings draft',async t=>{
  const rows=[];
  const {action,find,window}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},(route,method,body)=>{
    if(route==='workspaces/mobile/settings')return {name:'Mobile',minLength:10,usedBytes:0,members:[]};
    if(route==='scm/connections'&&method==='GET')return {providers:['github'],connections:rows,
      members:[{id:1,name:'Dev <img>'}],audit:[]};
    if(route==='scm/connections'&&method==='POST'){
      assert.deepEqual(JSON.parse(body),{path:'team/project',provider:'github',approved:true});
      const expires=Date.now()+60000;
      rows.push({id:'example',path:'team/project',provider:'github',state:'pending',readers:[],revision:1,canVerify:true,expires});
      return {id:'example',userCode:'AAAA-BBBB',expires};
    }
    if(route==='scm/connections/example/verify'){
      Object.assign(rows[0],{state:'active',revision:2});
      return {id:'example',revision:2};
    }
    if(route==='scm/connections/example'&&method==='PATCH'){
      const input=JSON.parse(body);
      assert.equal(input.revision,2);
      assert.deepEqual(input.readers,[1]);
      rows[0].readers=input.readers;
      return {revision:3};
    }
  });
  await action('workspace-settings');
  find('[name=minLength]').value='15';
  const section=find('.scm-settings');
  section.open=true;
  section.dispatchEvent(new window.Event('toggle'));
  await settle();
  find('[data-scm=new]').click();
  const form=find('[data-scm-form=connect]');
  form.elements.path.value='team/project';
  assert.equal(form.checkValidity(),false);
  form.elements.approved.checked=true;
  form.requestSubmit();
  await settle();
  assert.equal(find('.scm-setup code').textContent,'AAAA-BBBB');
  assert.match(find('.scm-message').textContent,/Check authorization/);
  const copy=find('.scm-device-code .copy-button');
  assert.equal(copy.type,'button');
  assert.equal(copy.getAttribute('aria-label'),'Copy authorization code');
  assert.equal(copy.title,'Copy authorization code');
  let copied;
  window.navigator.clipboard={writeText:async value=>{copied=value;}};
  copy.querySelector('svg path').dispatchEvent(new window.MouseEvent('click',{bubbles:true}));
  await settle();
  assert.equal(copied,'AAAA-BBBB');
  assert.ok(copy.classList.contains('copied'));
  assert.equal(find('.scm-device-code [role=status]').textContent,'Copied');
  window.navigator.clipboard.writeText=async()=>{throw Error('denied');};
  copy.click();
  await settle();
  assert.equal(window.getSelection().toString(),'AAAA-BBBB');
  assert.ok(!copy.classList.contains('copied'));
  assert.equal(find('.scm-device-code [role=status]').textContent,'Copy manually');
  assert.ok(copy.querySelector('svg'));
  find('[data-scm=verify]').click();
  await settle();
  assert.equal(find('.scm-setup'),null);
  assert.doesNotMatch(section.innerHTML,/AAAA-BBBB/);
  const share=find('[data-scm-form=share]');
  assert.equal(share.querySelector('img'),null);
  assert.equal(share.elements.reader.checked,false);
  share.elements.reader.checked=true;
  share.elements.approved.checked=true;
  share.requestSubmit();
  await settle();
  assert.equal(find('[name=reader]').checked,true);
  assert.equal(find('[name=minLength]').value,'15');
  assert.equal(find('.scm-message').textContent,'Readers saved');
});

test('a GitHub duplicate leads to the matching card without restarting a different connection',async t=>{
  const rows=['team/github-app','Team/Project'].map((path,i)=>({
    id:'repo-'+i,path,provider:'github',state:'pending',revision:1,readers:[],canVerify:true,expires:Date.now()+60000,
  }));
  const {action,find,window,calls}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},(route,method,body)=>{
    if(route==='workspaces/mobile/settings')return {name:'Mobile',minLength:10,usedBytes:0,members:[]};
    if(route==='scm/connections'&&method==='GET')return {providers:['github'],members:[],audit:[],connections:rows};
    if(route==='scm/connections'&&method==='POST')return {error:'Choose Restart authorization.',httpStatus:409};
    if(route==='scm/connections/repo-1/rotate'){
      assert.deepEqual(JSON.parse(body),{path:'Team/Project',approved:true,revision:1});
      rows[1].revision++;
      return {id:rows[1].id,revision:2,userCode:'NEW-CODE',expires:rows[1].expires};
    }
  });
  await action('workspace-settings');
  find('[name=minLength]').value='15';
  const section=find('.scm-settings');
  section.open=true;
  section.dispatchEvent(new window.Event('toggle'));
  await settle();
  find('[data-scm=new]').click();
  const form=find('[data-scm-form=connect]');
  assert.match(form.querySelector('.scm-github-help').textContent,/No repositories.*Pull requests/s);
  form.elements.path.value=' team/project ';
  form.elements.approved.checked=true;
  form.requestSubmit();
  await settle();
  const jump=find('.scm-message button');
  assert.match(jump.textContent,/Team\/Project/);
  jump.click();
  assert.equal(window.document.activeElement.textContent,'Team/Project');
  assert.equal(find('[data-scm-form=connect]'),null);
  assert.equal(calls.filter(c=>c.method==='POST').length,1);
  find('[data-connection=repo-1] [data-scm=rotate]').click();
  const restart=find('[data-scm-form=rotate]');
  assert.equal(restart.elements.path.value,'Team/Project');
  assert.equal(restart.elements.approved.checked,false);
  restart.elements.approved.checked=true;
  restart.requestSubmit();
  await settle();
  assert.equal(find('[data-connection=repo-1] .scm-setup code').textContent,'NEW-CODE');
  assert.equal(find('[data-connection=repo-0] .scm-setup'),null);
  rows[1].expires+=30000;
  rows[1].revision++;
  find('[data-scm=refresh]').click();
  await settle();
  assert.equal(find('.scm-device-code'),null);
  assert.doesNotMatch(section.innerHTML,/NEW-CODE/);
  assert.equal(find('[name=minLength]').value,'15');
});

test('Repository connections localize setup, reset consent, copy the secret and clear it on dialog close',async t=>{
  const rows=[],secret='one-time-signing-value',hook='https://worker.test/api/scm/hooks/gitlab/example';
  const {action,find,window,change,calls}=await app(t,'/?workspace=mobile',{...tester,role:'admin',locale:'zh-CN'},(route,method,body)=>{
    if(route==='workspaces/mobile/settings')return {name:'Mobile',minLength:10,usedBytes:0,members:[]};
    if(route==='scm/connections'&&method==='GET')return {providers:['bitbucket','codecommit','gitlab'],members:[],audit:[],connections:rows};
    if(route==='scm/connections'&&method==='POST'){
      const input=JSON.parse(body);
      assert.deepEqual(input,{path:'group/site',provider:'gitlab',approved:true,token:'private-token'});
      rows.push({id:'example',path:input.path,provider:'gitlab',state:'pending',readers:[],revision:1});
      return {id:'example',hook,secret,expires:Date.now()+60000};
    }
  });
  await action('workspace-settings');
  const section=find('.scm-settings');
  assert.equal(section.querySelector('summary').textContent,'代码仓库连接');
  section.open=true;
  section.dispatchEvent(new window.Event('toggle'));
  await settle();
  find('[data-scm=new]').click();
  const form=find('[data-scm-form=connect]');
  assert.equal(form.elements.token.type,'password');
  form.elements.token.value='discarded-token';
  form.elements.approved.checked=true;
  change(form.elements.provider,'codecommit');
  assert.ok(form.elements.account&&form.elements.region&&form.elements.repository);
  assert.equal(form.elements.approved.checked,false);
  assert.equal(form.elements.token,undefined);
  change(form.elements.provider,'gitlab');
  assert.equal(form.elements.token.value,'');
  form.elements.path.value='group/site';
  form.elements.token.value='private-token';
  form.elements.approved.checked=true;
  form.requestSubmit();
  await settle();
  assert.equal(form.elements.token.value,'');
  assert.match(section.textContent,/保存密钥/);
  assert.doesNotMatch(section.innerHTML,/private-token/);
  assert.equal(calls.filter(c=>c.method==='POST').length,1);
  const [urlButton,secretButton]=section.querySelectorAll('[data-scm=copy]');
  let copied;
  window.navigator.clipboard={writeText:async value=>{copied=value;}};
  secretButton.click();
  await settle();
  assert.equal(copied,secret);
  assert.equal(secretButton.textContent,'已复制');
  window.navigator.clipboard.writeText=async()=>{throw Error('denied');};
  urlButton.click();
  await settle();
  assert.equal(window.document.activeElement.value,hook);
  assert.equal(window.document.activeElement.selectionEnd,hook.length);
  const dialog=section.closest('dialog');
  dialog.close();
  dialog.dispatchEvent(new window.Event('close'));
  assert.equal(section.querySelector('.scm-setup'),null);
  assert.equal(section.innerHTML.includes(secret),false);
});

test('Repository signal permissions need fresh consent after a selection changes and allow immediate removal',async t=>{
  const row={id:'example',path:'team/site',provider:'github',state:'active',readers:[1],revision:3,
    signals:{reviews:false,checks:false},health:{}};
  const updates=[];
  const {action,find,window}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},(route,method,body)=>{
    if(route==='workspaces/mobile/settings')return {name:'Mobile',minLength:10,usedBytes:0,members:[]};
    if(route==='scm/connections'&&method==='GET')return {providers:['github'],capabilities:['reviews','checks'],
      members:[{id:1,name:'Dev'},{id:2,name:'Sam'}],audit:[],connections:[row]};
    if(route==='scm/connections/example'&&method==='PATCH'){
      const input=JSON.parse(body);
      updates.push(input);
      if(input.signals){
        row.signals=input.signals;
        row.health=input.signals.checks?{checks:{error:'access',attempts:8}}:{};
      }else row.readers=input.readers;
      return {revision:++row.revision};
    }
  });
  await action('workspace-settings');
  find('[name=minLength]').value='16';
  const section=find('.scm-settings');
  section.open=true;
  section.dispatchEvent(new window.Event('toggle'));
  await settle();
  const editor=()=>find('[data-scm-form=signals]');
  const form=editor();
  assert.equal(form.querySelector('button').disabled,true);
  form.elements.reviews.click();
  assert.equal(form.checkValidity(),false);
  form.elements.signalApproval.click();
  form.elements.checks.click();
  assert.equal(form.elements.signalApproval.checked,false);
  form.requestSubmit();
  assert.equal(updates.length,0);
  form.elements.signalApproval.click();
  form.requestSubmit();
  await settle();
  assert.deepEqual(updates[0],{revision:3,signals:{reviews:true,checks:true},signalApproval:true});
  assert.match(editor().textContent,/Check read permissions/);
  assert.match(editor().textContent,/Repeated failures/);
  const share=find('[data-scm-form=share]');
  assert.match(share.textContent,/commit IDs/);
  share.elements.approved.click();
  share.querySelector('[value="2"]').click();
  assert.equal(share.elements.approved.checked,false);
  share.elements.approved.click();
  share.requestSubmit();
  await settle();
  assert.equal(updates[1].signalApproval,true);
  assert.deepEqual(updates[1].readers,[1,2]);
  editor().elements.checks.click();
  assert.equal(editor().elements.signalApproval.required,false);
  editor().requestSubmit();
  await settle();
  assert.deepEqual(updates[2],{revision:5,signals:{reviews:true,checks:false},signalApproval:false});
  assert.equal(find('[name=minLength]').value,'16');
});

const mobilePull={title:'MOBILE-001',number:'23',url:'https://github.com/org/app/pull/23',verified:1,
  provider:'GitHub',repository:'org/app',author:'Dev',state:'Open'};

test('Development syncs the current issue in the selected repository once, refreshes in place and preserves issue edits',async t=>{
  const targets=[{id:'one',provider:'github',path:'org/app',revision:4},
    {id:'two',provider:'gitlab',path:'org/web',revision:8}];
  const job=deferred(),writes=[];
  let reads=0;
  const {window,find,action,change}=await app(t,'/?workspace=mobile',{...tester,role:'project-admin'},(route,method,body)=>{
    if(route==='issues/1')return {...ticket,files:[],history:[]};
    if(route==='issues/1/pull-requests')return {enabled:true,syncTargets:targets,delayed:++reads===1,
      pulls:[mobilePull,{...mobilePull,repository:'org/web',provider:'GitLab',url:'https://gitlab.com/org/web/-/merge_requests/23'}]};
    if(route.startsWith('scm/connections/')){
      writes.push([route,method,JSON.parse(body)]);
      return job.promise;
    }
  });
  Object.defineProperty(window.document,'hidden',{value:false,configurable:true});
  await action('nav-issues');
  await action('issue-1');
  await settle();
  const status=find('[data-form="update"] [name=status]');
  status.value='Closed';
  change(find('[data-sync-target]'),'two');
  const sync=()=>find('[data-sync-now]');
  sync().focus();
  sync().click();
  sync().click();
  assert.equal(sync().getAttribute('aria-disabled'),'true');
  job.resolve({queued:1});
  await settle();
  assert.equal(reads,2);
  assert.equal(find('[data-sync-notice]').textContent,'Sync requested');
  assert.equal(find('[data-sync-target]').value,'two');
  assert.equal(window.document.activeElement,sync());
  assert.equal(find('[data-form="update"] [name=status]'),status);
  assert.equal(status.value,'Closed');
  sync().click();
  assert.deepEqual(writes,[['scm/connections/two/sync-issue','POST',{revision:8,issue:1}]]);
  change(find('[data-sync-target]'),'one');
  assert.equal(sync().getAttribute('aria-disabled'),'false');
  assert.equal(find('[data-sync-notice]').textContent,'');
});

test('Development discovers the first PR in the chosen repository without leaving the issue',async t=>{
  const targets=[{id:'one',provider:'github',path:'org/other',revision:3},
    {id:'two',provider:'github',path:'org/app',revision:5}];
  const writes=[];
  const {window,find,action,change}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},(route,method,body)=>{
    if(route==='issues/1')return {...ticket,files:[],history:[]};
    if(route==='issues/1/pull-requests')return writes.length?
      {enabled:true,pulls:[mobilePull],syncTargets:[targets[1]]}:{enabled:true,pulls:[],syncTargets:targets};
    if(route.startsWith('scm/connections/')){
      writes.push([route,method,JSON.parse(body)]);
      return {queued:1};
    }
  });
  Object.defineProperty(window.document,'hidden',{value:false,configurable:true});
  await action('nav-issues');
  await action('issue-1');
  await settle();
  assert.ok(find('.scm-empty'));
  change(find('[data-sync-target]'),'two');
  find('[data-sync-now]').click();
  await settle();
  assert.deepEqual(writes,[['scm/connections/two/sync-issue','POST',{revision:5,issue:1}]]);
  assert.equal(find('.scm-empty'),null);
  assert.equal(find('.scm-pull').href,mobilePull.url);
  assert.equal(find('[data-sync-target]'),null);
  assert.equal(find('[data-sync-now]').getAttribute('aria-disabled'),'true');
});

test('Development offers one-click sync, shows errors and accepts a refreshed revision',async t=>{
  const requests=[];
  const {window,find,action}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},(route,method,body)=>{
    if(route==='issues/1')return {...ticket,files:[],history:[]};
    if(route==='issues/1/pull-requests')return {enabled:true,pulls:[mobilePull],syncTargets:[
      {id:'one',provider:'github',path:'org/app',revision:4+requests.length}]};
    if(route==='scm/connections/one/sync-issue'){
      requests.push(JSON.parse(body).revision);
      return requests.length===1?{httpStatus:409,error:'Repository settings changed. Refresh and try again.'}:{revision:6};
    }
  });
  Object.defineProperty(window.document,'hidden',{value:false,configurable:true});
  await action('nav-issues');
  await action('issue-1');
  await settle();
  assert.equal(find('[data-sync-target]'),null);
  find('[data-sync-now]').click();
  await settle();
  assert.match(find('[data-sync-notice]').textContent,/Repository settings changed/);
  find('[data-sync-now]').click();
  await settle();
  assert.deepEqual(requests,[4,5]);
  assert.equal(find('[data-sync-notice]').textContent,'Sync requested');
});

test('Development localizes review counts and builds, keeps focus on refresh and clears removed signals',async t=>{
  const verified=Date.now(),source='a'.repeat(40),url='https://github.com/mobile/web/pull/27';
  const pr={provider:'GitHub',state:'Open',title:'MOBILE-001',repository:'mobile/web',number:'27',url,author:'Alex',verified,
    signals:{reviews:{approvals:1,changes:0,required:2,state:'pending',url,source,verified},
      checks:{state:'failed',failed:1,total:3,url:url+'/checks',source,verified}}};
  const {window,find,action}=await app(t,'/?workspace=mobile',{...tester,locale:'zh-CN'},route=>{
    if(route==='issues')return [ticket];
    if(route==='issues/1')return {...ticket,files:[],history:[]};
    if(route==='issues/1/pull-requests')return {enabled:true,pulls:[pr]};
  });
  Object.defineProperty(window.document,'hidden',{value:false,configurable:true});
  await action('nav-issues');
  await action('issue-1');
  await settle();
  assert.ok(find('.development + #activity-history-title'));
  assert.match(window.getComputedStyle(find('.development')).borderBlock,/1px solid/);
  assert.equal(find('.scm-title').textContent,pr.title);
  assert.equal(find('[data-sync-now]'),null);
  assert.match(find('.scm-signals').textContent,/批准数 1/);
  assert.match(find('.scm-signals').textContent,/等待评审/);
  assert.match(find('.scm-signals').textContent,/失败 1\/3/);
  const link=find('.scm-signal[data-result=failed] a');
  assert.equal(link.rel,'noopener noreferrer');
  assert.equal(link.href,url+'/checks');
  assert.equal(link.getAttribute('aria-label'),'构建检查 · mobile/web #27');
  link.focus();
  pr.signals.checks.state='passed';
  window.dispatchEvent(new window.Event('focus'));
  await settle();
  assert.equal(window.document.activeElement,find('.scm-signal[data-result=passed] a'));
  Object.assign(pr.signals.checks,{state:'cancelled',cancelled:1});
  pr.signals.reviews={state:'pending'};
  window.dispatchEvent(new window.Event('focus'));
  await settle();
  assert.match(find('.scm-signals').textContent,/已取消 1\/3/);
  assert.match(find('.scm-signals').textContent,/等待同步/);
  assert.doesNotMatch(find('.scm-signals').textContent,/等待评审/);
  pr.signals.reviews.url='https://unexpected.invalid/secret';
  pr.signals.checks.url='javascript:alert(1)';
  window.dispatchEvent(new window.Event('focus'));
  await settle();
  assert.equal(find('.scm-signal a'),null);
  delete pr.signals;
  window.dispatchEvent(new window.Event('focus'));
  await settle();
  assert.equal(find('.scm-signals'),null);
  assert.equal(find('.development a').href,url);
  await action('comment');
  assert.ok(find('[name=comment]'));
});

test('Development copies the public issue key, hides old responses and leaves issue editing available',async t=>{
  const rows=[ticket,{...ticket,id:2,title:'Another issue'}];
  const old=deferred();
  const ui=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues')return rows;
    const issue=rows.find(row=>route==='issues/'+row.id);
    if(issue)return {...issue,files:[],history:[]};
    if(route==='issues/1/pull-requests')return old.promise;
    if(route==='issues/2/pull-requests')return {enabled:true,delayed:true,pulls:[]};
  });
  const {action,window,find}=ui,press=keyboard(ui);
  let copied;
  window.navigator.clipboard={writeText:async value=>{copied=value;}};
  await action('nav-issues');
  await action('issue-1');
  assert.equal(ui.calls.some(call=>call.route.endsWith('/pull-requests')),false);
  Object.defineProperty(window.document,'hidden',{value:false,configurable:true});
  window.document.dispatchEvent(new window.Event('visibilitychange'));
  assert.equal(find('.development').getAttribute('aria-busy'),'true');
  await action('copy-key');
  assert.equal(copied,'MOBILE-001');
  assert.equal(find('.issue-actions [role=status]').textContent,'Issue key copied');
  await press('ArrowLeft',{},find('#modal'));
  await settle();
  assert.equal(find('.development-head [role=status]').textContent,'Repository sync delayed.');
  assert.match(window.getComputedStyle(find('.development')).borderBlock,/1px solid/);
  assert.equal(find('.development code').textContent,'feature/MOBILE-002-fix');
  assert.equal(find('[data-sync-now]'),null);
  old.resolve({enabled:true,pulls:[{title:'Late private PR',provider:'GitHub',repository:'demo/repo',number:'1',
    author:'Dev',state:'Open',url:'https://github.com/demo/repo/pull/1',verified:Date.now()}]});
  await settle();
  assert.doesNotMatch(find('#modal').textContent,/Late private PR/);
  window.navigator.clipboard.writeText=async()=>{throw Error('denied');};
  await action('copy-key');
  assert.equal(window.document.activeElement.value,'MOBILE-002');
  assert.equal(window.document.activeElement.selectionEnd,'MOBILE-002'.length);
  await action('comment');
  assert.ok(find('[name=comment]'));
});

// A paged workspace backed by one mutable issue, with its version checked as the API does.
async function editedIssue(t,issue,user=tester,extra=()=>undefined){
  const server={issue:{...ticket,...issue},workflow:undefined,read:null,refuse:'This issue changed. Reopen it to get the latest version.'};
  const row=()=>({...server.issue});
  const full=()=>({...row(),files:[],history:[],...(server.workflow?{workflow:server.workflow}:{})});
  const ui=await app(t,'/?workspace=mobile',user,async(route,method,body,url)=>{
    const special=await extra(route,method,body,url,server);
    if(special!==undefined)return special;
    if(route==='session')return {...pagedSession,user};
    if(route==='dashboard')return {counts:{[server.issue.status]:1},recent:[row()],reported:[],due:{items:row().due_date?[row()]:[],next:null}};
    if(route==='issue-search')return {items:[row()],total:1,next:null};
    if(!route.startsWith('issues/1'))return;
    if(method==='GET'){const answer=full();await server.read?.promise;return answer;}
    const change=JSON.parse(body);
    if(change.version!==server.issue.version)return {error:server.refuse,httpStatus:409};
    server.issue={...server.issue,version:change.version+1,...(route==='issues/1'?{status:change.status}:{})};
    return {...full(),historyEntry:{actor:user.name,actor_id:user.id,created:Date.now(),version:server.issue.version,kind:'comment',status:'Open',comment:change.comment??null}};
  });
  return {...ui,server};
}

test('a comment with an attachment follows the latest version read while composing',async t=>{
  const {action,find,submit,server,window,drag,calls}=await editedIssue(t,{},tester,(route,method,body)=>{
    if(route==='issues/1/comments')return {...ticket,version:3,files:[],historyEntry:{
      kind:'comment',actor:'Dev',version:3,created:3,status:'Open',comment:body.get('comment'),
    }};
  });
  await action('issue-1');await action('dismiss');
  server.issue.version=2;server.read=deferred();
  await action('issue-1');await action('comment');
  find('dialog textarea[name=comment]').value='Attached the log.';
  drag(find('.attachment-drop'),'drop',[new window.File(['trace'],'trace.log')]);
  server.read.resolve();server.read=null;await settle();await settle();
  await submit();
  const {body}=calls.find(c=>c.route==='issues/1/comments');
  assert.equal(body.get('version'),'2');
  assert.equal(body.get('files').name,'trace.log');
});

test('a comment follows a newer version the page already read, and a draft never starts from an old copy',async t=>{
  const {action,find,change,submit,calls,server}=await editedIssue(t,{});
  await action('issue-1');await action('dismiss');
  server.issue.version=2;server.read=deferred();
  await action('issue-1');await action('comment');
  find('dialog textarea[name=comment]').value='Seen on Android too.';
  server.read.resolve();server.read=null;await settle();await settle();
  await submit();await settle();
  assert.deepEqual(calls.filter(c=>c.method==='POST').map(c=>JSON.parse(c.body).version),[2]);
  assert.equal(find('.form-error')?.textContent.trim()??'','');
  await action('dismiss');
  // Marking the card Fixed opens the editor on the version just read, not on the saved copy.
  server.issue.version=5;
  await action('nav-issues');await action('view-board');
  change(find('.card-move select'),'Fixed');
  await settle();await settle();
  assert.equal(find('dialog select[name=status]').value,'Fixed');
  find('dialog textarea[name=comment]').value='Handled the retry.';
  await submit();await settle();
  assert.equal(JSON.parse(calls.filter(c=>c.method==='PATCH').at(-1).body).version,5);
  assert.equal(server.issue.status,'Fixed');
});

for(const button of ['Edit issue','Copy link'])test(button+' still works when a newer copy replaces the dialog meanwhile',async t=>{
  const areas=deferred(), copied=deferred();
  const {action,find,document,window,server}=await editedIssue(t,{},tester,route=>route==='work-areas'?areas.promise:undefined);
  Object.defineProperty(window.navigator,'clipboard',{value:{writeText:()=>copied.promise},configurable:true});
  await action('issue-1');await action('dismiss');
  server.issue={...server.issue,version:2,title:'Renamed meanwhile'};server.read=deferred();
  await action('issue-1');
  if(button==='Edit issue')await action('triage');
  else document.dispatchEvent(new window.KeyboardEvent('keydown',{key:'y',bubbles:true,cancelable:true}));
  server.read.resolve();server.read=null;await settle();await settle();
  assert.match(find('dialog').textContent,/Renamed meanwhile/);
  if(button==='Edit issue'){
    areas.resolve({workAreas:templateAreas(defaultProjectType)});await settle();await settle();
    assert.equal(find('dialog form[data-form=triage] input[name=title]').value,'Renamed meanwhile');
  }else{
    copied.resolve();await settle();
    assert.match(find('.issue-actions [role=status]').textContent,/Issue link copied/);
  }
});

test('saving a status from Recent issues leaves the due row on the saved version',async t=>{
  const due_date=new Date().toISOString().slice(0,10);
  const {action,find,change,submit,calls,document}=await editedIssue(t,{due_date});
  if(find('dialog[open]'))await action('dismiss');
  find('[data-recent-issues] [data-action="issue-1"]').click();await settle();await settle();
  change(find('dialog [data-form=update] select[name=status]'),'In progress');
  await submit();await settle();await settle();
  if(find('dialog[open]'))await action('dismiss');
  const editor=find('[data-due-id="1"] [data-due-editor]');
  editor.open=true;await delay(5);
  assert.equal(document.querySelector('[data-due-id="1"] form').dataset.version,'2');
  assert.equal(calls.filter(c=>c.method==='PATCH').length,1);
});

test('a conflict on a status added elsewhere shows the new status and the real message',async t=>{
  const {action,find,change,calls,server}=await editedIssue(t,{});
  await action('nav-issues');await action('view-board');
  server.issue={...server.issue,status:'In review',version:2};
  server.workflow={statuses:['Open','In progress','In review','Fixed','Closed'],handoffRule:false,revision:3};
  change(find('.card-move select'),'In progress');await settle();await settle();
  assert.match(find('.toast').textContent,/This issue changed/);
  assert.ok(find('[data-column="In review"] [data-card="1"]'));
  assert.equal(calls.filter(c=>c.method==='PATCH').length,1);
});

test('a selected custom status that is retired stays in the filter and no longer fails the search',async t=>{
  let statuses=['Open','In review','Fixed','Closed'],revision=1;const searches=[];
  const {action,find}=await app(t,'/?workspace=mobile',tester,(route,_m,_b,url)=>{
    if(route==='session')return {user:tester,workspace:{code:'mobile',name:'Mobile',statuses},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Open:1},recent:[],reported:[],due:{items:[],next:null},workflow:{statuses,handoffRule:false,revision}};
    if(route==='issue-search'){
      searches.push(url.searchParams);
      const unknown=url.searchParams.getAll('status').some(s=>!statuses.includes(s));
      return unknown&&url.searchParams.get('retired')!=='1'?{error:'Unknown status.',httpStatus:400}:{items:[],total:0,next:null};
    }
  });
  await action('nav-issues');
  find('[data-filter=status] input[value="In review"]').click();await settle();
  assert.equal(searches.at(-1).get('retired'),'1');
  statuses=['Open','Fixed','Closed'];revision++;
  await action('nav-overview');await settle();await settle();
  find('[data-action="filter-0"]');
  await action('nav-issues');await settle();
  assert.doesNotMatch(find('#results').textContent,/Could not load|Unknown status/);
});

test('counts and cards follow a list that does not start with Open, and describe other active work truthfully',async t=>{
  const statuses=['Backlog','Doing','Fixed','Closed'], searches=[];
  const {action,find}=await app(t,'/?workspace=mobile',tester,(route,_m,_b,url)=>{
    if(route==='session')return {user:tester,workspace:{code:'mobile',name:'Mobile',statuses},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Backlog:2,Doing:1,Open:4},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-search'){searches.push(url.searchParams.getAll('status'));return {items:[],total:0,next:null};}
  });
  const card=label=>[...find('.metrics').children].find(el=>el.querySelector('.metric-top span').textContent===label);
  assert.equal(card('Open issues').querySelector('strong').textContent,'6');
  assert.equal(card('Active work').querySelector('strong').textContent,'1');
  assert.equal(card('Active work').querySelector('small').textContent,'Between open and resolved');
  card('Open issues').querySelector('button').click();await settle();
  assert.deepEqual(searches.at(-1),['Backlog','Open']);
  assert.equal(find('#status-filter').textContent,'Backlog, Open');
  await action('nav-overview');
  card('Active work').querySelector('button').click();await settle();
  assert.deepEqual(searches.at(-1),['Doing']);
});

test('the Active work card says how many issues need clarification',async t=>{
  for(const [counts,active,note] of [
    [{Open:3,'In progress':2,[clarificationStatus]:2},'4','2 need clarification'],
    [{Open:3,'In progress':2,[clarificationStatus]:1},'3','1 needs clarification'],
    [{Open:3,'In progress':2},'2','Between open and resolved'],
  ]){
    const {find}=await app(t,'/?workspace=mobile',tester,route=>{
      if(route==='session')return {...pagedSession,user:tester};
      if(route==='dashboard')return {counts,recent:[],reported:[],due:{items:[],next:null}};
    });
    const card=[...find('.metrics').children].find(el=>el.querySelector('.metric-top span').textContent==='Active work');
    assert.equal(card.querySelector('strong').textContent,active);
    assert.equal(card.querySelector('small').textContent,note);
  }
});

test('a refresh that arrives while a card is held waits for the drop',async t=>{
  const reads=[];let row={...ticket,version:1};
  const {action,find,change,drag,window,calls}=await app(t,'/?workspace=mobile',tester,async(route,method)=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{Open:2},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-search'){
      const read=reads[0];
      const answer={items:[{...ticket,id:2,version:reads.length?2:1,status:reads.length?'In progress':'Open'},row],total:2,next:null};
      await read?.promise;return answer;
    }
    if(route==='issues/2'&&method==='PATCH')return {...ticket,id:2,version:2,status:'In progress'};
    if(route==='issues/1'&&method==='PATCH')return row={...row,version:2,status:'Closed'};
  });
  await action('nav-issues');await action('view-board');
  reads.push(deferred());
  change(find('[data-card="2"] select'),'In progress');await settle();
  const card=find('[data-card="1"]');
  drag(card,'dragstart');
  reads[0].resolve();await settle();await settle();
  assert.ok(card.isConnected,'the card in hand stays');
  assert.equal(drag(find('[data-column="Closed"]'),'dragover').defaultPrevented,true);
  drag(find('[data-column="Closed"]'),'drop');drag(card,'dragend');await settle();await settle();
  assert.deepEqual(calls.filter(c=>c.method==='PATCH'&&c.route==='issues/1').map(c=>JSON.parse(c.body)),[{status:'Closed',version:1}]);
  assert.ok(find('[data-column="Closed"] [data-card="1"]'));
  // Dragging selected text starts on a text node and moves no card.
  const text=find('.issue-card .issue-link').firstChild, errors=[];
  window.addEventListener('error',event=>errors.push(event.message));
  drag(text.nodeType===3?text:text.ownerDocument.createTextNode('x'),'dragstart');
  assert.deepEqual(errors,[]);
});

test('arrow keys and letters on a card menu open it instead of saving each status passed',async t=>{
  let opened=0;
  const {action,find,window,calls}=await app(t,'/?workspace=mobile',tester,()=>undefined,
    {prepare:w=>{w.HTMLSelectElement.prototype.showPicker=()=>{opened++;};}});
  await action('nav-issues');await action('view-board');
  const select=find('.card-move select');
  const press=(key,extra={})=>{const event=new window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra});select.dispatchEvent(event);return event.defaultPrevented;};
  assert.deepEqual(['ArrowDown','ArrowUp','End','c'].map(key=>press(key)),[true,true,true,true]);
  assert.equal(opened,4);
  assert.deepEqual(['Tab',' ','Enter'].map(key=>press(key)),[false,false,false]);
  assert.equal(calls.some(c=>c.method==='PATCH'),false);
  delete window.HTMLSelectElement.prototype.showPicker;
  assert.equal(press('ArrowDown'),false,'without showPicker the browser opens the menu itself');
});

test('My work moves to the new day at midnight and keeps chosen dates',async t=>{
  const now=new Date(2026,2,10,15), worked=[];
  t.mock.method(Date,'now',()=>now.getTime());
  const {action,find,change,window,document}=await app(t,'/?workspace=mobile',tester,(route,_m,_b,url)=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{Open:1},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-search')return {items:[],total:0,next:null};
    if(route==='issue-worked'){worked.push(new Date(Number(url.searchParams.get('start'))).getDate());return {items:[],next:null};}
  });
  Object.defineProperty(document,'hidden',{value:false,configurable:true});
  const focus=async()=>{window.dispatchEvent(new window.Event('focus'));await settle();await settle();};
  await action('nav-mine');await delay(5);
  change(find('#work-period'),'1');await settle();
  assert.equal(worked.at(-1),10);
  const reads=worked.length;
  await focus();assert.equal(worked.length,reads);
  now.setDate(11);await focus();
  assert.deepEqual(worked.slice(reads),[11]);
  change(find('#work-period'),'custom');await settle();
  const chosen=worked.length;
  now.setDate(12);await focus();
  assert.equal(worked.length,chosen);
});

test('Show more issues on the board moves focus to the first new card',async t=>{
  const {action,find,document}=await app(t,'/?workspace=mobile',tester,(route,_m,_b,url)=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{Open:2,Closed:1},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-search')return url.searchParams.has('after')
      ?{items:[{...ticket,id:3},{...ticket,id:2,status:'Closed'}],next:null}:{items:[ticket],total:3,next:'more'};
  });
  await action('nav-issues');await action('view-board');
  find('[data-action="more-issues"]').focus();
  await action('more-issues');await settle();
  assert.equal(document.activeElement.dataset.action,'issue-3');
});

test('the site owner sees another project’s own name for the resolved stage',async t=>{
  const owner={...tester,role:'admin',workspace:'uat'};
  let workflow={projectType:defaultProjectType,resolutionLabel:'Completed'};
  const {action,find}=await app(t,'/?workspace=uat',owner,route=>{
    if(route==='workspaces')return [{code:'mobile',name:'Mobile',created:1,issueCount:1}];
    if(route==='workspaces/mobile/issues')return {items:[{number:1,title:'One',status:'Fixed'}],hasMore:false,...(workflow?{workflow}:{})};
  });
  await action('nav-workspaces');
  for(const [value,label] of [[workflow,'Completed'],[{projectType:defaultProjectType,resolutionLabel:null},'Fixed'],[null,'Fixed']]){
    workflow=value;
    await action('workspace-issues:mobile:0');await settle();
    assert.equal(find('dialog .workspace-issue .pill').textContent,label);
    await action('dismiss');
  }
});

test('a tab that signed in again under the current code ignores what an old code remembers',async t=>{
  const lee={...tester,id:42,name:'Lee',email:'lee@example.invalid'};
  for(const [store,live,expected] of [
    [{'old-mobile':'signed-out',mobile:'1'},[tester],['new','as/1/session']],
    [{'old-mobile':'1',mobile:'42'},[tester,lee],['as/1/session','as/42/session']],
    [{mobile:'signed-out'},[lee],['auto','new']],
    [{'old-mobile':'signed-out',mobile:'signed-out'},[lee],['new']],
  ]){
    const seen=[];
    await app(t,'/?workspace=old-mobile',null,(route,_m,_b,_u,headers)=>{
      if(!/session$/.test(route))return route.endsWith('/issues')||route.endsWith('/activity')||route.endsWith('/assignees')?[]:undefined;
      const mode=headers?.['X-Tracker-Accounts'];seen.push(mode??route);
      if(mode)return {workspace:{code:'mobile',name:'Mobile'},user:mode==='auto'&&live.length===1?live[0]:null,browserAccounts:live};
      return {workspace:{code:'mobile',name:'Mobile'},user:live.find(u=>route==='as/'+u.id+'/session')??null};
    },{prepare:w=>{for(const [code,value] of Object.entries(store))w.sessionStorage.setItem('tracker:account:'+code,value);}});
    await settle();await settle();
    assert.deepEqual(seen,expected,JSON.stringify(store));
  }
});

test('demo workflow changes reach an open due editor and the local export',async t=>{
  const {unzipSync,strFromU8}=await import('fflate');
  await buildDemoExport('public');
  const {action,find,change,submit,window,calls}=await app(t,'/',null);
  await action('issue-61');await action('triage');
  find('dialog input[name=due_date]').value=new Date().toISOString().slice(0,10);
  await submit();await settle();
  if(find('dialog[open]'))await action('dismiss');
  await action('nav-overview');
  find('[data-due-id="61"] [data-due-editor]').open=true;await delay(5);
  const choices=()=>[...find('[data-due-id="61"] form').elements.status.options].map(o=>o.value);
  assert.ok(choices().includes('In progress'));
  await action('workspace-settings');
  const form=find('[data-form="issue-workflow"]');
  form.elements.statuses.value='Open\nIn review\nCompleted\nClosed';
  change(form.elements.resolutionLabel,'Completed');
  form.requestSubmit();await settle();await settle();
  await action('dismiss');
  assert.ok(choices().includes('In review'));
  assert.equal(find('[data-due-id="61"] form option[value=Fixed]').textContent,'Completed');
  let blob;
  t.mock.method(URL,'createObjectURL',value=>{blob=value;return 'blob:test';});
  t.mock.method(window.HTMLAnchorElement.prototype,'click',()=>{});
  await action('export-stats');await action('download-csv');
  for(let i=0;i<100&&!blob;i++)await delay(10);
  assert.ok(!calls.some(c=>c.route==='sample/statistics'));
  const files=unzipSync(new Uint8Array(await blob.arrayBuffer()));
  assert.match(strFromU8(files['statistics.csv']),/"In review"/);
  assert.match(strFromU8(files['issues.csv']),/"Completed"/);
});

test('browser modules avoid syntax that Safari 15.4 to 16.3 refuses to load',()=>{
  // The page is served untranspiled, and V8 accepts lookbehind, so only the source shows it.
  for(const name of readdirSync(new URL('../public/',import.meta.url)).filter(name=>name.endsWith('.js'))){
    const source=readFileSync(new URL('../public/'+name,import.meta.url),'utf8');
    assert.doesNotMatch(source,/\(\?<[!=]/,name);
    assert.doesNotMatch(source,/^\s*static\s*\{/m,name);
  }
});

test('issue links and project home addresses open their project from the workspace form',async t=>{
  const {find,action,submit,window}=await app(t,'/projects/mobile/login',null,route=>route==='session'?{user:null,workspace:{name:'Mobile',code:'mobile'}}:undefined);
  let target;
  globalThis.location={origin:window.location.origin,assign:url=>{target=url;}};
  await action('switch-workspace');
  const enter=async value=>{target=undefined;find('dialog [name=code]').value=value;await submit();return target;};
  for(const link of ['https://tracker.test/?workspace=web','/?issue=3&workspace=web','/projects/web/login?workspace=mobile'])
    assert.equal(await enter(link),'/projects/web/login',link);
  for(const link of ['https://other.test/?workspace=web','//other.test/?workspace=web','/?issue=3','/']){
    assert.equal(await enter(link),undefined,link);
    assert.match(find('.form-error').textContent,/valid workspace code/);
  }
});

test('saving from an open issue keeps keyboard focus in the dialog',async t=>{
  const {action,find,submit,document}=await editedIssue(t,{});
  await action('issue-1');await action('comment');
  find('dialog textarea[name=comment]').value='Looking into it.';
  find('dialog form .primary').focus();
  await submit();await settle();await settle();
  assert.equal(document.activeElement.id,'activity-history-title');
  assert.ok(find('dialog[open]').contains(document.activeElement));
});

test('a closed name list stays closed on a background refresh, and names that arrive late still open it',async t=>{
  let people=[{role:'assignment',id:2,name:'William Lee'}], issueRevision=1, now=Date.now();
  t.mock.method(Date,'now',()=>now);
  const {action,find,window,document}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{Open:1},recent:[],reported:[],due:{items:[],next:null},issueRevision,latestNumber:1};
    if(route==='issue-search')return {items:[ticket],total:1,next:null,people,issueRevision,latestNumber:1};
    if(route==='issue-latest')return {issueRevision,latestNumber:1};
  });
  Object.defineProperty(document,'hidden',{value:false,configurable:true});
  await action('nav-issues');
  const field=find('#query'), list=()=>find('#name-suggestions');
  const type=async value=>{field.value=value;field.dispatchEvent(new window.Event('input',{bubbles:true}));await delay(400);};
  const refresh=async next=>{people=next;issueRevision++;now+=11*60_000;window.dispatchEvent(new window.Event('focus'));await delay(5);await settle();};
  field.focus();await type('will');
  assert.equal(list().hidden,false);
  field.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  await refresh([...people,{role:'assignment',id:4,name:'Willa Moss'}]);
  assert.match(find('[data-people-choices]').textContent+find('[data-filter=assignment]').textContent,/Willa Moss/);
  assert.equal(document.activeElement,field);
  assert.ok(list().hidden);
  await type('zoe');assert.ok(list().hidden);
  await refresh([{role:'assignment',id:3,name:'Zoe Park'}]);
  assert.equal(list().hidden,false);
  assert.equal(list().textContent,'Zoe Park');
});

test('the mention list keeps its space until a press on Post comment ends',async t=>{
  const {action,find,window}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues/1')return {...ticket,files:[],history:[]};
    if(route==='assignees')return [{id:2,name:'Dana'}];
  });
  await action('issue-1');await action('comment');
  const field=find('dialog textarea[name=comment]'), list=find('#mention-options'), post=find('dialog form .primary');
  const type=text=>{field.focus();field.value=text;field.setSelectionRange(text.length,text.length);field.dispatchEvent(new window.Event('input',{bubbles:true}));};
  type('Ask @D');await settle();
  assert.equal(list.hidden,false);
  post.dispatchEvent(new window.MouseEvent('mousedown',{bubbles:true,cancelable:true}));post.focus();
  assert.equal(list.hidden,false,'nothing moves while the button is held');
  assert.equal(list.style.visibility,'hidden');
  post.dispatchEvent(new window.MouseEvent('mouseup',{bubbles:true}));await delay(5);
  assert.equal(list.hidden,true);
  assert.equal(list.style.visibility,'');
  // Leaving with the keyboard closes the list at once.
  type('Ask @D');await settle();
  assert.equal(list.hidden,false);
  post.focus();
  assert.equal(list.hidden,true);
});

test('My work rows keep the description a search already read',async t=>{
  const row={...ticket,title:'Payment',description:'The kiosk freezes'}, summary=JSON.parse(JSON.stringify({...row,description:undefined}));
  const held=deferred();
  const {action,find,window}=await app(t,'/?workspace=mobile',tester,async(route,_m,_b,url)=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{Open:1},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-worked')return {items:[{...summary,workedAt:Date.now()}],next:null};
    if(route==='issue-search'){if(url.searchParams.get('q'))await held.promise;return {items:[row],total:1,next:null};}
  });
  await action('nav-issues');await action('nav-mine');
  await delay(5);await settle();
  const field=find('#query');field.value='kiosk';field.dispatchEvent(new window.Event('input',{bubbles:true}));
  await delay(5);
  assert.match(find('#results').textContent,/Payment/);
  await delay(400);held.resolve();await delay(5);
});

test('I opens the card under the pointer, and the arrows scroll a wide board',async t=>{
  const {action,find,window,document}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{Open:2},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-search')return {items:[{...ticket,id:2},ticket],total:2,next:null};
    if(/^issues\/\d$/.test(route))return {...ticket,id:Number(route.slice(7)),files:[],history:[]};
  });
  await action('nav-issues');await action('view-board');
  const board=find('.issue-board'), link=find('[data-card="1"] .issue-link');
  Object.defineProperties(board,{scrollWidth:{value:900},clientWidth:{value:300}});
  const press=(target,key)=>target.dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  press(link,'ArrowRight');
  assert.equal(board.scrollLeft,40);
  // jsdom has no pointer, so only the hovered card answers :hover.
  const closest=window.Element.prototype.closest;
  window.Element.prototype.closest=function(selector){
    return selector.includes(':hover')?(selector.includes('.issue-card:hover')&&this===link?this:null):closest.call(this,selector);
  };
  press(document.body,'i');await settle();
  window.Element.prototype.closest=closest;
  assert.match(find('dialog').textContent,/MOBILE-001/);
});

test('an open board picks up statuses and the rule saved in another tab',async t=>{
  let workflow={statuses:['Open','In progress','Fixed','Closed'],handoffRule:true,revision:1};
  const {action,find,window,document,calls}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {user:tester,workspace:{code:'mobile',name:'Mobile',statuses:workflow.statuses,handoffRule:true},pagedIssueViews:true};
    if(route==='dashboard')return {counts:{Open:1},recent:[],reported:[],due:{items:[],next:null},workflow,latestNumber:1,issueRevision:0};
    if(route==='issue-search')return {items:[ticket],total:1,next:null,latestNumber:1,issueRevision:0};
    if(route==='issue-latest')return {latestNumber:1,issueRevision:0,workflowRevision:workflow.revision};
  });
  Object.defineProperty(document,'hidden',{value:false,configurable:true});
  const focus=async()=>{window.dispatchEvent(new window.Event('focus'));await settle();await settle();await settle();};
  const reads=()=>calls.filter(c=>c.route==='dashboard').length;
  await action('nav-issues');await action('view-board');
  const before=reads();
  await focus();
  assert.equal(reads(),before,'nothing changed');
  workflow={statuses:['Open','In review','Fixed','Closed'],handoffRule:false,revision:2};
  await focus();
  assert.ok(find('[data-column="In review"]'));
  assert.deepEqual([...find('.card-move select').options].map(o=>o.value).filter(Boolean),workflow.statuses);
  const after=reads();
  await focus();
  assert.equal(reads(),after);
});

test('a refused report keeps its draft and offers the statuses the project uses now',async t=>{
  let statuses=['Open','Fixed','Closed'];
  const {action,find,submit,calls}=await app(t,'/?workspace=mobile',tester,(route,method,body)=>{
    if(route==='work-areas')return {workAreas:templateAreas(defaultProjectType),statuses,revision:statuses.length};
    if(route==='issues'&&method==='POST'){
      const status=body.get('status');
      return statuses.includes(status)?{...ticket,id:9,status}:{error:'Choose an active project status.',httpStatus:400};
    }
  });
  await action('new');await settle();
  find('dialog [name=title]').value='Totals are wrong';find('dialog [name=description]').value='The sum is off by one.';
  statuses=['To do','Doing','Fixed','Closed'];
  await submit();await settle();await settle();
  assert.equal(find('.form-error').textContent,'Choose an active project status.');
  assert.deepEqual([...find('dialog [name=status]').options].map(o=>o.value),['To do','Doing']);
  await submit();await settle();
  const sent=calls.filter(c=>c.route==='issues'&&c.method==='POST').at(-1).body;
  assert.deepEqual(['status','title'].map(name=>sent.get(name)),['To do','Totals are wrong']);
});

const linkedIssue={...ticket,id:1,title:'Checkout total',version:3,files:[],history:[],links:[
  {id:4,title:'Login <b>fails</b>',status:'Open',relation:'blocked_by'},{id:9,title:'Refund total',status:'Closed',relation:'duplicated_by'}]};

test('issue details list related issues, warn about open blockers and add a link by search or key',async t=>{
  const {find,document,window,action,calls,change,submit}=await app(t,'/?workspace=mobile&issue=1',tester,(route,method,body,url)=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-search')return url.searchParams.get('q')==='slow'?
      {items:[{...ticket,id:4},{...ticket,id:12,title:'Slow <i>search</i>'},{...ticket,id:1}],next:null}:{items:[ticket],next:null};
    if(route==='issues/1')return linkedIssue;
    if(route==='issues/1/links')return JSON.parse(body).issue===12?
      {...ticket,version:4,links:[...linkedIssue.links,{id:12,title:'Slow search',status:'Open',relation:'relates_to'}],
        historyEntry:{version:4,kind:'triage',status:'Open',actor:'Dev',created:5,comment:'Link added: Related to MOBILE-012'}}:
      {error:'These issues are already linked. Remove that link first.',httpStatus:409};
  });
  const rows=()=>[...document.querySelectorAll('.issue-links li')].map(li=>li.textContent.replace(/\s+/g,' ').trim());
  assert.deepEqual(rows(),['Blocked by MOBILE-004Login <b>fails</b> Open','Duplicated by MOBILE-009Refund total Closed']);
  assert.match(find('.issue-links [data-message=warning]').textContent,/Waiting for 1 unresolved issue\./);
  assert.equal(find('[data-action="unlink-4"]').getAttribute('aria-label'),'Remove link to MOBILE-004');
  await action('link-issue');
  const field=find('[data-form=link-issue] [name=issue]');
  assert.equal(document.activeElement,field);
  const type=async text=>{field.value=text;field.dispatchEvent(new window.Event('input',{bubbles:true}));await delay(270);await settle();};
  // A key needs no search. Linked issues and the open one are not offered again.
  await type('MOBILE-004');
  assert.equal(calls.filter(c=>c.route==='issue-search'&&c.search.includes('q=')).length,0);
  await type('slow');
  assert.deepEqual([...find('#link-choices').options].map(o=>[o.value,o.textContent]),[['MOBILE-012','Slow <i>search</i>']]);
  field.value='someone';await submit();
  assert.match(find('.form-error').textContent,/Enter an issue key or number from this project/);
  field.value='4';await submit();
  assert.match(find('.form-error').textContent,/already linked/);
  assert.ok(find('.form-error [data-reload]'));
  field.value='mobile-012';change(find('[name=relation]'),'relates_to');await submit();
  assert.deepEqual(JSON.parse(calls.filter(c=>c.route==='issues/1/links').at(-1).body),{version:3,issue:12,relation:'relates_to'});
  assert.equal(rows().length,3);
  assert.match(find('.history').textContent,/Link added: Related to MOBILE-012/);
});

test('removing a link keeps an unsent status note, and an older Worker shows no section',async t=>{
  let modern=true;
  const {find,action,calls,change}=await app(t,'/?workspace=mobile&issue=1',tester,route=>{
    if(route==='issues/1')return modern?linkedIssue:{...linkedIssue,links:undefined};
    if(route==='issues/1/links/4')return {...ticket,version:4,links:linkedIssue.links.slice(1),
      historyEntry:{version:4,kind:'triage',status:'Open',actor:'Dev',created:5,comment:'Link removed: Blocked by MOBILE-004'}};
  });
  change(find('[data-form=update] [name=status]'),'Fixed');
  find('[data-form=update] [name=comment]').value='Half a note';
  await action('unlink-4');
  assert.deepEqual(calls.filter(c=>c.route==='issues/1/links/4').map(c=>[c.method,JSON.parse(c.body)]),[['DELETE',{version:3}]]);
  assert.equal(find('[data-action="unlink-4"]'),null);
  assert.equal(find('.issue-links [data-message=warning]'),null);
  assert.deepEqual([find('[data-form=update] [name=status]').value,find('[data-form=update] [name=comment]').value],['Fixed','Half a note']);
  modern=false;
  const other=await app(t,'/?workspace=mobile&issue=1',tester,route=>route==='issues/1'?{...linkedIssue,links:undefined}:undefined);
  assert.equal(other.find('.issue-links'),null);
  assert.ok(other.find('[data-action="comment"]'));
});

const bulkRows=[1,2,3].map(id=>({...ticket,id,title:'Issue '+id,version:id}));
const bulkApi=(onWrite,rows=bulkRows)=>(route,method,body)=>{
  if(route==='session')return {...pagedSession,user:tester};
  if(route==='dashboard')return {counts:{Open:3},recent:[],reported:[],due:{items:[],next:null}};
  if(route==='issue-search')return {items:rows,next:null,total:rows.length};
  if(route==='assignees')return [{id:1,name:'Dev',assignment_roles:[]},{id:5,name:'Kim <QA>',assignment_roles:['Tester']}];
  if(method==='PATCH')return onWrite(route,JSON.parse(body));
};
test('a bulk edit saves each selected issue with its own version and lists the ones refused',async t=>{
  const {find,document,action,calls,change}=await app(t,'/?workspace=mobile',tester,bulkApi((route,body)=>{
    const id=Number(route.split('/')[1]);
    if(id===2)return {error:'This issue changed. Reopen it to get the latest version.',httpStatus:409};
    return {...bulkRows[id-1],...body,status:body.status??'Open',version:body.version+1,files:[],historyEntry:null};
  }));
  await action('nav-issues');
  assert.equal(find('[data-select]'),null);
  await action('select-issues');
  const form=find('[data-form=bulk-edit]'), apply=form.querySelector('button.primary');
  const box=id=>find(`[data-select="${id}"]`), output=()=>find('[data-selected]').textContent;
  assert.equal(document.activeElement,find('[data-select-all]'));
  assert.equal(box(1).getAttribute('aria-label'),'Select MOBILE-001');
  assert.deepEqual([...form.elements.status.options].map(o=>o.value),['keep','Open','In progress','Needs clarification','Closed']);
  assert.equal(form.elements.assignee.options[3].textContent.trim(),'Kim <QA> · Tester');
  find('[data-select-all]').click();
  assert.equal(output(),'3 selected');
  assert.equal(apply.disabled,true,'nothing to change yet');
  change(form.elements.priority,'Low');change(form.elements.assignee,'5');change(form.elements.status,'Closed');
  assert.equal(apply.disabled,false);
  form.requestSubmit();await settle();await settle();
  const writes=calls.filter(c=>c.method==='PATCH').map(c=>[c.route,JSON.parse(c.body)]);
  assert.deepEqual(writes,[
    ['issues/1/triage',{assignee_id:5,priority:'Low',version:1}],['issues/1',{status:'Closed',version:2}],
    ['issues/2/triage',{assignee_id:5,priority:'Low',version:2}],
    ['issues/3/triage',{assignee_id:5,priority:'Low',version:3}],['issues/3',{status:'Closed',version:4}]]);
  assert.match(form.querySelector('.form-error').textContent.replace(/\s+/g,' '),/1 issue was not fully updated: MOBILE-002 This issue changed/);
  assert.equal(output(),'1 selected');
  assert.deepEqual([1,2,3].map(id=>box(id).checked),[false,true,false]);
  assert.equal(find('.toast').textContent.trim(),'2 issues updated');
  // One dashboard read and one list read follow the whole edit, not one per issue.
  assert.equal(calls.slice(calls.findLastIndex(c=>c.method==='PATCH')+1).filter(c=>c.route==='dashboard').length,1);
  await action('cancel-selection');
  assert.equal(find('[data-form=bulk-edit]'),null);
  assert.equal(find('[data-select]'),null);
  assert.equal(document.activeElement,find('[data-action="select-issues"]'));
});

test('saving an opened issue keeps the bulk selection and its list of assignees',async t=>{
  const {find,document,action,calls,change}=await app(t,'/?workspace=mobile',tester,(route,method,body)=>{
    if(route==='issues/2'&&method==='GET')return {...bulkRows[1],files:[],history:[]};
    return bulkApi((path,fields)=>({...bulkRows[Number(path.split('/')[1])-1],...fields,version:fields.version+1,files:[],historyEntry:null}))(route,method,body);
  });
  await action('nav-issues');await action('select-issues');
  find('[data-select="1"]').click();
  await action('issue-2');
  change(find('dialog [data-form=update] [name=status]'),'In progress');
  find('dialog [data-form=update]').requestSubmit();await settle();await settle();
  assert.equal(find('dialog').open,false);
  assert.equal(find('[data-selected]').textContent,'1 selected');
  // The page was rebuilt, so the new form needs the assignees again.
  const {assignee}=find('[data-form=bulk-edit]').elements;
  assert.equal(assignee.disabled,false);
  assert.deepEqual([...assignee.options].map(o=>o.value),['keep','','1','5']);
  change(assignee,'5');
  find('[data-form=bulk-edit]').requestSubmit();await settle();await settle();
  assert.deepEqual(calls.filter(c=>c.route==='issues/1/triage').map(c=>JSON.parse(c.body)),[{assignee_id:5,version:1}]);
  assert.equal(document.querySelectorAll('[data-select]:checked').length,0);
});

test('a bulk edit stops at the write limit, and filtering or leaving the list clears hidden selections',async t=>{
  const many=Array.from({length:60},(_,k)=>({...ticket,id:60-k,version:1}));
  let rows=many;
  const {find,document,action,calls,change,window}=await app(t,'/?workspace=mobile',tester,(route,method,body,url)=>{
    if(route==='issue-search')return {items:rows,next:null,total:rows.length};
    return bulkApi(()=>({error:'Too many attempts. Try again in ten minutes.',httpStatus:429}))(route,method,body,url);
  });
  await action('nav-issues');await action('select-issues');
  find('[data-select-all]').click();
  assert.equal(find('[data-selected]').textContent,'50 selected, the most at once');
  // The 51st cannot be added.
  find('[data-select="5"]').click();
  assert.equal(find('[data-select="5"]').checked,false);
  change(find('[data-form=bulk-edit]').elements.priority,'Low');
  find('[data-form=bulk-edit]').requestSubmit();await settle();
  assert.equal(calls.filter(c=>c.method==='PATCH').length,1);
  assert.match(find('[data-form=bulk-edit] .form-error').textContent,/Try again in ten minutes/);
  assert.equal(find('[data-selected]').textContent,'50 selected, the most at once');
  rows=many.slice(0,2);
  const query=find('#query');query.value='save';query.dispatchEvent(new window.Event('input',{bubbles:true}));
  await delay(200);await settle();
  assert.equal(find('[data-selected]').textContent,'2 selected');
  await action('view-board');
  assert.equal(find('[data-form=bulk-edit]'),null);
  assert.equal(window.getComputedStyle(find('[data-action="select-issues"]')).display,'none');
  await action('view-list');
  assert.equal(document.querySelector('[data-select]'),null);
});

test('saved views restore filters, search, order and layout, and need a Worker that supports them',async t=>{
  const urgent={status:['Open'],priority:['High'],area:[],due:['none'],assignment:['mine'],reporter:['7'],created:{mode:'week'},
    excludeReporters:true,q:'total',order:'priority',layout:'list'};
  let supported=true, stored=[{id:3,name:'Urgent <mine>',view:urgent},{id:4,name:'Damaged',view:{...urgent,order:'sideways'}}];
  const {find,action,calls,window,submit,change}=await app(t,'/?workspace=mobile',tester,(route,method,body)=>{
    if(route==='session')return {...pagedSession,user:tester,savedViews:supported};
    if(route==='dashboard')return {counts:{Open:1},recent:[],reported:[],due:{items:[],next:null}};
    if(route==='issue-search')return {items:[ticket],next:null,total:1};
    if(route==='issue-views'&&method==='GET')return stored;
    if(route==='issue-views')return {id:8,...JSON.parse(body)};
    if(route==='issue-views/3')return {ok:true};
  });
  const label=()=>find('#views-filter').textContent, search=()=>new URLSearchParams(calls.filter(c=>c.route==='issue-search').at(-1).search);
  await action('nav-issues');
  assert.equal(calls.some(c=>c.route==='issue-views'),false,'views are read when the menu first opens');
  find('#views-filter').click();await settle();
  assert.equal(find('[data-action="open-view-3"]').textContent,'Urgent <mine>');
  await action('open-view-3');
  const sent=search();
  assert.deepEqual(['status','priority','due','assignment','excludeReporter','q','order'].map(name=>sent.get(name)),['Open','High','none','mine','7','total','priority']);
  const [start,end]=sent.get('created').split(',').map(Number);
  assert.equal(Math.round((end-start)/86400000),7);
  assert.equal(find('#query').value,'total');
  assert.equal(label(),'Urgent <mine>');
  change(find('#issue-order'),'newest');
  assert.equal(label(),'Saved views');
  find('#views-filter').click();await settle();
  await action('open-view-4');
  assert.match(find('.toast').textContent,/no longer available/);
  assert.equal(find('#issue-order').value,'newest');
  if(find('#views-options').hidden)find('#views-filter').click();
  await action('save-view');
  find('[data-form=save-view] [name=name]').value='Newest urgent';await submit();
  const saved=JSON.parse(calls.filter(c=>c.route==='issue-views'&&c.method==='POST').at(-1).body);
  assert.deepEqual(saved,{name:'Newest urgent',view:{...urgent,order:'newest'}});
  assert.equal(find('dialog').open,false);
  assert.equal(label(),'Newest urgent');
  if(find('#views-options').hidden)find('#views-filter').click();
  window.confirm=()=>false;await action('delete-view-3');
  assert.equal(calls.some(c=>c.method==='DELETE'),false);
  window.confirm=()=>true;await action('delete-view-3');
  assert.equal(find('[data-action="open-view-3"]'),null);
  assert.ok(find('[data-action="open-view-8"]'));
  supported=false;
  const older=await app(t,'/?workspace=mobile',tester,route=>route==='session'?{...pagedSession,user:tester}:
    route==='dashboard'?{counts:{},recent:[],reported:[],due:{items:[],next:null}}:route==='issue-search'?{items:[ticket],next:null}:undefined);
  await older.action('nav-issues');
  assert.equal(older.find('#views-filter'),null);
});

test('the demo links issues, edits several at once and keeps a view without contacting the API',async t=>{
  const {find,action,submit,change,calls}=await app(t,'/',null);
  const before=calls.length;
  await action('nav-issues');
  find('#results [data-action="issue-61"]').click();await settle();
  await action('link-issue');
  find('[data-form=link-issue] [name=issue]').value='58';change(find('[name=relation]'),'duplicates');await submit();
  assert.match(find('.issue-links').textContent,/Duplicates[\s\S]*Incorrect total in exported report/);
  assert.match(find('.history').textContent,/Link added: Duplicates/);
  find('dialog [data-action="issue-58"]').click();await settle();
  assert.match(find('.issue-links').textContent,/Duplicated by[\s\S]*Checkout button/);
  await action('unlink-61');
  assert.equal(find('.issue-links li'),null);
  await action('dismiss');
  await action('select-issues');
  for(const id of [61,60])find(`[data-select="${id}"]`).click();
  const form=find('[data-form=bulk-edit]');
  change(form.elements.priority,'Low');change(form.elements.status,'Closed');
  form.requestSubmit();for(let n=0;n<6;n++)await settle();
  assert.match(find('.toast').textContent,/2 issues updated/);
  await action('cancel-selection');
  find('#results [data-action="issue-60"]').click();await settle();
  assert.match(find('.detail-tags').textContent,/Closed[\s\S]*Low priority/);
  assert.match(find('.history').textContent,/Priority: \w+ → Low/);
  await action('dismiss');
  find('#views-filter').click();await action('save-view');
  find('[data-form=save-view] [name=name]').value='Everything';await submit();await settle();
  assert.equal(find('#views-filter').textContent,'Everything');
  assert.equal(calls.length,before);
});

test('an expired session found by a lookup keeps an open draft and says how to continue',async t=>{
  let expired=false;
  const {find,window,action}=await app(t,'/?workspace=mobile&issue=1',tester,route=>{
    if(expired)return {error:'Sign in to access the testing workspace.',httpStatus:401};
    if(route==='issues/1')return {...ticket,files:[],history:[]};
  });
  await action('comment');
  expired=true;
  const field=find('[data-form=comment] textarea');
  field.value='A long explanation @';field.setSelectionRange(20,20);
  field.dispatchEvent(new window.Event('input',{bubbles:true}));await settle();await settle();
  window.dispatchEvent(new window.Event('focus'));await settle();
  assert.equal(find('[data-form=comment] textarea'),field);
  assert.equal(field.value,'A long explanation @');
  window.confirm=()=>true;
  await action('dismiss');await settle();
  // Once the draft is gone, the page asks for a sign-in as before.
  assert.ok(find('dialog [name=identity]'));
});

test('a new comment follows a change a teammate made meanwhile instead of being refused',async t=>{
  let posts=0;
  const {find,action,submit,calls}=await app(t,'/?workspace=mobile&issue=1',tester,(route,method,body)=>{
    if(route==='issues/1')return {...ticket,version:posts?4:1,files:[],history:[]};
    if(route==='issues/1/comments'){
      posts++;
      const {version,comment}=JSON.parse(body);
      return version===4?{...ticket,version:5,files:[],historyEntry:{version:5,kind:'comment',status:'Open',actor:'Dev',actor_id:1,created:5,comment}}:
        {error:'This issue changed. Reopen it to get the latest version.',httpStatus:409};
    }
  });
  await action('comment');
  find('[data-form=comment] textarea').value='Seen on Android too';await submit();await settle();
  assert.deepEqual(calls.filter(c=>c.route==='issues/1/comments').map(c=>JSON.parse(c.body).version),[1,4]);
  assert.equal(find('[data-form=comment]'),null);
  assert.match(find('.toast').textContent,/Comment posted/);
});

test('Back asks before it closes a dialog with a draft, and staying keeps the page and its history entry',async t=>{
  const {find,window,action}=await app(t,'/?workspace=mobile',tester);
  await action('nav-issues');
  await action('new');
  find('[data-form=new] [name=title]').value='Half a report';
  const prompts=[], back=async()=>{window.history.back();await delay(20);await settle();};
  window.confirm=message=>{prompts.push(message);return false;};
  await back();
  assert.deepEqual(prompts,['Discard unsaved changes and close this form?']);
  assert.equal(find('dialog').open,true);
  assert.equal(find('[data-form=new] [name=title]').value,'Half a report');
  assert.equal(window.history.state.trackerView.target,'issues');
  const leaving=new window.Event('beforeunload',{cancelable:true});window.dispatchEvent(leaving);
  assert.equal(leaving.defaultPrevented,true);
  window.confirm=()=>true;
  await back();
  assert.equal(find('[data-form=new]'),null);
  assert.match(find('h1').textContent,/overview/);
  const free=new window.Event('beforeunload',{cancelable:true});window.dispatchEvent(free);
  assert.equal(free.defaultPrevented,false);
});

test('attachments and timed requests work in browsers without toWellFormed and AbortSignal.timeout',async t=>{
  const wellFormed=Object.getOwnPropertyDescriptor(String.prototype,'toWellFormed'), timeout=Object.getOwnPropertyDescriptor(AbortSignal,'timeout');
  t.after(()=>{Object.defineProperty(String.prototype,'toWellFormed',wellFormed);Object.defineProperty(AbortSignal,'timeout',timeout);});
  delete String.prototype.toWellFormed;delete AbortSignal.timeout;
  const {attachmentNames}=await import('../public/attachment-names.js');
  // Cutting through an emoji must not leave half of it.
  assert.equal(attachmentNames()('a'.repeat(175)+'😀😀.png'),'a'.repeat(175)+'.png');
  let checks=0;
  const {find,action,document,window,drag}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard'){checks++;return {counts:{Open:1},recent:[],reported:[],due:{items:[],next:null}};}
    if(route==='activity')return [];
  });
  Object.defineProperty(document,'hidden',{value:false});
  for(let n=0;n<2;n++){window.dispatchEvent(new window.Event('focus'));await settle();await settle();}
  assert.equal(checks,3,'the overview keeps refreshing');
  await action('new');
  drag(find('[data-form=new] .attachment-drop'),'drop',[new window.File(['x'],'log.txt',{type:'text/plain'})]);
  assert.match(find('.attachment-list').textContent,/log\.txt/);
});

test('a saved status closes its dialog while the activity chart is still loading, and keeps due drafts',async t=>{
  const today=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
  const due={...ticket,id:5,title:'Due now',due_date:today}, other={...ticket,id:2,title:'Another'};
  const stalled=deferred();
  let saving=false;
  const {find,action,change}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{Open:2},recent:[other],reported:[],due:{items:[due],next:null}};
    if(route==='activity')return saving?stalled.promise:[];
    if(route==='issues/2')return method==='PATCH'?(saving=true,{...other,status:'In progress',version:2}):{...other,files:[],history:[]};
  });
  await action('go-to-due-issues');
  await expandDueIssue(find,5);
  const draft=find('[data-form=due-update]');
  change(draft.elements.status,'Fixed');draft.elements.comment.value='Unsent due note';
  find('[data-recent-issues] [data-action="issue-2"]').click();await settle();
  change(find('dialog [data-form=update] [name=status]'),'In progress');
  find('dialog [data-form=update]').requestSubmit();await settle();
  assert.equal(find('dialog').open,false);
  assert.match(find('.toast').textContent,/Status saved/);
  assert.equal(find('[data-form=due-update]'),draft);
  assert.equal(draft.elements.comment.value,'Unsent due note');
  stalled.resolve([]);
});

// Overview with one due issue whose status editor holds an unsent note.
async function overviewWithDueDraft(t,respond=()=>undefined){
  const today=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
  const due={...ticket,id:5,title:'Due now',due_date:today}, other={...ticket,id:2,title:'Another'};
  const ui=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    const answer=respond(route,method);
    if(answer!==undefined)return answer;
    if(route==='session')return {...pagedSession,user:tester};
    if(route==='dashboard')return {counts:{Open:2},recent:[other],reported:[],due:{items:[due],next:null}};
    if(route==='issues/2')return {...other,files:[],history:[]};
  });
  await ui.action('go-to-due-issues');
  await expandDueIssue(ui.find,5);
  const draft=ui.find('[data-form=due-update]');
  ui.change(draft.elements.status,'Fixed');draft.elements.comment.value='Unsent due note';
  return {...ui,draft};
}

test('every way off Overview asks before it drops a due issue draft',async t=>{
  const {find,window,action,draft}=await overviewWithDueDraft(t);
  const prompts=[];
  let answer=false;
  window.confirm=message=>{prompts.push(message);return answer;};
  for(const leave of ['nav-issues','metric-all','metric-resolved','filter-0']){
    await action(leave);
    assert.equal(find('[data-form=due-update]'),draft,leave);
  }
  window.dispatchEvent(new window.PopStateEvent('popstate',{state:null}));await settle();
  assert.equal(find('[data-form=due-update]'),draft);
  assert.equal(draft.elements.comment.value,'Unsent due note');
  assert.deepEqual(prompts,Array(5).fill('Discard unsaved changes and close this form?'));
  answer=true;
  await action('metric-resolved');
  assert.equal(find('[data-form=due-update]'),null);
  assert.equal(find('h1').textContent,'All issues');
});

test('leaving a due draft held through a lapsed session settles the page on the browser\'s account',async t=>{
  const other={...tester,id:42,name:'Other reporter'};
  let account=tester, expired=false;
  const {find,window,action,draft,calls}=await overviewWithDueDraft(t,(route,method)=>{
    if(route==='session')return {...pagedSession,user:account};
    if(expired&&method==='GET')return {error:'Sign in to access the testing workspace.',httpStatus:401};
  });
  expired=true;
  find('[data-recent-issues] [data-action="issue-2"]').click();await settle();
  assert.equal(find('[data-form=due-update]'),draft);
  assert.match(find('.toast').textContent,/session has expired/);
  // Another account signs in from the new tab. Closing a dialog leaves the draft and its account alone.
  account=other;expired=false;
  if(find('dialog').open)await action('dismiss');
  assert.equal(find('[data-form=due-update]'),draft);
  assert.match(find('.profile').textContent,new RegExp(tester.name));
  const reads=calls.filter(call=>call.route==='session').length;
  window.confirm=()=>true;
  await action('metric-all');await settle();
  assert.ok(calls.filter(call=>call.route==='session').length>reads);
  assert.match(find('.profile').textContent,/Other reporter/);
  assert.doesNotMatch(find('.profile').textContent,new RegExp(tester.name));
});

test('an error that arrives after its dialog was closed is still reported',async t=>{
  const answer=deferred(), admin={...tester,role:'admin'};
  const {find,action}=await app(t,'/?workspace=mobile',admin,(route,method)=>{
    if(route==='users')return [admin,{id:9,name:'Sam',email:'sam@example.invalid',role:'reporter',assignment_roles:[],created:1}];
    if(route==='users/9'&&method==='PATCH')return answer.promise;
  });
  await action('nav-users');
  await action('block-9');
  find('[data-form=block]').requestSubmit();await settle();
  find('dialog').close();
  answer.resolve({error:'Reporter not found.',httpStatus:404});await settle();
  assert.match(find('.toast').textContent,/Reporter not found/);
});

test('saving Project settings asks before it drops edits in the other sections',async t=>{
  const admin={...tester,role:'admin'};
  const {find,action,window,calls,change}=await app(t,'/?workspace=mobile',admin,(route,method)=>{
    if(route==='workspaces/mobile/settings')return method==='PATCH'?{ok:true,name:'Mobile',code:'mobile'}:
      {settingsVersion:2,name:'Mobile',code:'mobile',issueCount:1,members:[{id:1,name:'Dev',assignment_roles:[]}],unresolvedDays:30,reporterDigestHour:-1,
        areaSettings:{projectType:'Software engineering',workAreas:['General'],revision:0,handoffRule:false},lifecycle:{status:'Active',id:1},videoMiB:20,minLength:10};
  });
  await action('workspace-settings');await settle();
  const main=find('[data-form=workspace-settings]'), areas=find('[data-form=work-areas]');
  const saves=()=>calls.filter(c=>c.method==='PATCH').length, prompts=[];
  window.confirm=message=>{prompts.push(message);return false;};
  change(main.elements.unresolvedDays,'14');
  areas.elements.workAreas.value+='\nPayments';areas.elements.workAreas.dispatchEvent(new window.Event('input',{bubbles:true}));
  main.requestSubmit();await settle();
  assert.equal(prompts.length,1);assert.equal(saves(),0);
  assert.equal(find('dialog').open,true);
  assert.equal(find('[data-form=work-areas]'),areas);
  window.confirm=()=>true;
  main.requestSubmit();await settle();
  assert.equal(saves(),1);
});

test('a report edited after a lost response can be sent as another report',async t=>{
  let attempts=0;
  const {find,action,submit,calls}=await app(t,'/?workspace=mobile',tester,(route,method)=>{
    if(route==='assignees')return [];
    if(route==='work-areas')return {workAreas:['General'],projectType:'Software engineering',revision:0};
    if(route==='issues'&&method==='POST')return ++attempts===1?{error:'The server could not complete the request. Please try again.',httpStatus:502}:
      attempts===2?{error:'This submission key was used for a different issue. Start a new report.',httpStatus:409}:{...ticket,id:8};
  });
  await action('new');await settle();
  const form=find('[data-form=new]');
  form.elements.title.value='Totals';form.elements.description.value='Wrong';
  await submit();
  form.elements.description.value='Wrong in the export too';
  await submit();
  assert.match(form.querySelector('.form-error').textContent,/An earlier attempt to send this report was saved/);
  form.querySelector('.form-error button').click();await settle();await settle();
  const keys=calls.filter(c=>c.route==='issues'&&c.method==='POST').map(c=>c.body.get('idempotency_key'));
  assert.equal(keys[0],keys[1]);assert.notEqual(keys[1],keys[2]);
  assert.match(find('.toast').textContent,/MOBILE-008 reported as Open/);
});

test('an unsent due comment sent from its issue leaves the overview',async t=>{
  const developer={...tester,assignment_roles:['Developer']}, today='2000-01-01';
  let due=[{...ticket,due_date:today}], version=1;
  const {find,action,change,document,window}=await app(t,'/?workspace=mobile',developer,(route,method)=>{
    if(route==='session')return {...pagedSession,user:developer};
    if(route==='dashboard')return {counts:{Open:1},recent:[],reported:[],due:{items:due,next:null}};
    if(route==='activity')return [];
    if(route==='issues/1')return method==='PATCH'?{...ticket,status:'Fixed',version:++version}:{...ticket,version,files:[],history:[]};
  });
  Object.defineProperty(document,'hidden',{value:false});
  await action('go-to-due-issues');
  await expandDueIssue(find,1);
  const editor=find('[data-form=due-update]');
  change(editor.elements.status,'Fixed');editor.elements.comment.value='Corrected the timeout';
  // The issue drops off the due list elsewhere, so its draft moves to the panel.
  due=[];
  window.dispatchEvent(new window.Event('focus'));await settle();await settle();
  assert.match(find('[data-due-drafts]').textContent,/Unsent comment/);
  find('[data-due-drafts] button').click();await settle();
  assert.equal(find('dialog [name=comment]').value,'Corrected the timeout');
  find('dialog [data-form=update]').requestSubmit();await settle();await settle();
  assert.doesNotMatch(find('[data-due-issues]').textContent,/Unsent comment/);
});

test('the token form allows no date the server counts as too late, and a malformed code is not a connection problem',async t=>{
  // 04:00 in Singapore is still the day before in UTC.
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-03-01T20:00:00Z')});
  const {find,action}=await app(t,'/?workspace=mobile',tester,route=>route==='tokens'?[]:undefined);
  await action('nav-api');
  await action('create-api-token');
  assert.equal(find('[name=expiry_date]').max,'2027-03-01');
  const bad=await app(t,'/?workspace=bad_code',null,route=>route==='session'?{error:'Use a workspace code starting with a letter, with letters, digits or hyphens.',httpStatus:400}:undefined);
  assert.match(bad.find('h1').textContent,/bad_code.*not found/);
  assert.equal(bad.find('[data-action="retry"]'),null);
});

test('Repository workflows require preview, discard stale previews and keep project form edits separate',async t=>{
  const connection={id:'one',provider:'github',path:'team/<site>',approved:false,available:true,readable:true,revision:3};
  const records=[],data={members:[{id:4,name:'Alex <Dev>'}],connections:[connection],rules:[],log:[],active:true,pilot:true,writesAllowed:true,writes:true,
    statuses:['Open','In progress','Fixed','Closed'],resolutionLabel:'Completed'};
  const {action,find,window,change}=await app(t,'/?workspace=mobile',{...tester,role:'admin'},(route,method,body)=>{
    if(route==='workspaces/mobile/settings')return {name:'Mobile',minLength:10,usedBytes:0,members:[]};
    if(route!=='scm/workflows')return;
    if(method==='GET')return data;
    const msg=JSON.parse(body);
    records.push(msg);
    if(msg.operation==='policy'){
      Object.assign(connection,msg,{revision:4});
      return {revision:4,url:'https://worker.test/hook',signingKey:'once'};
    }
    if(msg.operation==='preview')return {token:'approved-'+records.length,results:[{
      number:1,count:1,trigger:'production',from:'Open',target:'Fixed',state:'blocked',reason:'release'}]};
    if(msg.operation==='save')data.rules.push({...msg,id:2,revision:1});
    if(msg.operation==='pause')data.rules[0].mode='paused';
    return {};
  });
  window.confirm=()=>true;
  await action('workspace-settings');
  find('[name=minLength]').value='16';
  const section=find('.wf-settings');
  section.open=true;section.dispatchEvent(new window.Event('toggle'));
  await settle();
  const owner=find('[data-wf-form=policy]');
  assert.match(section.textContent,/team\/<site>/);
  assert.equal(section.querySelector('site'),null);
  owner.elements.approved.click();
  change(owner.elements.production,'prod');
  owner.elements.disclose.click();
  owner.elements.signed.click();
  assert.equal(owner.elements.approved.checked,false);
  owner.requestSubmit();
  assert.equal(records.length,0);
  owner.elements.approved.click();
  owner.requestSubmit();
  await settle();
  assert.equal(records[0].confirmDisclosure,true);
  assert.equal(records[0].revision,3);
  assert.equal(find('.wf-secret input[autocomplete=off]').value,'once');
  section.open=false;section.dispatchEvent(new window.Event('toggle'));
  assert.equal(find('.wf-secret'),null);
  section.open=true;section.dispatchEvent(new window.Event('toggle'));
  find('[data-wf=create]').click();
  const form=find('[data-wf-form=rule]');
  assert.equal(form.elements.target.value,'Fixed');
  assert.equal(form.elements.target.selectedOptions[0].textContent,'Completed');
  assert.equal(form.elements.mode.value,'suggest');
  assert.equal(form.elements.targetAssignee.value,'keep');
  form.elements.name.value='Ship release';
  form.requestSubmit();
  await settle();
  assert.equal(records.length,1);
  assert.equal(window.document.activeElement,form.elements.repositories);
  const warning=find('[data-wf-form=rule] fieldset [role=alert]');
  assert.equal(warning.hidden,false);
  assert.equal(warning.textContent,'Select at least one repository.');
  assert.equal(form.elements.name.value,'Ship release');
  form.elements.repositories.click();
  assert.equal(warning.hidden,true);
  change(form.elements.trigger,'production');
  form.requestSubmit();
  await settle();
  assert.match(find('[data-wf-preview]').textContent,/Waiting for verified deployment/);
  change(form.elements.targetAssignee,'reporter');
  assert.equal(find('[value=save]'),null);
  change(form.elements.targetAssignee,'author');
  assert.equal(find('[data-provider=gitlab]').disabled,true);
  assert.equal(find('[data-provider=github]').hidden,false);
  find('[data-provider=github] [data-wf=add-author]').click();
  find('[data-wf=remove-author]').click();
  change(find('[data-provider=github] input'),'alex-dev');
  change(find('[data-provider=github] select'),'4');
  change(form.elements.mode,'automatic');
  assert.equal(find('[value=save]'),null);
  assert.ok(form.elements.note.required);
  form.elements.note.value='Release verified';
  form.requestSubmit();
  await settle();
  find('[data-wf-preview] [value=save]').click();
  assert.equal(records.length,3);
  form.elements.confirmAutomatic.click();
  find('[data-wf-preview] [value=save]').click();
  await settle();
  assert.equal(records[3].operation,'save');
  assert.deepEqual(records[3].config,records[2].config);
  assert.equal(records[3].config.targetAssignee,'author');
  assert.deepEqual(records[3].config.authors,[{provider:'github',login:'alex-dev',member:4}]);
  find('[data-wf=edit]').click();
  assert.equal(find('[name=targetAssignee]').value,'author');
  assert.equal(find('[data-provider=github] input').value,'alex-dev');
  assert.equal(find('[data-provider=github] select').selectedOptions[0].textContent,'Alex <Dev>');
  assert.equal(records[3].token,'approved-3');
  assert.equal(records[3].confirmAutomatic,true);
  find('[data-wf=pause]').click();
  await settle();
  assert.deepEqual(records[4],{operation:'pause',id:2,revision:1});
  assert.equal(find('[name=minLength]').value,'16');
  assert.match(section.textContent,/Paused/);
});

test('Workflow suggestions retain a matching note, guard other drafts and refresh after a confirmed transition',async t=>{
  const now=Date.now(),pr={provider:'GitHub',state:'Merged',title:'MOBILE-001',repository:'team/site',number:'4',
    author:'Dev',verified:now,url:'https://github.com/team/site/pull/4',
    deployments:[{stage:'production',source:'b'.repeat(40),outcome:'deployed',occurred:now}]};
  const row={name:'Release <one>',rule:3,revision:4,version:1,token:'first',from:'Open',target:'Fixed',count:1,
    state:'eligible',reason:'ready',canApply:true,canDismiss:true,trigger:'production'};
  const issue={...ticket,files:[],history:[]},requests=[];
  const {find,action,window,change}=await app(t,'/?workspace=mobile',tester,(route,method,body)=>{
    if(route==='assignees')return [tester];
    if(route==='issues')return [issue];
    if(route==='issues/1')return {...issue};
    if(route==='issues/1/pull-requests')return {enabled:true,pulls:[pr],workflows:[{...row}]};
    if(route==='issues/1/workflows'){
      requests.push(JSON.parse(body));
      Object.assign(issue,{version:2,status:'Fixed'});
      Object.assign(row,{canApply:false,canUndo:true,token:'updated',version:2,undoTarget:'Open',state:'applied',reason:'applied'});
      return {version:2};
    }
  });
  Object.defineProperty(window.document,'hidden',{value:false,configurable:true});
  await action('nav-issues');await action('issue-1');await settle();
  assert.match(find('.scm-deployments').textContent,/Production\s*Deployed/);
  assert.equal(find('.wf-card one'),null);
  const note=()=>find('[data-wf-apply] textarea');
  note().closest('details').open=true;
  note().value='My draft';note().focus();
  pr.title+=' updated';
  window.dispatchEvent(new window.Event('focus'));await settle();
  assert.equal(note().value,'My draft');
  assert.equal(window.document.activeElement,note());
  row.token='second';
  window.dispatchEvent(new window.Event('focus'));await settle();
  assert.equal(note().value,'');
  note().closest('details').open=true;
  note().value='Checked in production';
  const other=find('form[data-form=update] [name=comment]');
  other.value='Other draft';
  note().form.requestSubmit();await settle();
  assert.equal(requests.length,0);
  assert.match(find('.wf-card [role=alert]').textContent,/other issue edits/);
  other.value='';
  const assignee=find('form[data-form=update] [name=assignee_id]');
  change(assignee,String(tester.id));
  note().form.requestSubmit();await settle();
  assert.equal(requests.length,0);
  assert.equal(assignee.value,String(tester.id));
  assert.match(find('.wf-card [role=alert]').textContent,/other issue edits/);
  change(assignee,'');
  note().form.requestSubmit();await settle();
  assert.deepEqual(requests,[{rule:3,revision:4,token:'second',version:1,comment:'Checked in production',operation:'apply'}]);
  assert.equal(find('[data-wf-apply]'),null);
  assert.ok(find('[data-wf-action=undo]'));
  assert.equal(find('form[data-form=update]').dataset.currentStatus,'Fixed');
});

for(const editor of ['comment','triage']){
  test('late workflow completion preserves the new '+editor+' editor and its attachments',async t=>{
    const wait=deferred(),undo=editor==='triage';
    const issue={...ticket,status:undo?'Fixed':'Open',files:[],history:[]};
    const row={rule:1,revision:1,version:1,token:'reviewed',name:'Release',from:issue.status,target:'Fixed',
      trigger:'merged',state:undo?'applied':'eligible',reason:undo?'applied':'ready',canApply:!undo,
      canUndo:undo,undoTarget:'Open',count:1};
    let posted=false,reading=false;
    const {find,action,window,drag,calls}=await app(t,'/?workspace=mobile',tester,async route=>{
      if(route==='issues')return [issue];
      if(route==='issues/1'){
        if(posted){
          reading=true;
          if(undo)await wait.promise;
        }
        return {...issue};
      }
      if(route==='issues/1/pull-requests')return {enabled:true,pulls:[],workflows:[row]};
      if(route==='issues/1/workflows'){
        posted=true;
        if(!undo)await wait.promise;
        Object.assign(issue,{status:undo?'Open':'Fixed',version:2});
        return {version:2};
      }
    });
    window.confirm=()=>true;
    Object.defineProperty(window.document,'hidden',{value:false,configurable:true});
    await action('nav-issues');await action('issue-1');await settle();
    if(undo)find('[data-wf-action=undo]').click();
    else{
      const note=find('[data-wf-apply] textarea');
      note.closest('details').open=true;note.value='Verified';note.form.requestSubmit();
    }
    await settle();
    assert.ok(posted);
    assert.equal(reading,undo);
    await action(editor);await settle();
    const selector='dialog form[data-form='+editor+']';
    const form=find(selector),field=undo?form.elements.title:form.elements.comment;
    field.value='Do not replace my edit';
    drag(find('.attachment-drop'),'drop',[new window.File(['trace'],'trace.log')]);
    const activity=calls.filter(c=>c.route==='activity').length;
    wait.resolve();await settle();await settle();
    assert.equal(calls.filter(c=>c.route==='activity').length,activity+1);
    assert.ok(find(selector)===form);
    assert.equal(field.value,'Do not replace my edit');
    assert.match(form.textContent,/trace\.log/);
  });
}

test('Development updates are opt-in, group rows on Overview and clear the private summary when hidden',async t=>{
  const settings={checks:false,deployments:false,reviews:false,mine:true,start:0,end:0,zone:'UTC'};
  const items=['one','two'].map(key=>({key,topic:'checks',outcome:'failed',number:1,at:Date.now()}));
  const records=[];
  const {window,find,action,change}=await app(t,'/?workspace=mobile',tester,(route,method,body)=>{
    if(route!=='scm/updates')return;
    const input=body?JSON.parse(body):{};
    records.push(input);
    if(input.operation==='subscribe')Object.assign(settings,input);
    if(input.operation==='seen')items.length=0;
    return {settings,subscribed:settings.checks,items};
  });
  const hidden=value=>Object.defineProperty(window.document,'hidden',{value,configurable:true});
  hidden(false);
  assert.equal(records.length,0);
  await action('settings');
  const section=find('.wf-updates');
  section.open=true;section.dispatchEvent(new window.Event('toggle'));await settle();
  const form=section.querySelector('form');
  form.elements.checks.click();
  change(form.elements.start,'22');
  change(form.elements.end,'6');
  form.requestSubmit();await settle();
  assert.deepEqual(records[1],{operation:'subscribe',checks:true,deployments:false,reviews:false,mine:true,start:22,end:6,zone:'UTC'});
  const notice=find('.wf-updates [role=status]');
  assert.match(notice.textContent,/Development updates saved\s+Failed checks\s+Only issues I reported or am assigned to\s+Quiet hours 22:00–06:00\s+UTC/);
  change(find('.wf-updates [name=end]'),'7');
  assert.equal(notice.textContent,'');
  assert.match(find('.wf-inbox').textContent,/MOBILE-001\s+Failed checks\s+×2/);
  hidden(true);window.document.dispatchEvent(new window.Event('visibilitychange'));
  assert.equal(find('.wf-inbox').textContent,'');
  hidden(false);window.document.dispatchEvent(new window.Event('visibilitychange'));await settle();
  find('[data-wf-seen]').click();await settle();
  assert.deepEqual(records.at(-1),{operation:'seen',keys:['one','two']});
  assert.ok(find('.wf-inbox').hidden);
  await action('dismiss');
  await action('nav-issues');
});

test('Save updates confirms the returned subscription and explains the reset when no topics remain',async t=>{
  const defaults={checks:false,reviews:false,deployments:false,mine:true,start:0,end:0,zone:'UTC'};
  let fail=false;
  const {window,find,action}=await app(t,'/?workspace=mobile',tester,(route,method,body)=>{
    if(route!=='scm/updates')return;
    if(fail)return {error:'Check your development update settings.',httpStatus:400};
    const subscribed=Boolean(body&&JSON.parse(body).reviews);
    const settings=subscribed?{...defaults,reviews:true,deployments:true,mine:false,zone:'Asia/Tokyo'}:defaults;
    return {settings,subscribed,items:[]};
  });
  await action('settings');
  const section=find('.wf-updates');
  section.open=true;section.dispatchEvent(new window.Event('toggle'));await settle();
  const status=()=>find('.wf-updates [role=status]').textContent.trim();
  assert.equal(status(),'');
  const form=()=>find('.wf-updates form');
  form().elements.reviews.click();
  form().requestSubmit();await settle();
  assert.match(status(),/^Development updates saved\s+Review requests and Verified deployments\s+All issues I can view\s+Quiet hours off · Time zone\s+Asia\/Tokyo$/);
  form().elements.reviews.click();
  assert.equal(status(),'');
  form().elements.deployments.click();
  form().requestSubmit();await settle();
  assert.match(status(),/^Development updates are off\.\s+No topics selected\. The issue filter and quiet hours were reset\.$/);
  fail=true;
  form().requestSubmit();await settle();
  assert.equal(find('.wf-updates [role=status]'),null);
  assert.equal(find('.wf-updates [role=alert]').textContent,'Check your development update settings.');
});

test('Development preserves the live resolution draft on transient refresh errors and clears it on revocation',async t=>{
  const row={rule:1,revision:1,version:1,name:'Release',from:'Open',target:'Fixed',trigger:'merged',
    state:'eligible',reason:'ready',canApply:true,canDismiss:true,count:1,token:'unchanged'};
  let failure=0;
  const {window,action,find}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='issues')return [ticket];
    if(route==='issues/1')return {...ticket,files:[],history:[]};
    if(route!=='issues/1/pull-requests')return;
    if(failure===1)throw new TypeError('Simulated network error');
    if(failure)return {error:'Request failed',httpStatus:failure};
    return {enabled:true,pulls:[],workflows:[row]};
  });
  Object.defineProperty(window.document,'hidden',{value:false,configurable:true});
  await action('nav-issues');await action('issue-1');await settle();
  const refresh=async status=>{
    failure=status;
    window.dispatchEvent(new window.Event('focus'));await settle();
  };
  const draft=find('[data-wf-apply] textarea');
  draft.closest('details').open=true;draft.value='In progress';draft.focus();
  for(const status of [503,1,502]){
    await refresh(status);
    assert.equal(draft,window.document.activeElement);
    assert.equal(draft.value,'In progress');
    assert.equal(draft.form.querySelector('button').disabled,true);
    assert.equal(window.document.querySelectorAll('[data-pr-page=retry]').length,1);
  }
  draft.value='Completed while offline';draft.setSelectionRange(3,9);
  await refresh(0);
  const restored=find('[data-wf-apply] textarea');
  assert.equal(restored.value,'Completed while offline');
  assert.equal(window.document.activeElement,restored);
  assert.equal(restored.selectionStart,3);
  assert.equal(restored.selectionEnd,9);
  assert.equal(restored.form.querySelector('button').disabled,false);
  assert.equal(find('[data-pr-page=retry]'),null);
  await refresh(503);await refresh(403);
  assert.equal(find('.development').textContent,'');
  assert.equal(find('[data-wf-apply]'),null);
});

const homeData={
  projects:[{id:9,code:'flat',name:'Flat renovation',projectType:'Home renovation',resolutionLabel:null,admin:true,open:1,overdue:1},
    {id:1,code:'mobile',name:'Mobile',projectType:'Software engineering',resolutionLabel:null,admin:false,open:1,overdue:0}],
  issues:[{number:4,title:'Order <tiles>',priority:'High',status:'Open',due_date:'2020-01-02',due_time:null,account:9,assigned:true,reported:false},
    {number:1,title:'Save failed',priority:'High',status:'Open',due_date:null,due_time:null,account:1,assigned:false,reported:true}],
  total:2
};
const homeSession={user:tester,workspace:{name:'Mobile',code:'mobile'},pagedIssueViews:true,personalHome:true};
const homeRoutes=route=>({session:homeSession,home:homeData,dashboard:{issues:[ticket],total:1,statuses:{Open:1},areas:{UI:1},attention:0,assigned:0},'issue-due':{items:[],total:0,next:null}})[route];

for(const {name,user,supported,heading} of [
  {name:'a reporter lands on the home page after sign-in',user:tester,supported:true,heading:'Home'},
  {name:'an administrator lands on the home page after sign-in',user:{...tester,role:'admin'},supported:true,heading:'Home'},
  {name:'sign-in opens the project overview until the Worker supports the home page',user:tester,supported:false,heading:null},
])test(name,async t=>{
  let active=false;
  const {find,calls,document}=await app(t,'/projects/mobile/login',null,(route,method)=>{
    if(route==='login'&&method==='POST'){active=true;return {ok:true};}
    if(route==='session')return active?{...homeSession,user,personalHome:supported}:{user:null,workspace:{name:'Mobile',code:'mobile'}};
    return homeRoutes(route);
  });
  find('[name=identity]').value=tester.email;find('[name=password]').value='test-password';
  find('form').requestSubmit();
  for(let n=0;n<20;n++)await settle();
  assert.equal(calls.some(call=>call.route==='home'),supported);
  assert.equal(Boolean(find('[data-action="nav-home"]')),supported);
  if(heading){
    assert.equal(find('main h1').textContent,heading);
    assert.deepEqual(Array.from(document.querySelectorAll('.home-project b'),b=>b.textContent),['Flat renovation','Mobile']);
  }else assert.equal(find('.home-projects'),null);
});

test('the home page shows projects and issues, escapes titles and starts a project with the member’s email',async t=>{
  const {find,action,document,calls,window}=await app(t,'/?workspace=mobile',tester,route=>route==='home/project-links'?{deliveryUncertain:false}:homeRoutes(route));
  assert.equal(find('.home-projects'),null);
  await action('nav-home');await settle();
  const today=new Date();
  assert.equal(calls.find(call=>call.route==='home').search.includes('today='+today.getFullYear()),true);
  const rows=Array.from(document.querySelectorAll('.home-issues .due-row'));
  assert.equal(rows.length,2);
  assert.match(rows[0].textContent,/Order <tiles>/);
  assert.match(rows[0].textContent,/Flat renovation/);
  assert.match(rows[0].textContent,/Overdue/);
  assert.match(rows[1].textContent,/Reported by you/);
  assert.equal(find('[data-action="home-invite-9"]').getAttribute('aria-label'),'Invite people to Flat renovation');
  await action('home-project-links');await settle();
  assert.match(find('.toast').textContent,/Project links sent to dev@example\.invalid/);
  await action('home-new-project');
  const fields=find('[data-form="free-signup"]').elements;
  assert.equal(fields.email.value,tester.email);
  assert.equal(fields.namedItem('code').value,'');
  await action('dismiss');
  await action('home-project-1');await settle();
  assert.equal(find('.home-projects'),null);
  assert.equal(window.location.search,'?workspace=mobile');
});

test('the home page is translated',async t=>{
  t.mock.getter(globalThis,'navigator',()=>({languages:['zh-CN']}));
  const {find,action}=await app(t,'/?workspace=mobile',tester,homeRoutes);
  await action('nav-home');await settle();
  assert.equal(find('main h1').textContent,'主页');
  assert.match(find('.home-project').textContent,/1 个待您处理/);
});

test('a saved home view opens the overview once the member has signed out',async t=>{
  const {find}=await app(t,'/?workspace=mobile',null,undefined,{prepare:window=>window.history.replaceState({trackerView:{target:'home',project:null}},'')});
  assert.equal(find('.home-projects'),null);
  assert.equal(find('[data-action="nav-home"]'),null);
});

const trafficOwner={...tester,workspace:'uat',role:'admin'};
const trafficRecord={event:'http.access',time:'2026-06-08T09:15:02.123Z',method:'GET',route:'/api/users',
  layer:'worker',ip:'192.0.2.7',ipSource:'proxy',status:429,durationMs:0,requestId:'example-1',browser:'Safari 20',os:'macOS'};

test('Traffic Logs loads only on request, follows cursors, filters locally and downloads every matching page',async t=>{
  const records=Array.from({length:26},(_,i)=>({...trafficRecord,requestId:'record-'+i}));
  const arrival={...trafficRecord,time:'2026-06-08T09:25:02.123Z',route:'<img src=x>',method:'HEAD',layer:'vercel',status:undefined,durationMs:undefined};
  const reads=[];
  const {action,find,window,document}=await app(t,'/?workspace=uat',trafficOwner,(route,method,body,url)=>{
    if(route==='admin/traffic-logs'){
      reads.push(url.searchParams);
      if (reads.length===1) return {files:['first'],nextCursor:'more+/='};
      if (reads.length===2) return {files:['last'],nextCursor:null};
      return {records:[...records,arrival]};
    }
  });
  await action('nav-workspaces');
  assert.equal(find('.traffic h2').textContent,'Traffic Logs');
  assert.equal(reads.length,0);
  const field=selector=>find('.traffic '+selector);
  const input=(selector,value)=>{
    const el=field(selector);
    el.value=value;
    el.dispatchEvent(new window.Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));
  };
  const rows=()=>document.querySelectorAll('.traffic tbody tr');
  input('[name=hour]','09');
  field('form').requestSubmit();await settle();
  assert.equal(reads.length,3);
  assert.equal(reads[0].get('manifest'),'1');
  assert.equal(reads[2].get('batches'),'last,first');
  assert.equal(reads[0].get('hour'),'09');
  assert.equal(reads[1].get('cursor'),'more+/=');
  assert.equal(rows().length,25);
  assert.match(rows()[0].textContent,/HEAD <img src=x>/);
  assert.equal(field('tbody img'),null);
  field('[data-next]').click();await settle();
  assert.equal(rows().length,2);
  field('[data-prev]').click();await settle();
  input('[name=layer]','vercel');await settle();
  assert.equal(rows().length,1);
  input('[name=status]','4');await settle();
  assert.equal(rows().length,0);
  assert.equal(field('[data-download]').disabled,true);
  input('[name=layer]','worker');
  input('[name=method]','GET');
  for(const query of ['192.0.2','USERS','safari','macOS','429','record-25']){
    input('[type=search]',query);await settle();
    assert.equal(rows().length,query==='record-25'?1:25);
  }
  input('[type=search]','');await settle();
  let blob,filename;
  t.mock.method(URL,'createObjectURL',value=>{blob=value;return 'blob:fixture';});
  t.mock.method(window.HTMLAnchorElement.prototype,'click',function(){filename=this.download;});
  field('[data-download]').click();await settle();
  assert.equal(filename,'traffic-'+field('[name=from]').value+'-to-'+field('[name=to]').value+'-09UTC.ndjson');
  assert.deepEqual((await blob.text()).trim().split('\n').map(line=>JSON.parse(line)),records);
  assert.equal(reads.length,3);
  field('[data-close]').click();
  assert.equal(rows().length,0);
  assert.ok(field('[data-results]').hidden);
});

test('Traffic Logs rejects stale reads and checks the owner session again before download',async t=>{
  const pending=deferred();
  let reads=0,expired=false;
  const {action,find,window}=await app(t,'/?workspace=uat',trafficOwner,route=>{
    if(route==='admin/traffic-logs'){
      if(++reads===1)return pending.promise;
      if(reads===2)return {error:'Unavailable',httpStatus:503};
      if(reads===3)return {files:['first'],nextCursor:null};
      return {records:[trafficRecord]};
    }
    if(route==='session'&&expired)return {user:{...trafficOwner,role:'project-admin'}};
  });
  await action('nav-workspaces');
  const load=async()=>{find('.traffic form').requestSubmit();await settle();};
  await load();
  find('.traffic [data-close]').click();
  pending.resolve({files:['first'],nextCursor:null});await settle();
  assert.equal(reads,1);
  assert.equal(find('.traffic tbody tr'),null);
  await load();
  assert.equal(find('.traffic [role=status]').textContent,'Request failed.');
  await load();
  assert.ok(find('.traffic tbody tr'));
  const click=t.mock.method(window.HTMLAnchorElement.prototype,'click',()=>{});
  expired=true;
  find('.traffic [data-download]').click();await settle();
  assert.equal(click.mock.callCount(),0);
  assert.equal(find('.traffic tbody tr'),null);
});

test('Traffic Logs includes both dates, empty days and matches beyond the old group in one download',async t=>{
  const day=i=>new Date(Date.now()-i*86400000).toISOString().slice(0,10);
  const dates=[day(0),day(1),day(2)];
  const reads=[],batches=[];
  const {action,find,window}=await app(t,'/?workspace=uat',trafficOwner,(route,method,body,url)=>{
    if(route!=='admin/traffic-logs')return;
    const params=url.searchParams,date=params.get('date');
    reads.push(params);
    if(params.has('manifest')){
      const count=date===dates[0]?481:date===dates[1]?0:1;
      return {files:Array.from({length:count},(_,i)=>String(i)),nextCursor:null};
    }
    const files=params.get('batches').split(',');
    batches.push(files);
    return {records:files.map(i=>({...trafficRecord,time:date+'T09:15:02.123Z',requestId:date+'-'+i,
      route:i==='0'?'/api/target':'/api/users'}))};
  });
  await action('nav-workspaces');
  const field=selector=>find('.traffic '+selector);
  const start=field('[name=from]'),end=field('[name=to]');
  end.value=dates[2];
  field('form').requestSubmit();await settle();
  assert.equal(reads.length,0);
  start.value=dates[2];end.value=dates[0];
  field('form').requestSubmit();await settle();
  assert.deepEqual(reads.filter(p=>p.has('manifest')).map(p=>p.get('date')),dates);
  assert.ok(reads.every(p=>!p.has('hour')));
  assert.equal(reads.length,20);
  assert.equal(batches.flat().length,482);
  assert.ok(batches.every(files=>files.length<=32));
  assert.match(field('.traffic-summary span').textContent,/482 \/ 482/);
  const query=field('input[type=search]');
  query.value='TARGET';
  query.dispatchEvent(new window.Event('input',{bubbles:true}));
  field('[name=status]').value='4';
  field('[name=status]').dispatchEvent(new window.Event('change',{bubbles:true}));
  await settle();
  assert.equal(field('tbody').rows.length,2);
  assert.match(field('.traffic-summary span').textContent,/2 \/ 482/);
  let blob,filename;
  t.mock.method(URL,'createObjectURL',value=>{blob=value;return 'blob:fixture';});
  t.mock.method(window.HTMLAnchorElement.prototype,'click',function(){filename=this.download;});
  field('[data-download]').click();await settle();
  assert.equal(filename,'traffic-'+dates[2]+'-to-'+dates[0]+'.ndjson');
  assert.deepEqual((await blob.text()).trim().split('\n').map(line=>JSON.parse(line).requestId),[dates[0]+'-0',dates[2]+'-0']);
  assert.equal(reads.length,20);
  start.value=dates[0];
  start.dispatchEvent(new window.Event('change',{bubbles:true}));
  assert.equal(field('tbody').rows.length,0);
  assert.ok(field('[data-download]').disabled);
});

test('Traffic Logs never offers a partial export when a later date fails',async t=>{
  const pending=deferred();
  let reads=0;
  const {action,find}=await app(t,'/?workspace=uat',trafficOwner,route=>{
    if(route!=='admin/traffic-logs')return;
    if(++reads===1)return {files:['first'],nextCursor:null};
    if(reads===2)return {records:[trafficRecord]};
    return pending.promise;
  });
  await action('nav-workspaces');
  find('.traffic [name=from]').value=new Date(Date.now()-86400000).toISOString().slice(0,10);
  find('.traffic form').requestSubmit();await settle();
  assert.equal(reads,3);
  assert.equal(find('.traffic [data-download]').disabled,true);
  pending.resolve({error:'Unavailable',httpStatus:503});await settle();
  assert.equal(find('.traffic [role=status]').textContent,'Request failed.');
  assert.equal(find('.traffic [data-download]').disabled,true);
  assert.equal(find('.traffic tbody tr'),null);
});

test('Workflow suggestions explain the merge target and distinguish other blocked rules',async t=>{
  const pr={provider:'GitHub',state:'Open',title:'MOBILE-001',repository:'team/site',number:'227',
    author:'Dev',verified:Date.now(),url:'https://github.com/team/site/pull/227'};
  const row={name:'Merge rule',rule:1,token:'first',from:'Open',target:'Fixed',count:1,
    state:'blocked',reason:'unmerged',trigger:'merged',automatic:true,
    pendingMerges:[{provider:'github',number:'227',state:'Open',destination:'main'}]};
  const issue={...ticket,files:[],history:[]};
  const {find,action,window}=await app(t,'/?workspace=mobile',tester,route=>{
    if(route==='assignees')return [tester];
    if(route==='issues')return [issue];
    if(route==='issues/1')return issue;
    if(route==='issues/1/pull-requests')return {enabled:true,pulls:[pr],workflows:[
      row,{...row,rule:2,reason:'checks',token:'second'},
      {...row,rule:3,token:'third',automatic:false,pendingMerges:[
        {provider:'gitlab',repository:'team/site',number:'4',state:'Draft',destination:'release/<img>'},
        {provider:'github',repository:'team/api',number:'4',state:'Open',destination:null},
      ],allowedBranches:['main','release']},
      {...row,rule:4,token:'fourth',pendingMerges:undefined},
    ]};
  });
  Object.defineProperty(window.document,'hidden',{value:false,configurable:true});
  await action('nav-issues');await action('issue-1');await settle();
  const card=id=>find('[data-wf-rule="'+id+'"]');
  assert.equal(card(1).querySelector('.wf-pill').textContent,'Waiting for merge');
  assert.equal(card(1).querySelector('.help').textContent,
    'PR #227 must be merged into main before this issue can be marked Fixed automatically.');
  assert.doesNotMatch(card(1).querySelector('.wf-scope').textContent,/Merged/);
  assert.equal(card(2).querySelector('.wf-pill').textContent,'Blocked');
  assert.equal(card(2).querySelector('.help').textContent,'Build checks must pass.');
  assert.equal(card(3).querySelector('img'),null);
  assert.deepEqual([...card(3).querySelectorAll('.help')].map(p=>p.textContent),[
    'team/site · MR !4 (Draft) must be merged into release/<img>.',
    'team/api · PR #4 · Destination branches main, release',
  ]);
  assert.equal(card(4).querySelector('.help').textContent,'Waiting for all linked changes to merge.');
});
