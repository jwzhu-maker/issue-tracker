import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,source} from './scm-workflow-fixture.mjs';
import {runWorkflows} from '../server/scm/transitions.mjs';

async function pilot(t){
  const f=await setup(t);
  const {env,db,connect,pull,config,writes,save}=f;
  const a=await connect(),b=await connect('bitbucket');
  const p=pull(a),q=pull(b,2,source,'Open');
  env.SCM_AUTOMATION_WORKSPACE='app';
  await writes();
  const proposal=config([a.id,b.id]);
  const rule=await save(proposal,'automatic');
  const deliver=(state='Merged',time=Date.now()-50)=>{
    db.prepare(`UPDATE scm_pulls SET snapshot=json_set(snapshot,'$.state',?),merged_at=? WHERE id=?`)
      .run(state,state==='Merged'?time:null,q);
  };
  const tick=()=>runWorkflows(env);
  // Give the fixture a deterministically earlier pilot authorization.
  db.exec('UPDATE scm_rules SET changed=changed-500; UPDATE scm_projects SET changed=changed-500');
  return {...f,p,q,proposal,rule,deliver,tick};
}

test('only the named pilot may enable automatic changes and approval is independent from saving a suggestion',async t=>{
  const {env,connect,config,pull,preview,settings,writes}=await setup(t);
  const c=await connect();
  pull(c);
  const cfg=config([c.id]);
  const {token}=await preview(cfg,'automatic');
  const payload={config:cfg,mode:'automatic',operation:'save',token,confirmAutomatic:true};
  await settings(payload,1,400);
  env.SCM_AUTOMATION_WORKSPACE='web';
  await settings(payload,1,400);
  env.SCM_AUTOMATION_WORKSPACE='app';
  await settings(payload,1,409);
  await writes();
  await settings({...payload,confirmAutomatic:false},1,400);
  for(const change of [{checks:false},{note:''}]){
    const config={...cfg,...change};
    const {token}=await preview(config,'automatic');
    await settings({...payload,token,config},1,400);
  }
  await settings(payload);
  assert.equal((await settings()).rules[0].mode,'automatic');
});

test('automatic writes wait for all repositories and a fresh event, coalesce retries and never double apply on racing Workers',async t=>{
  const {deliver,tick,db,ticket,log,events,top,action}=await pilot(t);
  await tick();
  assert.equal(log().length,0);
  deliver('Draft');await tick();
  assert.equal(log().at(-1).reason,'unmerged');
  deliver('Merged',1);await tick();
  assert.equal(log().at(-1).reason,'superseded');
  assert.equal(ticket().version,1);
  for(let i=0;i<100;i++)deliver();
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_queue').get().n,1);
  await Promise.all([tick(),tick(),tick()]);
  assert.equal(ticket().version,2);
  assert.equal(events().length,1);
  assert.equal(events()[0].actor_id,1);
  assert.match(events()[0].comment,/Project workflow #1 v1 · Automatic/);
  assert.equal(log().filter(a=>a.action==='automatic').length,1);
  deliver();await tick();
  assert.equal(ticket().version,2);
  await action({...await top(1),operation:'undo'},1);
  deliver();await tick();
  assert.equal(ticket().status,'Open');
  assert.equal(events().length,2);
});

test('queued work yields to a member edit, replays stay suppressed and a changed policy or access blocks a write',async t=>{
  for(const edit of ['manual','rotate','missing key','disabled','grant','new access','paused','handoff','stale','checks','archived','rule owner']){
    const {db,env,rule,deliver,tick,ticket,events,log,settings,issue,q}=await pilot(t);
    deliver();
    if(edit==='manual')db.prepare('UPDATE issues SET version=version+1,updated=? WHERE id=?').run(Date.now(),issue);
    if(edit==='rotate')db.exec("UPDATE scm_connections SET epoch=epoch+1 WHERE provider='gitlab'");
    if(edit==='missing key')env.SCM_CONNECTION_KEY='1'.repeat(64);
    if(edit==='disabled')env.SCM_WORKFLOW_WRITES='false';
    if(edit==='grant')db.exec("UPDATE scm_connections SET readers='[2]'");
    if(edit==='new access')db.exec("UPDATE scm_policies SET consent='replacement'");
    if(edit==='paused')await settings({operation:'pause',...rule});
    if(edit==='handoff')db.exec(`INSERT INTO workspace_work_areas(workspace,project_type,handoff_rule)
      VALUES('app','Software engineering',1) ON CONFLICT(workspace) DO UPDATE SET handoff_rule=1`);
    if(edit==='stale')db.prepare('UPDATE scm_pulls SET verified=1 WHERE id=?').run(q);
    if(edit==='checks')db.exec("UPDATE scm_signals SET error='throttled' WHERE kind='checks'");
    if(edit==='archived')db.exec("UPDATE workspace_lifecycle SET delete_at=123 WHERE workspace='app'");
    if(edit==='rule owner')db.exec('UPDATE users SET blocked=1 WHERE id=1');
    await tick();
    assert.equal(ticket().status,'Open',edit);
    assert.equal(events().length,0,edit);
    if(edit==='manual'){
      assert.equal(log().at(-1).reason,'superseded');
      deliver('Merged',Date.now()-100);await tick();
      assert.equal(ticket().status,'Open');
    }
    if(edit==='archived')assert.equal(db.prepare('SELECT writes FROM scm_projects').get().writes,0);
  }
});

test('overlapping automatic rules stop for review, and a paused rule cannot compete or consume an undo',async t=>{
  const {db,deliver,tick,save,proposal,ticket,log,settings,rule,action,top,events}=await pilot(t);
  const other=await save({...proposal,name:'Another workflow',target:'In progress'},'automatic');
  db.exec('UPDATE scm_rules SET changed=changed-500');
  deliver();await tick();
  assert.equal(ticket().version,1);
  assert.deepEqual(log().map(e=>e.reason),['conflict','conflict']);
  await settings({operation:'pause',...other});
  deliver();await tick();
  assert.equal(ticket().status,'Fixed');
  await settings({operation:'pause',...rule});
  const result=await top(1);
  assert.equal(result.canUndo,true);
  await action({...result,operation:'undo'},1);
  assert.equal(ticket().status,'Open');
  assert.equal(events().length,2);
});

test('a database error after the update rolls back the event and status, leaving the queued work repairable',async t=>{
  const {deliver,tick,db,ticket,events}=await pilot(t);
  db.exec(`CREATE TRIGGER reject_automation BEFORE INSERT ON scm_actions WHEN NEW.action='automatic'
    BEGIN SELECT RAISE(ABORT,'simulated audit failure'); END`);
  deliver();
  await assert.rejects(tick(),/simulated audit failure/);
  assert.equal(ticket().version,1);
  assert.equal(events().length,0);
  db.exec('DROP TRIGGER reject_automation');
  await tick();
  assert.equal(ticket().version,2);
  assert.equal(events().length,1);
});
