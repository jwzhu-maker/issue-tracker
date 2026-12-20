import assert from 'node:assert/strict';
import test from 'node:test';
import {readdir,readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {sendIssueDigests} from '../server/issue-mail.mjs';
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
  assert.match(branch('4-59/5 * * * *'),/issueDigests: \(\) => sendIssueDigests\(env\)/);
  assert.doesNotMatch(branch('3-59/5 * * * *'),/sendIssueDigests/);
});
