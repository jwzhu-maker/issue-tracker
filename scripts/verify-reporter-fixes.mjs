import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';

export async function verifyReporterFixes({db,call,json,outbox,attempts}){
  const project='reporter-digests', day='2025-06-14', noon=Date.parse(day+'T12:00Z');
  const route='workspaces/'+project+'/settings', query='?workspace='+project;
  await db.prepare('INSERT INTO workspaces(code,name,created) VALUES(?,?,?)').bind(project,'Digest project',noon).run();
  async function account(name,role){
    const email=name+'@example.invalid';
    const {id}=await db.prepare(`INSERT INTO users(workspace,name,email,role,password,salt,created)
      VALUES(?,?,?,?,'','',?) RETURNING id`).bind(project,name,email,role,noon).first();
    const token=randomBytes(32).toString('hex'), hash=createHash('sha256').update(token).digest('hex');
    await db.prepare("INSERT INTO sessions(token,user_id,expires,kind) VALUES(?,?,?,'browser')")
      .bind(hash,id,Date.now()+3600000).run();
    return {id,token,email,cookie:'it_session_'+project+'='+token};
  }
  const lead=await account('digest-lead','admin'), alice=await account('digest-alice','reporter'), bob=await account('digest-bob','reporter');
  const policy={minLength:10,requireUpper:false,requireLower:false,requireNumber:false,requireSymbol:false};
  const configure=(hour,actor=lead,code=200)=>json('PATCH',route,{...policy,reporterDigestHour:hour},actor.token,code);
  const summary=async u=>(await (await call('session'+query+'&includeFixSummary=1',{headers:{cookie:u.cookie}})).json()).fixSummary??[];
  const seen=(u,reporterId,days)=>call('reporter-fixes/seen'+query,{method:'POST',headers:{cookie:u.cookie,origin:'http://localhost','Content-Type':'application/json'},body:JSON.stringify({reporterId,days})});
  const tick=async time=>{
    const response=await call('test-maintenance',{headers:{'x-test-job':'reporter-fixes','x-test-time':String(time)}});
    assert.equal(response.status,200,await response.text());
  };
  const issue=async(user,title)=>{
    const result=await json('POST','issues',{title,description:'Verify reporter digests'},user.token,201);
    return (await db.prepare('SELECT id FROM issues WHERE workspace=? AND number=?').bind(project,result.id).first()).id;
  };
  const first=await issue(alice,'First report'), second=await issue(alice,'Second report'), third=await issue(bob,'Third report');
  const event=(id,version,status,kind='status',time=noon)=>db.prepare('INSERT INTO events(issue_id,actor_id,status,kind,created,version) VALUES(?,?,?,?,?,?)')
    .bind(id,lead.id,status,kind,time,version).run();
  const mails=()=>outbox.filter(m=>m.subject.startsWith('Fixed issues · Digest project'));
  assert.equal((await json('GET',route,undefined,lead.token)).reporterDigestHour,-1);
  assert.equal(await db.prepare('SELECT 1 FROM workspace_limits WHERE workspace=?').bind(project).first(),null);
  const dormant=await issue(alice,'Fix before choosing email');
  const today=Date.now(), todayDay=new Date(today).toISOString().slice(0,10);
  await event(dormant,2,'Fixed','status',today);
  const bucket=()=>db.prepare('SELECT fixed_count,retry_at FROM reporter_fix_days WHERE reporter_id=? AND day=?')
    .bind(alice.id,todayDay).first();
  assert.deepEqual(await bucket(),{fixed_count:1,retry_at:null});
  await tick(today+2*86400000);assert.equal(mails().length,0);
  await configure(8,bob,403);
  for(const invalid of [24,-2,1.5,null,'8'])await configure(invalid,lead,400);
  await configure(8);
  await json('PATCH',route,policy,lead.token);
  assert.equal((await json('GET',route,undefined,lead.token)).reporterDigestHour,8);
  assert.deepEqual(await bucket(),{fixed_count:1,retry_at:null});
  await event(second,20,'Fixed','status',today);
  await configure(9);
  assert.deepEqual(await bucket(),{fixed_count:2,retry_at:null});
  await tick(today+2*86400000);assert.equal(mails().length,0);
  await configure(8);
  await event(first,2,'Fixed');
  await event(first,3,'Fixed','comment');await event(first,4,'Fixed','evidence');
  await event(first,5,'Open');await event(first,6,'Fixed');await event(first,7,'Closed');
  const original=await summary(alice);
  const todayCount={day:todayDay,count:2};
  assert.deepEqual(original,[todayCount,{day,count:1}]);
  await event(second,2,'Fixed');await event(third,2,'Fixed');
  assert.deepEqual(await summary(lead),[]);
  assert.deepEqual(await summary(bob),[{day,count:1}]);
  assert.equal((await seen(bob,alice.id,original)).status,403);
  assert.equal((await seen(alice,alice.id,original)).status,200);
  assert.deepEqual(await summary(alice),[{day,count:2}]);
  await seen(alice,alice.id,[{day,count:2}]);
  assert.deepEqual(await summary(alice),[]);
  const sendAt=Date.parse('2025-06-15T08:00Z');
  await tick(sendAt-1);assert.equal(mails().length,0);
  await Promise.all([tick(sendAt),tick(sendAt)]);
  assert.equal(mails().length,1);
  await tick(sendAt+600000);await tick(sendAt+600001);
  assert.deepEqual(mails().map(m=>m.to).sort(),[[alice.email],[bob.email]]);
  assert.match(mails().find(m=>m.to[0]===alice.email).text,/2 issues you reported were fixed.*2025-06-14/);
  assert.equal(attempts.length,3);assert.ok(attempts[0]);assert.equal(new Set(attempts).size,1);
  // Turning email off cancels pending delivery while keeping the login counts.
  const next=noon+86400000;
  await event(first,8,'Open','status',next);await event(first,9,'Fixed','status',next);
  await configure(-1);
  await event(second,3,'Open','status',next);await event(second,4,'Fixed','status',next);
  await tick(sendAt+86400000);
  assert.equal(mails().length,2);
  assert.deepEqual(await summary(alice),[{day:'2025-06-15',count:2}]);
  await configure(8);
  await tick(sendAt+86400000);assert.equal(mails().length,2);
}
