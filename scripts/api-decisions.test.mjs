import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash, pbkdf2Sync} from 'node:crypto';
import {api} from '../server/api.mjs';

const token = 'a'.repeat(64);
const digest = value => createHash('sha256').update(value).digest('hex');
const password = 'local-fixture-only';
const user = {id:7, name:'Lead', email:'lead@example.invalid', workspace:'mobile', role:'admin',
  blocked:0, pending:0, salt:'fixture', password:pbkdf2Sync(password,'fixture',100000,32,'sha256').toString('hex')};
const ticket = {id:3, status:'Open', version:4};

// Stub storage responses at the handler boundary. verify-api exercises the actual SQL and buckets.
function handler({session=user, read, rows, write, batch, bucket}={}) {
  const calls=[];
  function execute(kind, query, args, answer) {
    calls.push({kind,query,args});
    if(kind==='first' && query.startsWith('SELECT u.* FROM sessions'))return session;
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
  async function request(route,{method='GET',body,headers={},authenticated=true}={}) {
    return api(new Request('https://tracker.test/api/v2/'+route,{
      method,body:body===undefined?undefined:JSON.stringify(body),
      headers:{...(authenticated?{Authorization:'Bearer '+token}:{}),...headers},
    }),{DB,BUCKET:bucket,TRUSTED_FRONTEND_ORIGIN:'https://frontend.test'});
  }
  return {request,calls};
}

test('writes accept same-origin and the configured frontend, and reject unrelated origins before touching storage',async()=>{
  for(const origin of ['https://tracker.test','https://frontend.test','https://unrelated.test']){
    const {request,calls}=handler();
    const response=await request('logout',{method:'POST',headers:{origin}});
    if(origin==='https://unrelated.test'){
      assert.equal(response.status,403);assert.deepEqual(calls,[]);
    }else{
      assert.equal(response.status,200);assert.match(response.headers.get('Set-Cookie'),/Max-Age=0/);
      assert.equal(calls.find(c=>c.kind==='run').args[0],digest(token));
    }
  }
});

test('anonymous sessions reveal no workspace; bearer scope mismatch and invalid codes stop requests early',async()=>{
  const {request,calls}=handler();
  assert.deepEqual(await (await request('session?workspace=mobile',{authenticated:false})).json(),{user:null,workspace:null});
  assert.equal((await request('session?workspace=bad%20code')).status,400);
  assert.equal(calls.length,0);
  assert.equal((await request('issues?workspace=other')).status,403);
  assert.equal(calls.length,1);
});

test('login throttle stops the request before authenticating or issuing a session',async()=>{
  const {request,calls}=handler({read:()=>({total:61})});
  const response=await request('login?workspace=mobile',{method:'POST',body:{identity:user.email,password},authenticated:false});
  assert.equal(response.status,429);assert.match((await response.json()).error,/ten minutes/);
  assert.equal(calls.length,1);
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

for(const isAPI of [true,false]){
  test(isAPI?'API tokens expire after one day and are returned without a cookie':'browser sessions last seven days and use the project-specific secure cookie',async()=>{
    const {request,calls}=signIn(user);
    const before=Date.now(),duration=(isAPI?1:7)*86400000;
    const response=await request('login?workspace=mobile',{method:'POST',body:{...credentials,api:isAPI},authenticated:false});
    assert.equal(response.status,200);
    const data=await response.json(),cookie=response.headers.get('Set-Cookie');
    assert.deepEqual(Object.keys(data.user).sort(),['blocked','email','id','name','pending','role','workspace']);
    const [hashed,expires]=calls.find(c=>c.query?.startsWith('INSERT INTO sessions')).args;
    assert.ok(expires>=before+duration && expires<=Date.now()+duration);
    if(isAPI){assert.equal(cookie,null);assert.equal(data.expires_in,86400);assert.equal(hashed,digest(data.access_token));}
    else{
      assert.match(cookie,/^it_session_mobile=([a-f0-9]{64}); Path=\/; HttpOnly; SameSite=Lax; Secure; Max-Age=604800$/);
      assert.ok(!('access_token' in data));assert.equal(hashed,digest(cookie.split(';')[0].split('=')[1]));
    }
  });
}

test('user administration rejects invalid state, self-blocking, and a request that has already been approved',async()=>{
  const {request,calls}=handler({write:()=>0});
  const update=(id,body)=>request('users/'+id,{method:'PATCH',body});
  assert.equal((await update(8,{blocked:'yes'})).status,400);
  assert.equal((await update(user.id,{blocked:true})).status,400);
  assert.equal((await update(8,{approve:true})).status,404);
  assert.ok(!calls.some(c=>c.kind==='batch'));
});

test('ordinary users cannot export statistics, manage users, or see storage totals',async()=>{
  const {request,calls}=handler({session:{...user,role:'reporter'}});
  for(const path of ['statistics','users','admin/storage','workspaces/mobile/admins'])
    assert.equal((await request(path)).status,403);
  assert.ok(calls.every(c=>c.kind==='first'));
});

test('invalid reporter details and duplicate names or emails are reported without revealing the conflicting record',async()=>{
  const {request}=handler({read:()=>{throw Error('UNIQUE constraint failed: users.email');}});
  const valid={name:'Reporter',email:'reporter@example.invalid',password};
  for(const fields of [{name:'qa@team'},{email:'not-an-email'},{password:'short'}]){
    assert.equal((await request('users',{method:'POST',body:{...valid,...fields}})).status,400);
  }
  const duplicate=await request('users',{method:'POST',body:valid});
  assert.equal(duplicate.status,409);assert.doesNotMatch((await duplicate.json()).error,/constraint|users\.email/i);
});

test('self-registration records a pending reporter with a hashed password, while an unknown project cannot accept requests',async()=>{
  let exists=false;
  const {request,calls}=handler({read:q=>q.includes('attempts')?{total:1}:q.startsWith('SELECT 1')?(exists?{present:1}:null):user});
  const body={name:'Applicant',email:'QA@EXAMPLE.INVALID',password};
  async function register(){return request('register?workspace=mobile',{method:'POST',authenticated:false,body});}
  assert.equal((await register()).status,404);
  exists=true;const pending=await register();
  assert.equal(pending.status,202);assert.equal(pending.headers.get('Set-Cookie'),null);
  assert.deepEqual(await pending.json(),{pending:true});
  const insert=calls.find(c=>c.query?.startsWith('INSERT INTO users'));
  const [name,email,hash,salt,role,,scope,approvalPending]=insert.args;
  assert.deepEqual([name,email,role,scope,approvalPending],['Applicant','qa@example.invalid','reporter','mobile',1]);
  assert.equal(hash,pbkdf2Sync(password,salt,100000,32,'sha256').toString('hex'));
});

test('workspace provisioning requires valid first-admin details, reserves UAT and maps a competing creation to 409',async()=>{
  const {request,calls}=handler({session:{...user,workspace:'uat'},batch:()=>{throw Error('UNIQUE constraint failed');}});
  const create=body=>request('workspaces',{method:'POST',body});
  assert.equal((await create({name:'Duplicate',code:'UAT'})).status,409);
  assert.equal((await create({name:'Mobile',code:'mobile'})).status,400);
  assert.ok(!calls.some(c=>c.kind==='batch'));
  const result=await create({name:'Mobile',code:'mobile',admin:{name:user.name,email:user.email,password}});
  assert.equal(result.status,409);assert.equal(calls.at(-1).commands.length,2);
});

test('a project-admin cannot manage peers through owner routes and owner changes require a real project and valid password',async()=>{
  const sub=handler();
  assert.equal((await sub.request('workspaces/mobile/admins/9',{method:'PATCH',body:{blocked:true}})).status,403);
  let exists=false;
  const {request,calls}=handler({session:{...user,workspace:'uat'},read:()=>exists?{present:1}:null,
    batch:()=>[{meta:{changes:0}},{meta:{changes:0}}]});
  const reset=body=>request('workspaces/mobile/admins/9',{method:'PATCH',body});
  assert.equal((await reset({password})).status,404);
  exists=true;assert.equal((await reset({password:'short'})).status,400);
  assert.ok(!calls.some(c=>c.kind==='batch'));
  assert.equal((await reset({password})).status,404);
  assert.equal(calls.at(-1).commands.length,2);
});

test('a same-status resolution is a no-op, and a racing status save returns a conflict',async()=>{
  const {request,calls}=handler({read:q=>q.startsWith('SELECT i.id,i.ref')?{id:19,ref:'ticket'}:{...ticket,status:'Fixed'},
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
  assert.deepEqual(data,{total:9,by_status:{Open:9,'In progress':0,Fixed:0,Closed:0},by_priority:{High:5,Medium:0,Low:4}});
  assert.deepEqual(calls.find(c=>c.kind==='all').args,['mobile']);
});

test('CSV quotes multiline project names and keeps formula-like names literal in Excel',async()=>{
  const project = {code:'mobile', name:'=QA, "東京"\r\nTeam'};
  const {request}=handler({read:()=>project,rows:()=>[
    {status:'New',priority:'High',n:2},{status:'Open',priority:'High',n:3},
  ]});
  const response=await request('statistics?format=csv');
  assert.equal(response.status,200);
  const csv=await response.text();
  assert.ok(csv.includes(`"mobile","'=QA, ""東京""\r\nTeam",`));
  assert.ok(csv.includes('"Open","High",5\r\n'));
  assert.ok(csv.includes('"Closed","Low",0\r\n'));
});

test('issue listing checks the status filter before querying and binds the logged-in workspace',async()=>{
  const {request,calls}=handler({rows:()=>[ticket]});
  assert.equal((await request('issues?status=missing')).status,400);
  assert.ok(!calls.some(c=>c.kind==='all'));
  assert.deepEqual(await (await request('issues?status=Open')).json(),[ticket]);
  assert.deepEqual(calls.at(-1).args,['mobile','Open','Open']);
});

test('invalid reports cannot allocate an issue number or store evidence',async()=>{
  const {request,calls}=handler();
  for(const fields of [{title:' '},{description:''},{priority:'Urgent'},{area:'x'.repeat(61)}]){
    const response=await request('issues',{method:'POST',body:{title:'Title',description:'Details',...fields}});
    assert.equal(response.status,400);
  }
  assert.ok(!calls.some(c=>c.kind==='batch'));
});

test('stale, invalid, unchanged and unexplained status updates do not append history',async()=>{
  const {request,calls}=handler({read:q=>q.startsWith('SELECT i.id,i.ref')?{id:19,ref:'ticket'}:ticket});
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
