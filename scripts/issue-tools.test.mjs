import assert from 'node:assert/strict';
import test from 'node:test';
import {demoIssues,editDemoIssue,guest,linkDemoIssue,newDemo,saveDemoView} from '../public/demo.js';
import {isRelation,issueReference,linkRelations,relationFrom,storedLink} from '../public/issue-links.js';
import {issueView} from '../public/issue-views.js';

const now=Date.UTC(2026,11,20,12);
const key=number=>'DEMO-'+String(number).padStart(3,'0');
const view={status:[],priority:[],area:[],due:[],assignment:[],reporter:[],created:null,excludeReporters:false,q:'',order:'newest',layout:'list'};

test('every relation reads as its inverse from the other issue, whichever side added it',()=>{
  for(const [relation,{inverse}] of Object.entries(linkRelations)){
    assert.equal(linkRelations[inverse].inverse,relation);
    for(const [id,other] of [[3,8],[8,3]]){
      const link=storedLink(id,other,relation);
      assert.deepEqual([link.source,link.target],[3,8]);
      assert.equal(relationFrom(id,link),relation);
      assert.equal(relationFrom(other,link),inverse);
    }
  }
  for(const value of ['toString','__proto__','',null,3])assert.equal(isRelation(value),false);
});

test('an issue can be named by number, key or shared link of the same project',()=>{
  for(const text of ['12','#12',' 012 ','my-app-012','MY-APP-12','https://tracker.test/?workspace=my-app&issue=12','https://tracker.test/?issue=12&workspace=MY-APP'])
    assert.equal(issueReference(text,'my-app'),12,text);
  for(const text of ['','0','-3','1.5','app-012','other-12','my-app-','my-app-12b','https://tracker.test/?workspace=other&issue=12','https://tracker.test/?issue=12','http://','9'.repeat(20),null])
    assert.equal(issueReference(text,'my-app'),null,String(text));
});

test('a saved view keeps known filters, counts presets again and refuses anything else',()=>{
  assert.deepEqual(issueView({...view,extra:'<script>',created:{mode:'month',from:'2026-11-01',to:'2026-11-30',today:'2026-11-30'},q:'  total '}),
    {...view,created:{mode:'month'},q:'total'});
  assert.deepEqual(issueView({...view,created:{mode:'range',from:'2026-02-01',to:'2026-02-02'}}).created,{mode:'range',from:'2026-02-01',to:'2026-02-02'});
  for(const change of [{status:null},{status:['']},{priority:['High','Urgent']},{assignment:['-1']},{reporter:['none']},{due:['late']},
    {created:'week'},{created:{mode:'later'}},{created:{mode:'range',from:'2026-02-03',to:'2026-02-02'}},{created:{mode:'specific',days:[]}},
    {q:null},{order:''},{layout:null},{excludeReporters:'yes'}])assert.equal(issueView({...view,...change}),null,JSON.stringify(change));
  for(const value of [null,[],'view',1])assert.equal(issueView(value),null);
});

test('demo links are recorded on both issues, survive edits and follow an expired report out',()=>{
  const state=newDemo(now), read=id=>demoIssues(state,now).issues.find(issue=>issue.id===id);
  assert.deepEqual(read(59).links.map(link=>[link.id,link.relation]),[[54,'blocked_by'],[55,'relates_to']]);
  const saved=linkDemoIssue(state,{id:61,version:read(61).version,other:60,relation:'blocks',issueKey:key},now);
  assert.deepEqual(saved.links.map(link=>[link.id,link.relation,link.title]),[[60,'blocks',read(60).title]]);
  assert.deepEqual([saved.history[0].comment,read(60).history[0].comment],['Link added: Blocks DEMO-060','Link added: Blocked by DEMO-061']);
  const change=(fields={})=>linkDemoIssue(state,{id:61,version:read(61).version,other:60,relation:'blocks',issueKey:key,...fields},now);
  assert.throws(()=>change(),/already linked/);
  assert.throws(()=>change({other:61}),/itself/);
  assert.throws(()=>change({other:999}),/in this project/);
  assert.throws(()=>change({other:58,relation:'near'}),/how the issues are related/);
  assert.throws(()=>change({version:1}),error=>error.status===409);
  assert.throws(()=>change({other:58,remove:true}),/not linked/);
  assert.deepEqual(change({remove:true}).links,[]);
  assert.equal(read(60).history[0].comment,'Link removed: Blocked by DEMO-061');
  // A demo saved before links existed has no list yet. Links to a report that expired are left out.
  delete state.links;
  assert.deepEqual(read(59).links,[]);
  const draft=editDemoIssue(state,{mode:'new',fields:{title:'test',description:'test',area:'Search',priority:'Low'}},now);
  assert.ok(draft.expiresAt);
  linkDemoIssue(state,{id:59,version:read(59).version,other:draft.id,relation:'relates_to',issueKey:key},now);
  assert.equal(read(59).links.length,1);
  state.changes=state.changes.filter(issue=>issue.id!==draft.id);
  assert.deepEqual(read(59).links,[]);
});

test('a demo edit records every changed field like the server, and an unchanged one records nothing',()=>{
  const state=newDemo(now), read=id=>demoIssues(state,now).issues.find(issue=>issue.id===id), issue=read(56);
  const fields={title:issue.title,description:issue.description,area:issue.area,priority:issue.priority,due_date:issue.due_date,due_time:issue.due_time};
  const edit=(change,at=read(56).version)=>editDemoIssue(state,{mode:'triage',id:56,version:at,fields:{...fields,...change}},now);
  assert.equal(edit({}).version,issue.version);
  const priority=issue.priority==='Low'?'High':'Low';
  const saved=edit({priority,assignee_id:'',due_date:'2026-12-31',due_time:'17:00',area:'Calendar and dates'});
  assert.equal(saved.version,issue.version+1);
  assert.equal(saved.history[0].comment,['Priority: '+issue.priority+' → '+priority,'Assignee: '+guest.name+' → Unassigned',
    'Work area: '+issue.area+' → Calendar and dates','Due by: None → 2026-12-31 17:00'].join('\n'));
});

test('demo views replace the same name, stop at 30 and refuse a filter the page does not have',()=>{
  const state=newDemo(now);
  const first=saveDemoView(state,{name:' Mine ',view});
  assert.equal(saveDemoView(state,{name:'MINE',view:{...view,q:'x'}}).id,first.id);
  assert.deepEqual(state.views.map(saved=>[saved.name,saved.view.q]),[['MINE','x']]);
  assert.throws(()=>saveDemoView(state,{name:' ',view}),/valid view name/);
  assert.throws(()=>saveDemoView(state,{name:'a',view:{...view,order:'x'}}),/cannot be saved/);
  for(let n=1;n<30;n++)saveDemoView(state,{name:'View '+n,view});
  assert.throws(()=>saveDemoView(state,{name:'One more',view}),/up to 30/);
});
