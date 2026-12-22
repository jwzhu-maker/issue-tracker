import assert from 'node:assert/strict';
import test from 'node:test';
import {readdir,readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {sendIssueDigests,sendConfiguredPreview} from '../server/issue-mail.mjs';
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
