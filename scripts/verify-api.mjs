import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import {join, resolve} from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { Miniflare } from 'miniflare';
import { api } from '../server/api.mjs';

const setupKey = randomBytes(32).toString('hex');
const password = randomBytes(24).toString('hex');
const coverageDir=process.env.TRACKER_COVERAGE_DIR;
let workerSource=await readFile('server/api.mjs','utf8');
let fetchHandler='api';
if(coverageDir){
  const {instrument}=await import('./coverage/instrument.mjs');
  workerSource=instrument(workerSource,resolve('server/api.mjs')).code;
  // Only the disposable test Worker exposes its isolate's counters.
  fetchHandler="(req,env)=>req.url==='http://coverage.invalid/'?Response.json(globalThis.__coverage__):api(req,env)";
}
const runtime = new Miniflare({
  modules: true,
  script: workerSource + '\nexport default {fetch:'+fetchHandler+'};',
  compatibilityDate: '2026-05-15',
  d1Databases: ['DB'], r2Buckets: ['BUCKET'],
  bindings: {ADMIN_SETUP_HASH:createHash('sha256').update(setupKey).digest('hex')},
});
const call = (path,options) => runtime.dispatchFetch('http://localhost/api/'+path,options);
async function json(method,path,body,token,expected=200) {
  const response=await call(path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  const value=await response.json();
  assert.equal(response.status,expected,method+' '+path+': '+(value.error||response.status));
  return value;
}
try {
  const db=await runtime.getD1Database('DB');
  const migrations=(await readdir('drizzle')).filter(name=>name.endsWith('.sql')).sort();
  const legacyToken=randomBytes(32).toString('hex');
  for(const name of migrations) {
    if(name==='0002_project_workspaces.sql'){
      // A pre-workspace reporter, an active session, and an existing issue number.
      await db.batch([
        db.prepare("INSERT INTO users(id,name,email,password,salt,role,created) VALUES(7,'Legacy tester','legacy@example.invalid','unused','unused','reporter',1)"),
        db.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,7,?)').bind(createHash('sha256').update(legacyToken).digest('hex'),Date.now()+600000),
        db.prepare("INSERT INTO issues(id,ref,title,description,priority,area,status,reporter_id,created,updated,version) VALUES(17,'legacy','Existing UAT ticket','Before migration','High','General','Open',7,1,1,1)")
      ]);
    }
    const statements=(await readFile('drizzle/'+name,'utf8')).split('--> statement-breakpoint').filter(s=>s.trim());
    await db.batch(statements.map(s=>db.prepare(s)));
  }
  await json('GET','issues',undefined,null,401);
  assert.equal((await json('GET','issues/17',undefined,legacyToken)).title,'Existing UAT ticket');
  const account={name:'QA reporter',email:'qa@example.invalid',password};
  assert.equal((await json('POST','register',account,null,202)).pending,true);
  await json('POST','login',{identity:account.email,password,api:true},null,403);
  await json('GET','admin/storage',undefined,null,401);
  await json('POST','admin/setup',{...account,setupKey:'incorrect'},null,403);
  const owner={name:'QA administrator',email:'owner@example.invalid',password,setupKey};
  await json('POST','admin/setup',owner);
  await json('POST','admin/setup',owner,null,409);
  const {access_token:admin}=await json('POST','login',{identity:owner.name,password,admin:true,api:true});
  const reporter=(await json('GET','users',undefined,admin)).find(u=>u.email===account.email);
  await json('PATCH','users/'+reporter.id,{approve:true},admin);
  await json('POST','login',{identity:account.name,password,admin:true},null,401);
  const {access_token:token}=await json('POST','login',{identity:account.email,password,api:true});
  await json('GET','users',undefined,token,403);
  await json('GET','admin/storage',undefined,token,403);
  const emptyStorage = await json('GET','admin/storage',undefined,admin);
  assert.ok(emptyStorage.databaseBytes > 0);
  assert.equal(emptyStorage.imageBytes + emptyStorage.videoBytes, 0);
  const form=new FormData();
  form.set('title','Verify evidence and status history');form.set('description','Test ticket.');form.set('priority','High');
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2n8AAAAASUVORK5CYII=','base64');
  for(const name of ['before.png','after.png']) form.append('files',new Blob([png],{type:'image/png'}),name);
  const video = Buffer.from('000000186674797069736f6d00000200', 'hex');
  form.append('files', new Blob([video], {type:'video/mp4'}), 'clip.mp4');
  form.append('files', new Blob(['Initial log'],{type:'text/plain'}),'initial.log');
  const upload=new Request('http://localhost/api/issues',{method:'POST',body:form});
  const response=await call('issues',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':upload.headers.get('Content-Type')},body:await upload.arrayBuffer()});
  const issue=await response.json();assert.equal(response.status,201,issue.error);
  const path='issues/'+issue.id;
  assert.equal(issue.id,18);
  assert.equal(issue.status,'New');
  await json('PATCH',path,{status:'Fixed',version:1},token,400);
  await json('PATCH',path,{status:'Fixed',version:1,comment:'   '},token,400);
  await json('PATCH',path,{status:'In progress',version:1},token);
  await json('PATCH',path,{status:'Closed',version:1},token,409);
  const latest=await json('GET',path,undefined,token);
  assert.equal(latest.files.length,4);assert.deepEqual(latest.history.map(e=>e.status),['In progress','New']);
  const usage = await json('GET','admin/storage',undefined,admin);
  assert.equal(usage.imageBytes, 2 * png.length);
  assert.equal(usage.videoBytes, video.length);
  assert.equal(usage.imageCount, 2);
  assert.equal(usage.videoCount, 1);
  const file=await call('files/'+latest.files.find(f=>f.type==='image/png').id,{headers:{Authorization:'Bearer '+token}});
  assert.equal(file.headers.get('Content-Type'),'image/png');assert.deepEqual(Buffer.from(await file.arrayBuffer()),png);
  await json('GET','files/'+latest.files[0].id,undefined,null,401);
  const concurrent=await Promise.all(['Open','Closed'].map(status=>call(path,{method:'PATCH',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({status,version:2})})));
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409]);
  assert.equal((await json('GET',path,undefined,token)).history.length,3);
  const reason = 'Restored the missing click handler.';
  await json('PATCH',path,{status:'Fixed',version:3,comment:'  '+reason+'  '},token);
  await json('PATCH',path,{status:'Fixed',version:4},token);
  await json('PATCH',path,{status:'Open',version:4},token);
  await json('PATCH',path,{status:'Fixed',version:5},token,400);
  const secondReason = 'Also restored keyboard activation.';
  await json('PATCH',path,{status:'Fixed',version:5,comment:secondReason},token);
  const fixed = await json('GET',path,undefined,token);
  assert.equal(fixed.version,6);
  assert.deepEqual(fixed.history.filter(e=>e.status==='Fixed').map(e=>e.comment),[secondReason,reason]);
  function evidenceRequest(status,version,comment,authorization=token) {
    const body=new FormData();
    body.set('status',status);body.set('version',String(version));
    if(comment) body.set('comment',comment);
    body.append('files',new Blob([png],{type:'image/png'}),'after.png');
    body.append('files',new Blob([video],{type:'video/mp4'}),'recording.mp4');
    body.append('files',new Blob(['Verified steps'],{type:'text/plain'}),'notes.txt');
    return new Request('http://localhost/api/'+path,{method:'PATCH',headers:{Authorization:'Bearer '+authorization},body});
  }
  const uploadEvidence=async (...args)=>{
    const request=evidenceRequest(...args);
    return runtime.dispatchFetch(request.url,{method:request.method,headers:Object.fromEntries(request.headers),body:await request.arrayBuffer()});
  };
  assert.equal((await uploadEvidence('Open',6)).status,400);
  assert.equal((await uploadEvidence('Closed',5)).status,409);
  await json('PATCH',path,{status:'Open',version:6},token);
  assert.equal((await uploadEvidence('Fixed',7)).status,400);
  const bucket=await runtime.getR2Bucket('BUCKET');
  const initialObjects=(await bucket.list()).objects.length;
  const failedUpload = await api(evidenceRequest('Fixed',7,'Repaired'),{DB:db,BUCKET:{
    put: async (key,bytes)=>{if(bytes.byteLength===video.length) throw Error('Simulated write failure');return bucket.put(key,bytes);},
    delete:key=>bucket.delete(key)
  }});
  assert.equal(failedUpload.status,500);
  assert.equal((await bucket.list()).objects.length,initialObjects);
  assert.equal((await json('GET',path,undefined,token)).version,7);
  const racing=await Promise.all([uploadEvidence('Fixed',7,'Verified fix'),uploadEvidence('Fixed',7,'Tested patch')]);
  assert.deepEqual(racing.map(r=>r.status).sort(),[200,409]);
  assert.equal((await bucket.list()).objects.length,initialObjects+3);
  assert.equal((await uploadEvidence('Closed',8)).status,200);
  assert.equal((await uploadEvidence('Closed',9)).status,200);
  const resolved=await json('GET',path,undefined,token);
  assert.equal(resolved.version,10);
  assert.equal(resolved.history[0].kind,'evidence');
  assert.deepEqual(resolved.files.map(f=>f.event_version),[1,1,1,1,8,8,8,9,9,9,10,10,10]);
  const document=resolved.files.find(f=>f.name==='notes.txt');
  const download=await call('files/'+document.id,{headers:{Authorization:'Bearer '+token}});
  assert.match(download.headers.get('Content-Disposition'),/attachment;.*notes.txt/);
  assert.equal(download.headers.get('Content-Type'),'application/octet-stream');
  assert.equal(await download.text(),'Verified steps');
  const withDocuments=await json('GET','admin/storage',undefined,admin);
  assert.equal(withDocuments.otherCount,4);
  assert.equal(withDocuments.otherBytes,3*Buffer.byteLength('Verified steps')+Buffer.byteLength('Initial log'));
  assert.equal((await json('GET','statistics',undefined,admin)).total,2);
  const created=await json('POST','users',{name:'New tester',email:'new@example.invalid',password},admin,201);assert.equal(created.role,'reporter');
  const project='mobile-app', param='?workspace='+project;
  const otherOwner={name:'Mobile admin',email:owner.email,password};
  await json('POST','workspaces',{code:project,name:'Mobile App',admin:otherOwner},admin,201);
  await json('POST','workspaces',{code:project,name:'Duplicate',admin:otherOwner},admin,409);
  await json('POST','workspaces',{code:'orphan',name:'Invalid first admin',admin:{}},admin,400);
  assert.deepEqual(await json('GET','workspaces',undefined,admin),[{code:project,name:'Mobile App'}]);
  await json('POST','admin/setup'+param,{...otherOwner,setupKey},null,403);
  await json('POST','register?workspace=unknown',account,null,404);
  await json('POST','workspaces',{code:'UAT',name:'Reserved',admin:otherOwner},admin,409);
  const {access_token:subAdmin}=await json('POST','login'+param,{identity:owner.email,password,admin:true,api:true});
  assert.equal((await json('GET','session'+param,undefined,subAdmin)).workspace.name,'Mobile App');
  await json('GET','workspaces',undefined,subAdmin,403);
  await json('POST','workspaces',{code:'extra',name:'Extra',admin:otherOwner},subAdmin,403);
  await json('GET','issues'+param,undefined,token,403);
  await json('GET','issues?workspace=uat',undefined,subAdmin,403);
  await json('GET','issues/17',undefined,subAdmin,404);
  await json('PATCH','issues/17',{status:'Closed',version:1},subAdmin,404);
  await json('GET','files/'+latest.files[0].id,undefined,subAdmin,404);
  await json('GET','files/'+document.id,undefined,subAdmin,404);
  assert.deepEqual(await json('GET','activity',undefined,subAdmin),[]);
  assert.equal((await json('GET','admin/storage',undefined,subAdmin)).imageBytes,0);
  assert.equal((await json('GET','statistics',undefined,subAdmin)).total,0);
  await json('POST','login'+param,{identity:account.email,password},null,401);
  await json('POST','register'+param,account,null,202);
  const mobileUsers=await json('GET','users',undefined,subAdmin);
  assert.equal(mobileUsers.length,2);
  const mobileReporter=mobileUsers.find(u=>u.email===account.email);
  await json('PATCH','users/'+mobileReporter.id,{approve:true},admin,404);
  await json('PATCH','users/'+reporter.id,{blocked:true},subAdmin,404);
  await json('POST','login'+param,{identity:account.email,password,api:true},null,403);
  await json('PATCH','users/'+mobileReporter.id,{approve:true},subAdmin);
  const {access_token:mobileToken}=await json('POST','login'+param,{identity:account.email,password,api:true});
  const cookieLogin=async (scope)=> (await call('login'+scope,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({identity:account.email,password})})).headers.get('set-cookie').split(';')[0];
  const cookieHeader={cookie:[await cookieLogin(''),await cookieLogin(param)].join('; ')};
  assert.equal((await (await call('session',{headers:cookieHeader})).json()).user.workspace,'uat');
  assert.equal((await (await call('session'+param,{headers:cookieHeader})).json()).user.workspace,project);
  await call('logout'+param,{method:'POST',headers:cookieHeader});
  assert.equal((await (await call('session'+param,{headers:cookieHeader})).json()).user,null);
  assert.equal((await (await call('session',{headers:cookieHeader})).json()).user.workspace,'uat');
  const createdIssues=await Promise.all(['One','Two'].map(title=>json('POST','issues',{title,description:'Mobile only'},mobileToken,201)));
  assert.deepEqual(createdIssues.map(i=>i.id).sort(),[1,2]);
  await json('POST','workspaces',{code:'web',name:'Web project',admin:otherOwner},admin,201);
  const {access_token:webAdmin}=await json('POST','v2/login?workspace=web',{identity:otherOwner.email,password,admin:true,api:true});
  const webIssue=await json('POST','v2/issues',{title:'Independent one',description:'Web only'},webAdmin,201);
  assert.equal(webIssue.id,1);
  await json('PATCH','v2/issues/1',{status:'Closed',version:1},webAdmin);
  const adminsRoute='workspaces/'+project+'/admins';
  await json('GET',adminsRoute,undefined,subAdmin,403);
  await json('GET',adminsRoute,undefined,mobileToken,403);
  const adminList=await json('GET',adminsRoute,undefined,admin);
  assert.equal(adminList.length,1);
  assert.equal(adminList[0].email,otherOwner.email);
  assert.ok(!('password' in adminList[0]));
  await json('PATCH',adminsRoute+'/'+mobileReporter.id,{blocked:true},admin,404);
  await json('PATCH','workspaces/web/admins/'+adminList[0].id,{blocked:true},admin,404);
  const spare=await json('POST',adminsRoute,{name:'Second lead',email:'lead2@example.invalid',password},admin,201);
  const spareLogin={identity:spare.email,password,api:true,admin:true};
  const spareSession=await json('POST','login'+param,spareLogin);
  await json('PATCH','users/'+spare.id,{blocked:true},subAdmin,404);
  await json('PATCH',adminsRoute+'/'+spare.id,{password:'short'},admin,400);
  const newPassword='new-'+password;
  await json('PATCH',adminsRoute+'/'+spare.id,{password:newPassword},admin);
  await json('GET','issues',undefined,spareSession.access_token,401);
  await json('POST','login'+param,spareLogin,null,401);
  const replacement=await json('POST','login'+param,{...spareLogin,password:newPassword});
  await json('PATCH',adminsRoute+'/'+spare.id,{blocked:true},admin);
  await json('GET','issues',undefined,replacement.access_token,401);
  await json('POST','login'+param,{...spareLogin,password:newPassword},null,401);
  await json('PATCH',adminsRoute+'/'+spare.id,{blocked:false},admin);
  await json('POST','login'+param,{...spareLogin,password:newPassword});
  assert.equal((await json('GET','v2/issues/1',undefined,mobileToken)).status,'New');
  assert.equal((await json('GET','v2/issues/1',undefined,webAdmin)).title,'Independent one');
  assert.equal((await json('GET','activity',undefined,mobileToken)).length,2);
  assert.equal((await json('GET','statistics',undefined,admin)).total,2);
  assert.ok((await json('GET','issues',undefined,token)).every(i=>i.description!=='Mobile only'));
  await json('PATCH','users/'+reporter.id,{blocked:true},admin);
  assert.equal((await json('GET','issues',undefined,mobileToken)).length,2);
  await json('GET','issues',undefined,token,401);
  await json('POST','login',{identity:account.email,password},null,401);
  await json('PATCH','users/'+reporter.id,{blocked:false},admin);
  const restored=await json('POST','login',{identity:account.name,password,api:true});
  await json('POST','logout',{},restored.access_token);
  await json('GET','issues',undefined,restored.access_token,401);
  console.log('Passed: legacy migration, project provisioning, approvals, scoped sessions and tokens, per-project numbering, statistics, uploads, concurrent resolution updates, attachment cleanup, download permissions and revocation.');
  if(coverageDir){
    const response=await runtime.dispatchFetch('http://coverage.invalid/');
    const counters=await response.json();
    assert.ok(counters[resolve('server/api.mjs')]);
    await writeFile(join(coverageDir,'worker.json'),JSON.stringify(counters));
  }
} finally { await runtime.dispose(); }


