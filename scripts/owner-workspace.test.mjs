import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fixture,sha} from './scm-fixture.mjs';
import {seal,unseal} from '../server/scm/security.mjs';
import {runWorkflows} from '../server/scm/transitions.mjs';
import {ruleSettings} from '../server/scm/rule-settings.mjs';
import {workflowContext} from '../server/scm/workflow-access.mjs';
import {evaluate,evaluateAll} from '../server/scm/evaluate.mjs';

const migration=await readFile('drizzle/0063_owner_workspace_key.sql','utf8');
async function beforeUpgrade(t){
  const {db,env}=await fixture(t,62);
  const repo={id:'repo',workspace:'uat',provider:'github',lifecycle:0};
  const secret=await seal(env,repo,{example:'retained'});
  const cfg={name:'auto-update-issue-status',repositories:['repo'],trigger:'merged',branches:['main'],target:'Fixed',
    checks:true,approvals:0,from:[],areas:[],exclude:[],note:'',consents:{repo:'previous'}};
  db.exec(`INSERT INTO users(id,workspace,name,email,password,salt,role,created)
    VALUES(5,'uat','Owner','owner@example.invalid','','','admin',1);
    INSERT INTO workspace_work_areas(workspace,project_type,handoff_rule) VALUES('uat','Software engineering',1);
    INSERT INTO issues(id,workspace,number,ref,title,description,priority,area,status,reporter_id,created,updated,version)
      VALUES(99,'uat',1,'legacy','Test','','High','General','Open',5,1,1,1);
    INSERT INTO knowledge_pages(id,workspace,author_id,created,version,title,folder,kind,body,archived,editor_id,updated)
      VALUES('page','uat',5,1,1,'Page','','text','Hello',0,5,1);
    INSERT INTO knowledge_links VALUES('page',99,-1);
    INSERT INTO knowledge_shares(token,workspace,page_id,created_by,created) VALUES('link','uat','page',5,1);
    INSERT INTO scm_projects VALUES('uat',2,0,1798824108447);`);
  db.prepare("INSERT INTO sessions(token,user_id,expires,kind) VALUES(?,5,?,'browser')").run(sha('test'),Date.now()+600000);
  db.prepare(`INSERT INTO scm_connections(id,workspace,lifecycle,provider,path,readers,state,creator,created,verified,synced,revision,epoch,credentials)
    VALUES('repo','uat',0,'github','jwzhu-maker/issue-tracker','[5]','active',5,1798793302483,?,?,12,4,?)`).run(Date.now(),Date.now(),secret);
  db.exec("INSERT INTO scm_policies(connection,actor,consent,created,disclose) VALUES('repo',5,'current',1798824421248,1)");
  db.prepare("INSERT INTO scm_rules VALUES(1,'uat','suggest',1,5,?,1798824386304)").run(JSON.stringify(cfg));
  Object.assign(env,{GITHUB_APP_CLIENT_ID:'client',GITHUB_APP_ID:'123',GITHUB_APP_PRIVATE_KEY:'test',GITHUB_WEBHOOK_SECRET:'test',
    SCM_WORKSPACES:'uat',SCM_AUTOMATION_WORKSPACE:'issue-tracker'});
  return {db,env};
}

test('owner key migration retains aliases, history, credentials and approval, and applies a future merge once',async t=>{
  const {db,env}=await beforeUpgrade(t);
  db.exec(migration);
  db.exec(await readFile('drizzle/0065_workflow_assignees.sql','utf8'));
  const get=sql=>db.prepare(sql).get();
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
  assert.equal(get("SELECT count(*) n FROM workspace_codes WHERE workspace='issue-tracker' AND code IN ('uat','issue-tracker')").n,2);
  assert.equal(get("SELECT count(*) n FROM workspace_lifecycle WHERE workspace='issue-tracker'").n,0);
  assert.equal(get('SELECT workspace FROM knowledge_shares').workspace,'issue-tracker');
  assert.equal(get('SELECT count(*) n FROM knowledge_history').n,0);
  assert.equal(get('SELECT count(*) n FROM knowledge_links').n,1);
  assert.equal(get('SELECT workspace FROM users WHERE id=5').workspace,'issue-tracker');
  assert.equal(get('SELECT workspace FROM issues WHERE id=99').workspace,'issue-tracker');
  assert.equal(get("SELECT workspace FROM users WHERE id=1").workspace,'app');
  assert.equal((await unseal(env,get('SELECT * FROM scm_connections'))).value.example,'retained');
  assert.equal(get('SELECT writes FROM scm_projects').writes,1);
  const row=get('SELECT * FROM scm_rules'),rule={...row,config:JSON.parse(row.config)};
  assert.equal(rule.mode,'automatic');
  assert.equal(rule.config.checks,false);
  assert.equal(rule.config.consents.repo,'current');
  assert.equal(get('SELECT count(*) n FROM scm_actions').n,2);
  const now=Date.now(),head='a'.repeat(40);
  db.prepare(`INSERT INTO scm_pulls(id,workspace,lifecycle,binding,external,snapshot,verified,due,head,destination,merged_at)
    VALUES(1,'issue-tracker',0,'repo','1','{"state":"Merged"}',?,?,?,'main',1)`).run(now,now+3600000,head);
  db.exec("INSERT INTO scm_links VALUES(99,1,'uat'); UPDATE scm_pulls SET snapshot=snapshot");
  await runWorkflows(env);
  assert.equal(get('SELECT status FROM issues WHERE id=99').status,'Open');
  const ctx=workflowContext(env,{id:5,role:'admin',workspace:'issue-tracker'},sha('test'));
  const [preview]=await evaluateAll([{ctx,rule,number:1}],true);
  assert.equal(preview.reason,'ready');
  const manual=await evaluate(ctx,rule,1);
  assert.equal(manual.result.reason,'handoff');
  assert.equal(manual.result.canApply,false);
  db.exec("UPDATE scm_rules SET changed=changed-500; UPDATE scm_projects SET changed=changed-500");
  db.prepare('UPDATE scm_pulls SET merged_at=?,snapshot=snapshot').run(Date.now());
  await runWorkflows(env);
  assert.equal(get('SELECT status FROM issues WHERE id=99').status,'Fixed');
  assert.equal(get('SELECT count(*) n FROM events WHERE issue_id=99').n,1);
  assert.equal(get("SELECT handoff_rule FROM workspace_work_areas WHERE workspace='issue-tracker'").handoff_rule,1);
});

test('the owner migration skips the rule opt-in if a prior decision changed',async t=>{
  for(const change of ["UPDATE scm_connections SET readers='[]'","UPDATE scm_rules SET revision=2",
    'UPDATE scm_policies SET disclose=0','UPDATE scm_projects SET revision=3']){
    const {db}=await beforeUpgrade(t);
    db.exec(change);
    db.exec(migration);
    assert.equal(db.prepare("SELECT writes FROM scm_projects WHERE workspace='issue-tracker'").get().writes,0);
    assert.equal(db.prepare('SELECT mode FROM scm_rules').get().mode,'suggest');
  }
});

test('a conflicting owner code aborts before moving any accounts',async t=>{
  const {db}=await beforeUpgrade(t);
  db.exec("UPDATE workspace_codes SET workspace='app' WHERE code='issue-tracker'");
  assert.throws(()=>db.exec(migration),/CHECK/);
  assert.equal(db.prepare('SELECT workspace FROM users WHERE id=5').get().workspace,'uat');
});

test('saving a rule cannot create or broaden an owner-only automatic handoff grant',async t=>{
  const {db,env}=await beforeUpgrade(t);
  db.exec(migration);
  const ctx=workflowContext(env,{id:5,role:'admin',workspace:'issue-tracker'},sha('test'),
    status=>{throw Error('refused '+status);});
  const [rule]=(await ruleSettings(ctx)).rules;
  const body={...rule,operation:'preview'};
  await assert.rejects(ruleSettings(ctx,{...body,id:undefined}),/refused 403/);
  await assert.rejects(ruleSettings(ctx,{...body,config:{...rule.config,branches:['other']}}),/refused 403/);
  const {token}=await ruleSettings(ctx,body);
  const saved=await ruleSettings(ctx,{...body,operation:'save',token,confirmAutomatic:true});
  assert.equal(saved.revision,3);
  assert.equal((await ruleSettings(ctx)).rules[0].config.anyAssignee,true);
  db.exec("UPDATE scm_policies SET consent='replacement'");
  await assert.rejects(ruleSettings(ctx,{...body,...saved}),/refused 403/);
});

const retry=await readFile('drizzle/0064_owner_merge_rule.sql','utf8');
async function skippedActivation(t){
  const {db}=await beforeUpgrade(t);
  db.exec("UPDATE workspace_work_areas SET handoff_rule=0,revision=6 WHERE workspace='uat'");
  db.exec(migration);
  assert.equal(db.prepare('SELECT mode FROM scm_rules').get().mode,'suggest');
  return db;
}

test('the approved merge rule activates once when manual handoffs were already off',async t=>{
  const db=await skippedActivation(t);
  db.exec(retry);
  db.exec(retry);
  const row=db.prepare('SELECT * FROM scm_rules').get(),config=JSON.parse(row.config);
  assert.equal(row.mode,'automatic');
  assert.equal(row.revision,2);
  assert.equal(config.anyAssignee,true);
  assert.equal(config.checks,false);
  assert.equal(config.note,'The fix was merged into main.');
  assert.equal(config.consents.repo,'current');
  assert.equal(db.prepare('SELECT writes FROM scm_projects').get().writes,1);
  assert.equal(db.prepare('SELECT count(*) n FROM scm_actions').get().n,2);
  assert.equal(db.prepare("SELECT handoff_rule FROM workspace_work_areas WHERE workspace='issue-tracker'").get().handoff_rule,0);
});

test('retrying the approved rule skips changed permissions and settings',async t=>{
  for(const change of ["UPDATE scm_connections SET readers='[]'","UPDATE scm_rules SET revision=2",
    'UPDATE scm_policies SET disclose=0','UPDATE scm_projects SET revision=3',
    'UPDATE workspace_work_areas SET revision=7','UPDATE users SET blocked=1 WHERE id=5']){
    const db=await skippedActivation(t);
    db.exec(change);
    const auditCount=()=>db.prepare('SELECT count(*) n FROM scm_actions').get().n;
    const before=auditCount();
    db.exec(retry);
    assert.equal(db.prepare('SELECT writes FROM scm_projects').get().writes,0);
    assert.equal(db.prepare('SELECT mode FROM scm_rules').get().mode,'suggest');
    assert.equal(auditCount(),before);
  }
});
