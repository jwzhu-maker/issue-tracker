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
  const send=(pages,status=201,token=editor,requestId='a'.repeat(32))=>
    json('POST','knowledge/import',{pages,requestId},token,status);
  const rows=[{...draft,title:'First sheet',body:'Related '+linked,shared:true},{...draft,title:'Second sheet'}];
  await json('POST','knowledge/import',{pages:rows},undefined,401);
  await send([],400);
  await send(Array(51).fill(draft),400);
  await send(Array(9).fill({...draft,body:large}),400);
  await send([rows[0],null],400);
  await send([rows[0],{...rows[1],title:''}],400);
  assert.equal((await get('knowledge?q=First%20sheet')).items.length,0);
  const imported=await send(rows);
  assert.equal(imported.ids.length,2);
  assert.deepEqual((await get('knowledge?folder=Checkout')).items.map(page=>page.id),imported.ids);
  assert.equal((await get('knowledge/'+imported.ids[0])).shared,0);
  assert.equal((await get('knowledge/'+imported.ids[0])).author,'Ben');
  assert.ok((await byIssue()).includes(imported.ids[0]));
  assert.ok(!(await byIssue()).includes(imported.ids[1]));
  await get('knowledge/'+imported.ids[0],other,404);
  assert.deepEqual(await send(rows),imported);
  await send(rows.slice(0,1),409);
  const independent=await send(rows,201,other);
  assert.notEqual(independent.ids[0],imported.ids[0]);
  assert.deepEqual(await byIssue(other),[independent.ids[0]]);
  console.log('Passed: atomic article import, safe retries, issue references and team-only defaults.');
  await verifySharing({author,editor,admin,other,db,get,patch,post,json,call});
  console.log('Passed: Knowledge pages, versions, workspace isolation, concurrent edits, archiving and two-way Markdown links.');
}

async function verifySharing({author,editor,admin,other,db,get,patch,post,json,call}){
  const {id}=await post({title:'Release checks',body:'See [agreement](?issue=1).',folder:'Internal'});
  const page='knowledge/'+id, access=page+'/share', library='knowledge/all/share';
  const change=(path,body,who=author,expected=200)=>json('PATCH',path,body,who,expected);
  const external=(token,status=200,offset=0)=>json('POST','v2/shared-knowledge',{token,offset},undefined,status);
  const enable={audience:'anyone',version:1,token:null};
  const revoke=token=>({audience:'team',token});
  await json('GET',access,undefined,undefined,401);
  await get(access,other,404);
  assert.deepEqual(await get(access,editor),{manage:false,token:null});
  assert.deepEqual(await get(access),{manage:true,token:null});
  await change(access,enable,editor,403);
  await change(library,enable,author,403);
  await change(access,{...enable,version:2},author,409);
  await change(access,{audience:'unknown'},author,400);
  await external(id,404);
  await external('0'.repeat(64),404);
  const board=(await change(library,enable,admin)).token;
  assert.deepEqual(await external(board),{type:'library',items:[],next:null});
  const token=(await change(access,enable)).token;
  assert.match(token,/^[a-f0-9]{64}$/);
  const resolve=(token,who,status=200)=>json('POST','knowledge/resolve-share',{token},who,status);
  assert.deepEqual(await resolve(token,editor),{id,title:'Release checks'});
  assert.deepEqual(await resolve(board,author),{id:'all'});
  await resolve(token,other,404);
  await resolve(board,other,404);
  await resolve(token,undefined,401);
  assert.equal((await get(access,editor)).token,token);
  assert.equal((await get(page)).shared,1);
  const listing=await external(board);
  assert.deepEqual(listing.items.map(p=>p.token),[token]);
  assert.deepEqual(Object.keys(listing.items[0]).sort(),['kind','title','token','updated']);
  // Neither the project code nor the page title can stand in for the grant.
  const item=await external(token);
  assert.deepEqual(item,{type:'page',title:'Release checks',body:'See [agreement](?issue=1).',kind:'note',updated:item.updated});
  const read=await call('shared-knowledge',{method:'POST',body:JSON.stringify({token})});
  assert.equal(read.headers.get('Cache-Control'),'no-store');
  await read.text();
  await change(access,enable,admin,409);
  await patch(id,{version:1,body:'From a private draft'},editor,409);
  await patch(id,{version:1,body:'New public revision',shared:true},editor);
  assert.equal((await external(token)).body,'New public revision');
  const foreign=(await post({title:'Other project',body:'Does not appear here.'},other)).id;
  await change('knowledge/'+foreign+'/share',enable,other);
  assert.deepEqual((await external(board)).items.map(p=>p.token),[token]);
  await change(access,revoke(token),admin);
  await resolve(token,author,404);
  assert.deepEqual((await external(board)).items,[]);
  await external(token,404);
  const replacement=(await change(access,{...enable,version:2})).token;
  assert.notEqual(token,replacement);
  await change(access,revoke(token),admin,409);
  await external(token,404);
  await change(library,revoke(board),admin);
  await external(board,404);
  await external(replacement);
  await patch(id,{version:2,archived:true});
  await change(access,{...enable,version:3},author,403);
  await patch(id,{version:3,archived:false});
  await external(replacement,404);
  assert.equal((await get(page)).shared,0);
  const fresh=(await change(access,{...enable,version:4})).token;
  await db.prepare("UPDATE users SET blocked=1 WHERE workspace='docs' AND name='Ana'").run();
  await db.prepare("UPDATE users SET blocked=0 WHERE workspace='docs' AND name='Ana'").run();
  await external(fresh,404);
  const index=(await change(library,enable,admin)).token;
  const published=new Set();
  const releases=await db.prepare("SELECT id FROM knowledge_pages WHERE workspace='docs' AND kind='release'").all();
  for(const {id} of releases.results)published.add((await change('knowledge/'+id+'/share',enable,admin)).token);
  const first=await external(index);
  assert.equal(first.items.length,pageSize);
  assert.equal(first.next,pageSize);
  const last=await external(index,200,first.next);
  assert.equal(last.next,null);
  assert.equal(last.items.length,1);
  assert.deepEqual(new Set([...first.items,...last.items].map(item=>item.token)),published);
  const archived=await db.prepare("UPDATE workspace_lifecycle SET delete_at=3 WHERE workspace='docs' RETURNING workspace").first();
  assert.equal(archived.workspace,'docs');
  await db.prepare("UPDATE workspace_lifecycle SET delete_at=NULL WHERE workspace='docs'").run();
  await external(index,404);
  await external(last.items[0].token,404);
  console.log('Passed: team-only defaults, public page and board grants, private edits, cross-workspace isolation and revocation.');
}
