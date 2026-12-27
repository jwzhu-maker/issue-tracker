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

  const prefs=(mode,zone='Asia/Singapore',expected=200)=>json('PATCH','account/settings',
    {locale:null,issueMail:{mode,hour:9,zone}},bob.token,expected);
  await prefs('bad','UTC',400);
  await prefs('daily','invalid',400);
  const assigned=async (priority,key,expected=201)=>json('POST','issues',{title:'Mail test',description:'Only Bob',
    priority,assignee_id:bob.id,idempotency_key:key},lead.token,expected);
  // Urgent alerts remain independent of the project digest switch.
  assert.equal((await configure(-1)).dailyDigestsEnabled,false);
  assert.equal((await json('GET','session',undefined,bob.token)).dailyDigestsEnabled,false);
  const urgent=await assigned('High','urgent');
  await assigned('High','urgent',200);
  await assigned('Medium','normal');
  const alerts=()=>outbox.filter(m=>m.to.includes(bob.email)&&m.subject.startsWith('Assigned to you'));
  for(let n=0;n<100&&!alerts().length;n++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(alerts().length,1);
  assert.match(alerts()[0].text,/Mail test/);
  await configure(8);
  // Fix days armed for the project email are released once Bob chooses personal emails,
  // and later fix days are never armed for him, so the delivery job stops rescanning them.
  const bobBucket=day=>db.prepare('SELECT retry_at FROM reporter_fix_days WHERE reporter_id=? AND day=?').bind(bob.id,day).first();
  await event(third,50,'Open','status',Date.parse('2025-06-18T12:00Z'));
  await event(third,51,'Fixed','status',Date.parse('2025-06-18T12:00Z'));
  assert.notEqual((await bobBucket('2025-06-18')).retry_at,null);
  assert.deepEqual((await prefs('daily')).user.issueMail,{mode:'daily',hour:9,zone:'Asia/Singapore'});
  assert.equal((await bobBucket('2025-06-18')).retry_at,null);
  await event(third,52,'Open','status',Date.parse('2025-06-19T12:00Z'));
  await event(third,53,'Fixed','status',Date.parse('2025-06-19T12:00Z'));
  assert.equal((await bobBucket('2025-06-19')).retry_at,null);
  await assigned('High','quiet');
  await db.prepare("UPDATE issues SET assigned_at=?,due_date='2025-06-15' WHERE workspace=? AND number=?")
    .bind(noon,project,urgent.id).run();
  await db.prepare("UPDATE issues SET created=?,status='Fixed' WHERE id=?").bind(noon,third).run();
  await db.prepare("UPDATE events SET actor_id=? WHERE issue_id=? AND status='Fixed'").bind(bob.id,third).run();
  const digest=async (time,job='issue-mail')=>{
    const response=await call('test-maintenance',{headers:{'x-test-job':job,'x-test-time':String(time)}});
    assert.equal(response.status,200,await response.text());
  };
  const daily=()=>outbox.filter(m=>m.to.includes(bob.email)&&m.subject.startsWith('Daily issue summary'));
  // A refused digest is not retried for the rest of the day.
  const conflict=await account('digest-conflict','reporter');
  await db.prepare("UPDATE users SET digest_zone='Asia/Singapore' WHERE id=?").bind(conflict.id).run();
  await json('POST','issues',{title:'Conflict digest',description:'Refused by the provider',assignee_id:conflict.id},lead.token,201);
  const morning=Date.parse('2025-06-15T01:00Z');
  // A zone the runtime rejects, as an edited archive could carry, skips only its own account.
  await db.prepare(`INSERT INTO users(workspace,name,email,role,password,salt,created,digest_zone)
    VALUES(?,'digest-mars','mars@example.invalid','reporter','','',?,'Mars/Olympus')`).bind(project,noon).run();
  await configure(-1);
  // Both explicit daily and default hybrid accounts are due. Neither can bypass Off.
  await digest(morning-1);
  assert.equal(daily().length,0);
  await digest(morning);
  assert.equal(daily().length,0);
  assert.equal(await db.prepare('SELECT count(*) AS n FROM users WHERE workspace=? AND (digest_day IS NOT NULL OR digest_retry<>0)').bind(project).first('n'),0);
  assert.equal((await configure(8)).dailyDigestsEnabled,true);
  assert.deepEqual((await json('GET','session',undefined,bob.token)).user.issueMail,{mode:'daily',hour:9,zone:'Asia/Singapore'});
  const resumed=morning+300000;
  await Promise.all([digest(resumed,'api-digest'),digest(resumed)]);
  const schedule=await db.prepare("SELECT * FROM digest_schedule WHERE job='issue-mail'").first();
  assert.equal(schedule.slot,resumed);
  assert.ok(schedule.finished_at);
  await digest(morning-1);
  assert.equal((await db.prepare("SELECT slot FROM digest_schedule WHERE job='issue-mail'").first()).slot,resumed);
  await digest(morning+600001);
  assert.equal(daily().length,1);
  assert.equal(await db.prepare('SELECT digest_day FROM users WHERE id=?').bind(conflict.id).first('digest_day'),'2025-06-15');
  for(const label of ['Outstanding assignments (3)','Due today (1)','Assigned yesterday (1)','Reported yesterday (1)',
    'Fixed by you yesterday (1)','Awaiting your verification (1)','https://tracker.test/?issue='+urgent.id+'&workspace='+project])
    assert.ok(daily()[0].text.includes(label),daily()[0].text);
  for(const mail of [alerts()[0],daily()[0]]){
    for(const label of ['Digest project (reporter-digests)','Raised by digest-lead','View issue #'+urgent.id]){
      assert.ok(mail.text.includes(label),label);
      assert.ok(mail.html.includes(label),label);
    }
    assert.ok(mail.html.includes('?issue='+urgent.id+'&amp;workspace='+project+'"'));
  }
  assert.equal(alerts().length,1);
  await prefs('hybrid');
  await json('PATCH','issues/'+urgent.id,{version:1,status:'Fixed',comment:'Resolved'},lead.token);
  await json('PATCH','issues/'+urgent.id,{version:2,status:'Open'},lead.token);
  await prefs('instant');
  const plain=await json('POST','issues',{title:'Later assignment',description:'Triage'},lead.token,201);
  await json('PATCH','issues/'+plain.id+'/triage',{version:1,assignee_id:bob.id},lead.token);
  await json('PATCH','issues/'+plain.id+'/triage',{version:2,priority:'Low'},lead.token);
  for(let n=0;n<100&&alerts().length<2;n++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(alerts().length,2);
  assert.equal(outbox.filter(m=>m.to.includes(bob.email)&&m.subject.startsWith('Issue reopened')).length,1);
  // Nobody is alerted about an assignment or reopen they made themselves.
  const own=await json('POST','issues',{title:'My own task',description:'Self assigned',priority:'High',assignee_id:bob.id},bob.token,201);
  await json('PATCH','issues/'+own.id,{version:1,status:'Fixed',comment:'Done'},bob.token);
  await json('PATCH','issues/'+own.id,{version:2,status:'In progress'},bob.token);
  await new Promise(resolve=>setTimeout(resolve,100));
  assert.equal(alerts().length,2);
  assert.equal(outbox.filter(m=>m.to.includes(bob.email)&&m.subject.startsWith('Issue reopened')).length,1);
  await prefs('off');
  await assigned('High','off');

  await digest(morning+86400000);
  assert.equal(alerts().length,2);
  assert.equal(daily().length,1);
  // A fix count for an address the provider refuses is not sent again every ten minutes.
  const {id:refused}=await db.prepare(`INSERT INTO users(workspace,name,email,role,password,salt,created)
    VALUES(?,'Refused reporter','rejected-digest@example.invalid','reporter','','',1) RETURNING id`).bind(project).first();
  await db.prepare("INSERT INTO reporter_fix_days(reporter_id,day,fixed_count,retry_at) VALUES(?,'2025-06-01',2,0)").bind(refused).run();
  await tick(morning+86400000);
  assert.deepEqual(await db.prepare('SELECT retry_at,fixed_count,seen_count FROM reporter_fix_days WHERE reporter_id=?').bind(refused).first(),
    {retry_at:null,fixed_count:2,seen_count:0});
}
