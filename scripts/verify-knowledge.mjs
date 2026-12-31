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
  await verifyVisibility({db,member,get,post,patch,report,send,json,author,editor,admin,other});
  await verifySharing({author,editor,admin,other,db,get,patch,post,json,call});
  await verifyPageFiles({db,call,get,patch,author:await member('Dan'),admin,other});
  console.log('Passed: Knowledge pages, versions, workspace isolation, admins-only pages, concurrent edits, archiving and two-way Markdown links.');
}

// Every route a member can use must behave as if an admins-only page did not exist.
async function verifyVisibility({db,member,get,post,patch,report,send,json,author,editor,admin,other}){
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
  const leaver=await member('Fay','docs','project-admin');
  assert.equal((await get(path,leaver)).version,7);
  await db.prepare("UPDATE users SET role='reporter' WHERE workspace='docs' AND name='Fay'").run();
  await get(path,leaver,401);
  // Imports apply the same rule to every page and keep the choice when a response is lost.
  const sheets=['One','Two'].map(title=>({title:'Payroll '+title,body:'Confidential',visibility:'admins'}));
  await send([{...sheets[0],visibility:'members'},sheets[1]],403,author,'b'.repeat(32));
  await send([sheets[0],{...sheets[1],visibility:'owners'}],400,admin,'b'.repeat(32));
  const {ids}=await send(sheets,201,admin,'b'.repeat(32));
  assert.deepEqual(await send(sheets,201,admin,'b'.repeat(32)),{ids});
  await send(sheets.map(page=>({...page,visibility:'members'})),409,admin,'b'.repeat(32));
  assert.deepEqual((await get('knowledge?q=Payroll',admin)).items.map(page=>page.visibility),['admins','admins']);
  assert.deepEqual((await get('knowledge?q=Payroll',author)).items,[]);
  await verifyRestrictedLinks({db,get,post,patch,json,author,admin});
}

// A public link must not outlive the decision to keep a page internal.
async function verifyRestrictedLinks({db,get,post,patch,json,author,admin}){
  const {id}=await post({title:'Status page',body:'Public text'}), page='knowledge/'+id, access=page+'/share', library='knowledge/all/share';
  const enable=version=>({audience:'anyone',token:null,version});
  const change=(path,body,who,status=200)=>json('PATCH',path,body,who,status);
  const external=(token,status=200)=>json('POST','v2/shared-knowledge',{token},undefined,status);
  const resolve=(token,who,status=200)=>json('POST','knowledge/resolve-share',{token},who,status);
  const board=(await change(library,enable(),admin)).token;
  const {token}=await change(access,enable(1),author);
  assert.equal((await external(token)).body,'Public text');
  assert.equal((await external(board)).items.length,1);
  // Restricting needs no acknowledgement of public visibility, because it ends it.
  await patch(id,{version:1,visibility:'admins',body:'Internal text'},admin);
  async function closed(){
    await external(token,404);
    assert.deepEqual((await external(board)).items,[]);
    for(const who of [author,admin])await resolve(token,who,404);
  }
  await closed();
  assert.equal((await get(page,admin)).shared,0);
  // The author lost access too, and an administrator has to open the page before publishing it.
  await get(access,author,404);
  await change(access,enable(2),author,404);
  assert.deepEqual(await get(access,admin),{manage:false,token:null});
  await change(access,enable(2),admin,403);
  // Even a stray grant, such as one from a partly restored database, reveals nothing.
  await db.prepare(`INSERT INTO knowledge_shares(token,workspace,page_id,created_by,created)
    SELECT ?,workspace,id,author_id,1 FROM knowledge_pages WHERE id=?`).bind(token,id).run();
  await closed();
  await db.prepare('DELETE FROM knowledge_shares WHERE token=?').bind(token).run();
  await patch(id,{version:2,visibility:'members'},admin);
  await closed();
  assert.deepEqual(await get(access,author),{manage:true,token:null});
  const next=(await change(access,enable(3),author)).token;
  assert.equal((await external(next)).body,'Internal text');
  await change(access,{audience:'team',token:next},author);
  await change(library,{audience:'team',token:board},admin);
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

async function verifyPageFiles({db,call,get,patch,author,admin,other}){
  const ref='e'.repeat(32), body=trackerLink('attachment',ref,'clip.webm'), bytes=Uint8Array.of(26,69,223,163,0,1);
  const upload=async(type,fields={},id='',content=bytes)=>{
    const data=new FormData();
    data.append('page',JSON.stringify({title:'Clips',body,uploads:[ref],...fields}));
    data.append('files',new Blob([content],{type}),'clip.webm');
    const request=new Request('http://localhost/api/v2/knowledge',{method:'POST',body:data});
    return call('v2/knowledge'+(id?'/'+id:''),{method:id?'PATCH':'POST',
      headers:{Authorization:'Bearer '+admin,'Content-Type':request.headers.get('Content-Type')},body:await request.arrayBuffer()});
  };
  assert.equal((await upload('image/png')).status,400);
  assert.equal((await upload('video/webm',{body:'Missing reference'})).status,400);
  await db.prepare("INSERT INTO workspace_limits(workspace,video_mib,storage_mib) VALUES('docs',1,1) ON CONFLICT(workspace) DO UPDATE SET video_mib=1,storage_mib=1").run();
  const full=new Uint8Array(1024*1024+1);
  full.set(bytes);
  assert.equal((await upload('video/webm',{},'',full)).status,400);
  const response=await upload('video/webm',{visibility:'admins'});
  const saved=await response.json();
  assert.equal(response.status,201,saved.error);
  const path='knowledge/'+saved.id, file=path+'/files/'+ref;
  const nextRef='d'.repeat(32);
  const update={version:1,body:trackerLink('attachment',nextRef,'new.webm'),uploads:[nextRef]};
  assert.equal((await upload('video/webm',update,saved.id,full.subarray(0,-1))).status,413);
  assert.equal((await get(path,admin)).version,1);
  const download=(token,headers={})=>call('v2/'+file,{headers:{Authorization:'Bearer '+token,...headers}});
  assert.deepEqual((await get(path,admin)).files,[{ref,name:'clip.webm',type:'video/webm',size:bytes.length}]);
  assert.equal((await download(other)).status,404);
  assert.equal((await download(author)).status,404);
  const part=await download(admin,{Range:'bytes=2-4'});
  assert.equal(part.status,206);
  assert.equal(part.headers.get('content-type'),'video/webm');
  assert.deepEqual(new Uint8Array(await part.arrayBuffer()),bytes.slice(2,5));
  await patch(saved.id,{version:1,visibility:'members',body:'A clean copy'},admin);
  assert.equal((await download(author)).status,404);
  await patch(saved.id,{version:2,body},author,400);
  assert.equal((await get(path+'/versions/1',admin)).files[0].ref,ref);
  assert.equal((await download(admin)).status,200);
  await patch(saved.id,{version:2,body},admin);
  assert.equal((await download(author)).status,200);
  const key=await db.prepare('SELECT id FROM knowledge_files WHERE page_id=?').bind(saved.id).first('id');
  assert.equal((await call('files/'+key,{headers:{Authorization:'Bearer '+author}})).status,404);
  await db.batch(Array.from({length:21},()=>db.prepare("UPDATE knowledge_pages SET version=version+1,body='Removed' WHERE id=?").bind(saved.id)));
  assert.equal((await download(admin)).status,404);
  assert.equal(await db.prepare('SELECT expires FROM pending_uploads WHERE id=?').bind(key).first('expires'),0);
  console.log('Passed: Knowledge uploads, signature checks, media seeking, page and version visibility and file retention.');
}
