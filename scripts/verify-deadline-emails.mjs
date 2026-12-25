import assert from 'node:assert/strict';
import {deadlineNotice} from '../server/project-deadlines.mjs';

export async function verifyDeadlineEmails({db,call,outbox,attempts}){
  const day=86400000, due='2032-03-01', midnight=Date.parse(due);
  const project='deadline-check';
  const tick=async time=>{
    const result=await call('test-maintenance',{headers:{'x-test-job':'deadlines','x-test-time':String(time)}});
    assert.equal(result.status,200,await result.text());
  };
  await db.prepare('INSERT INTO workspaces(code,name,created) VALUES(?,?,?)').bind(project,'Deadline check',Date.now()).run();
  const add=(name,role,blocked,pending)=>db.prepare(`INSERT INTO users(workspace,name,email,password,salt,role,blocked,pending,created)
    VALUES(?,?,?,'','',?,?,?,1)`).bind(project,name,name+'@example.invalid',role,blocked,pending);
  await db.batch([
    add('deadline-first','admin',0,0),add('deadline-retry','project-admin',0,0),add('deadline-legacy','sub-admin',0,0),
    add('deadline-member','reporter',0,0),add('deadline-disabled','admin',2,0),add('deadline-pending','admin',0,1),
    db.prepare('INSERT INTO workspace_limits(workspace,deadline) VALUES(?,?)').bind(project,due),
  ]);
  const mail=()=>outbox.filter(m=>m.subject==='Project deadline reminder · Deadline check');
  assert.equal(deadlineNotice(null,midnight),null);
  await tick(midnight-30*day-1);
  assert.equal(mail().length,0);
  const milestones=[30,20,10,5,3,1];
  for(const [index,days] of milestones.entries()){
    const time=midnight-days*day;
    assert.deepEqual(deadlineNotice(due,time),{deadline:due,days});
    assert.deepEqual(deadlineNotice(due,time+day-1),{deadline:due,days});
    await Promise.all([tick(time),tick(time)]);
    if(days===30){
      assert.equal(mail().length,2);
      await tick(time+600000);
      assert.equal(attempts.length,3);
      assert.ok(attempts[0]);assert.equal(new Set(attempts).size,1);
    }
    await tick(time+3600000);
    const deliveries=mail().filter(m=>m.text.includes('the '+days+'-day reminder'));
    assert.deepEqual(deliveries.map(m=>m.to).sort(),[['deadline-first@example.invalid'],['deadline-legacy@example.invalid'],['deadline-retry@example.invalid']]);
    assert.ok(deliveries.every(m=>m.text.includes(due)));
    assert.equal(mail().length,(index+1)*3);
  }
  for(const days of [31,29,19,9,4,2,0,-1]){
    const time=midnight-days*day;
    assert.equal(deadlineNotice(due,time),null);
    await tick(time);
  }
  assert.equal(mail().length,18);
  const reset=deadline=>db.prepare('UPDATE workspace_limits SET deadline=? WHERE workspace=?').bind(deadline,project).run();
  await reset('2032-03-02');
  await tick(midnight);
  assert.equal(mail().length,21);
  await reset(null);
  await tick(midnight+day);
  assert.equal(mail().length,21);
  await reset('2032-03-03');
  await db.prepare('UPDATE workspace_lifecycle SET delete_at=? WHERE workspace=?').bind(midnight+30*day,project).run();
  await tick(midnight+day);
  assert.equal(mail().length,21);
  // An address the provider refuses is not asked again. The other administrators still get their reminder.
  await db.prepare('UPDATE workspace_lifecycle SET delete_at=NULL WHERE workspace=?').bind(project).run();
  const {id}=await db.prepare(`INSERT INTO users(workspace,name,email,role,password,salt,created)
    VALUES(?,'Refused administrator','rejected-deadline@example.invalid','project-admin','','',1) RETURNING id`).bind(project).first();
  await tick(midnight+day);
  assert.equal(mail().length,24);
  assert.deepEqual((await db.prepare('SELECT retry_at FROM deadline_emails WHERE user_id=?').bind(id).all()).results,[{retry_at:null}]);
}
