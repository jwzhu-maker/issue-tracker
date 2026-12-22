import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {api} from '../server/api.mjs';

// Independent RFC 6238 implementation representing an authenticator app.
function authenticatorCode(base32,counter){
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits=Array.from(base32,c=>alphabet.indexOf(c).toString(2).padStart(5,'0')).join('');
  const key=Buffer.from(bits.match(/.{8}/g).map(byte=>parseInt(byte,2)));
  const step=Buffer.alloc(8);step.writeBigUInt64BE(BigInt(counter));
  const hmac=createHmac('sha1',key).update(step).digest();
  return String((hmac.readUInt32BE(hmac[19]&15)&0x7fffffff)%1000000).padStart(6,'0');
}

function pauseWrite(db,prefix,method,req,env){
  const entered=Promise.withResolvers(),resume=Promise.withResolvers();
  const delayedDb={batch:queries=>db.batch(queries),prepare:q=>({bind:(...args)=>{
    const stmt=db.prepare(q).bind(...args);
    if(!q.startsWith(prefix))return stmt;
    return {[method]:async()=>{entered.resolve();await resume.promise;return stmt[method]();}};
  }})};
  const response=api(req,{...env,DB:delayedDb});
  return {ready:Promise.race([entered.promise,response.then(r=>{throw Error('Request stopped early: '+r.status);})]),
    resume:resume.resolve,response};
}

export async function verifyAdminMfa({db,call,json,owner,password,encryptionKey}){
  const project='mfa-check',query='?workspace='+project,identity='mfa-admin@example.invalid';
  await json('POST','workspaces',{code:project,name:'Authenticator test',admin:{name:'MFA Admin',email:identity,password}},owner,201);
  const login=(factor,extra={})=>call('login'+query,{method:'POST',headers:{'cf-connecting-ip':'192.0.2.199'},
    body:JSON.stringify({identity,password,factor,...extra})});
  const cookieFor=async factor=>{
    const response=await login(factor);
    assert.equal(response.status,200);
    return response.headers.get('set-cookie').split(';')[0];
  };
  const cookie=await cookieFor();
  const legacy=(await (await login(undefined,{api:true})).json()).access_token;
  const request=(route,method,body,session=cookie)=>call(route+query,{method,headers:{cookie:session,'sec-fetch-site':'same-origin'},
    body:body===undefined?undefined:JSON.stringify(body)});
  const named=await (await request('tokens','POST',{name:'Pre-enrollment',validity_days:30})).json();
  for(const credential of [legacy,named.access_token])await json('POST','account/mfa/begin'+query,{currentPassword:password},credential,403);
  assert.deepEqual(await (await request('account/mfa','GET')).json(),{enabled:false,available:true});
  assert.equal((await request('account/mfa/begin','POST',{currentPassword:'incorrect'})).status,403);
  const {proof,setupKey}=await (await request('account/mfa/begin','POST',{currentPassword:password})).json();
  assert.match(setupKey,/^[A-Z2-7]{32}$/);
  const currentStep=()=>Math.floor(Date.now()/30000);
  const code=authenticatorCode(setupKey,currentStep());
  const secondCookie=await cookieFor();
  assert.equal((await request('account/mfa/confirm','POST',{proof,factor:code},secondCookie)).status,400);

  // Stop a password-only login immediately before it writes its session.
  const delayed=pauseWrite(db,'INSERT INTO sessions','run',new Request('http://localhost/api/login'+query,{method:'POST',
    body:JSON.stringify({identity,password})}),{ADMIN_MFA_KEY:encryptionKey});
  await delayed.ready;
  let confirmed;
  try{confirmed=await request('account/mfa/confirm','POST',{proof,factor:code});}
  finally{delayed.resume();}
  assert.equal(confirmed.status,200);
  // Enrollment ends this browser's session, so it also clears saved attachment previews.
  assert.equal(confirmed.headers.get('Clear-Site-Data'),'"cache"');
  const {recoveryCodes}=await confirmed.json();
  assert.equal(recoveryCodes.length,8);
  assert.equal((await delayed.response).status,401);
  assert.equal((await request('issues','GET',undefined,secondCookie)).status,401);
  await json('GET','issues',undefined,named.access_token,401);
  await json('GET','issues',undefined,legacy,401);
  const tabLogin=await call('v2/browser/login'+query,{method:'POST',headers:{'cf-connecting-ip':'192.0.2.199'},
    body:JSON.stringify({identity,password})});
  assert.equal(tabLogin.status,401);
  assert.equal(tabLogin.headers.get('set-cookie'),null);
  assert.equal((await tabLogin.json()).secondFactorRequired,true);
  for(const admin of [false,true]){
    const missing=await login(undefined,{admin,api:!admin});
    assert.equal(missing.status,401);assert.equal(missing.headers.get('set-cookie'),null);
    assert.equal((await missing.json()).secondFactorRequired,true);
  }
  assert.equal((await login(code)).status,403);
  const freshStep=currentStep()+1, freshCode=authenticatorCode(setupKey,freshStep);
  // Authenticator apps group digits. Either spelling is the same single-use code.
  const grouped=separator=>freshCode.slice(0,3)+separator+freshCode.slice(3);
  const attempts=await Promise.all([login(grouped(' '),{api:true}),login(grouped('-'),{api:true})]);
  assert.deepEqual(attempts.map(r=>r.status).sort(),[200,403]);
  const postEnrollment=(await attempts.find(r=>r.ok).json()).access_token;
  // The code from one step ahead is the newest used. The enrollment step, just before it, stays
  // marked as used, so its code still cannot be replayed (checked above), while an unused step
  // within the window could still be accepted once.
  const used=await db.prepare('SELECT last_step,recent_steps FROM admin_mfa').first();
  assert.equal(used.last_step,freshStep);assert.notEqual(used.recent_steps,0);
  await json('POST','account/mfa/remove'+query,{factor:recoveryCodes[0],currentPassword:password},postEnrollment,403);
  const recoveredCookie=await cookieFor(recoveryCodes[0]);
  assert.equal((await login(recoveryCodes[0])).status,403);
  const row=await db.prepare('SELECT secret FROM admin_mfa').first();
  assert.ok(row.secret.length>setupKey.length && !row.secret.includes(setupKey));
  const remaining=(await db.prepare('SELECT code_hash FROM admin_mfa_recovery').all()).results;
  assert.equal(remaining.length,7);
  for(const {code_hash} of remaining)assert.match(code_hash,/^[a-f0-9]{64}$/);
  const invalidLogin=()=>login('not-valid');
  let limited=false;
  for(let i=0;i<=10;i++){
    const response=await invalidLogin();
    if(response.status===429){limited=true;assert.ok(response.headers.has('Retry-After'));break;}
    assert.equal(response.status,403);
  }
  assert.ok(limited);
  // Removal draws on the same factor budget as sign-in.
  const removalLimited=await request('account/mfa/remove','POST',{currentPassword:password,factor:'not-valid'},recoveredCookie);
  assert.equal(removalLimited.status,429);
  const adminId=await db.prepare('SELECT id FROM users WHERE workspace=? AND email=?').bind(project,identity).first('id');
  const bucket=name=>createHash('sha256').update(name+':'+adminId).digest('hex');
  // A new ten-minute window still cannot exceed thirty guesses a day.
  await db.prepare('DELETE FROM attempts WHERE bucket=?').bind(bucket('mfa-factor')).run();
  await db.prepare('UPDATE attempts SET total=30 WHERE bucket=?').bind(bucket('mfa-factor-day')).run();
  const daily=await invalidLogin();
  assert.equal(daily.status,429);
  assert.equal((await daily.json()).error,'Too many authenticator attempts. Try again later.');
  assert.ok(Number(daily.headers.get('Retry-After'))>600);
  await db.prepare('DELETE FROM attempts WHERE bucket IN (?,?)').bind(bucket('mfa-factor'),bucket('mfa-factor-day')).run();
  assert.equal((await request('account/mfa/remove','POST',{currentPassword:password,factor:'not-valid'},recoveredCookie)).status,403);
  const removed=await request('account/mfa/remove','POST',{currentPassword:password,factor:recoveryCodes[1]},recoveredCookie);
  assert.equal(removed.status,200);
  assert.equal(removed.headers.get('Clear-Site-Data'),'"cache"');
  // A successful factor clears both counts.
  assert.equal(await db.prepare('SELECT 1 FROM attempts WHERE bucket IN (?,?)').bind(bucket('mfa-factor'),bucket('mfa-factor-day')).first(),null);
  assert.equal((await request('issues','GET',undefined,recoveredCookie)).status,401);
  await json('GET','issues',undefined,postEnrollment,401);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM admin_mfa_recovery').first()).n,0);
  const active=await cookieFor();
  const paused=(route,prefix,body)=>pauseWrite(db,prefix,'first',new Request('http://localhost/api/'+route+query,{
    method:'POST',headers:{cookie:active,'sec-fetch-site':'same-origin'},body:JSON.stringify(body)}),{});
  const pendingToken=paused('tokens','INSERT INTO api_tokens',{name:'Concurrent archive',validity_days:1});
  await pendingToken.ready;
  const lifecycleId=await db.prepare('SELECT l.id FROM workspace_lifecycle l JOIN workspaces w ON w.code=l.workspace WHERE COALESCE(w.current_code,w.code)=?').bind(project).first('id');
  try{await json('PATCH','workspaces/'+project+'/lifecycle',{status:'Archive',lifecycleId},owner);}
  finally{pendingToken.resume();}
  assert.equal((await pendingToken.response).status,403);
  await json('PATCH','workspaces/'+project+'/lifecycle',{status:'Active',lifecycleId},owner);
  const setVerification=value=>json('PATCH','workspaces/'+project+'/settings',{requireReporterVerification:value},owner);
  await setVerification(false);
  const pendingReporter=paused('users','INSERT INTO users',{name:'Pending policy change',email:'race@example.invalid',password});
  await pendingReporter.ready;
  try{await setVerification(true);}
  finally{pendingReporter.resume();}
  assert.equal((await pendingReporter.response).status,409);
  assert.equal(await db.prepare('SELECT 1 FROM users WHERE workspace=? AND email=?').bind(project,'race@example.invalid').first(),null);
  console.log('Passed: authenticator enrollment, pre-enrollment credential revocation, MFA login and recovery, replay protection and attempt limits.');
}
