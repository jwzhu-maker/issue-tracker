import test from 'node:test';
import assert from 'node:assert/strict';
import {githubFixture,sign} from './scm-fixture.mjs';
import {setup,project,source,merge} from './scm-workflow-fixture.mjs';
import {runWorkflows} from '../server/scm/transitions.mjs';
import {refreshDue,wakeWorkflows} from '../server/scm/index.mjs';

async function automated(t,options={}){
  const f=await setup(t);
  const {env,db,connect,pull,config,writes,save}=f;
  const a=await connect(),b=await connect('bitbucket');
  const p=pull(a),q=pull(b,2,source,'Open');
  await writes();
  const proposal=config([a.id,b.id],options);
  const rule=await save(proposal,'automatic');
  const deliver=(state='Merged',time=Date.now()-50)=>{
    db.prepare(`UPDATE scm_pulls SET snapshot=json_set(snapshot,'$.state',?),merged_at=? WHERE id=?`)
      .run(state,state==='Merged'?time:null,q);
  };
  const tick=()=>runWorkflows(env);
  // Give the fixture a deterministically earlier authorization.
  db.exec('UPDATE scm_rules SET changed=changed-500; UPDATE scm_projects SET changed=changed-500');
  return {...f,p,q,proposal,rule,deliver,tick};
}

test('automatic rules require site writes, project opt-in and explicit confirmation',async t=>{
  const {env,connect,config,pull,preview,settings,writes}=await setup(t);
  const c=await connect();
  pull(c);
  const cfg=config([c.id]);
  const {token}=await preview(cfg,'automatic');
  const payload={config:cfg,mode:'automatic',operation:'save',token,confirmAutomatic:true};
  env.SCM_WORKFLOW_WRITES='false';
  await settings(payload,1,400);
  delete env.SCM_WORKFLOW_WRITES;
  await settings(payload,1,409);
  await writes();
  await settings({...payload,confirmAutomatic:false},1,400);
  for(const change of [{checks:false,note:''},{note:''}]){
    const config={...cfg,...change};
    const {token}=await preview(config,'automatic');
    await settings({...payload,token,config},1,400);
  }
  await settings(payload);
  assert.equal((await settings()).rules[0].mode,'automatic');
});

async function twoProjects(t){
  const f=await setup(t);
  const {db,env}=f;
  const app=project(f,'app',4),web=project(f,'web',3);
  const a=await app.connect('gitlab'),b=await web.connect('bitbucket');
  await app.writes();
  await app.save(app.config([a.id],{note:'App merged.'}),'automatic');
  assert.equal((await web.settings()).writes,false);
  assert.deepEqual((await web.settings()).rules,[]);
  await web.settings({operation:'preview',mode:'automatic',config:web.config([a.id])},3,403);
  await web.writes();
  await web.save(web.config([b.id],{note:'Web merged.'}),'automatic');
  db.exec('UPDATE scm_rules SET changed=changed-500; UPDATE scm_projects SET changed=changed-500');
  for(const [scope,c] of [[app,a],[web,b]])scope.pull(c,1,source,'Merged','main',Date.now()-50);
  db.exec('UPDATE scm_pulls SET snapshot=snapshot');
  return {app,web,env,db};
}

test('one scheduled pass applies independent project rules to the same issue number under different admins',async t=>{
  const {app,web,env}=await twoProjects(t);
  await runWorkflows(env);
  assert.equal(app.ticket().status,'Fixed');
  assert.equal(web.ticket().status,'Fixed');
  assert.equal(app.events()[0].actor_id,4);
  assert.equal(web.events()[0].actor_id,3);
  assert.match(app.events()[0].comment,/^App merged/);
  assert.match(web.events()[0].comment,/^Web merged/);
  assert.equal(app.log().length,1);
  assert.equal(web.log().length,1);
});

test('a project pause clears only its own queued changes and the scheduler honors the site allowlist',async t=>{
  const {app,web,env,db}=await twoProjects(t);
  await app.writes(false,1);
  assert.deepEqual(db.prepare('SELECT workspace FROM scm_queue').all().map(r=>r.workspace),['web']);
  env.SCM_WORKSPACES='app';
  await runWorkflows(env);
  assert.equal(web.ticket().status,'Open');
  delete env.SCM_WORKSPACES;
  await wakeWorkflows(env);
  assert.equal(web.ticket().status,'Fixed');
  assert.equal(app.ticket().status,'Open');
});

test('a delivery wakes only its own workspace',async t=>{
  const {app,web,env}=await twoProjects(t);
  await runWorkflows(env,'web');
  assert.equal(web.ticket().status,'Fixed');
  assert.equal(app.ticket().status,'Open');
  await runWorkflows(env);
  assert.equal(app.ticket().status,'Fixed');
});

test('automatic writes wait for all repositories and a fresh event, coalesce retries and never double apply on racing Workers',async t=>{
  const {deliver,tick,db,ticket,log,events,top,action}=await automated(t);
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

test('a merge after an issue edit supersedes older queued work once even with racing workers',async t=>{
  const {db,deliver,tick,issue,ticket,events,log}=await automated(t,{checks:false,approvals:0});
  deliver('Open');
  db.prepare("UPDATE issues SET title='Edited before merge',version=2,updated=? WHERE id=?").run(Date.now()-250,issue);
  deliver();
  assert.equal(db.prepare('SELECT version FROM scm_queue WHERE issue=?').get(issue).version,1);
  await Promise.all([tick(),tick()]);
  assert.equal(ticket().status,'Fixed');
  assert.equal(ticket().version,3);
  assert.equal(ticket().title,'Edited before merge');
  assert.equal(events().length,1);
  assert.equal(log().filter(row=>row.action==='automatic').length,1);
  assert.equal(db.prepare('SELECT count(*) n FROM scm_queue').get().n,0);
});

test('a delayed merge at or before the latest issue edit cannot supersede it',async t=>{
  for(const offset of [-1,0]){
    const {db,deliver,tick,issue,ticket,events,log}=await automated(t);
    deliver('Open');
    const edited=Date.now()-100;
    db.prepare('UPDATE issues SET version=2,updated=? WHERE id=?').run(edited,issue);
    deliver('Merged',edited+offset);
    await tick();
    assert.equal(ticket().status,'Open');
    assert.equal(log().at(-1).reason,'superseded');
    assert.equal(events().length,0);
  }
});

test('an edit during stale queue recovery wins over the merge',async t=>{
  const {env,db,deliver,tick,issue,ticket,events}=await automated(t);
  deliver('Open');
  db.prepare('UPDATE issues SET version=2,updated=? WHERE id=?').run(Date.now()-250,issue);
  deliver();
  const batch=env.DB.batch;
  let edited=false;
  env.DB.batch=queries=>{
    const results=batch(queries);
    if(!edited&&results[0]?.results[0]?.proof){
      edited=true;
      db.prepare('UPDATE issues SET version=3,updated=? WHERE id=?').run(Date.now(),issue);
    }
    return results;
  };
  await tick();
  assert.ok(edited);
  assert.equal(db.prepare('SELECT version FROM scm_queue WHERE issue=?').get(issue).version,1);
  await tick();
  assert.equal(ticket().version,3);
  assert.equal(ticket().status,'Open');
  assert.equal(events().length,0);
});

test('a fresh merge behind an old queue entry still refreshes stale reviews automatically',async t=>{
  const {db,p,deliver,tick,issue,ticket,events,log}=await automated(t);
  deliver('Open');
  db.prepare('UPDATE issues SET version=2,updated=? WHERE id=?').run(Date.now()-250,issue);
  db.prepare("UPDATE scm_signals SET verified=verified-7200000 WHERE pull=? AND kind='reviews'").run(p);
  deliver();
  await tick();
  assert.equal(ticket().status,'Open');
  assert.equal(log().at(-1).reason,'refresh');
  assert.ok(db.prepare('SELECT due FROM scm_pulls WHERE id=?').get(p).due<=Date.now());
  assert.ok(db.prepare('SELECT due FROM scm_queue WHERE issue=?').get(issue).due>Date.now());
  // The provider refresh completes without a second merge delivery.
  db.prepare('UPDATE scm_pulls SET due=? WHERE id=?').run(Date.now()+3600000,p);
  db.prepare("UPDATE scm_signals SET verified=?,summary=summary WHERE pull=? AND kind='reviews'").run(Date.now(),p);
  await tick();
  assert.equal(ticket().status,'Fixed');
  assert.equal(events().length,1);
});

test('queued work yields to a member edit, replays stay suppressed and a changed policy or access blocks a write',async t=>{
  for(const edit of ['manual','rotate','missing key','disabled','grant','new access','paused','handoff','stale','checks','archived','rule owner']){
    const {db,env,rule,deliver,tick,ticket,events,log,settings,issue,q}=await automated(t);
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

test('a deployment refreshes an older merge and waits for fresh provider checks before applying',async t=>{
  const {db,env,connect,config,writes,save,pull,deliver,ticket,events,log}=await setup(t);
  const c=await connect(),p=pull(c);
  await writes();
  await save(config([c.id],{trigger:'production'}),'automatic');
  db.exec(`UPDATE scm_rules SET changed=changed-500;
    UPDATE scm_projects SET changed=changed-500;
    UPDATE scm_connections SET due=NULL;
    UPDATE scm_pulls SET verified=verified-7200000,merged_at=merged_at-7200000,due=due+32400000;
    UPDATE scm_signals SET verified=verified-7200000`);
  const reads=[];
  t.mock.method(globalThis,'fetch',async url=>{
    const path=new URL(url).pathname.split('/projects/'+c.id+'/')[1];
    reads.push(path);
    const data={
      'merge_requests/1':{iid:1,project_id:c.id,state:'merged',title:'APP-007',source_branch:'work',
        target_branch:'main',sha:source,merge_commit_sha:merge,merged_at:new Date(Date.now()-7200000).toISOString()},
      'merge_requests/1/approvals':{iid:1,project_id:c.id,approved_by:[{user:{id:5}}],sha:source},
      'merge_requests/1/approval_state':{rules:[]},
      'merge_requests/1/pipelines':[{id:9,status:'success',sha:source}],
      'pipelines/9/jobs':[{status:'success',commit:{id:source}}],
    };
    return Response.json(data[path]);
  });
  await deliver(c,{source:merge,environment:'Live'});
  await runWorkflows(env);
  assert.equal(log().at(-1).reason,'refresh');
  assert.ok(db.prepare('SELECT due FROM scm_pulls WHERE id=?').get(p).due<=Date.now());
  assert.equal(reads.length,0);
  // The next scheduled refresh fetches the PR, then the following one
  // reloads the verdicts queued by that read. Neither step is bypassed.
  await refreshDue(env);await runWorkflows(env);
  assert.deepEqual(reads,['merge_requests/1']);
  assert.equal(ticket().status,'Open');
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_signals WHERE due IS NOT NULL').get().n,2);
  await refreshDue(env);await runWorkflows(env);
  assert.ok(reads.includes('merge_requests/1/approvals')&&reads.includes('pipelines/9/jobs'));
  assert.equal(ticket().status,'Fixed');
  assert.equal(events().length,1);
});

test('a second merge wakes only stale inputs and respects existing leases and backoff',async t=>{
  const {db,tick,p,q,deliver,proposal,pull,ticket}=await automated(t);
  const busy=pull({id:proposal.repositories[0]},3),delayed=pull({id:proposal.repositories[1]},4);
  const later=Date.now()+1800000;
  db.prepare("UPDATE scm_signals SET verified=verified-7200000 WHERE pull=? AND kind='reviews'").run(p);
  db.prepare("UPDATE scm_pulls SET verified=1,due=?,lease='pending' WHERE id=?").run(later,busy);
  db.prepare('UPDATE scm_pulls SET verified=1,due=?,attempts=1 WHERE id=?').run(later,delayed);
  deliver();await tick();
  const due=id=>db.prepare('SELECT due FROM scm_pulls WHERE id=?').get(id).due;
  assert.ok(due(p)<=Date.now(),'a stale review should prompt a new read');
  assert.ok(due(q)>Date.now(),'the new merge is already current');
  assert.equal(due(busy),later);
  assert.equal(due(delayed),later);
  assert.equal(ticket().status,'Open');
});

test('overlapping automatic rules stop for review, and a paused rule cannot compete or consume an undo',async t=>{
  const {db,deliver,tick,save,proposal,ticket,log,settings,rule,action,top,events}=await automated(t);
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
  const {deliver,tick,db,ticket,events}=await automated(t);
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
  const {ticket,deliver,tick,db,log,rule,q,settings,proposal,save}=await automated(t);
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
  const {db,deliver,tick,p,q,connect,pull,config,save}=await automated(t);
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

test('automatic rules can skip failed, missing or stale checks without skipping merge or review requirements',async t=>{
  const {db,p,q,ticket,deliver,tick,log,events}=await automated(t,{checks:false,approvals:0});
  db.prepare("UPDATE scm_signals SET summary=?,verified=1,error='unavailable' WHERE pull=? AND kind='checks'")
    .run(JSON.stringify({state:'failed',total:1,passed:0}),p);
  db.prepare("DELETE FROM scm_signals WHERE pull=? AND kind='checks'").run(q);
  deliver('Open');await tick();
  assert.equal(log().at(-1).reason,'unmerged');
  db.prepare("UPDATE scm_pulls SET destination='release' WHERE id=?").run(q);
  deliver();await tick();
  assert.equal(log().at(-1).reason,'branch');
  db.prepare("UPDATE scm_pulls SET destination='main' WHERE id=?").run(q);
  db.prepare("UPDATE scm_signals SET summary=? WHERE pull=? AND kind='reviews'")
    .run(JSON.stringify({state:'changes_requested'}),p);
  deliver();await tick();
  assert.equal(log().at(-1).reason,'votes');
  assert.equal(ticket().status,'Open');
  db.prepare("UPDATE scm_signals SET summary=? WHERE pull=? AND kind='reviews'")
    .run(JSON.stringify({state:'approved',approvals:1}),p);
  await tick();
  assert.equal(ticket().status,'Fixed');
  assert.equal(events().length,1);
});

test('check access is required only for automatic rules that request it',async t=>{
  const {env,db,connect,config,preview,settings,save,writes}=await setup(t);
  const c=await connect();
  env.SCM_SIGNALS='reviews';
  await writes();
  db.exec('UPDATE scm_connections SET checks=0');
  const cfg=config([c.id]);
  const {token}=await preview(cfg,'automatic');
  await settings({config:cfg,mode:'automatic',operation:'save',token,confirmAutomatic:true},1,400);
  await save({...cfg,checks:false},'automatic');
  assert.equal((await settings()).rules[0].config.checks,false);
});

test('API wake-ups finish queued merges once per slot even without cron',async t=>{
  const {deliver,db,env,ticket,events}=await automated(t,{checks:false});
  const now=Date.now();
  deliver();
  env.SCM_WORKFLOW_WRITES='false';
  await wakeWorkflows(env,now);
  assert.equal(ticket().status,'Open');
  delete env.SCM_WORKFLOW_WRITES;
  await Promise.all([wakeWorkflows(env,now),wakeWorkflows(env,now)]);
  assert.equal(ticket().status,'Fixed');
  assert.equal(events().length,1);
  deliver();
  await wakeWorkflows(env,now);
  assert.equal(db.prepare('SELECT count(*) n FROM scm_queue').get().n,1);
  await wakeWorkflows(env,now+300000);
  assert.equal(db.prepare('SELECT count(*) n FROM scm_queue').get().n,0);
  assert.equal(events().length,1);
});

async function githubMerge(t,edited=false){
  const {env,db,call,hook,drain,state,start,activate}=await githubFixture(t);
  state.pr.base.ref='main';
  state.pr.head.sha=source;
  state.pr.head.ref='work';
  const {id,revision}=await activate(await start());
  await call('/'+id,'PATCH',{revision,readers:[1],approved:true});
  const post=body=>call('scm/workflows','POST',body);
  await post({operation:'policy',connection:id,revision:revision+1,enable:true,approved:true,disclose:true,confirmDisclosure:true});
  await post({operation:'project',revision:0,writes:true,confirmWrites:true});
  const draft={mode:'automatic',config:{repositories:[id],name:'Fix on merge',target:'Fixed',
    trigger:'merged',checks:false,approvals:0,branches:['main'],note:'Merged.'}};
  const {token}=await post({...draft,operation:'preview'});
  await post({...draft,operation:'save',token,confirmAutomatic:true});
  db.exec("UPDATE scm_rules SET changed=changed-500; UPDATE scm_projects SET changed=changed-500");
  if(edited){
    // A background read queues version 1 while the PR is open. The member
    // edits the issue before GitHub sends its single merge delivery.
    db.exec("UPDATE scm_pulls SET snapshot=snapshot WHERE external='41'");
    assert.equal(db.prepare('SELECT version FROM scm_queue').get().version,1);
    db.prepare("UPDATE issues SET version=2,updated=? WHERE workspace='app' AND number=7").run(Date.now()-100);
  }
  Object.assign(state.pr,{state:'closed',merged_at:new Date().toISOString(),merge_commit_sha:merge});
  const body=JSON.stringify({repository:state.repo,installation:state.installation,pull_request:state.pr});
  const headers={'x-github-event':'pull_request','x-github-delivery':'merge-41','x-hub-signature-256':sign(env.GITHUB_WEBHOOK_SECRET,body)};
  await hook('github',headers,body);
  await drain();
  assert.equal(db.prepare("SELECT status FROM issues WHERE workspace='app' AND number=7").get().status,'Fixed');
  await hook('github',headers,body);
  await drain();
  assert.equal(db.prepare('SELECT count(*) n FROM events').get().n,1);
  assert.equal(db.prepare("SELECT version FROM scm_actions WHERE action='automatic' AND issue IS NOT NULL").get().version,edited?3:2);
}

test('an accepted GitHub delivery finishes a pending import and applies a linked merge without cron',githubMerge);
test('one GitHub merge delivery fixes an issue edited after an earlier queued PR read',t=>githubMerge(t,true));
