import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { randomBytes, createHash } from 'node:crypto';
import { Miniflare } from 'miniflare';

const setupKey = randomBytes(32).toString('hex');
const password = randomBytes(24).toString('hex');
const runtime = new Miniflare({
  modules: true,
  script: await readFile('server/api.mjs','utf8') + '\nexport default {fetch:api};',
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
  for(const name of migrations) {
    const statements=(await readFile('drizzle/'+name,'utf8')).split('--> statement-breakpoint').filter(s=>s.trim());
    await db.batch(statements.map(s=>db.prepare(s)));
  }
  await json('GET','issues',undefined,null,401);
  const account={name:'QA reporter',email:'qa@example.invalid',password};
  const reg=await json('POST','register',account);
  assert.equal(reg.user.role,'reporter');
  await json('POST','login',{identity:account.name,password,admin:true},null,401);
  const {access_token:token}=await json('POST','login',{identity:account.email,password,api:true});
  await json('GET','users',undefined,token,403);
  await json('GET','admin/storage',undefined,null,401);
  await json('GET','admin/storage',undefined,token,403);
  await json('POST','admin/setup',{...account,setupKey:'incorrect'},null,403);
  const owner={name:'QA administrator',email:'owner@example.invalid',password,setupKey};
  await json('POST','admin/setup',owner);
  await json('POST','admin/setup',owner,null,409);
  const {access_token:admin}=await json('POST','login',{identity:owner.name,password,admin:true,api:true});
  const emptyStorage = await json('GET','admin/storage',undefined,admin);
  assert.ok(emptyStorage.databaseBytes > 0);
  assert.equal(emptyStorage.imageBytes + emptyStorage.videoBytes, 0);
  const form=new FormData();
  form.set('title','Verify evidence and status history');form.set('description','Test ticket.');form.set('priority','High');
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2n8AAAAASUVORK5CYII=','base64');
  for(const name of ['before.png','after.png']) form.append('files',new Blob([png],{type:'image/png'}),name);
  const video = Buffer.from('000000186674797069736f6d00000200', 'hex');
  form.append('files', new Blob([video], {type:'video/mp4'}), 'clip.mp4');
  const upload=new Request('http://localhost/api/issues',{method:'POST',body:form});
  const response=await call('issues',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':upload.headers.get('Content-Type')},body:await upload.arrayBuffer()});
  const issue=await response.json();assert.equal(response.status,201,issue.error);
  const path='issues/'+issue.id;
  assert.equal(issue.status,'New');
  await json('PATCH',path,{status:'Fixed',version:1},token,400);
  await json('PATCH',path,{status:'Fixed',version:1,comment:'   '},token,400);
  await json('PATCH',path,{status:'In progress',version:1},token);
  await json('PATCH',path,{status:'Closed',version:1},token,409);
  const latest=await json('GET',path,undefined,token);
  assert.equal(latest.files.length,3);assert.deepEqual(latest.history.map(e=>e.status),['In progress','New']);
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
  assert.equal((await json('GET','statistics',undefined,admin)).total,1);
  const created=await json('POST','users',{name:'New tester',email:'new@example.invalid',password},admin,201);assert.equal(created.role,'reporter');
  await json('PATCH','users/'+reg.user.id,{blocked:true},admin);
  await json('GET','issues',undefined,token,401);
  await json('POST','login',{identity:account.email,password},null,401);
  await json('PATCH','users/'+reg.user.id,{blocked:false},admin);
  const restored=await json('POST','login',{identity:account.name,password,api:true});
  await json('POST','logout',{},restored.access_token);
  await json('GET','issues',undefined,restored.access_token,401);
  console.log('Passed: anonymous restrictions, reporter and admin sign-in, bootstrap, multi-image upload and retrieval, status history, concurrent updates, statistics, user management, blocking and token revocation.');
} finally { await runtime.dispose(); }


