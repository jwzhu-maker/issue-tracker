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
    if(edit==='rule owner'){
      db.exec('UPDATE users SET blocked=0 WHERE id=1');
      assert.equal(db.prepare('SELECT mode FROM scm_rules').get().mode,'paused');
      assert.equal(db.prepare("SELECT reason FROM scm_actions WHERE action='pause'").get().reason,'authority');
    }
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

test('automatic transitions wait for unknown PRs, discovery, all checks and current review decisions',async t=>{
  const {ticket,deliver,tick,db,log,rule,q,settings,proposal,save}=await pilot(t);
  const id=proposal.repositories[0];
  db.prepare(`INSERT INTO scm_pulls(workspace,lifecycle,binding,external,due)
    SELECT workspace,lifecycle,id,'99',0 FROM scm_connections WHERE id=?`).run(id);
  deliver();await tick();
  assert.equal(ticket().version,1);
  assert.equal(log().at(-1).reason,'refresh');
  const queued=()=>db.prepare('SELECT * FROM scm_queue').get();
  assert.ok(queued().due>Date.now());
  db.exec("DELETE FROM scm_pulls WHERE external='99'; UPDATE scm_connections SET cursor='{}'; UPDATE scm_queue SET due=0");
  await tick();
  assert.equal(ticket().version,1);
  assert.equal(log().length,1,'identical skips are coalesced');
  db.exec("UPDATE scm_connections SET cursor=NULL; UPDATE scm_queue SET due=0");
  await tick();
  assert.equal(ticket().version,2);
  assert.equal(queued(),undefined);
  await settings({operation:'pause',...rule});
  const issue=db.prepare("SELECT id FROM issues WHERE workspace='app' AND number=8").get().id;
  db.prepare('INSERT INTO scm_links(issue,pull,code) VALUES(?,?,?)').run(issue,q,'app');
  const c=db.prepare('SELECT binding FROM scm_pulls WHERE id=?').get(q);
  const config={...proposal,approvals:0,repositories:[c.binding]};
  await save(config,'automatic');
  db.exec("UPDATE scm_rules SET changed=changed-500");
  const testIssue=()=>db.prepare('SELECT status FROM issues WHERE id=?').get(issue).status;
  const signal=(kind,summary)=>db.prepare('UPDATE scm_signals SET summary=? WHERE pull=? AND kind=?')
    .run(JSON.stringify(summary),q,kind);
  signal('checks',{total:2,passed:1,skipped:1,state:'passed'});
  deliver();await tick();
  assert.equal(testIssue(),'Open');
  signal('reviews',{state:'changes_requested',changes:1,approvals:0});
  signal('checks',{total:2,passed:2,state:'passed'});
  await tick();
  assert.equal(testIssue(),'Open');
  signal('reviews',{state:'approved',changes:0,approvals:1});
  await tick();
  assert.equal(testIssue(),'Fixed');
});

test('a burst for many issues is bounded per invocation and never logs unrelated private rules',async t=>{
  const {db,deliver,tick,p,q,connect,pull,config,save}=await pilot(t);
  const other=await connect('gitlab',[1,4]);
  const unrelated=pull(other,7);
  db.prepare('DELETE FROM scm_links WHERE pull=?').run(unrelated);
  await save(config([other.id]),'automatic');
  for(let number=8;number<28;number++){
    if(number>8)db.prepare(`INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,created,updated,version)
      VALUES('app',?,?,'Test','','High','General','Open',1,1,1,1)`).run(number,'burst-'+number);
    for(const key of [p,q])db.prepare(`INSERT INTO scm_links(issue,pull,code)
      SELECT id,?,'app' FROM issues WHERE workspace='app' AND number=?`).run(key,number);
  }
  const queued=()=>db.prepare('SELECT count(*) AS n FROM scm_queue').get().n;
  const events=()=>db.prepare('SELECT count(*) AS n FROM events').get().n;
  for(let i=0;i<100;i++)deliver();
  assert.equal(queued(),21);
  await tick();
  assert.equal(queued(),18);
  assert.equal(events(),3);
  for(let i=0;i<6;i++)await tick();
  assert.equal(queued(),0);
  assert.equal(events(),21);
  assert.equal(db.prepare("SELECT count(*) AS n FROM scm_actions WHERE issue IS NOT NULL").get().n,21);
  const extra=await connect();
  pull(extra,3);
  db.prepare("UPDATE scm_pulls SET snapshot=snapshot WHERE binding=?").run(extra.id);
  assert.equal(queued(),0);
});
