import assert from 'node:assert/strict';
import test from 'node:test';
import {readdir,readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {sendIssueDigests,sendConfiguredPreview} from '../server/issue-mail.mjs';
import {generateReview} from '../server/project-reviews.mjs';
import {removeStaged} from '../server/live-restore.mjs';

// A D1-shaped wrapper over an in-memory SQLite database built from the real migrations.
async function database(){
  const db=new DatabaseSync(':memory:');
  for(const name of (await readdir('drizzle')).filter(n=>n.endsWith('.sql')).sort())
    db.exec((await readFile('drizzle/'+name,'utf8')).replaceAll('--> statement-breakpoint',''));
  const prepare=query=>{
    let args=[];
    const statement={
      bind(...values){args=values;return statement;},
      all:async()=>({results:db.prepare(query).all(...args)}),
      first:async column=>{const row=db.prepare(query).get(...args)??null;return column?row?.[column]??null:row;},
      run:async()=>({meta:{changes:Number(db.prepare(query).run(...args).changes)}}),
    };
    return statement;
  };
  return {raw:db,DB:{prepare}};
}

test('digests go to the accounts that have waited longest, not always the lowest IDs',async t=>{
  const {raw,DB}=await database();
  const now=Date.parse('2025-06-15T01:00Z');
  raw.prepare("INSERT INTO workspaces(code,name,created) VALUES('digest-order','Digest order',0)").run();
  raw.exec("INSERT INTO workspace_limits(workspace,reporter_digest_hour) VALUES('digest-order',0)");
  const ids=[];
  for(let n=1;n<=9;n++){
    // Eight accounts were served yesterday; the ninth, with the highest ID, has waited since June 10.
    const id=Number(raw.prepare(`INSERT INTO users(workspace,name,email,password,salt,role,created,digest_hour,digest_day)
      VALUES('digest-order',?,?,'','','reporter',0,0,?) RETURNING id`).get('Member '+n,'member'+n+'@example.invalid',n<9?'2025-06-14':'2025-06-10').id);
    raw.prepare(`INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,assignee_id,created,updated,version)
      VALUES('digest-order',?,?,?,'Open work','Medium','General','Open',?,?,0,0,1)`).run(n,'digest-order:'+n,'Task '+n,id,id);
    ids.push(id);
  }
  const sent=[];
  t.mock.method(globalThis,'fetch',async(_url,init)=>{sent.push(JSON.parse(init.body).to[0]);return Response.json({id:'fixture'});});
  await sendIssueDigests({DB,RESEND_API_KEY:'key',WORKSPACE_EMAIL_FROM:'tracker@example.invalid',TRUSTED_FRONTEND_ORIGIN:'https://tracker.test'},now);
  assert.equal(sent.length,8);
  assert.ok(sent.includes('member9@example.invalid'));
  assert.ok(!sent.includes('member8@example.invalid'));
});

test('a failed restore removes staged attachments in batches of 1000 and keeps the original error',async()=>{
  const calls=[];
  const keys=Array.from({length:2500},(_,n)=>'staged-'+n);
  await removeStaged({delete:async batch=>{calls.push(batch.length);}},keys);
  assert.deepEqual(calls,[1000,1000,500]);
  // A cleanup failure is left to the orphan sweeper instead of replacing the restore's own error.
  await assert.doesNotReject(removeStaged({delete:async()=>{throw Error('R2 unavailable');}},keys));
});

test('personal digests run on their own cron, apart from the other mail jobs',async()=>{
  const worker=await readFile('worker/index.ts','utf8'), config=await readFile('vite.config.ts','utf8');
  assert.match(config,/"4-59\/5 \* \* \* \*"/);
  const branch=cron=>worker.slice(worker.indexOf(`event.cron === "${cron}"`)).split('else ')[0];
  assert.match(branch('4-59/5 * * * *'),/issueDigests: \(\) => runDigestSchedule\(env, 'cron'\)/);
  assert.doesNotMatch(branch('3-59/5 * * * *'),/runDigestSchedule/);
});

test('a configured preview goes once to its active member without consuming the daily digest',async t=>{
  const {DB,raw}=await database();
  t.after(()=>raw.close());
  raw.exec(`INSERT INTO workspaces(code,name,created) VALUES('example','Example',0);
    INSERT INTO users(workspace,name,email,password,salt,role,created,digest_hour,id)
    VALUES('example','Reporter','member@example.invalid','','','reporter',0,9,1);
    INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,assignee_id,created,updated,version)
    VALUES('example',34,'example:34','Test issue','Open work','Medium','General','Open',1,1,0,0,1)`);
  const sent=[];
  t.mock.method(globalThis,'fetch',async(_url,init)=>{sent.push(JSON.parse(init.body));return Response.json({id:'fixture'});});
  const now=Date.now();
  const env={DB,RESEND_API_KEY:'key',WORKSPACE_EMAIL_FROM:'tracker@example.invalid',TRUSTED_FRONTEND_ORIGIN:'https://tracker.test',
    DIGEST_PREVIEW_ONCE:'example:1:'+now};
  await sendConfiguredPreview({...env,DIGEST_PREVIEW_ONCE:'example:1:'+(now-2)},now);
  assert.equal(sent.length,0);
  raw.exec("INSERT INTO workspace_limits(workspace,reporter_digest_hour) VALUES('example',0)");
  await sendConfiguredPreview(env,now+3600001);
  await sendConfiguredPreview({...env,DIGEST_PREVIEW_ONCE:'other:1:'+(now-1)},now);
  assert.equal(sent.length,0);
  await Promise.all([sendConfiguredPreview(env,now),sendConfiguredPreview(env,now)]);
  assert.equal(sent.length,1);
  assert.deepEqual(sent[0].to,['member@example.invalid']);
  assert.match(sent[0].subject,/^\[Test\] Daily issue summary/);
  assert.match(sent[0].html,/View issue #34/);
  assert.match(sent[0].text,/Raised by Reporter/);
  assert.equal(raw.prepare('SELECT digest_day FROM users').get().digest_day,null);
  assert.equal(raw.prepare("SELECT source FROM digest_schedule WHERE job='preview'").get().source,'sent');
});

// One project whose members each have an open assignment and a digest due.
async function digestProject(t,members){
  const {raw,DB}=await database();
  t.after(()=>raw.close());
  raw.exec(`INSERT INTO workspaces(code,name,created) VALUES('mail','Mail',0);
    INSERT INTO workspace_limits(workspace,reporter_digest_hour) VALUES('mail',0)`);
  for(let n=1;n<=members;n++){
    raw.prepare(`INSERT INTO users(id,workspace,name,email,password,salt,role,created,digest_hour)
      VALUES(?,'mail',?,?,'','','reporter',0,0)`).run(n,'Member '+n,'member'+n+'@example.invalid');
    raw.prepare(`INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,assignee_id,created,updated,version)
      VALUES('mail',?,?,'Task','Open work','Medium','General','Open',?,?,0,0,1)`).run(n,'mail:'+n,n,n);
  }
  const env={DB,RESEND_API_KEY:'key',WORKSPACE_EMAIL_FROM:'tracker@example.invalid',TRUSTED_FRONTEND_ORIGIN:'https://tracker.test'};
  return {raw,env,row:id=>raw.prepare('SELECT digest_day,digest_retry FROM users WHERE id=?').get(id)};
}

test('a digest refused for a fault the owner can repair is sent the same day, and other refusals are final',async t=>{
  t.mock.method(console,'error',()=>{});
  const now=Date.parse('2025-06-15T01:00Z');
  for(const [status,retried] of [[401,true],[403,true],[409,false],[422,false]]){
    const {env,row}=await digestProject(t,1);
    let answer=status;const sent=[];
    t.mock.method(globalThis,'fetch',async(_url,init)=>{
      if(answer!==200)return Response.json({message:'refused'},{status:answer});
      sent.push(JSON.parse(init.body));return Response.json({id:'fixture'});
    });
    await sendIssueDigests(env,now);
    assert.equal(row(1).digest_day,retried?null:'2025-06-15','HTTP '+status);
    answer=200;
    await sendIssueDigests(env,now+300000);
    assert.equal(sent.length,0,'the lease keeps the ten-minute wait');
    await sendIssueDigests(env,now+600000);
    assert.equal(sent.length,retried?1:0,'HTTP '+status);
    assert.equal(row(1).digest_day,'2025-06-15');
  }
});

test('accounts the mail provider keeps refusing do not hold back the others',async t=>{
  t.mock.method(console,'error',()=>{});
  const now=Date.parse('2025-06-15T01:00Z');
  const {env,raw,row}=await digestProject(t,9);
  // The first eight were never delivered: they were refused earlier today and are due again.
  raw.exec("UPDATE users SET digest_retry=1 WHERE id<9; UPDATE users SET digest_day='2025-06-14' WHERE id=9");
  t.mock.method(globalThis,'fetch',async(_url,init)=>JSON.parse(init.body).to[0]==='member9@example.invalid'
    ?Response.json({id:'fixture'}):Response.json({message:'refused'},{status:403}));
  await sendIssueDigests(env,now);
  assert.equal(row(9).digest_day,'2025-06-15');
});

test('a digest names the person who sent feedback from another project',async t=>{
  const {env,raw}=await digestProject(t,1);
  raw.exec(`INSERT INTO users(id,workspace,name,email,password,salt,role,created) VALUES(50,':feedback','Robin Feedback','robin@example.invalid','','','reporter',0);
    INSERT INTO workspace_limits(workspace,reporter_digest_hour) VALUES('issue-tracker',0) ON CONFLICT(workspace) DO UPDATE SET reporter_digest_hour=0;
    INSERT INTO users(id,workspace,name,email,password,salt,role,created,digest_hour) VALUES(51,'issue-tracker','Owner','owner@example.invalid','','','admin',0,0);
    INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,assignee_id,created,updated,version)
    VALUES('issue-tracker',900,'uat:900','Feedback','Text','Medium','General','Open',50,51,0,0,1)`);
  const sent=[];
  t.mock.method(globalThis,'fetch',async(_url,init)=>{sent.push(JSON.parse(init.body));return Response.json({id:'fixture'});});
  await sendIssueDigests(env,Date.parse('2025-06-15T01:00Z'));
  assert.match(sent.find(mail=>mail.to[0]==='owner@example.invalid').text,/Raised by Robin Feedback/);
});

test('a project review counts new work as open and waiting issues apart from work in progress',async t=>{
  const {raw,DB}=await database();
  t.after(()=>raw.close());
  raw.exec(`INSERT INTO workspaces(code,name,created) VALUES('review','Review',0);
    INSERT INTO users(id,workspace,name,email,password,salt,role,created) VALUES(1,'review','Lead','lead@example.invalid','','','project-admin',0)`);
  const statuses=['Backlog','Doing','Needs clarification','Fixed','Closed'];
  raw.prepare("INSERT INTO workspace_work_areas(workspace,project_type,work_areas,statuses,revision) VALUES('review','Other','[]',?,1)").run(JSON.stringify(statuses));
  ['Backlog','Backlog','Open','Doing',statuses[2],'Fixed','Closed'].forEach((status,n)=>
    raw.prepare(`INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,created,updated,version)
      VALUES('review',?,?,'Task','Text','Medium','General',?,1,0,0,1)`).run(n+1,'review:'+(n+1),status));
  const sql=(query,...args)=>DB.prepare(query).bind(...args);
  let evidence;
  t.mock.method(globalThis,'fetch',async(_url,init)=>{
    evidence=JSON.parse(JSON.parse(init.body).messages[1].content);
    return Response.json({},{status:500});
  });
  await generateReview({sql,db:{batch:list=>Promise.all(list.map(s=>s.all()))},workspace:'review',user:{id:1,name:'Lead'},key:'key',
    context:'',language:'en',now:Date.now(),limit:async()=>{},aiBudget:async()=>{},fail:(_status,message)=>{throw Error(message);},
    guard:{sql:'1',args:[]}}).catch(()=>{});
  const {total,open,inProgress,awaitingClarification,fixed,closed}=evidence.snapshot;
  assert.deepEqual({total,open,inProgress,awaitingClarification,fixed,closed},
    {total:7,open:3,inProgress:1,awaitingClarification:1,fixed:1,closed:1});
});
