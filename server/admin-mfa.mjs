const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const encoder=new TextEncoder();
const decoder=new TextDecoder();
const invalidCode='Check your authenticator or recovery code.';
const unavailable='Authenticator setup is unavailable. Contact your site owner.';

function base32(bytes){
  let bits=0,buffer=0,result='';
  for(const byte of bytes){
    buffer=(buffer<<8)|byte;bits+=8;
    while(bits>=5){bits-=5;result+=alphabet[(buffer>>>bits)&31];}
  }
  if(bits)result+=alphabet[(buffer<<(5-bits))&31];
  return result;
}
function hexBytes(hex){
  return Uint8Array.from(hex.match(/../g),byte=>parseInt(byte,16));
}
export function hasMfaKey(env){
  return typeof env.ADMIN_MFA_KEY==='string' && /^[a-f\d]{64}$/i.test(env.ADMIN_MFA_KEY);
}
async function encryptionKey(env,fail){
  if(!hasMfaKey(env))fail(503,unavailable);
  return crypto.subtle.importKey('raw',hexBytes(env.ADMIN_MFA_KEY),'AES-GCM',false,['encrypt','decrypt']);
}
async function seal(env,fail,value,context){
  const key=await encryptionKey(env,fail),iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(context)},key,encoder.encode(value));
  return btoa(String.fromCharCode(...iv,...new Uint8Array(encrypted)));
}
async function open(env,fail,value,context){
  const key=await encryptionKey(env,fail);
  const bytes=Uint8Array.from(atob(value),char=>char.charCodeAt(0));
  return decoder.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:encoder.encode(context)},key,bytes.slice(12)));
}
async function matchingStep(secret,code){
  if(typeof code!=='string'||!/^\d{6}$/.test(code))return null;
  const key=await crypto.subtle.importKey('raw',hexBytes(secret),{name:'HMAC',hash:'SHA-1'},false,['sign']);
  const step=Math.floor(Date.now()/30000);
  for(const counter of [step,step-1,step+1]){
    const data=new Uint8Array(8);
    new DataView(data.buffer).setBigUint64(0,BigInt(counter));
    const signed=new Uint8Array(await crypto.subtle.sign('HMAC',key,data)), offset=signed[19]&15;
    const value=(new DataView(signed.buffer).getUint32(offset)&0x7fffffff)%1000000;
    if(String(value).padStart(6,'0')===code)return counter;
  }
  return null;
}

// A code is accepted for the current 30-second step or one step either side, so a device whose
// clock runs a little fast or slow still works. Each step may be used once. last_step is the
// newest step used; recent_steps marks which of the two steps before it were used too (bit 0 for
// last_step-1, bit 1 for last_step-2). Remembering those lets a code from a fast clock (step+1)
// leave the genuine current code (step) usable, while neither can be replayed. Returns the new
// state, or null when the step was already used or is too old.
export function acceptStep(last,recent,step){
  if(step>last){
    const shift=step-last;
    return {last:step,recent:shift>2?0:((recent<<shift)|(1<<(shift-1)))&3};
  }
  const offset=last-step;
  if(offset===0||offset>2)return null;
  const bit=1<<(offset-1);
  return recent&bit?null:{last,recent:recent|bit};
}

// Authenticator apps often show "123 456", and recovery codes are easier to read in groups.
const factorText=code=>typeof code==='string'?code.replace(/[\s-]/g,''):code;

// Sign-in and authenticator removal draw on one budget per account: ten guesses in ten
// minutes and thirty in a day. A successful factor clears both buckets.
export async function factorAttempt(limit,id){
  const recent=await limit('mfa-factor:'+id,10,600000);
  const daily=await limit('mfa-factor-day:'+id,30,86400000,1,'Too many authenticator attempts. Try again later.');
  return [recent.bucket,daily.bucket];
}

// The claim statement must be in the same D1 batch as the operation it authorizes.
// Only a successful claim changes one row. Reused codes and stale enrollments change zero.
export async function factorClaim({env,fail,sql,digest},id,enrollment,code){
  if(typeof code!=='string'||code.length>64)fail(403,invalidCode);
  const normalized=factorText(code).toUpperCase();
  if(/^[A-Z2-7]{26}$/.test(normalized)){
    return sql(`DELETE FROM admin_mfa_recovery WHERE user_id=? AND code_hash=?
      AND EXISTS (SELECT 1 FROM admin_mfa WHERE user_id=? AND secret=?)`,id,await digest(normalized),id,enrollment);
  }
  let secret;
  try{secret=await open(env,fail,enrollment,'authenticator:'+id);}
  catch{fail(503,unavailable);}
  const step=await matchingStep(secret,normalized);
  if(step===null)fail(403,invalidCode);
  const used=await sql('SELECT last_step AS last,recent_steps AS recent FROM admin_mfa WHERE user_id=? AND secret=?',id,enrollment).first();
  const next=used && acceptStep(used.last,used.recent,step);
  if(!next)fail(403,invalidCode);
  // Compare the state read above, so two sign-ins racing with one code cannot both claim it.
  return sql('UPDATE admin_mfa SET last_step=?,recent_steps=? WHERE user_id=? AND secret=? AND last_step=? AND recent_steps=?',
    next.last,next.recent,id,enrollment,used.last,used.recent);
}

export async function manageMfa({env,fail,sql,digest,db,user,key,body,action,limit,verifyPassword}){
  const {id}=user;
  const enrollment=await sql('SELECT secret FROM admin_mfa WHERE user_id=?',id).first('secret');
  if(action==='status')return {enabled:Boolean(enrollment),available:hasMfaKey(env)};
  await limit('mfa-management:'+id,12,600000);
  const live=`SELECT 1 FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.kind='browser'
    AND s.expires>unixepoch('subsec')*1000 AND u.id=? AND u.password=? AND u.role=? AND u.pending=0 AND u.blocked=0`;
  const credentials=[key,id,user.password,user.role];
  const context='enroll:'+id+':'+key+':'+user.password;
  if(action==='remove'){
    if(!enrollment)fail(409,'Your account changed. Sign in again.');
    await verifyPassword(body.currentPassword);
    const buckets=await factorAttempt(limit,id);
    const claim=await factorClaim({env,fail,sql,digest},id,enrollment,body.factor);
    const [,removed]=await db.batch([claim,sql(`DELETE FROM admin_mfa WHERE changes()=1 AND user_id=? AND secret=? AND EXISTS (${live})`,id,enrollment,...credentials)]);
    if(!removed.meta.changes)fail(403,invalidCode);
    await sql('DELETE FROM attempts WHERE bucket IN (?,?)',...buckets).run();
    return {ok:true};
  }
  if(enrollment)fail(409,'Your account changed. Sign in again.');
  if(action==='begin'){
    await verifyPassword(body.currentPassword);
    const bytes=crypto.getRandomValues(new Uint8Array(20));
    const secret=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
    const proof=await seal(env,fail,JSON.stringify({secret,expires:Date.now()+600000}),context);
    return {setupKey:base32(bytes),proof};
  }
  if(!hasMfaKey(env))fail(503,unavailable);
  let setup;
  if(typeof body.proof==='string' && body.proof.length<=512){
    try{setup=JSON.parse(await open(env,fail,body.proof,context));}catch{/* An invalid or expired enrollment must be restarted. */}
  }
  if(!setup || setup.expires<=Date.now())fail(400,'Authenticator setup expired. Start again.');
  const step=await matchingStep(setup.secret,factorText(body.factor));
  if(step===null)fail(403,invalidCode);
  const ciphertext=await seal(env,fail,setup.secret,'authenticator:'+id);
  const codes=Array.from({length:8},()=>base32(crypto.getRandomValues(new Uint8Array(16))));
  const hashes=await Promise.all(codes.map(digest));
  // Bind recovery codes to this exact registration. A concurrent request that loses
  // enrollment must never add its own recovery codes to the existing authenticator.
  const [inserted]=await db.batch([
    sql(`INSERT INTO admin_mfa(user_id,secret,last_step) SELECT ?,?,? WHERE EXISTS (${live}) ON CONFLICT(user_id) DO NOTHING`,id,ciphertext,step,...credentials),
    sql(`INSERT INTO admin_mfa_recovery(user_id,code_hash) SELECT ?,value FROM json_each(?)
      WHERE EXISTS (SELECT 1 FROM admin_mfa WHERE user_id=? AND secret=?)`,id,JSON.stringify(hashes),id,ciphertext),
  ]);
  if(!inserted.meta.changes)fail(409,'Your account changed. Sign in again.');
  return {recoveryCodes:codes};
}
