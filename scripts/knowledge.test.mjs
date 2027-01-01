import assert from 'node:assert/strict';
import test from 'node:test';
import MarkdownIt from 'markdown-it';
import {guest,newDemo,cleanDemo,demoIssues} from '../public/demo.js';
import {readDemoKnowledge,saveDemoPage} from '../public/knowledge-demo.js';
import {linkedIds,newPageId,pageBatch,pageError,pageExcerpt,pageSize,pageValues,previousVersions,sharedTarget,
  trackerLink,trackerMarkdown,trackerTarget} from '../public/knowledge-model.js';

const markdown=trackerMarkdown(MarkdownIt);
const links=(text,type)=>linkedIds(markdown,text,type);
const pageId=newPageId();
const reference=trackerLink('knowledge',pageId,'Checkout');

test('Knowledge targets are scoped, canonical destinations with a safe issue number or page ID',()=>{
  assert.deepEqual(trackerTarget('?knowledge='+pageId),{type:'knowledge',id:pageId});
  assert.deepEqual(trackerTarget('?issue=12'),{type:'issue',id:12});
  assert.deepEqual(trackerTarget('?knowledge=all'),{type:'knowledge',id:'all'});
  assert.deepEqual(links('[Knowledge](?knowledge=all)','knowledge'),[]);
  for(const invalid of ['?issue=0','?issue=01','?issue=1e2','?issue=1&workspace=other',
    '?issue=-1','?issue=3#other','?issue=9007199254740992','?knowledge=123',
    '?knowledge='+pageId+'#x','/?knowledge='+pageId,'//other/?issue=1','javascript:alert(1)',null])
    assert.equal(trackerTarget(invalid),null,invalid);
});

test('Pasted share links only resolve on this site, in the same project and in the same demo or signed-in context',()=>{
  const origin='https://tracker.test', path=origin+'/?workspace=shop&';
  const parse=(url,demo=false)=>sharedTarget(url,origin,'shop',demo);
  assert.deepEqual(parse(path+'knowledge='+pageId),{type:'knowledge',id:pageId});
  assert.deepEqual(parse(path+'issue=7'),{type:'issue',id:7});
  assert.deepEqual(parse(path+'knowledge=all'),{type:'knowledge',id:'all'});
  assert.deepEqual(parse(origin+'/?issue=7&demo=1&workspace=shop',true),{type:'issue',id:7});
  assert.equal(parse(path+'issue=7',true),null);
  for(const url of [path+'issue=7&demo=1',path+'issue=1&issue=2',path+'knowledge='+pageId+'&issue=1',
    path+'workspace=other&issue=7',path+'issue=7 extra',origin+'/other?issue=7&workspace=shop',
    origin+'/?issue=7&workspace=shop2',origin+'/?issue=7','https://other.test/?issue=7&workspace=shop',
    'https://user@tracker.test/?issue=7&workspace=shop','http://tracker.test/?issue=7&workspace=shop',
    'see '+path+'issue=7','https://[',''])assert.equal(parse(url),null,url);
});

test('References use the same Markdown tokens as rendering and ignore code, examples and images',()=>{
  const issue=trackerLink('issue',14,'SHOP-014');
  const text=reference+' '+reference+' '+issue+'\n\n[see][record]\n\n[record]: ?issue=23';
  assert.deepEqual(links(text,'knowledge'),[pageId]);
  assert.deepEqual(links(text,'issue'),[14,23]);
  for(const example of ['`'+reference+'`','    '+reference,'~~~\n'+reference+'\n~~~',
    '!'+reference,'\\'+reference,'![image '+reference+'](https://example.org/image)',
    '[site](https://example.org/?knowledge='+pageId+')'])
    assert.deepEqual(links(example,'knowledge'),[],example);
  const special=trackerLink('issue',13,'[Other](?issue=5) & **bold** | ![image] <i> `snippet`');
  assert.deepEqual(links(special,'issue'),[13]);
  const html=markdown.render(special);
  assert.equal(html.match(/<a /g).length,1);
  assert.doesNotMatch(html,/<(strong|code|img|i)>/);
  assert.match(html,/&lt;i&gt;/);
  assert.deepEqual(links('| A |\n|---|\n| '+special+' |','issue'),[13]);
});

test('Knowledge field limits, defaults and batch offsets preserve data at their boundaries',()=>{
  const input=pageValues({title:'  Notes   ',body:'  a\n'});
  assert.deepEqual(input,{title:'Notes',kind:'note',folder:'',body:'  a\n',visibility:'members'});
  assert.equal(pageError(input),undefined);
  assert.equal(pageError({...input,title:'a'.repeat(160),folder:'b'.repeat(60),body:'x'.repeat(32000)}),undefined);
  for(const bad of [{title:''},{folder:'\n'},{title:'\u202eExample'},{kind:'__proto__'},{kind:0},{visibility:'owners'},{visibility:'__proto__'},{visibility:null},
    {body:'\0'},{body:'\n'},{body:'x'.repeat(32001)}])assert.ok(pageError({...input,...bad}));
  const items=Array.from({length:pageSize},(_,i)=>i);
  assert.deepEqual(pageBatch(items,0),{items,next:null});
  assert.deepEqual(pageBatch([...items,pageSize],pageSize),{items,next:pageSize*2});
});

test('Demo pages survive upgrades and edits, keep bounded history and index each direction independently',()=>{
  const state=newDemo();
  delete state.pages;
  cleanDemo(state,Date.now());
  assert.ok(state.pages.length>0);
  const sample=demoIssues(state).issues.find(row=>row.id===61);
  const referenced=links(sample.history.find(row=>row.kind==='comment').comment,'knowledge');
  assert.deepEqual(referenced,[state.pages.find(page=>page.title==='Mobile checkout').id]);
  const issue={id:101,history:[],description:''};
  const read=path=>readDemoKnowledge(state,[issue],path,links);
  const {id}=saveDemoPage(state,null,{title:'Critical path',folder:'QA',body:trackerLink('issue',101,'#101')},guest);
  const path='knowledge/'+id;
  assert.equal(read('knowledge?issue=101').items[0].id,id);
  assert.equal(read(path+'/issues').items[0].id,101);
  assert.equal(read('knowledge?folder=QA&q=path').items[0].id,id);
  issue.history.push({kind:'comment',comment:trackerLink('knowledge',id,'Critical path')});
  saveDemoPage(state,id,{version:1,body:'Removed the issue'},guest);
  assert.equal(read(path+'/issues').items[0].id,101);
  issue.history[0].deleted=true;
  assert.deepEqual(read(path+'/issues').items,[]);
  assert.throws(()=>saveDemoPage(state,id,{version:1,title:'Replace a newer change'},guest),{status:409});
  assert.equal(read(path+'/versions/1').body,trackerLink('issue',101,'#101'));
  for(let version=2;version<25;version++)saveDemoPage(state,id,{version,title:'Title '+version},guest);
  assert.equal(read(path+'/versions').items.length,previousVersions);
  saveDemoPage(state,id,{version:25,archived:true},guest);
  assert.equal(read('knowledge?folder=QA').items.length,0);
  assert.equal(read('knowledge?archived=1').items[0].id,id);
  assert.throws(()=>saveDemoPage(state,id,{version:26,title:'Edit'},guest),/Reopen/);
  saveDemoPage(state,id,{version:26,archived:false},guest);
  cleanDemo(state,Date.now());
  assert.equal(read(path).version,27);
  assert.equal(read('knowledge?folder=QA').items[0].id,id);
});

test('Library previews read as plain text, including links that the 240-character limit cuts in half',()=>{
  const page=trackerLink('knowledge',pageId,'Order [v2] rules');
  for(const [source,expected] of [
    ['<u>Hello</u><strong>!</strong> Yes<em>?</em>','Hello! Yes?'],
    ['## Context\n\nGroup by order_id before _adding_ **amounts**.','Group by order_id before adding amounts.'],
    ['See the [checklist](https://example.com/a?b=3) and '+trackerLink('issue',2,'TOA-SIT-002')+'.','See the checklist and TOA-SIT-002.'],
    ['See '+page+' first.','See Order [v2] rules first.'],
    ['Start from [Knowledge](?knowledge=all).','Start from Knowledge.'],
    ['Then check [TOA-SIT-0','Then check TOA-SIT-0'],
    ['Then check [TOA-SIT-022](?iss','Then check TOA-SIT-022'],
    [('See '+page).slice(0,40),'See Order [v2] rules'],
    ['| Ticket | Note |\n| --- | --- |\n| 1 | Done |\n\nA > B, a list [note]','A > B, a list [note]'],
    ['> Quoted\n```js\nrun()\n```\n- Done','Quoted run() Done'],
    ['| Ticket |\n| --- |',''],
  ])assert.equal(pageExcerpt(source),expected,source);
});

test('Demo pages saved before the visibility setting stay open to members, and a change is kept as a version',()=>{
  const state=newDemo(), [page]=state.pages, path='knowledge/'+page.id;
  const read=path=>readDemoKnowledge(state,[],path,links);
  delete page.visibility;
  assert.equal(read(path).visibility,'members');
  assert.equal(saveDemoPage(state,page.id,{version:1,title:page.title},guest).version,1);
  assert.equal(saveDemoPage(state,page.id,{version:1,visibility:'admins'},guest).version,2);
  assert.equal(read(path).visibility,'admins');
  assert.equal(read('knowledge').items.find(row=>row.id===page.id).visibility,'admins');
  assert.equal(read(path+'/versions/1').visibility,'members');
  assert.throws(()=>saveDemoPage(state,page.id,{version:2,visibility:'owners'},guest),/who can see/);
});
