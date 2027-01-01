import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import MarkdownIt from 'markdown-it';
import {guest,newDemo,cleanDemo,demoIssues} from '../public/demo.js';
import {readDemoKnowledge,saveDemoActivity,saveDemoPage} from '../public/knowledge-demo.js';
import {articleText,locatePassage,passage,readingMinutes,validAnchor} from '../public/knowledge-activity.js';
import {linkedIds,newPageId,pageBatch,pageError,pageExcerpt,pageSize,pageValues,previousVersions,sharedTarget,
  trackerLink,trackerMarkdown,trackerTarget} from '../public/knowledge-model.js';

const markdown=trackerMarkdown(MarkdownIt);
const links=(text,type)=>linkedIds(markdown,text,type);
const pageId=newPageId();
const reference=trackerLink('knowledge',pageId,'Checkout');

test('Knowledge passage offsets follow visible heading text and preserve literal code',()=>{
  const source='## <u>Check</u><strong>!</strong> <em>Now</em>\n\nSee `<u>code</u>`';
  const text=articleText(markdown,source);
  assert.equal(text,'Check! Now\nSee <u>code</u>');
  assert.equal(passage(text,7,'Now').start,7);
});

test('Reading estimates and quotes use article text across Markdown, including non-space-separated languages',()=>{
  const text=articleText(markdown,'## Title\n\n**Pay** &amp; [check](https://example.org/one/two).\nNext.\n\n- Test\n- More\n\n~~~js\nrun()\n~~~');
  assert.equal(text,'Title\nPay & check.\nNext.\nTest\nMore\nrun()');
  assert.equal(readingMinutes(text),1);
  assert.equal(readingMinutes('word '.repeat(200)),1);
  assert.equal(readingMinutes('word '.repeat(201)),2);
  assert.equal(readingMinutes('知识'.repeat(201)),2);
  assert.equal(readingMinutes('世界'.repeat(100)+'one '.repeat(101)),2);
  assert.equal(readingMinutes(articleText(markdown,'[short](https://example.org/'+'long/'.repeat(500)+')')),1);
});

test('A passage keeps its original context, relocates when moved and does not guess between duplicate matches',()=>{
  const text='First. Review.\nSecond. Review.', start=text.lastIndexOf('Review.');
  const row={anchor:passage(text,start,'Review.'),version:4};
  assert.equal(locatePassage(text,row,4),start);
  assert.equal(locatePassage('New. '+text,row,5),start+5);
  assert.equal(locatePassage('First. Review.\nSecond. Deleted.',row,5),null);
  assert.equal(locatePassage('Review.',row,5),null);
  assert.equal(locatePassage('Moved. First.',{anchor:passage(text,0,'First.'),version:4},5),7);
  assert.equal(locatePassage('Review. Review.',row,5),null);
  assert.equal(locatePassage('Removed.',row,5),null);
  assert.equal(passage(text,start,'Made up'),null);
  assert.equal(passage(text,0,''),null);
  assert.equal(passage(text,0,'First. '),null);
});

test('Knowledge passage context keeps Unicode characters whole at the edges of the selection',()=>{
  const before='a'.repeat(31),after='b'.repeat(31);
  const text='📋'+before+'📌'+after+'📋📌';
  const anchor=passage(text,33,'📌');
  assert.deepEqual(anchor,{start:33,quote:'📌',repeated:true,before,after});
  assert.equal(locatePassage('X'+text,{version:1,anchor},2),34);
  assert.equal(passage(text,33,text[33]),null);
  assert.equal(validAnchor({...anchor,start:2}),false);
  assert.equal(validAnchor({...anchor,repeated:'no'}),false);
  assert.equal(validAnchor({...anchor,other:true}),false);
});

test('Private demo activity is scoped to the page and audience and never mutates history',()=>{
  const state=newDemo(), {id}=saveDemoPage(state,null,{title:'Testing',body:'Hi **team**.'},guest);
  const path='knowledge/'+id, read=path=>readDemoKnowledge(state,[],path,links);
  const change=(action,input={})=>saveDemoActivity(state,id,action,{version:1,...input},guest,body=>articleText(markdown,body),1234);
  change('readership',{read:true});
  change('readership');
  change('labels',{active:true,label:'Frontend'});
  change('labels',{active:true,label:'frontend'});
  change('reactions',{active:true,reaction:'like'});
  const fields={comment:'OK',anchor:{start:3,quote:'team'},requestId:newPageId()};
  const {comment}=change('comments',fields);
  assert.deepEqual(change('comments',fields).comment,comment);
  assert.deepEqual(read(path+'/comments').items,[comment]);
  assert.equal(comment.created,1234);
  assert.equal(comment.author_id,guest.id);
  assert.equal(read('knowledge?q=frontend').items[0].id,id);
  assert.deepEqual(read(path).activity,{comments:1,viewers:1,viewed:1,readers:1,read:1,labels:['Frontend'],
    reactions:[{reaction:'like',count:1,mine:1}]});
  assert.equal(read(path).version,1);
  assert.equal(read(path+'/versions').items.length,0);
  saveDemoPage(state,id,{version:1,visibility:'admins'},guest);
  assert.equal(read(path).activity.comments,0);
  assert.equal(read('knowledge?q=frontend').items.length,0);
  assert.equal(read(path+'/versions/1').activity,undefined);
  assert.throws(()=>change('comments',fields),{status:409});
  saveDemoPage(state,id,{version:2,visibility:'members'},guest);
  assert.equal(read(path).activity.readers,0);
  assert.equal(read(path).activity.comments,1);
  change('comments/'+comment.id,{version:3});
  assert.deepEqual(read(path+'/comments').items,[]);
});

test('Knowledge reply migration preserves flat comments and scopes the parent key to the same page and audience',async t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY);
    CREATE TABLE knowledge_pages(id TEXT PRIMARY KEY);
    INSERT INTO users VALUES(1);
    INSERT INTO knowledge_pages VALUES('first'),('other');`);
  const migrate=async name=>db.exec(await readFile('drizzle/'+name+'.sql','utf8'));
  await migrate('0059_knowledge_activity');
  db.exec(`INSERT INTO knowledge_comments(page_id,visibility,id,author_id,created,version,comment,anchor)
    VALUES('first','members','parent',1,1234,7,'Original','{"start":0,"quote":"Hello"}');`);
  const original=db.prepare('SELECT * FROM knowledge_comments').get();
  await migrate('0060_knowledge_replies');
  assert.deepEqual({...db.prepare('SELECT * FROM knowledge_comments').get()},{...original,parent_id:null});
  const reply=db.prepare(`INSERT INTO knowledge_comments(page_id,visibility,id,author_id,created,version,comment,parent_id)
    VALUES(?,?,'child',1,2000,7,'Reply','parent')`);
  assert.throws(()=>reply.run('other','members'),/FOREIGN KEY/);
  assert.throws(()=>reply.run('first','admins'),/FOREIGN KEY/);
  reply.run('first','members');
  db.exec("DELETE FROM knowledge_pages WHERE id='first'");
  assert.deepEqual(db.prepare('SELECT * FROM knowledge_comments').all(),[]);
});

test('Private demo threads preserve old comments, paginate equal timestamps and prune only empty deleted branches',()=>{
  const state=newDemo(), {id}=saveDemoPage(state,null,{title:'Testing',body:'Hi team.'},guest);
  const path='knowledge/'+id+'/comments';
  const read=(query='')=>readDemoKnowledge(state,[],path+query,links);
  const change=(input,action='comments')=>saveDemoActivity(state,id,action,{version:1,...input},guest,body=>body,1234);
  const remove=id=>change({},'comments/'+id);
  const {comment:root}=change({comment:'Question',anchor:{start:3,quote:'team'}});
  // Stored comments from before threading have no parentId.
  delete state.pages.find(p=>p.id===id).activity.members.comments[0].parentId;
  assert.deepEqual(read().items,[root]);
  const parentId=root.id, query='?parentId='+parentId;
  const draft={parentId,comment:'First reply',requestId:newPageId()};
  for(const input of [{parentId:''},{parentId:42},{requestId:parentId},{anchor:root.anchor}]){
    assert.throws(()=>change({...draft,...input}),{status:400});
  }
  assert.throws(()=>change({...draft,parentId:newPageId()}),{status:404});
  const {comment:first}=change(draft);
  assert.deepEqual(change(draft).comment,first);
  assert.equal(first.created,1234);
  assert.equal(first.author,guest.name);
  assert.equal(first.parentId,parentId);
  assert.throws(()=>change({...draft,parentId:null}),{status:409});
  const {comment:nested}=change({parentId:first.id,comment:'Follow-up'});
  const siblings=Array.from({length:pageSize},(_,i)=>change({parentId,comment:'Reply '+i}).comment);
  const ids=[first,...siblings].map(row=>row.id).sort().reverse();
  const batch=read(query);
  assert.equal(batch.total,pageSize+3);
  assert.deepEqual(read().items[0].replies.map(row=>row.id),ids.slice(0,3));
  assert.deepEqual([...batch.items,...read(query+'&before='+batch.next).items].map(row=>row.id),ids);
  assert.deepEqual(read('?parentId='+first.id).items,[nested]);
  assert.deepEqual(remove(parentId).removed,[]);
  assert.deepEqual(remove(first.id).removed,[]);
  const [deleted]=read().items;
  assert.equal(deleted.comment,null);
  assert.equal(deleted.author,null);
  assert.equal(deleted.anchor,null);
  assert.throws(()=>change({parentId,comment:'Too late'}),{status:404});
  assert.deepEqual(remove(nested.id).removed,[nested.id,first.id]);
  assert.equal(read().total,pageSize);
  for(const row of siblings)remove(row.id);
  assert.deepEqual(read(),{items:[],next:null,total:0,version:1});
});

test('Knowledge targets are scoped, canonical destinations with a safe issue number or page ID',()=>{
  assert.deepEqual(trackerTarget('?knowledge='+pageId),{type:'knowledge',id:pageId});
  assert.deepEqual(trackerTarget('?attachment='+pageId),{type:'attachment',id:pageId});
  assert.equal(trackerTarget('?attachment=all'),null);
  assert.equal(trackerTarget('?attachment='+pageId+'#x'),null);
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
