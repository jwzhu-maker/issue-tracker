import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {pageBodyLimit,pageSize,trackerLink} from '../public/knowledge-model.js';

// Run against the real Worker, including the issue writer and D1 transaction guards.
export async function verifyKnowledge({db,json,call}){
  const now=Date.now();
  for(const code of ['docs','other-docs'])await db.prepare('INSERT INTO workspaces(code,name,created) VALUES(?,?,?)').bind(code,code,now).run();
  async function member(name,workspace='docs',role='reporter'){
    const {id}=await db.prepare(`INSERT INTO users(workspace,name,email,role,password,salt,created)
      VALUES(?,?,?,?,'','',?) RETURNING id`).bind(workspace,name,name+'@example.invalid',role,now).first();
    const token=randomBytes(32).toString('hex');
    await db.prepare("INSERT INTO sessions(token,user_id,expires,kind) VALUES(?,?,?,'api')")
      .bind(createHash('sha256').update(token).digest('hex'),id,now+3600000).run();
    return token;
  }
  const author=await member('Ana'), editor=await member('Ben'), admin=await member('Eli','docs','project-admin');
  const other=await member('Cal','other-docs');
  const get=(path,token=author,status=200)=>json('GET',path,undefined,token,status);
  const post=(fields,token=author,status=201)=>json('POST','knowledge',fields,token,status);
  const patch=(id,fields,token=author,status=200)=>json('PATCH','knowledge/'+id,fields,token,status);
  const report=(description,token=author)=>json('POST','issues',{title:'Tester',description},token,201);
  await json('GET','knowledge',undefined,undefined,401);
  await get('knowledge?workspace=other-docs',author,403);
  assert.deepEqual((await get('knowledge')).items,[]);
  const draft={title:'  Order processing  ',kind:'decision',folder:'Checkout',body:'Keep each unique payment.'};
  for(const bad of [{title:'  '},{title:'t'.repeat(161)},{title:'\u202epage'},{body:' '},{body:'x'.repeat(32001)},
    {kind:'constructor'},{kind:null},{folder:123},{folder:'a'.repeat(61)},{folder:'Pay\u200bments'},{archived:true}])await post({...draft,...bad},author,400);
  const {id}=await post(draft);
  const path='knowledge/'+id;
  const first=await get(path,editor);
  assert.equal(first.title,'Order processing');
  assert.equal(first.author,'Ana');
  assert.equal(first.version,1);
  await get(path,other,404);
  await patch(id,{version:1,title:'Wrong workspace'},other,404);
  await patch(id,{version:1,archived:true},editor,403);
  await patch(id,{title:'Missing version'},author,400);
  const ref=trackerLink('knowledge',id,'Order [processing]');
  const issue=await report('See '+ref+'.');
  // The same public number in another workspace never attaches to this page.
  const foreign=await report(ref,other);
  assert.equal(issue.id,foreign.id);
  const byIssue=async (token=author)=>(await get('knowledge?issue='+issue.id,token)).items.map(page=>page.id);
  const byPage=async ()=>(await get(path+'/issues')).items.map(row=>row.id);
  assert.deepEqual(await byIssue(),[id]);
  assert.deepEqual(await byIssue(other),[]);
  assert.deepEqual(await byPage(),[issue.id]);
  const note='Related: '+ref+' and '+ref;
  const comment=await json('POST','issues/1/comments',{version:1,comment:note},editor);
  assert.equal(comment.version,2);
  const linked=trackerLink('issue',issue.id,'DOCS-001');
  const both=await patch(id,{version:1,body:'Résumé with '+linked+' and '+linked,folder:'Payments'},editor);
  assert.equal(both.version,2);
  assert.deepEqual(await byIssue(),[id]);
  assert.deepEqual(await byPage(),[issue.id]);
  const found=await get('knowledge?q=RÉSUMÉ&kind=decision&folder=Payments');
  assert.equal(found.items[0].editor,'Ben');
  assert.equal(found.items[0].body,undefined);
  assert.deepEqual(found.groups,[{folder:'Payments',archived:0,count:1}]);
  assert.deepEqual((await get('knowledge?q=%25')).items,[]);
  assert.deepEqual((await get('knowledge?folder=Checkout')).items,[]);
  assert.deepEqual((await get('knowledge?kind=module')).items,[]);
  await get('knowledge?offset=-1',editor,400);
  await get(path+'/versions/1',other,404);
  assert.equal((await get(path+'/versions/1')).body,draft.body);
  assert.deepEqual((await get(path+'/versions')).items.map(v=>v.version),[1]);
  await patch(id,{version:1,title:'Out of date'},editor,409);
  assert.equal((await get(path)).title,first.title);
  // Code samples and images are not mentions. Remove the three independent sources in turn.
  await patch(id,{version:2,body:'`'+linked+'`\n\n    '+linked+'\n\n!'+linked});
  await json('PATCH','issues/1/triage',{version:2,description:'See comments.'},author);
  assert.deepEqual(await byIssue(),[id]);
  await json('PATCH','issues/1/comments/2',{version:3,comment:'No more links.'},editor);
  assert.deepEqual(await byIssue(),[]);
  await json('PATCH','issues/1/comments/2',{version:4,comment:ref},editor);
  assert.deepEqual(await byPage(),[1]);
  await json('DELETE','issues/1/comments/2',{version:5},editor);
  assert.deepEqual(await byPage(),[]);
  await json('PATCH','issues/1/triage',{version:6,description:ref},author);
  assert.deepEqual(await byPage(),[1]);
  await patch(id,{version:3,archived:true},admin);
  assert.deepEqual((await get('knowledge')).items,[]);
  assert.equal((await get('knowledge?archived=1')).items[0].id,id);
  assert.equal((await get(path)).archived,1);
  assert.deepEqual(await byIssue(),[id]);
  await patch(id,{version:4,title:'Archived'},editor,409);
  await patch(id,{version:4,archived:false});
  const writes=await Promise.all([editor,admin].map((token,index)=>call(path,{method:'PATCH',
    headers:{Authorization:'Bearer '+token},body:JSON.stringify({version:5,title:'Concurrent '+index})})));
  assert.deepEqual(writes.map(response=>response.status).sort(),[200,409]);
  await Promise.all(writes.map(response=>response.text()));
  for(let version=6;version<23;version++)await patch(id,{version,title:'Round '+version});
  const history=(await get(path+'/versions')).items;
  assert.equal(history.length,20);
  assert.equal(history.at(-1).version,3);
  await get(path+'/versions/1',author,404);
  assert.equal((await get(path)).version,23);
  // Fill a second result page with equal update times. Including p.id in the
  // sort avoids dropping rows on the boundary, even when many pages arrive together.
  const large='節'.repeat(pageBodyLimit-1)+'!';
  const {id:release}=await post({title:'Full release',kind:'release',body:large});
  assert.equal((await get('knowledge/'+release)).body,large);
  const copies=Array.from({length:pageSize},(_,index)=>[String(index+1).padStart(32,'0'),'Release '+index]);
  await db.prepare(`INSERT INTO knowledge_pages
    (id,workspace,author_id,created,version,title,folder,kind,body,archived,editor_id,updated)
    SELECT json_extract(value,'$[0]'),workspace,author_id,created,1,json_extract(value,'$[1]'),'','release',
      'Notes',0,editor_id,updated FROM knowledge_pages,json_each(?) WHERE knowledge_pages.id=?`)
    .bind(JSON.stringify(copies),release).run();
  const batch=await get('knowledge?kind=release&folder=');
  assert.equal(batch.items.length,pageSize);
  assert.equal(batch.next,pageSize);
  const last=await get('knowledge?kind=release&folder=&offset='+batch.next);
  assert.equal(last.next,null);
  assert.equal(last.groups,undefined);
  assert.equal(new Set([...batch.items,...last.items].map(p=>p.id)).size,pageSize+1);
  assert.equal((await get('knowledge?picker=1')).groups,undefined);
  assert.equal((await get('knowledge',other)).items.length,0);
  await get('knowledge?kind=missing',author,400);
  await get('knowledge?q='+'q'.repeat(513),author,400);
  await get('knowledge?issue=-1',author,400);
  await verifyVisibility({db,get,post,patch,report,author,editor,admin,other});
  console.log('Passed: Knowledge pages, versions, workspace isolation, admins-only pages, concurrent edits, archiving and two-way Markdown links.');
}

// Every route a member can use must behave as if an admins-only page did not exist.
async function verifyVisibility({db,get,post,patch,report,author,editor,admin,other}){
  assert.equal((await get('session')).knowledgeVisibility,true);
  const draft={title:'Vendor escalation',folder:'Internal',kind:'project',body:'Call the zebra hotline.'};
  await post({...draft,visibility:'admins'},author,403);
  for(const visibility of ['owners','',null,1,'__proto__'])await post({...draft,visibility},admin,400);
  const issue=await report('Unrelated report');
  const mention=trackerLink('issue',issue.id,'DOCS-'+issue.id);
  const {id}=await post({...draft,body:draft.body+' '+mention,visibility:'admins'},admin);
  const path='knowledge/'+id;
  const listed=async (query,token)=>(await get('knowledge?'+query,token)).items.some(page=>page.id===id);
  const folders=async token=>(await get('knowledge',token)).groups.map(group=>group.folder);
  const queries=['','q=zebra','q=Vendor','folder=Internal','kind=project','picker=1','q=zebra&picker=1','issue='+issue.id];
  assert.equal((await get(path,admin)).visibility,'admins');
  for(const query of queries)assert.equal(await listed(query,admin),true,query);
  assert.ok((await folders(admin)).includes('Internal'));
  async function hidden(version){
    for(const token of [author,editor]){
      for(const query of queries)assert.equal(await listed(query,token),false,query);
      assert.equal(await listed('archived=1',token),false);
      assert.ok(!(await folders(token)).includes('Internal'));
      await get(path,token,404);
      await get(path+'/versions/1',token,404);
      assert.deepEqual((await get(path+'/versions',token)).items,[]);
      assert.deepEqual((await get(path+'/issues',token)).items,[]);
      // The same answer as an address that was never used, even with the right version.
      for(const fields of [{title:'Taken over'},{visibility:'members'},{archived:true}])await patch(id,{version,...fields},token,404);
    }
  }
  await hidden(1);
  await get(path,other,404);
  // A member who has the address can mention it. Only administrators see the pair.
  const mentioned=await report('See '+trackerLink('knowledge',id,'this page'),editor);
  assert.equal(await listed('issue='+mentioned.id,editor),false);
  assert.equal(await listed('issue='+mentioned.id,admin),true);
  await patch(id,{version:1,archived:true},admin);
  assert.equal((await get(path,admin)).visibility,'admins');
  await hidden(2);
  await patch(id,{version:2,archived:false},admin);
  // A client that predates the setting leaves it alone.
  await patch(id,{version:3,title:'Escalation contacts'},admin);
  await hidden(4);
  // Opening the page shares its current text. The internal drafts stay with administrators.
  await patch(id,{version:4,visibility:'members',body:'Ask an administrator.'},admin);
  assert.equal((await get(path,author)).body,'Ask an administrator.');
  assert.deepEqual((await get(path+'/versions',author)).items,[]);
  for(const version of [1,2,3,4])await get(path+'/versions/'+version,author,404);
  assert.deepEqual((await get(path+'/versions',admin)).items.map(v=>[v.version,v.visibility]),[4,3,2,1].map(v=>[v,'admins']));
  await patch(id,{version:5,body:'Ask in the channel.',visibility:'members'},author);
  assert.deepEqual((await get(path+'/versions',author)).items.map(v=>v.version),[5]);
  await patch(id,{version:6,visibility:'admins'},author,403);
  // An administrator can also restrict a page that a member wrote, including its open versions.
  await patch(id,{version:6,visibility:'admins'},admin);
  await get(path+'/versions/5',author,404);
  await hidden(7);
  // Losing the role ends the session, so the next request needs a new sign-in as a reporter.
  assert.equal((await get(path,admin)).version,7);
  await db.prepare("UPDATE users SET role='reporter' WHERE workspace='docs' AND name='Eli'").run();
  await get(path,admin,401);
}
