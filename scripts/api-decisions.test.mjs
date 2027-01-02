import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash, pbkdf2Sync} from 'node:crypto';
import {unzipSync,strFromU8} from 'fflate';
import {api} from '../server/api.mjs';
import {emailSubject, emailText} from '../server/email.mjs';
import {acceptStep} from '../server/admin-mfa.mjs';
import {configuredLimit} from '../server/api.mjs';
// The CSV download is a ZIP of CSV tables. Map each file name to its text without the BOM.
const csvZip=async response=>Object.fromEntries(Object.entries(unzipSync(new Uint8Array(await response.arrayBuffer())))
  .map(([name,bytes])=>[name,strFromU8(bytes).replace(/^\uFEFF/,'')]));

const token = 'a'.repeat(64);
const digest = value => createHash('sha256').update(value).digest('hex');
const password = 'local-fixture-only';
const user = {id:7, name:'Lead', email:'lead@example.invalid', workspace:'mobile', role:'admin',
  blocked:0, pending:0, salt:'fixture', password:pbkdf2Sync(password,'fixture',100000,32,'sha256').toString('hex')};
const ticket = {id:3, status:'Open', version:4};
// A v3 password hash chains six 100,000-iteration PBKDF2 passes.
const v3Hash = (secret,salt) => {
  let bits=Buffer.from(secret);
  for(let round=0;round<6;round++)bits=pbkdf2Sync(bits,salt+':'+round,100000,32,'sha256');
  return bits.toString('hex');
};

// Stub storage responses at the handler boundary. verify-api exercises the actual SQL and buckets.
function handler({session=user, read, rows, write, batch, bucket, env={}, ctx}={}) {
  const calls=[];
  function execute(kind, query, args, answer) {
    calls.push({kind,query,args});
    if(kind==='first' && query.startsWith('SELECT ') && query.includes('FROM sessions s JOIN users u ON u.id=s.user_id'))return session;
    if(kind==='first' && query.startsWith('INSERT INTO attempts')) return answer?.(query,args) ?? {total:1,expires:Date.now()+600000};
    return answer?.(query,args);
  }
  const DB={
    prepare:query=>({bind:(...args)=>({
      query,args,
      first:()=>execute('first',query,args,read),
      all:()=>({results:execute('all',query,args,rows)??[]}),
      run:()=>({meta:{changes:execute('run',query,args,write)??1}}),
    })}),
    batch:commands=>{
      calls.push({kind:'batch',commands});
      return batch?.(commands)??commands.map(()=>({meta:{changes:1}}));
    },
  };
  const environment={DB,BUCKET:bucket,TRUSTED_FRONTEND_ORIGIN:'https://frontend.test',...env};
  async function request(route,{method='GET',body,headers={},authenticated=true}={}) {
    return api(new Request('https://tracker.test/api/v2/'+route,{
      method,body:body===undefined?undefined:JSON.stringify(body),
      headers:{...(authenticated?{Authorization:'Bearer '+token}:{}),...headers},
    }),environment,ctx);
  }
  const raw=(route,init)=>api(new Request('https://tracker.test/api/v2/'+route,init),environment);
  return {request,calls,raw};
}

test('writes accept same-origin and the configured frontend, and reject unrelated origins before touching storage',async()=>{
  for(const origin of ['https://tracker.test','https://frontend.test','https://unrelated.test']){
    const {request,calls}=handler();
    const response=await request('logout',{method:'POST',headers:{origin}});
    if(origin==='https://unrelated.test'){
      assert.equal(response.status,403);assert.deepEqual(calls,[]);
    }else{
      assert.equal(response.status,200);assert.match(response.headers.get('Set-Cookie'),/Max-Age=0/);
      assert.equal(calls.find(c=>c.kind==='batch').commands[0].args[0],digest(token));
    }
  }
});

test('anonymous sessions return public workspace metadata and password policy; bearer scope mismatch and invalid codes stop requests early',async()=>{
  const {request,calls}=handler({rows:()=>[{accessStatus:403}],read:(query,[code])=>code==='mobile' && query.includes('FROM workspace_codes c')?{workspace:'mobile',code:'mobile',name:'Mobile QA'}:undefined});
  assert.deepEqual(await (await request('session?workspace=mobile',{authenticated:false})).json(),{
    user:null,workspace:{code:'mobile',name:'Mobile QA',videoMiB:20},reporterPasswordSetup:true,requestEmailVerification:true,
    passwordPolicy:{minLength:10,requireUpper:false,requireLower:false,requireNumber:false,requireSymbol:false},
    build:{commit:null,builtAt:null},
  });
  assert.equal((await request('session?workspace=bad%20code')).status,400);
  assert.equal(calls.length,2);
  assert.equal((await request('issues?workspace=other')).status,403);
  assert.equal(calls.length,3);
});

test('a signed-in project page loads settings, unread Knowledge notifications and fixes in one batch without credential material',async()=>{
  const summary=[{day:'2026-11-02',count:2}];
  const {raw,calls}=handler({
    read:q=>q.includes('FROM workspace_codes c')?{workspace:'mobile',code:'mobile-qa',name:'Mobile QA'}:null,
    batch:()=>[{results:[{videoMiB:12,requireReporterVerification:1}]},{results:[{handoff_rule:1}]},{results:[{unread:3}]},
      {results:[{video_mib:24}]},{results:[{firstAdmin:user.id,request:null}]},{results:summary}],
  });
  const response=await raw('session?workspace=mobile-qa&includeFixSummary=1',{headers:{cookie:'it_session_mobile='+token}});
  const session=await response.json();
  assert.equal(response.status,200);
  assert.equal(session.user.email,user.email);
  assert.deepEqual(session.workspace,{code:'mobile-qa',name:'Mobile QA',videoMiB:12,feedbackVideoMiB:24,handoffRule:true,assigneeRule:true,reporterRule:true});
  assert.deepEqual(session.fixSummary,summary);
  assert.equal(session.knowledgeUnread,3);
  assert.equal(session.firstAdmin,true);
  assert.equal(Object.hasOwn(session,'adminHandover'),false);
  assert.deepEqual(calls.map(c=>c.kind),['first','first','batch']);
  assert.doesNotMatch(calls[1].query,/u\.(?:\*|password|salt|verification_hash)/);
  assert.doesNotMatch(calls[1].query,/api_tokens/);
  assert.deepEqual(calls[2].commands.map(c=>c.args),[['mobile'],['mobile'],[user.id,'mobile'],['issue-tracker'],['mobile','mobile',user.id,'mobile'],[user.id]]);
});

test('one bearer lookup checks both stores without reading email or credential secrets',async()=>{
  const {request,calls}=handler({session:{...user,namedToken:1}});
  assert.equal((await request('assignees')).status,200);
  const credentials=calls.filter(call=>call.kind==='first');
  assert.equal(credentials.length,1);
  assert.match(credentials[0].query,/FROM sessions .*UNION ALL .*FROM api_tokens /s);
  assert.doesNotMatch(credentials[0].query,/u\.(?:\*|password|salt|verification_hash|email)/);
});

test('draft analysis uses the configured project work areas for both the schema and the response',async t=>{
  const workAreas=['General','Pump installation'];
  const {request}=handler({env:{OPENAI_API_KEY:'fixture'},read:q=>q.includes('FROM workspace_work_areas')
    ?{project_type:'Factory setup',work_areas:JSON.stringify(workAreas),revision:2}:undefined});
  let area='Database';
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.deepEqual(JSON.parse(options.body).response_format.json_schema.schema.properties.area.enum,workAreas);
    return Response.json({choices:[{message:{content:JSON.stringify({area,priority:'Medium'})}}]});
  });
  const analyze=()=>request('issues/analyze',{method:'POST',body:{title:'Pump failure',description:'Pump leaks'}});
  assert.equal((await analyze()).status,503);
  area=workAreas[1];assert.deepEqual(await (await analyze()).json(),{area,priority:'Medium'});
});

test('draft analysis checks access and input before calling the provider, and validates both choices',async t=>{
  const {request}=handler({env:{OPENAI_API_KEY:'fixture'}});
  const route='issues/analyze?workspace=mobile', body={title:'Save fails',description:'Database is read-only.'};
  let reply={area:'Database',priority:'High'};
  const provider=t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://api.openai.com/v1/chat/completions');
    assert.equal(options.headers.Authorization,'Bearer fixture');
    const payload=JSON.parse(options.body);
    assert.deepEqual(JSON.parse(payload.messages.at(-1).content),body);
    return Response.json({choices:[{message:{content:JSON.stringify(reply)}}]});
  });
  assert.equal((await request(route,{method:'POST',body,authenticated:false})).status,401);
  assert.equal((await request(route,{method:'POST',body:{...body,description:''}})).status,400);
  assert.equal((await handler().request(route,{method:'POST',body})).status,503);
  assert.equal(provider.mock.callCount(),0);
  const valid=await request(route,{method:'POST',body:{...body,assignee:'Private name'}});
  assert.equal(valid.status,200);assert.deepEqual(await valid.json(),reply);
  reply={area:'invented module',priority:'High'};
  assert.equal((await request(route,{method:'POST',body})).status,503);
  reply={area:'Database',priority:'Urgent'};
  assert.equal((await request(route,{method:'POST',body})).status,503);
  assert.equal(provider.mock.callCount(),3);
});

test('draft analysis has daily project and site budgets and sends only the opening of a long description',async t=>{
  const exhausted=new Set();
  const {request}=handler({env:{OPENAI_API_KEY:'fixture'},read:(query,args)=>query.startsWith('INSERT INTO attempts')
    ?{total:exhausted.has(args[0])?1e6:1,expires:Date.now()+86400000}:undefined});
  const sent=[];
  const provider=t.mock.method(globalThis,'fetch',async(_url,options)=>{
    sent.push(JSON.parse(JSON.parse(options.body).messages.at(-1).content));
    return Response.json({choices:[{message:{content:JSON.stringify({area:'General',priority:'Low'})}}]});
  });
  const route='issues/analyze?workspace=mobile', body={title:'Long log',description:'界'.repeat(12000)};
  assert.equal((await request(route,{method:'POST',body})).status,200);
  assert.equal(sent[0].description,'界'.repeat(4000));
  for(const [bucket,message] of [['ai-project:mobile',/This project has used today’s AI allowance/],['ai-site',/today’s limit for this site/]]){
    exhausted.clear();exhausted.add(digest(bucket));
    const refused=await request(route,{method:'POST',body});
    assert.equal(refused.status,429);assert.match((await refused.json()).error,message);
  }
  assert.equal(provider.mock.callCount(),1);
});

test('login throttle stops the request before authenticating or issuing a session',async()=>{
  const {request,calls}=handler({read:()=>({total:61})});
  const response=await request('login?workspace=mobile',{method:'POST',body:{identity:user.email,password},authenticated:false});
  assert.equal(response.status,429);assert.match((await response.json()).error,/ten minutes/);
  assert.equal(calls.at(-1).query.startsWith('INSERT INTO attempts'),true);
  assert.ok(!calls.some(c=>c.query.includes('FROM users')));
});

function signIn(account,changes=1) {
  return handler({read:query=>query.includes('attempts')?{total:1}:account,write:()=>changes});
}
const credentials={identity:user.email,password,admin:true};
for(const [label,account,body,status] of [
  ['unknown account',null,credentials,401],['incorrect password',user,{...credentials,password:'wrong'},401],
  ['blocked account',{...user,blocked:1},credentials,401],['pending membership',{...user,pending:1},credentials,403],
  ['reporter at the admin login',{...user,role:'reporter'},credentials,401],
]){
  test('no session is issued for '+label,async()=>{
    const {request,calls}=signIn(account);
    const response=await request('login?workspace=mobile',{method:'POST',body,authenticated:false});
    assert.equal(response.status,status);assert.equal(response.headers.get('Set-Cookie'),null);
    assert.ok(!calls.some(c=>c.kind==='run'));
  });
}

test('a password reset racing a valid login prevents the stale credentials from opening a session',async()=>{
  const {request}=signIn(user,0);
  const response=await request('login?workspace=mobile',{method:'POST',body:credentials,authenticated:false});
  assert.equal(response.status,401);
  assert.equal(response.headers.get('Set-Cookie'),null);
  assert.ok(!('access_token' in await response.json()));
});

test('a tab login issues a secure API-path browser cookie and never returns a bearer token',async()=>{
  const {request,calls}=signIn(user);
  const response=await request('browser/login?workspace=mobile',{method:'POST',body:credentials,authenticated:false});
  assert.equal(response.status,200);
  const cookies=response.headers.getSetCookie();
  assert.ok(!cookies.some(v=>v.startsWith('it_session')));
  const session=cookies.find(v=>v.startsWith('it_account_'));
  assert.match(session,/^it_account_7=([a-f0-9]{64}); Path=\/api; HttpOnly; SameSite=Lax; Secure; Max-Age=604800$/);
  const [hash,,kind]=calls.find(c=>c.query?.startsWith('INSERT INTO sessions')).args;
  assert.equal(kind,'browser');
  assert.equal(hash,digest(session.split(';')[0].split('=')[1]));
  const data=await response.json();
  assert.equal(data.user.id,user.id);
  assert.equal(data.access_token,undefined);
  assert.equal((await request('browser/login?workspace=mobile',{method:'POST',body:{...credentials,api:true},authenticated:false})).status,400);
});

for(const isAPI of [true,false]){
  test(isAPI?'API tokens expire after one day and are returned without a cookie':'browser sessions last seven days and use the project-specific secure cookie',async()=>{
    const {request,calls}=signIn(user);
    const before=Date.now(),duration=(isAPI?1:7)*86400000;
    const response=await request('login?workspace=mobile',{method:'POST',body:{...credentials,api:isAPI},authenticated:false});
    assert.equal(response.status,200);
    const data=await response.json(),cookies=response.headers.getSetCookie();
    const cookie=cookies.find(value=>value.startsWith('it_session'))??null;
    assert.deepEqual(Object.keys(data.user).sort(),['blocked','email','id','locale','name','pending','role','workspace']);
    assert.equal(data.user.locale,null);
    const [hashed,expires,kind]=calls.find(c=>c.query?.startsWith('INSERT INTO sessions')).args;
    assert.ok(expires>=before+duration && expires<=Date.now()+duration);
    assert.equal(kind,isAPI?'api':'browser');
    if(isAPI){assert.deepEqual(cookies,[]);assert.equal(data.expires_in,86400);assert.equal(hashed,digest(data.access_token));}
    else{
      assert.match(cookie,/^it_session_mobile=([a-f0-9]{64}); Path=\/; HttpOnly; SameSite=Lax; Secure; Max-Age=604800$/);
      // The browser is remembered for this account, so a later guessing run cannot lock it out.
      const device=cookies.find(value=>value.startsWith('it_device='));
      assert.match(device,/^it_device=([a-f0-9]{64}); Path=\/api; HttpOnly; SameSite=Lax; Secure; Max-Age=7776000$/);
      const remembered=calls.find(c=>c.query?.startsWith('INSERT INTO attempts(bucket,total,expires) VALUES(?,1,?)'));
      assert.equal(remembered.args[0],digest('auth-device:'+user.id+':'+device.split(';')[0].split('=')[1]));
      assert.ok(!('access_token' in data));assert.equal(hashed,digest(cookie.split(';')[0].split('=')[1]));
    }
  });
}

test('named API access tokens are created only from a browser session and store only a digest',async()=>{
  const createdId=31;
  const {request,raw,calls}=handler({read:query=>query.startsWith('INSERT INTO api_tokens')?{id:createdId}:undefined});
  assert.equal((await request('tokens')).status,403);
  const cookie='it_session_mobile='+token;
  const create=await raw('tokens?workspace=mobile',{method:'POST',headers:{cookie,origin:'https://tracker.test','Content-Type':'application/json'},
    body:JSON.stringify({name:'Release assistant',validity_days:30})});
  assert.equal(create.status,201);
  const body=await create.json();
  assert.equal(body.id,createdId);assert.equal(body.name,'Release assistant');assert.equal(body.access_token.length,64);
  assert.ok(body.expires>=body.created+30*86400000-10 && body.expires<=body.created+30*86400000+10);
  const insert=calls.find(call=>call.query?.startsWith('INSERT INTO api_tokens'));
  assert.match(insert.query,/kind='browser'/);
  assert.match(insert.query,/expires>unixepoch\('subsec'\)\*1000/);
  assert.match(insert.query,/blocked=0 AND .*pending=0/);
  assert.deepEqual(insert.args.slice(0,2),[user.id,'Release assistant']);
  assert.equal(insert.args[2],digest(body.access_token));assert.notEqual(insert.args[2],body.access_token);
  assert.equal(insert.args.at(-1),20);
  const removed=await raw('tokens/'+createdId+'?workspace=mobile',{method:'DELETE',headers:{cookie,origin:'https://tracker.test'}});
  assert.equal(removed.status,200);
  const deletion=calls.find(call=>call.query?.startsWith('DELETE FROM api_tokens WHERE id='));
  assert.deepEqual(deletion.args,[String(createdId),user.id]);
});

test('named token expiry input requires one supported method and a future bounded date',async()=>{
  const {raw}=handler();
  const headers={cookie:'it_session_mobile='+token,origin:'https://tracker.test','Content-Type':'application/json'};
  const create=body=>raw('tokens?workspace=mobile',{method:'POST',headers,body:JSON.stringify({name:'Assistant',...body})});
  for(const body of [{},{validity_days:0},{validity_days:366},{expiry_date:'not-a-date'},
    {validity_days:7,expiry_date:'2030-01-01'},{expiry_date:'2000-01-01'}]){
    assert.equal((await create(body)).status,400);
  }
});

test('account settings accept supported locales, clear browser-default preference, and reject unknown locales',async()=>{
  const {request,calls}=handler();
  const saved=await request('account/settings',{method:'PATCH',body:{locale:'ja'}});
  assert.equal(saved.status,200);
  assert.equal((await saved.json()).user.locale,'ja');
  assert.deepEqual(calls.find(c=>c.query?.startsWith('UPDATE users SET locale')).args,['ja',user.id,user.workspace]);

  const automatic=await request('account/settings',{method:'PATCH',body:{locale:null}});
  assert.equal(automatic.status,200);
  assert.equal((await automatic.json()).user.locale,null);
  assert.equal((await request('account/settings',{method:'PATCH',body:{locale:'xx'}})).status,400);
});

test('user administration rejects invalid state, self-blocking, and a request that has already been approved',async()=>{
  const {request,calls}=handler({write:()=>0});
  const update=(id,body)=>request('users/'+id,{method:'PATCH',body});
  assert.equal((await update(8,{blocked:'yes'})).status,400);
  assert.equal((await update(user.id,{blocked:true})).status,400);
  assert.equal((await update(user.id,{password:'replacement-password'})).status,400);
  assert.equal((await update(8,{approve:true})).status,404);
  assert.ok(!calls.some(c=>c.kind==='batch'));
});

test('project administrators reset member passwords with a fresh hash and revoke every target session',async()=>{
  const replacement=' replacement password ';
  const {request,calls}=handler();
  const response=await request('users/8',{method:'PATCH',body:{password:replacement}});
  assert.equal(response.status,200);
  const [update,revoke]=calls.find(c=>c.kind==='batch').commands;
  assert.match(update.query,/UPDATE users SET password=\?,salt=\? WHERE id=\? AND workspace=\? AND role IN \('reporter','admin'\).*EXISTS \(SELECT 1 FROM sessions/s);
  assert.match(update.query,/actor\.role='admin'/);
  // A peer administrator can never set the first administrator's password.
  assert.match(update.query,/AND id != \(SELECT id FROM users WHERE workspace=\? AND role='admin' ORDER BY first_admin DESC,id LIMIT 1\) AND EXISTS/);
  const [hash,salt,id,workspace,firstAdminWorkspace,sessionKey,actorId,,actorWorkspace]=update.args;
  assert.equal(salt.startsWith('v3:'),true);
  assert.equal(hash,v3Hash(replacement,salt));
  assert.deepEqual([id,workspace,firstAdminWorkspace],['8','mobile','mobile']);
  assert.deepEqual([sessionKey,actorId,actorWorkspace],[digest(token),user.id,'mobile']);
  assert.match(revoke.query,/DELETE FROM sessions WHERE user_id=\? AND changes\(\)=1/);
  assert.deepEqual(revoke.args,['8']);
});

test('member password resets enforce the workspace password policy',async()=>{
  const strict={passwordMinLength:14,passwordRequireUpper:1,passwordRequireLower:1,
    passwordRequireNumber:1,passwordRequireSymbol:1,storageMiB:null,videoMiB:20};
  const {request,calls}=handler({read:query=>query.includes('FROM workspace_limits WHERE workspace=?')?strict:undefined});
  const weak=await request('users/8',{method:'PATCH',body:{password:'replacementpassword'}});
  assert.equal(weak.status,400);assert.match((await weak.json()).error,/uppercase letter.*number.*symbol/i);
  assert.ok(!calls.some(call=>call.kind==='batch'));
  assert.equal((await request('users/8',{method:'PATCH',body:{password:'Replacement-Password-1!'}})).status,200);
  assert.ok(calls.some(call=>call.kind==='batch'));
});

test('project-admin policy updates cannot overwrite owner-managed limits on conflict',async()=>{
  const current={storageMiB:100,videoMiB:21,passwordMinLength:10,passwordRequireUpper:0,
    passwordRequireLower:0,passwordRequireNumber:0,passwordRequireSymbol:0};
  const {request,calls}=handler({read:query=>query.includes('FROM workspace_codes c')?{workspace:'mobile',code:'mobile',name:'Mobile'}
    :query.includes('FROM workspace_limits WHERE workspace=?')?current:undefined,
    batch:commands=>commands.map(c=>({meta:{changes:1},results:c.query.startsWith('SELECT name,coalesce')?[{name:'Mobile',code:'mobile'}]:[current]}))});
  const body={minLength:12,requireUpper:true,requireLower:true,requireNumber:true,requireSymbol:false};
  assert.equal((await request('workspaces/mobile/settings',{method:'PATCH',body})).status,200);
  const write=calls.find(call=>call.kind==='batch').commands[1];
  assert.match(write.query,/DO UPDATE SET password_min_length=excluded\.password_min_length/);
  assert.doesNotMatch(write.query,/DO UPDATE SET storage_mib=excluded\.storage_mib/);
  assert.deepEqual(write.args,['mobile',12,1,1,1,0]);
});

test('a password reset stops when the caller session is revoked before the guarded write',async()=>{
  const {request,calls}=handler({batch:commands=>commands.map(()=>({meta:{changes:0}}))});
  const response=await request('users/8',{method:'PATCH',body:{password:'replacement-password'}});
  assert.equal(response.status,409);
  assert.match((await response.json()).error,/access changed/i);
  const [update,revoke]=calls.find(c=>c.kind==='batch').commands;
  assert.match(update.query,/EXISTS \(SELECT 1 FROM sessions/);
  assert.match(revoke.query,/changes\(\)=1/);
  assert.ok(calls.some(c=>c.kind==='first' && c.query.startsWith('SELECT 1 FROM sessions s JOIN users actor')));
});

test('an additional project administrator is told the first administrator manages their own password',async()=>{
  const {request}=handler({
    read:query=>query.startsWith('SELECT 1 FROM sessions s JOIN users actor')?{present:1}
      :query.startsWith('SELECT (SELECT id FROM users')?{id:8}:undefined,
    batch:commands=>commands.map(()=>({meta:{changes:0}}))});
  const response=await request('users/8',{method:'PATCH',body:{password:'replacement-password'}});
  assert.equal(response.status,403);
  assert.match((await response.json()).error,/first project administrator/i);
});

test('a delegated UAT administrator cannot reset the site owner, while the owner reset covers every UAT role',async()=>{
  const delegated={...user,workspace:'issue-tracker',role:'project-admin'};
  const denied=handler({session:delegated,
    read:query=>query.startsWith('SELECT 1 FROM sessions s JOIN users actor')?{present:1}:undefined,
    batch:commands=>commands.map(()=>({meta:{changes:0}}))});
  assert.equal((await denied.request('users/9',{method:'PATCH',body:{password:'replacement-password'}})).status,404);
  const delegatedUpdate=denied.calls.find(c=>c.kind==='batch').commands[0];
  assert.match(delegatedUpdate.query,/role IN \('reporter','project-admin','sub-admin'\)/);

  const owner=handler({session:{...user,workspace:'issue-tracker'}});
  assert.equal((await owner.request('users/9',{method:'PATCH',body:{password:'replacement-password'}})).status,200);
  assert.match(owner.calls.find(c=>c.kind==='batch').commands[0].query,/AND 1=1 AND blocked!=3 AND EXISTS/);
});

test('reporters can read the directory but cannot export statistics, administer accounts, or see storage totals',async()=>{
  const {request,calls}=handler({session:{...user,role:'reporter'}});
  for(const path of ['statistics','workspaces/mobile/members','admin/storage','workspaces/mobile/admins'])
    assert.equal((await request(path)).status,403);
  assert.equal((await request('users/8',{method:'PATCH',body:{password:'replacement-password'}})).status,403);
  assert.ok(calls.every(c=>c.kind==='first'));
  assert.equal((await request('users')).status,200);
  assert.match(calls.at(-1).query,/SELECT id,name,role FROM users WHERE workspace=\? AND pending=0 AND blocked=0/);
});

test('invalid reporter details and duplicate names or emails are reported without revealing the conflicting record',async()=>{
  const {request}=handler({env:{RESEND_API_KEY:'fixture',WORKSPACE_EMAIL_FROM:'tracker@example.invalid'},read:query=>{
    if(query.includes('FROM workspace_codes c'))return {workspace:'mobile',code:'mobile'};
    if(query.startsWith('SELECT') && query.includes('FROM workspace_limits'))return {requireReporterVerification:0};
    throw Error('UNIQUE constraint failed: users.email');
  }});
  const valid={name:'Reporter',email:'reporter@example.invalid',password};
  for(const fields of [{name:'qa@team'},{email:'not-an-email'},{password:'short'}]){
    assert.equal((await request('users',{method:'POST',body:{...valid,...fields}})).status,400);
  }
  const duplicate=await request('users',{method:'POST',body:valid});
  assert.equal(duplicate.status,409);assert.doesNotMatch((await duplicate.json()).error,/constraint|users\.email/i);
});

test('self-registration records a pending reporter with a hashed password, while an unknown project cannot accept requests',async()=>{
  let exists=false;
  const {request,calls}=handler({read:q=>q.includes('attempts')?{total:1}:q.startsWith('SELECT 1')?(exists?{present:1}:null)
    :q.includes('FROM workspace_limits')?{requireReporterVerification:0}:user});
  const body={name:'Applicant',email:'QA@EXAMPLE.INVALID',password};
  async function register(){return request('register?workspace=mobile',{method:'POST',authenticated:false,body});}
  assert.equal((await register()).status,404);
  exists=true;const pending=await register();
  assert.equal(pending.status,202);assert.equal(pending.headers.get('Set-Cookie'),null);
  assert.deepEqual(await pending.json(),{pending:true});
  const insert=calls.find(c=>c.query?.startsWith('INSERT INTO users'));
  const [name,email,hash,salt,role,,scope,approvalPending]=insert.args;
  assert.deepEqual([name,email,role,scope,approvalPending],['Applicant','qa@example.invalid','reporter','mobile',1]);
  assert.equal(hash,v3Hash(password,salt));
});

test('when a project requires verified email, a self-service request must confirm the mailbox before approval',async t=>{
  const mail={RESEND_API_KEY:'fixture',WORKSPACE_EMAIL_FROM:'tracker@example.invalid'};
  let duplicate=false;
  const reader=q=>q.includes('attempts')?{total:1}:q.startsWith('SELECT 1')?{present:1}
    :q.includes('FROM workspace_codes c')?{workspace:'mobile',code:'mobile-qa',name:'Mobile QA'}
    :q.startsWith('INSERT INTO users')?(duplicate?(()=>{throw Error('UNIQUE constraint failed: users.email');})():{id:41,email:'qa@example.invalid'}):undefined;
  const body={name:'Applicant',email:'QA@EXAMPLE.INVALID',password};
  const register=env=>handler({read:reader,env}).request('register?workspace=mobile',{method:'POST',authenticated:false,body});
  assert.equal((await register({})).status,503);
  const sent=[];
  t.mock.method(globalThis,'fetch',async(_url,options)=>{sent.push(JSON.parse(options.body));return Response.json({id:'fixture'});});
  const {request,calls}=handler({read:reader,env:mail});
  const accepted=await request('register?workspace=mobile',{method:'POST',authenticated:false,body});
  assert.equal(accepted.status,202);assert.deepEqual(await accepted.json(),{pending:true,verifyEmail:true});
  const insert=calls.find(c=>c.query?.startsWith('INSERT INTO users'));
  const [,,hash,,,,,pending,proofHash]=insert.args;
  // The requester chooses the password only after opening the link, so naming someone else's
  // address cannot give the requester a working sign-in to the account its owner confirms.
  assert.equal(pending,3);assert.equal(hash,'');assert.ok(!JSON.stringify(insert.args).includes(password));
  assert.equal(sent.length,1);assert.deepEqual(sent[0].to,['qa@example.invalid']);
  const link=new URL(sent[0].text.match(/https:\S+/)[0]);
  assert.equal(link.origin+link.pathname,'https://frontend.test/projects/mobile-qa/login');
  const [,id,proof]=/^verify-request=v1\.(\d+)\.([0-9a-f]{64})$/.exec(link.hash.slice(1));
  assert.equal(id,'41');assert.equal(proofHash,digest('reporter-request-v1:'+proof));
  assert.ok(calls.some(c=>c.query?.startsWith('INSERT INTO attempts')&&c.args[0]===digest('reporter-request-mailbox:qa@example.invalid')));
  // In the Worker the email is sent after the answer, so a new request answers as fast as a duplicate.
  // A message the provider refuses releases the request, so the name and email are free to try
  // again. One that may still have been sent (a timeout, 429 or 5xx) keeps it, so its link works.
  for(const [status,released] of [[422,true],[503,false]]){
    const deferred=[];
    t.mock.method(globalThis,'fetch',async()=>new Response(null,{status}));
    const later=handler({read:reader,env:mail,ctx:{waitUntil:promise=>deferred.push(promise)}});
    const quick=await later.request('register?workspace=mobile',{method:'POST',authenticated:false,body});
    assert.equal(quick.status,202);assert.equal(deferred.length,1);
    await Promise.all(deferred);
    const removal=later.calls.find(c=>c.query?.startsWith('DELETE FROM users WHERE id=? AND pending=? AND verification_hash=?'));
    assert.equal(Boolean(removal),released);
    if(removal)assert.deepEqual(removal.args.slice(0,2),[41,3]);
  }
  // An existing name or email gets the same answer and no email.
  duplicate=true;
  const repeated=await handler({read:reader,env:mail}).request('register?workspace=mobile',{method:'POST',authenticated:false,body});
  assert.equal(repeated.status,202);assert.deepEqual(await repeated.json(),{pending:true,verifyEmail:true});assert.equal(sent.length,1);
  // Confirming the link only queues the request for an administrator.
  const confirm=handler({read:reader,write:q=>q.startsWith('UPDATE users SET pending=1')?1:undefined});
  const chosen='mailbox-owner-choice';
  assert.equal((await confirm.request('register/verify?workspace=mobile',{method:'POST',authenticated:false,body:{request:'v1.41.'+proof}})).status,400);
  assert.equal((await confirm.request('register/verify?workspace=mobile',{method:'POST',authenticated:false,body:{request:'v1.41.'+proof,password:'short'}})).status,400);
  const confirmed=await confirm.request('register/verify?workspace=mobile',{method:'POST',authenticated:false,body:{request:'v1.41.'+proof,password:chosen}});
  assert.equal(confirmed.status,200);
  const update=confirm.calls.find(c=>c.query?.startsWith('UPDATE users SET password=?,salt=?,pending=1'));
  assert.match(update.query,/pending=\? AND blocked=0\s+AND role='reporter' AND verification_hash=\?/);
  const [hashed,salt]=update.args;
  assert.ok(salt.startsWith('v3:'));assert.equal(hashed,v3Hash(chosen,salt));
  assert.deepEqual(update.args.slice(2,6),['41','mobile',3,digest('reporter-request-v1:'+proof)]);
  const rejected=handler({read:reader,write:()=>0});
  for(const request of ['v1.41.'+proof,'v2.41.'+proof,'41.'+proof,42])
    assert.equal((await rejected.request('register/verify?workspace=mobile',{method:'POST',authenticated:false,body:{request,password:chosen}})).status,400);
  // Details that would be refused do not spend the address's allowance of emails.
  const invalid=handler({read:reader,env:mail});
  assert.equal((await invalid.request('register?workspace=mobile',{method:'POST',authenticated:false,body:{...body,name:'qa@team'}})).status,400);
  assert.ok(!invalid.calls.some(c=>c.query?.startsWith('INSERT INTO attempts')&&c.args[0]===digest('reporter-request-mailbox:qa@example.invalid')));
});

test('an invalid access-request proof does not spend any password hashing work',async t=>{
  const derive=t.mock.method(crypto.subtle,'deriveBits');
  const {request,calls}=handler({read:query=>query.startsWith('INSERT INTO attempts')?{total:1}:null,write:()=>0});
  const response=await request('register/verify?workspace=mobile',{method:'POST',authenticated:false,
    body:{request:'v1.41.'+'a'.repeat(64),password}});
  assert.equal(response.status,400);
  assert.match((await response.json()).error,/invalid or expired/);
  assert.equal(derive.mock.callCount(),0);
  assert.ok(!calls.some(call=>call.query?.startsWith('UPDATE users')));
});

test('workspace provisioning requires valid first-admin details, reserves UAT and maps a competing creation to 409',async()=>{
  const {request,calls}=handler({session:{...user,workspace:'issue-tracker'},batch:()=>{throw Error('UNIQUE constraint failed');}});
  const create=body=>request('workspaces',{method:'POST',body});
  assert.equal((await create({name:'Duplicate',code:'UAT'})).status,409);
  assert.equal((await create({name:'Mobile',code:'mobile'})).status,400);
  assert.ok(!calls.some(c=>c.kind==='batch'));
  const result=await create({name:'Mobile',code:'mobile',admin:{name:user.name,email:user.email,password}});
  assert.equal(result.status,409);
  const {commands}=calls.find(c=>c.kind==='batch');
  assert.equal(commands.length,4);
  assert.match(commands[3].query,/INSERT INTO workspace_work_areas/);
  assert.match(calls.at(-1).query,/WITH RECURSIVE suffix/);
  assert.deepEqual(calls.at(-1).args,['mobile']);
});

test('a project-admin cannot manage peers through owner routes and owner changes require a real project and valid password',async()=>{
  const sub=handler();
  assert.equal((await sub.request('workspaces/mobile/admins/9',{method:'PATCH',body:{blocked:true}})).status,403);
  let exists=false;
  const {request,calls}=handler({session:{...user,workspace:'issue-tracker'},read:()=>exists?{present:1}:null,
    batch:()=>[{meta:{changes:0}},{meta:{changes:0}}]});
  const reset=body=>request('workspaces/mobile/admins/9',{method:'PATCH',body});
  assert.equal((await reset({password})).status,404);
  exists=true;assert.equal((await reset({password:'short'})).status,400);
  assert.ok(!calls.some(c=>c.kind==='batch'));
  assert.equal((await reset({password})).status,404);
  assert.equal(calls.at(-1).commands.length,3);
});

test('a same-status resolution is a no-op, and a racing status save returns a conflict',async()=>{
  const {request,calls}=handler({read:()=>({...ticket,internalId:19,ref:'ticket',status:'Fixed'}),
    batch:()=>[{meta:{changes:0}},{meta:{changes:0}}]});
  const update=status=>request('issues/3',{method:'PATCH',body:{version:4,status}});
  assert.equal((await update('Fixed')).status,200);
  assert.ok(!calls.some(c=>c.kind==='batch'));
  const conflict=await update('Closed');
  assert.equal(conflict.status,409);assert.match((await conflict.json()).error,/latest version/);
});

test('ordinary documents download with an encoded filename, while image responses can be previewed',async()=>{
  const id='00000000-0000-4000-8000-000000000002';
  for(const type of ['application/octet-stream','image/jpeg']){
    const {request}=handler({read:()=>({id,size:3,name:"QA's (1).log",type}),bucket:{get:()=>({body:'abc'})}});
    const response=await request('files/'+id);
    assert.equal(response.status,200);assert.equal(await response.text(),'abc');
    assert.equal(response.headers.get('X-Content-Type-Options'),'nosniff');
    assert.equal(response.headers.get('Cache-Control'),'private, no-store');
    assert.equal(response.headers.get('Content-Disposition'),type==='image/jpeg'?null:"attachment; filename*=UTF-8''QA%27s%20%281%29.log");
  }
});

test('unknown API routes return a structured 404',async()=>{
  const {request}=handler();
  const response=await request('unknown-route');
  assert.equal(response.status,404);assert.deepEqual(await response.json(),{error:'Endpoint not found.'});
});

test('statistics sum groups by both status and priority and retain empty categories',async()=>{
  const groups=[{status:'New',priority:'High',n:2},{status:'Open',priority:'High',n:3},{status:'Open',priority:'Low',n:4}];
  const {request,calls}=handler({rows:()=>groups});
  const data=await (await request('statistics')).json();
  assert.deepEqual(data,{total:9,by_status:{Open:9,'In progress':0,'Needs clarification':0,Fixed:0,Closed:0},by_priority:{High:5,Medium:0,Low:4}});
  assert.deepEqual(calls.find(c=>c.kind==='all').args,['mobile']);
});

function exportBatch(project, groups) {
  return [{results:[{created:Date.now(),deadline:null,...project}]},{results:groups},{results:[{n:0}]},{results:[]}];
}

test('statistics list PR Raised in the saved workflow order before Fixed and Closed',async()=>{
  const statuses=['Open','In progress','PR Raised','Fixed','Closed'];
  const {request}=handler({
    read:q=>q.includes('FROM workspace_work_areas')?{statuses:JSON.stringify(statuses)}:undefined,
    batch:()=>exportBatch({code:'mobile',name:'Mobile'},[{status:'PR Raised',priority:'High',n:1}]),
  });
  const csv=await csvZip(await request('statistics?format=csv'));
  assert.deepEqual(csv['statistics.csv'].split('\r\n').slice(1,6).map(line=>line.split('"')[1]),statuses);
});

test('CSV quotes multiline project names and keeps formula-like names literal in Excel',async()=>{
  const project = {code:'mobile', name:'=QA, "東京"\r\nTeam'};
  const {request}=handler({batch:()=>exportBatch(project,[
    {status:'New',priority:'High',n:2},{status:'Open',priority:'High',n:3},
  ])});
  const response=await request('statistics?format=csv');
  assert.equal(response.status,200);
  assert.equal(response.headers.get('Content-Type'),'application/zip');
  const files=await csvZip(response);
  assert.deepEqual(Object.keys(files),['statistics.csv','outlook.csv']);
  assert.ok(files['outlook.csv'].includes(`"Project","'=QA, ""東京""\r\nTeam"\r\n"Project code","mobile"\r\n`));
  assert.ok(files['statistics.csv'].startsWith('"Status","High","Medium","Low","Total issues"\r\n"Open",5,0,0,5\r\n'));
  assert.ok(files['statistics.csv'].endsWith('"Closed",0,0,0,0\r\n"All issues",5,0,0,5\r\n'));
});

test('issue listing checks custom status filters and binds the logged-in workspace',async()=>{
  const {request,calls}=handler({rows:()=>[{accessStatus:200,workspace:'mobile',...ticket}],read:()=>({unknown:1})});
  assert.equal((await request('issues?status=missing')).status,400);
  assert.deepEqual(calls.at(-1).args,['["missing"]','mobile']);
  calls.length=0;
  assert.deepEqual(await (await request('issues?status=Open')).json(),{items:[ticket],nextBefore:null});
  assert.equal(calls.length,1);
  assert.equal(calls[0].kind,'all');
  assert.deepEqual(calls[0].args.slice(-2),['Open',501]);
});

test('the issue list is always one page of at most 500, and its cursor leads to the rest',async()=>{
  const rows=Array.from({length:501},(_,n)=>({accessStatus:200,...ticket,id:900-n}));
  const {request,calls}=handler({rows:()=>rows});
  const page=await (await request('issues')).json();
  assert.equal(page.items.length,500);assert.equal(page.nextBefore,401);
  assert.deepEqual(calls.at(-1).args.slice(-1),[501]);
  const small=await (await request('issues?limit=2')).json();
  assert.deepEqual([small.items.length,small.nextBefore],[2,899]);
  const last=handler({rows:()=>rows.slice(0,3)});
  const end=await (await last.request('issues?limit=500&before=40')).json();
  assert.deepEqual([end.items.length,end.nextBefore],[3,null]);
  assert.deepEqual(last.calls.at(-1).args.slice(-2),[40,501]);
  const refusing=handler({rows:()=>rows});
  for(const query of ['limit=501','limit=0','limit=1.5','limit=','limit=abc','before=0','before=-1','before=1.5','limit=10&before=x']){
    assert.equal((await refusing.request('issues?'+query)).status,400,query);
  }
  assert.ok(refusing.calls.every(c=>!c.query.includes('FROM issues i')));
});

test('invalid reports cannot allocate an issue number or store evidence',async()=>{
  const {request,calls}=handler();
  for(const fields of [{title:' '},{description:''},{priority:'Urgent'},{area:'x'.repeat(61)},{due_date:'2027-02-29'},{due_time:'24:00'},{assignee_id:false}]){
    const response=await request('issues',{method:'POST',body:{title:'Title',description:'Details',...fields}});
    assert.equal(response.status,400);
  }
  assert.ok(!calls.some(c=>c.kind==='batch'));
});

test('stale, invalid, unchanged and unexplained status updates do not append history',async()=>{
  const {request,calls}=handler({read:()=>({...ticket,internalId:19,ref:'ticket'})});
  for(const [status,version,expected] of [['Closed',3,409],['Missing',4,400],['Closed','4',400],['Fixed',4,400],['Open',4,200]]){
    const response=await request('issues/3',{method:'PATCH',body:{status,version}});
    assert.equal(response.status,expected);
    if(expected===200)assert.deepEqual(await response.json(),ticket);
  }
  assert.ok(!calls.some(c=>c.kind==='batch'));
});

test('missing attachment metadata avoids a bucket read; missing stored content returns a recoverable 404',async()=>{
  const id='00000000-0000-4000-8000-000000000001';
  for(const file of [null,{id,type:'image/png'}]){
    const reads=[];
    const {request}=handler({read:()=>file,bucket:{get:key=>{reads.push(key);return null;}}});
    const response=await request('files/'+id);
    assert.equal(response.status,404);assert.deepEqual(reads,file?[id]:[]);
    assert.match((await response.json()).error,file?/File unavailable/:/Attachment not found/);
  }
});

// Failed or repeated guesses are counted per client and per account, never only per proxy address.
async function ipBucket(headers, env) {
  const {request,calls}=handler({read:()=>({total:61}),env});
  await request('login?workspace=mobile',{method:'POST',body:{identity:user.email,password},authenticated:false,headers});
  return calls.find(c=>c.query.startsWith('INSERT INTO attempts')).args[0];
}

test('the connecting address limits sign-in unless a proxy proves it may name the client',async()=>{
  const connecting={'cf-connecting-ip':'198.51.100.1'};
  const named={...connecting,'x-client-ip':'203.0.113.5','x-proxy-secret':'proxy-secret'};
  const env={TRUSTED_PROXY_SECRET:'proxy-secret'};
  assert.equal(await ipBucket(named,{}),digest('auth-ip:198.51.100.1'));
  assert.equal(await ipBucket(named,env),digest('auth-ip:203.0.113.5'));
  // A forwarded IPv6 address counts as its /64 network, like a connecting one.
  assert.equal(await ipBucket({...named,'x-client-ip':'2001:DB8::1'},env),digest('auth-ip:2001:db8:0:0::/64'));
  assert.equal(await ipBucket({...named,'x-client-ip':'2001:db8::ffff:1'},env),digest('auth-ip:2001:db8:0:0::/64'));
  for(const headers of [{...named,'x-proxy-secret':'guess'},{...connecting,'x-client-ip':'203.0.113.5'},
    {...named,'x-proxy-secret':undefined},{...named,'x-client-ip':'not an address'}]){
    for(const key of Object.keys(headers)) if(headers[key]===undefined) delete headers[key];
    assert.equal(await ipBucket(headers,env),digest('auth-ip:198.51.100.1'));
  }
});

test('guesses are counted per identity and client, plus a looser ceiling for the identity as a whole',async()=>{
  const headers={'cf-connecting-ip':'198.51.100.1'};
  const identity='identity:mobile:lead@example.invalid', shared=digest('auth-account-all:'+identity);
  const {request,calls}=signIn(user);
  await request('login?workspace=mobile',{method:'POST',body:{...credentials,password:'wrong'},authenticated:false,headers});
  // The buckets are the same for an identity that names no account, so they reveal nothing about accounts.
  assert.deepEqual(calls.filter(c=>c.query?.startsWith('INSERT INTO attempts')).map(c=>c.args[0]),
    [digest('auth-ip:198.51.100.1'),digest('auth-account:'+identity+':198.51.100.1'),shared]);
  const nobody=signIn(null);
  await nobody.request('login?workspace=mobile',{method:'POST',body:{...credentials,password:'wrong'},authenticated:false,headers});
  assert.deepEqual(nobody.calls.filter(c=>c.query?.startsWith('INSERT INTO attempts')).map(c=>c.args[0]),
    [digest('auth-ip:198.51.100.1'),digest('auth-account:'+identity+':198.51.100.1'),shared]);
  const ceiling=handler({read:(query,args)=>query.startsWith('INSERT INTO attempts')
    ?{total:args[0]===shared?101:1,expires:Date.now()+600000}:user});
  const refused=await ceiling.request('login?workspace=mobile',{method:'POST',body:{...credentials,password:'wrong'},authenticated:false,headers});
  assert.equal(refused.status,429);assert.ok(!ceiling.calls.some(c=>c.query?.startsWith('INSERT INTO sessions')));
  // A correct password from a browser this account has not seen gets the same answer as a wrong guess.
  const saturated=(known,total=101)=>handler({read:(query,args)=>query.startsWith('INSERT INTO attempts')?{total:args[0]===shared?101:1,expires:Date.now()+600000}
    :query.startsWith('SELECT total FROM attempts')?{total}
    :query.startsWith('SELECT 1 FROM attempts')?(known.includes(args[0])?{present:1}:null):user});
  const unknownBrowser=saturated([],100);
  const unknown=await unknownBrowser.request('login?workspace=mobile',{method:'POST',body:credentials,authenticated:false,headers});
  // The refusal writes the shared counter exactly as a wrong guess does.
  assert.ok(unknownBrowser.calls.some(c=>c.query?.startsWith('INSERT INTO attempts')&&c.args[0]===shared));
  const tooMany={error:'Too many attempts. Try again in ten minutes.'};
  assert.equal(unknown.status,429);assert.deepEqual(await unknown.json(),tooMany);assert.deepEqual(await refused.json(),tooMany);
  assert.ok(Number(unknown.headers.get('Retry-After'))>0);assert.deepEqual(unknown.headers.getSetCookie(),[]);
  const device='d'.repeat(64), trusted=saturated([digest('auth-device:7:'+device)],100);
  const known=await trusted.request('login?workspace=mobile',{method:'POST',body:credentials,authenticated:false,headers:{...headers,cookie:'it_device='+device,'sec-fetch-site':'same-origin'}});
  assert.equal(known.status,200);
  // A successful sign-in leaves the shared failure count to expire.
  const cleared=trusted.calls.find(c=>c.query?.startsWith('DELETE FROM attempts WHERE bucket IN'));
  assert.ok(!cleared.args.includes(shared));
  assert.ok(cleared.args.includes(digest('auth-account:'+identity+':198.51.100.1')));
  assert.equal((await saturated([digest('auth-device:7:'+device)]).request('login?workspace=mobile',{method:'POST',body:credentials,authenticated:false,
    headers:{...headers,cookie:'it_device='+'e'.repeat(64),'sec-fetch-site':'same-origin'}})).status,429);
});

test('sign-in does the same hashing work for unknown, current and older accounts and upgrades a v2 hash',async t=>{
  const derive=t.mock.method(crypto.subtle,'deriveBits');
  const legacySalt='v2:fixture', legacy={...user,salt:legacySalt,password:pbkdf2Sync(password,legacySalt,100000,32,'sha256').toString('hex')};
  const current={...user,salt:'v3:fixture',password:v3Hash(password,'v3:fixture')};
  for(const account of [null,user,legacy,current]){
    derive.mock.resetCalls();
    await signIn(account).request('login?workspace=mobile',{method:'POST',body:{...credentials,password:'wrong-password'},authenticated:false});
    assert.equal(derive.mock.callCount(),7,'every sign-in spends seven PBKDF2 passes');
  }
  const {request,calls}=signIn(legacy);
  assert.equal((await request('login?workspace=mobile',{method:'POST',body:credentials,authenticated:false})).status,200);
  const upgrade=calls.find(c=>c.query?.startsWith('UPDATE users SET password=?,salt=?'));
  const [hash,salt,id,oldHash,oldSalt]=upgrade.args;
  // The new salt derives from the old one, so overlapping sign-ins compute the same replacement,
  // and each session insert accepts it.
  assert.equal(salt,'v3:fixture');assert.equal(hash,v3Hash(password,salt));
  assert.deepEqual([id,oldHash,oldSalt],[user.id,legacy.password,legacySalt]);
  const insert=calls.find(c=>c.query?.startsWith('INSERT INTO sessions'));
  assert.match(insert.query,/password IN \(\?,\?\)/);assert.deepEqual(insert.args.slice(8,10),[legacy.password,hash]);
  // A v1 hash is upgraded when the password has no surrounding spaces, which v1 would have trimmed.
  const v1=signIn(user);
  assert.equal((await v1.request('login?workspace=mobile',{method:'POST',body:credentials,authenticated:false})).status,200);
  assert.deepEqual(v1.calls.find(c=>c.query?.startsWith('UPDATE users SET password=?,salt=?')).args.slice(0,2),[v3Hash(password,'v3:fixture'),'v3:fixture']);
  const spaced=signIn(user);
  assert.equal((await spaced.request('login?workspace=mobile',{method:'POST',body:{...credentials,password:' '+password},authenticated:false})).status,200);
  assert.ok(!spaced.calls.some(c=>c.query?.startsWith('UPDATE users SET password')));
  const unchanged=signIn(current);
  assert.equal((await unchanged.request('login?workspace=mobile',{method:'POST',body:credentials,authenticated:false})).status,200);
  assert.ok(!unchanged.calls.some(c=>c.query?.startsWith('UPDATE users SET password')));
});

test('the first sign-in of a window clears expired access requests, and a failing sweep never blocks sign-in',async()=>{
  const {request,calls}=signIn(user);
  const earliest=Date.now()-30*86400000;
  assert.equal((await request('login?workspace=mobile',{method:'POST',body:credentials,authenticated:false})).status,200);
  const expiry=calls.filter(c=>c.kind==='batch').flatMap(c=>c.commands).find(c=>c.query.startsWith('DELETE FROM users'));
  assert.match(expiry.query,/blocked=0 AND role='reporter'\s+AND \(\(pending=1 AND created<=\?\) OR \(pending=3 AND created<=\?\)\)/);
  assert.ok(expiry.args[0]>=earliest && expiry.args[0]<=Date.now()-30*86400000);
  // Requests that never confirmed their mailbox expire with their 24-hour link.
  assert.ok(expiry.args[1]>=earliest+29*86400000 && expiry.args[1]<=Date.now()-86400000);
  const quiet=test.mock.method(console,'error',()=>{});
  const busy=handler({read:query=>query.includes('attempts')?{total:1}:user,batch:commands=>{
    if(commands[0].query.startsWith('DELETE FROM users')) throw Error('database busy');
    return commands.map(()=>({meta:{changes:1}}));
  }});
  assert.equal((await busy.request('login?workspace=mobile',{method:'POST',body:credentials,authenticated:false})).status,200);
  assert.equal(quiet.mock.callCount(),1);quiet.mock.restore();
});

test('an administrator can reject only a pending reporter request in their own project',async()=>{
  const {request,calls}=handler({write:()=>1});
  assert.equal((await request('users/9',{method:'DELETE'})).status,200);
  const removal=calls.find(c=>c.kind==='run');
  assert.match(removal.query,/^DELETE FROM users WHERE id=\? AND workspace=\? AND role='reporter' AND pending=1 AND EXISTS/);
  assert.deepEqual(removal.args,['9','mobile',digest(token),user.id,user.role,'mobile']);
  assert.equal((await handler({write:()=>0}).request('users/9',{method:'DELETE'})).status,404);
  const ordinary=handler({session:{...user,role:'reporter'}});
  assert.equal((await ordinary.request('users/9',{method:'DELETE'})).status,403);
  assert.ok(!ordinary.calls.some(c=>c.kind==='run'));
});

test('the setup key, and only the site owner workspace, can reset the owner password',async()=>{
  const key='setup-key-fixture',recover=(env,body,scope='')=>handler({env,write:()=>1,batch:()=>[{meta:{changes:1}},{meta:{changes:1}}]})
    .request('admin/recover'+scope,{method:'POST',authenticated:false,body});
  const env={ADMIN_SETUP_HASH:digest(key)};
  const body={identity:'owner',password:'a-new-password',setupKey:key};
  assert.equal((await recover(env,body)).status,200);
  assert.equal((await recover({ADMIN_SETUP_HASH:digest(key).toUpperCase()},body)).status,200);
  assert.equal((await recover({},body)).status,403);
  assert.equal((await recover(env,{...body,setupKey:'guess'})).status,403);
  assert.equal((await recover(env,body,'?workspace=mobile')).status,403);
  assert.equal((await recover(env,{...body,password:'short'})).status,400);
  const missing=handler({env,batch:()=>[{meta:{changes:0}},{meta:{changes:0}}]});
  assert.equal((await missing.request('admin/recover',{method:'POST',authenticated:false,body})).status,404);
  const update=missing.calls.filter(c=>c.kind==='batch').map(c=>c.commands).find(commands=>commands[0].query.startsWith('UPDATE users'));
  assert.match(update[0].query,/WHERE workspace=\? AND role='admin'/);
  assert.equal(update[0].args[2],'issue-tracker');
  assert.match(update[1].query,/^DELETE FROM sessions WHERE changes\(\)>0/);
});

test('statistics include custom statuses and skip unknown priorities',async()=>{
  const rows=[{status:'Archived',priority:'High',n:5},{status:'Open',priority:'Urgent',n:2},{status:'Open',priority:'Low',n:1}];
  const {request}=handler({batch:()=>exportBatch({code:'mobile',name:'Mobile'},rows),rows:()=>rows});
  assert.deepEqual(await (await request('statistics')).json(),
    {total:6,by_status:{Open:1,'In progress':0,'Needs clarification':0,Fixed:0,Closed:0,Archived:5},by_priority:{High:5,Medium:0,Low:1}});
  const csv=await request('statistics?format=csv');
  assert.equal(csv.status,200);assert.ok((await csvZip(csv))['statistics.csv'].includes('"Open",0,0,1,1\r\n'));
});

test('a comment sent with an unchanged status is refused instead of dropped',async()=>{
  const {request,calls}=handler({read:()=>({...ticket,internalId:19,ref:'ticket',status:'Fixed'})});
  const refused=await request('issues/3',{method:'PATCH',body:{version:4,status:'Fixed',comment:'Lost words'}});
  assert.equal(refused.status,400);assert.match((await refused.json()).error,/comments/);
  assert.equal((await request('issues/3',{method:'PATCH',body:{version:4,status:'Fixed',comment:'  '}})).status,200);
  assert.ok(!calls.some(c=>c.kind==='batch'));
});

test('overlapping large uploads wait their turn instead of exhausting memory',async()=>{
  const {raw}=handler();
  let started,release;
  const reading=new Promise(resolve=>started=resolve), gate=new Promise(resolve=>release=resolve);
  const options=body=>({method:'POST',duplex:'half',body,headers:{Authorization:'Bearer '+token,
    'Content-Type':'multipart/form-data; boundary=x','Content-Length':String(25*1024*1024)}});
  const first=raw('issues',options(new ReadableStream({async pull(controller){started();await gate;controller.close();}},{highWaterMark:0})));
  await reading; // The first upload now holds 25 MiB of the 48 MiB budget.
  const refused=await raw('issues',options(new ReadableStream()));
  assert.equal(refused.status,503);assert.ok(Number(refused.headers.get('Retry-After'))>0);
  release();
  assert.equal((await first).status,400);
  const next=await raw('issues',{method:'POST',body:'x',headers:{Authorization:'Bearer '+token,'Content-Type':'multipart/form-data; boundary=x'}});
  assert.equal(next.status,400);
});

test('deleting closes the issue with an automatic comment naming the person, for its reporter or an administrator only',async()=>{
  const read=()=>({...ticket,internalId:19,ref:'ticket',reporter_id:7,priority:'High'});
  const reporter={...user,id:7,role:'reporter',name:'Lee'};
  const remove=(account,version=4)=>{
    const {request,calls}=handler({session:account,read});
    return request('issues/3/delete',{method:'POST',body:{version}}).then(response=>({response,calls}));
  };
  const owner=await remove(reporter);
  assert.equal(owner.response.status,200);
  const [update,event]=owner.calls.find(c=>c.kind==='batch' && c.commands.length===2 && c.commands[0].query.startsWith('UPDATE issues')).commands;
  assert.match(update.query,/^UPDATE issues SET status='Closed',updated=\?,version=version\+1 WHERE id=\? AND workspace=\? AND version=\?/);
  assert.deepEqual([event.args[0],event.args[1],event.args[2],event.args[4],event.args[5],event.args[6]],
    [19,7,'Closed',5,'This issue does not need a fix because it was deleted by Lee.','deletion']);
  for(const role of ['admin','project-admin']) assert.equal((await remove({...user,id:9,role})).response.status,200);
  const stranger=await remove({...reporter,id:8});
  assert.equal(stranger.response.status,403);assert.ok(stranger.calls.every(c=>c.kind==='first'));
  const stale=await remove(reporter,3);
  assert.equal(stale.response.status,409);assert.ok(!stale.calls.some(c=>c.kind==='batch'));
});

test('outgoing email drops control, invisible and direction-changing characters but keeps line breaks',async t=>{
  assert.equal(emailSubject('Fixed issues · Mobile\r\nBcc: x@example.invalid\u202E'),'Fixed issues · MobileBcc: x@example.invalid');
  assert.equal(emailText('Project “A\u2066B\u200Bc”\nLink:\thttps://example.invalid\u0007'),'Project “ABc”\nLink:https://example.invalid');
  // Joiners that some scripts and emoji need are kept.
  assert.equal(emailText('می\u200Cخواهم 👩\u200D💻'),'می\u200Cخواهم 👩\u200D💻');
  const sent=[];
  t.mock.method(globalThis,'fetch',async(_url,options)=>{sent.push(JSON.parse(options.body));return Response.json({id:'fixture'});});
  const {deliverTrackerEmail}=await import('../server/email.mjs');
  await deliverTrackerEmail({RESEND_API_KEY:'k',WORKSPACE_EMAIL_FROM:'tracker@example.invalid'},{to:['a@example.invalid'],subject:'A\u202EB',text:'C\u202ED\nE'});
  assert.deepEqual([sent[0].subject,sent[0].text],['AB','CD\nE']);
});

test('account creation and outgoing mail require a single mailbox per recipient',async t=>{
  const {deliverTrackerEmail}=await import('../server/email.mjs');
  const send=t.mock.method(globalThis,'fetch',async()=>Response.json({id:'fixture'}));
  const mail={RESEND_API_KEY:'k',WORKSPACE_EMAIL_FROM:'tracker@example.invalid'};
  for(const email of ['one@example.invalid,two@example.invalid','qa\u202e@example.invalid','qa@example.invalid;other']){
    const {request,calls}=handler({read:q=>q.includes('FROM workspace_limits')?{requireReporterVerification:0}:undefined});
    const response=await request('users',{method:'POST',body:{name:'New member',email,password}});
    assert.equal(response.status,400);
    assert.ok(!calls.some(call=>call.query?.startsWith('INSERT INTO users')));
    const message={to:[email],subject:'Project',text:'Update'};
    assert.equal(await deliverTrackerEmail(mail,message),'rejected');
    assert.equal(await deliverTrackerEmail(mail,{...message,to:[user.email],cc:[email]}),'rejected');
    assert.equal(await deliverTrackerEmail(mail,{...message,to:[user.email],bcc:[email]}),'rejected');
  }
  assert.equal(send.mock.callCount(),0);
  assert.equal(await deliverTrackerEmail(mail,{to:['qa+notify@example.invalid'],cc:[user.email],subject:'Project',text:'Update'}),'sent');
  assert.equal(send.mock.callCount(),1);
});

test('a repeated or stale unblock changes nothing and never signs an active account out',async()=>{
  for(const route of ['users/8','workspaces/mobile/admins/8']){
    const owner=route.startsWith('workspaces')?{...user,workspace:'issue-tracker'}:user;
    const {request,calls}=handler({session:owner,read:q=>q.includes('FROM workspace_codes c')?{workspace:'mobile',code:'mobile',created:1}:q.startsWith('SELECT 1 FROM users')?{present:1}:undefined,
      batch:commands=>commands.map(()=>({meta:{changes:0}}))});
    const response=await request(route,{method:'PATCH',body:{blocked:false}});
    assert.ok([404,409].includes(response.status));
    const [update,...rest]=calls.find(c=>c.kind==='batch').commands;
    // The write requires the opposite state, and unblocking revokes nothing.
    assert.match(update.query,/blocked=\? AND|AND blocked=\?/);assert.equal(rest.length,0);
  }
  const {request,calls}=handler();
  assert.equal((await request('users/8',{method:'PATCH',body:{blocked:true}})).status,200);
  const [update,sessions,tokens]=calls.find(c=>c.kind==='batch').commands;
  assert.deepEqual(update.args.slice(0,4),[1,'8','mobile',0]);
  assert.match(sessions.query,/blocked=1\) AND changes\(\)=1/);assert.match(tokens.query,/blocked=1\)/);
});

test('releasing an earlier code rechecks the project original and current codes inside the delete',async()=>{
  const owner={...user,workspace:'issue-tracker'};
  const {request,calls}=handler({session:owner,read:q=>q.includes('FROM workspace_codes c')?{workspace:'proj',code:'gamma',created:1}:undefined});
  assert.equal((await request('workspaces/proj/codes/beta',{method:'DELETE'})).status,200);
  const removal=calls.find(c=>c.query?.startsWith('DELETE FROM workspace_codes'));
  assert.match(removal.query,/code NOT IN \(\s*SELECT code FROM workspaces WHERE code=workspace_codes\.workspace\s+UNION ALL SELECT current_code FROM workspaces/);
  assert.deepEqual(removal.args.slice(0,2),['beta','proj']);
});

test('a project review is written only while the requester and the project are still active',async t=>{
  t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:JSON.stringify({health:'h',progress:'p',recommendations:'r'})}}]}));
  const {request,calls}=handler({env:{OPENAI_API_KEY:'fixture'},read:q=>q.includes('attempts')?{total:1,expires:Date.now()+1000}
    :q.startsWith('INSERT INTO project_reviews')?{id:5}:q.startsWith('UPDATE project_reviews')?null:undefined,
    rows:()=>[],batch:()=>[{results:[{total:2}]},{results:[]},{results:[{name:'Mobile'}]}]});
  // The guard failed by the time the report was saved, so nothing is kept.
  assert.equal((await request('project-reviews',{method:'POST',body:{}})).status,409);
  for(const prefix of ['INSERT INTO project_reviews','UPDATE project_reviews SET report']){
    const write=calls.find(c=>c.query?.startsWith(prefix));
    assert.match(write.query,/EXISTS \(SELECT 1 FROM api_tokens c JOIN users actor|EXISTS \(SELECT 1 FROM sessions c JOIN users actor/);
    assert.match(write.query,/NOT EXISTS \(SELECT 1 FROM workspace_lifecycle WHERE workspace=\? AND delete_at IS NOT NULL\)/);
    assert.deepEqual(write.args.slice(-4),[digest(token),user.id,user.role,'mobile']);
  }
  assert.ok(calls.some(c=>c.query?.startsWith('DELETE FROM project_reviews WHERE id=? AND workspace=? AND report IS NULL')));
});

test('verification routes keep their own archived-project message',async()=>{
  const {request}=handler({read:q=>q.includes('FROM workspace_codes c')?{workspace:'mobile',code:'mobile',delete_at:Date.now()+1000}:{total:1}});
  const response=await request('register/verify?workspace=mobile',{method:'POST',authenticated:false,body:{request:'v1.1.'+'a'.repeat(64),password}});
  assert.equal(response.status,403);assert.deepEqual(await response.json(),{error:'This project is archived.'});
});

test('an authenticator code from a fast clock leaves the genuine current code usable, and no step is reused',()=>{
  // The previous sign-in used step 90. A device running ahead offers step 101, then another offers 100.
  let state={last:90,recent:0};
  const take=step=>{const next=acceptStep(state.last,state.recent,step);if(next)state=next;return Boolean(next);};
  assert.equal(take(101),true);assert.deepEqual(state,{last:101,recent:0});
  assert.equal(take(100),true);assert.deepEqual(state,{last:101,recent:1});
  for(const replay of [100,101])assert.equal(take(replay),false);
  assert.equal(take(99),true);assert.equal(take(99),false);
  assert.equal(take(98),false,'steps more than two behind the newest are refused');
  assert.equal(take(102),true);assert.deepEqual(state,{last:102,recent:3});
  assert.equal(take(100),false);
  // A long gap forgets the earlier steps, which are outside every code's window anyway.
  assert.deepEqual(acceptStep(102,3,10000),{last:10000,recent:0});
});

test('a numeric Worker setting keeps 0 as a real limit and falls back only when unset or invalid',()=>{
  for(const [value,expected] of [[undefined,2000],['',2000],['  ',2000],['0',0],[0,0],['150',150],['-1',2000],['1.5',2000],['many',2000]])
    assert.equal(configuredLimit(value,2000),expected,String(value));
});

test('AI_DAILY_REQUESTS=0 turns AI off before any allowance is spent, and statistics exports still complete',async t=>{
  const provider=t.mock.method(globalThis,'fetch',async()=>Response.json({}));
  const {request,calls}=handler({env:{OPENAI_API_KEY:'fixture',AI_DAILY_REQUESTS:'0'}});
  const analysis=await request('issues/analyze?workspace=mobile',{method:'POST',body:{title:'Save fails',description:'Details'}});
  assert.equal(analysis.status,503);assert.deepEqual(await analysis.json(),{error:'AI features are turned off for this site.'});
  assert.ok(!calls.some(c=>c.query?.startsWith('INSERT INTO attempts')&&c.args[0]===digest('issue-analyze:'+user.id)));
  assert.equal(provider.mock.callCount(),0);
});

test('maintenance takes notices and archiving first, up to 12 a tick, and always keeps slots for deletions',async()=>{
  const {maintainProjects}=await import('../server/project-lifecycle.mjs');
  for(const [noticeCount,deletionLimit] of [[0,16],[3,13],[12,4]]){
    const selects=[], processed=[];
    const notice=id=>({id,workspace:'p'+id,delete_at:null,warned_at:1,activity_at:1,check_at:1,name:'P',code:'p'+id});
    const deletion=id=>({id,workspace:'d'+id,delete_at:1,warned_at:1,activity_at:1,check_at:1,name:'D',code:'d'+id});
    const statement=(query,args=[])=>({query,args,
      bind:(...bound)=>statement(query,bound),
      all:async()=>{
        if(query.includes('FROM workspace_lifecycle l JOIN workspaces w')){
          selects.push(args);
          const [,purging,limit]=args;
          return {results:purging?Array.from({length:limit},(_,i)=>deletion(100+i)):Array.from({length:noticeCount},(_,i)=>notice(i+1))};
        }
        if(query.startsWith('DELETE FROM files'))processed.push(args[0]);
        return {results:[]};
      },
      run:async()=>{if(query.startsWith('UPDATE workspace_lifecycle SET delete_at=?1'))processed.push(args[1]);return {meta:{changes:1}};},
      first:async()=>null,
    });
    const env={DB:{prepare:query=>statement(query),batch:async commands=>commands.map(()=>({meta:{changes:1}}))},
      BUCKET:{list:async()=>({objects:[],truncated:false}),delete:async()=>{}}};
    await maintainProjects(env,1000);
    assert.deepEqual(selects.map(([,purging,limit])=>[purging,limit]),[[0,12],[1,deletionLimit]]);
    // Notices are processed before deletions.
    assert.deepEqual(processed.slice(0,noticeCount),Array.from({length:noticeCount},(_,i)=>i+1));
    assert.equal(processed.length,noticeCount+deletionLimit);
  }
});
