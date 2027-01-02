import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {strFromU8,unzipSync} from 'fflate';
import {handoffMessages} from '../public/issue-workflow.js';

// Independent status rules share the work-area revision. Older clients can
// still save the combined switch, and existing projects keep their settings.
export async function verifyIssueWorkflow({db,call,json,api}){
  const project='handoff-rule', created=Date.parse('2026-01-05T09:00Z'), query='?workspace='+project;
  await db.prepare('INSERT INTO workspaces(code,name,created) VALUES(?,?,?)').bind(project,'Handoff project',created).run();
  async function account(name,role){
    const {id}=await db.prepare(`INSERT INTO users(workspace,name,email,role,password,salt,created)
      VALUES(?,?,?,?,'','',?) RETURNING id`).bind(project,name,name+'@example.invalid',role,created).first();
    const token=randomBytes(32).toString('hex');
    await db.prepare("INSERT INTO sessions(token,user_id,expires,kind) VALUES(?,?,?,'browser')")
      .bind(createHash('sha256').update(token).digest('hex'),id,Date.now()+3600000).run();
    return {id,token,cookie:'it_session_'+project+'='+token};
  }
  const admin=await account('handoff-admin','project-admin'), reporter=await account('handoff-reporter','reporter');
  const assignee=await account('handoff-assignee','reporter'), other=await account('handoff-other','reporter');
  const settingsRoute='workspaces/'+project+'/settings', workflowRoute='workspaces/'+project+'/workflow';
  const areasRoute='workspaces/'+project+'/work-areas';
  const report=(title,owner=assignee,by=reporter)=>json('POST','issues',{title,description:'Handoff rule check',assignee_id:owner?.id??null},by.token,201);
  const read=id=>json('GET','issues/'+id,undefined,admin.token);
  async function move(issue,actor,status,expected=200){
    const {version}=await read(issue.id);
    const result=await json('PATCH','issues/'+issue.id,{status,version,...(status==='Fixed'?{comment:'Fixed in build 42.'}:{})},actor.token,expected);
    if(expected===200) assert.equal(result.status,status);
    else assert.equal((await read(issue.id)).version,version,'a refused change writes nothing');
    return result;
  }
  const refuse=async(issue,actor,status,message)=>assert.equal((await move(issue,actor,status,403)).error,message);
  const sessionWorkspace=async user=>(await (await call('session'+query,{headers:{cookie:user.cookie}})).json()).workspace;

  // Off by default: a project without a saved row, and any member may set any status as before.
  const initial=await json('GET',settingsRoute,undefined,admin.token);
  assert.equal(initial.areaSettings.handoffRule,false);
  assert.equal(initial.areaSettings.revision,0);
  assert.equal((await json('GET','work-areas',undefined,other.token)).handoffRule,false);
  assert.equal(Object.hasOwn(await sessionWorkspace(other),'handoffRule'),false);
  const offIssue=await report('Closed straight from Open while the rule is off');
  await move(offIssue,other,'Closed');
  const fixedBefore=await report('Fixed before the rule was turned on');
  await move(fixedBefore,other,'Fixed');
  const progressBefore=await report('In progress before the rule was turned on');
  await move(progressBefore,assignee,'In progress');

  // Saving the setting: administrators only, validated, and guarded by the shared revision.
  await json('PATCH',workflowRoute,{handoffRule:true,revision:0},reporter.token,403);
  for(const body of [{handoffRule:'yes',revision:0},{handoffRule:1,revision:0},{handoffRule:true},{handoffRule:true,revision:-1}])
    await json('PATCH',workflowRoute,body,admin.token,400);
  const turnedOn=await json('PATCH',workflowRoute,{handoffRule:true,revision:0},admin.token);
  assert.deepEqual(turnedOn,{...initial.areaSettings,handoffRule:true,assigneeRule:true,reporterRule:true,revision:1});
  assert.deepEqual((await json('GET',settingsRoute,undefined,admin.token)).areaSettings,turnedOn);
  assert.deepEqual(await json('GET','work-areas',undefined,other.token),turnedOn);
  await json('PATCH',workflowRoute,{handoffRule:false,revision:0},admin.token,409);
  // A work-area save keeps the rule, and a workflow save keeps the work areas. Both advance one revision.
  const areas=await json('PATCH',areasRoute,{projectType:'Software engineering',workAreas:['Checkout'],revision:1},admin.token);
  assert.deepEqual(areas,{projectType:'Software engineering',workAreas:['General','Checkout'],revision:2,handoffRule:true,assigneeRule:true,reporterRule:true});
  await json('PATCH',workflowRoute,{handoffRule:false,revision:1},admin.token,409);
  const kept=await json('PATCH',workflowRoute,{handoffRule:true,revision:2},admin.token);
  assert.deepEqual(kept,{...areas,revision:3});
  assert.equal((await sessionWorkspace(other)).handoffRule,true);

  // Clarification is assigned in the first event, without claiming someone else started work.
  const question={title:'Is this expected?',description:'Discount remains after checkout.',
    status:'Needs clarification',assignee_id:other.id,idempotency_key:'clarify'};
  const create=(body,expected=201)=>json('POST','issues',body,reporter.token,expected);
  for(const status of ['Fixed','Completed','Closed','Missing','',null,42])await create({...question,status},400);
  await create({...question,status:'In progress'},403);
  await create({...question,status:'In progress',assignee_id:null},403);
  const selfAssigned=await create({...question,status:'In progress',assignee_id:reporter.id,idempotency_key:'self'});
  assert.equal(selfAssigned.status,'In progress');
  const asked=await create(question);
  const savedQuestion=await read(asked.id);
  assert.equal(savedQuestion.assignee_id,other.id);
  assert.equal(savedQuestion.status,question.status);
  assert.deepEqual(savedQuestion.history.map(e=>[e.status,e.version]),[[question.status,1]]);
  await move(asked,other,'Open');
  assert.deepEqual(await create(question,200),asked);
  await create({...question,status:'Open'},409);

  // Enforcement for each role on an assigned issue.
  const flow=await report('Checkout total is wrong');
  for(const actor of [other,reporter]) await refuse(flow,actor,'In progress',handoffMessages.assigneeOnly);
  for(const actor of [other,reporter]) await refuse(flow,actor,'Fixed',handoffMessages.assigneeOnly);
  for(const actor of [other,reporter,admin,assignee]) await refuse(flow,actor,'Closed',handoffMessages.closeWithoutFix);
  await move(flow,assignee,'In progress');
  await refuse(flow,other,'Open',handoffMessages.assigneeOnly);
  await refuse(flow,assignee,'Closed',handoffMessages.closeWithoutFix);
  await move(flow,assignee,'Open');
  await move(flow,assignee,'Fixed');
  for(const actor of [other,assignee]){
    await refuse(flow,actor,'Closed',handoffMessages.reporterOnly);
    await refuse(flow,actor,'Open',handoffMessages.reporterOnly);
  }
  await refuse(flow,reporter,'In progress',handoffMessages.assigneeOnly);
  await move(flow,assignee,'In progress');
  await move(flow,assignee,'Fixed');
  await move(flow,reporter,'Open');
  await move(flow,assignee,'Fixed');
  await move(flow,reporter,'Closed');
  for(const status of ['In progress','Fixed']){
    await refuse(flow,assignee,status,handoffMessages.reopenFirst);
    await refuse(flow,reporter,status,handoffMessages.reopenFirst);
  }
  await refuse(flow,other,'Open',handoffMessages.reporterOnly);
  await refuse(flow,assignee,'Open',handoffMessages.reporterOnly);
  await move(flow,reporter,'Open');
  // An administrator stands in for the reporter, for example after the reporter has left.
  await move(flow,assignee,'Fixed');
  await move(flow,admin,'Open');
  await move(flow,assignee,'Fixed');
  await move(flow,admin,'Closed');
  await move(flow,admin,'Open');

  // An administrator can take over work in progress and close it for the reporter.
  const started=await move(flow,assignee,'In progress');
  await refuse(flow,admin,'Closed',handoffMessages.closeWithoutFix);
  await json('PATCH','issues/'+flow.id+'/triage',{assignee_id:admin.id,version:started.version},admin.token);
  await move(flow,admin,'Fixed');
  await move(flow,admin,'Closed');

  // One request can take ownership before starting work or hand off a fix afterwards.
  const combined=await report('Save the assignee and status together',null);
  const path='issues/'+combined.id+'/update';
  const start={version:1,status:'In progress',assignee_id:assignee.id};
  await json('PATCH',path,start,other.token,403);
  await json('PATCH',path,{...start,assignee_id:-1},assignee.token,400);
  await json('PATCH',path,{...start,status:'Fixed'},assignee.token,400);
  assert.equal((await read(combined.id)).assignee_id,null);
  const taken=await json('PATCH',path,start,assignee.token);
  assert.equal(taken.version,3);
  assert.equal(taken.assignee_id,assignee.id);
  assert.equal(taken.status,'In progress');
  await json('PATCH',path,{...start,assignee_id:other.id},other.token,409);
  const evidence=new FormData();
  for(const [key,value] of Object.entries({version:'3',status:'Fixed',assignee_id:String(other.id),
    comment:'Corrected the save handler',fixed_in_build_version:'42'}))evidence.set(key,value);
  evidence.set('files',new File(['proof'],'proof.txt',{type:'text/plain'}));
  const upload=new Request('http://localhost/api/'+path,{method:'PATCH',body:evidence,headers:{Authorization:'Bearer '+assignee.token}});
  const saved=await call(path,{method:upload.method,headers:Object.fromEntries(upload.headers),body:await upload.arrayBuffer()});
  assert.equal(saved.status,200,await saved.text());
  const handedOff=await read(combined.id);
  assert.equal(handedOff.assignee_id,other.id);
  assert.equal(handedOff.status,'Fixed');
  assert.equal(handedOff.version,5);
  assert.equal(handedOff.files[0].event_version,4);
  assert.deepEqual(handedOff.history.map(e=>[e.version,e.kind,e.status]),[
    [5,'triage','Fixed'],[4,'status','Fixed'],[3,'status','In progress'],[2,'triage','Open'],[1,'status','Open']]);
  assert.equal(handedOff.history[1].comment,'Corrected the save handler');
  assert.equal(handedOff.history[1].fixed_in_build_version,'42');
  const close={version:5,status:'Closed',assignee_id:null};
  await json('PATCH',path,close,other.token,403);
  assert.equal((await json('PATCH',path,close,reporter.token)).assignee_id,null);

  // Administrators can work on unassigned issues. Other members can take ownership.
  const unassigned=await report('Nobody owns this yet',null);
  for(const actor of [other,reporter]) await refuse(unassigned,actor,'In progress',handoffMessages.unassigned);
  await move(unassigned,admin,'In progress');
  await move(unassigned,admin,'Fixed');
  await move(unassigned,admin,'Open');
  const {version}=await read(unassigned.id);
  await json('PATCH','issues/'+unassigned.id+'/triage',{assignee_id:other.id,version},other.token);
  await move(unassigned,other,'In progress');
  // Removing the assignee leaves the work waiting again.
  await json('PATCH','issues/'+unassigned.id+'/triage',{assignee_id:'',version:(await read(unassigned.id)).version},admin.token);
  await refuse(unassigned,other,'Fixed',handoffMessages.unassigned);

  // The reporter may also be the assignee and then moves the issue through every step.
  const own=await report('Found and fixed by the reporter',reporter);
  await move(own,reporter,'In progress');
  await move(own,reporter,'Fixed');
  await move(own,reporter,'Closed');

  // Issues already mid-flow keep their status and continue under the rule.
  assert.equal((await read(offIssue.id)).status,'Closed');
  assert.equal((await read(fixedBefore.id)).status,'Fixed');
  await refuse(fixedBefore,other,'Closed',handoffMessages.reporterOnly);
  await move(fixedBefore,reporter,'Closed');
  await refuse(progressBefore,reporter,'Fixed',handoffMessages.assigneeOnly);
  await move(progressBefore,assignee,'Fixed');

  // Deleting still closes an open issue: it records that no fix is needed, and only the reporter or
  // an administrator may do it, as before.
  const unwanted=await report('Reported by mistake');
  await json('POST','issues/'+unwanted.id+'/delete',{version:(await read(unwanted.id)).version},other.token,403);
  assert.equal((await json('POST','issues/'+unwanted.id+'/delete',{version:(await read(unwanted.id)).version},reporter.token)).status,'Closed');

  // Turned off again, the same refused changes go through.
  const off=await json('PATCH',workflowRoute,{handoffRule:false,revision:3},admin.token);
  assert.equal(off.handoffRule,false);
  assert.equal(Object.hasOwn(await sessionWorkspace(other),'handoffRule'),false);
  const loose=await report('Any member may close this');
  await move(loose,other,'Fixed');
  await move(loose,other,'Closed');

  // A change the rule would refuse is written only if the rule is still off. Here an administrator
  // turns it on after the request read the setting and before the status is written.
  const raced=await report('Rule turned on mid-request');
  const racedVersion=(await read(raced.id)).version;
  const racingDB={
    prepare(statement){
      if(statement.startsWith('UPDATE issues SET status='))
        racingDB.pending=db.prepare("UPDATE workspace_work_areas SET handoff_rule=1,revision=revision+1 WHERE workspace=?").bind(project).run();
      return db.prepare(statement);
    },
    async batch(statements){await racingDB.pending;return db.batch(statements);},
  };
  const response=await api(new Request('http://localhost/api/v2/issues/'+raced.id,{method:'PATCH',
    headers:{Authorization:'Bearer '+other.token,'Content-Type':'application/json'},
    body:JSON.stringify({status:'Closed',version:racedVersion})}),{DB:racingDB});
  assert.equal(response.status,409,'the rule turned on between the check and the write refuses the change');
  assert.deepEqual(await read(raced.id).then(({status,version})=>({status,version})),{status:'Open',version:racedVersion});
  assert.equal((await json('GET','work-areas',undefined,other.token)).handoffRule,true);

  const save=(statuses,revision,expected=200,handoffRule=false)=>json('PATCH',workflowRoute,{statuses,revision,handoffRule},admin.token,expected);
  for(const invalid of [[],['Fixed'],['Ready','ready'],['New'],['Resolved'],['__proto__']])await save(invalid,5,400);
  await save(['Ready'],5,400,true);
  const choices=['Queued','QA & review','Closed'];
  await json('PATCH',workflowRoute,{statuses:choices,revision:5,handoffRule:false},other.token,403);
  assert.deepEqual((await save(choices,5)).statuses,choices);
  assert.deepEqual((await sessionWorkspace(other)).statuses,choices);
  await create({...question,idempotency_key:'removed'},400);
  assert.deepEqual(await create(question,200),asked);
  const custom=await report('Custom status');
  assert.equal(custom.status,'Queued');
  await move(custom,other,'Open',400);
  await move(custom,other,'QA & review');
  assert.equal((await json('GET','issue-search?status=QA%20%26%20review',undefined,other.token)).items[0].id,custom.id);
  const workflow={revision:6,resolutionLabel:null,projectType:'Software engineering',statuses:choices,handoffRule:false,assigneeRule:false,reporterRule:false};
  assert.deepEqual((await json('GET','issues/'+custom.id+'?workflow=1',undefined,other.token)).workflow,workflow);
  assert.deepEqual((await json('GET','dashboard?today=2026-12-22',undefined,other.token)).workflow,workflow);
  assert.equal((await read(custom.id)).workflow,undefined);
  const reviewed=await create({...question,status:'QA & review',idempotency_key:'custom'});
  assert.equal(reviewed.status,'QA & review');
  await move(reviewed,other,'Queued');
  await save(['Queued'],6);
  await save(choices,6,409);
  assert.equal((await read(custom.id)).status,'QA & review');
  assert.equal((await json('GET','issues?status=QA%20%26%20review',undefined,other.token)).items[0].id,custom.id);
  assert.equal((await json('GET','statistics',undefined,admin.token)).by_status['QA & review'],1);
  await move(custom,other,'Queued');
  await move(custom,other,'QA & review',400);
  await save(['Open','Review','Fixed','Closed'],7,200,true);
  await refuse(custom,other,'Review',handoffMessages.assigneeOnly);
  await move(custom,assignee,'Review');
  await move(custom,assignee,'Fixed');

  await json('PATCH',areasRoute,{projectType:'Construction',workAreas:['Site'],revision:8},admin.token);
  assert.equal((await sessionWorkspace(other)).projectType,'Construction');
  assert.deepEqual((await save(['Open','Review','Completed','Closed'],9,200,true)).statuses,['Open','Review','Fixed','Closed']);
  await save(['Open','Fixed','Completed'],10,400);
  await move(custom,reporter,'Open');
  const completion={status:'Completed',comment:'Inspection passed',version:(await read(custom.id)).version};
  await json('PATCH','issues/'+custom.id,completion,other.token,403);
  assert.equal((await json('PATCH','issues/'+custom.id,completion,assignee.token)).status,'Fixed');
  assert.ok((await json('GET','issues?status=Completed',undefined,other.token)).items.some(i=>i.id===custom.id));
  await move(custom,reporter,'Closed');

  const choose=(resolutionLabel,revision,actor=admin,expected=200)=>
    json('PATCH',workflowRoute,{handoffRule:true,revision,resolutionLabel},actor.token,expected);
  await choose('Fixed',10,reporter,403);
  await choose('Done',10,admin,400);
  const fixed=await choose('Fixed',10);
  assert.equal(fixed.resolutionLabel,'Fixed');
  assert.deepEqual(fixed.statuses,['Open','Review','Fixed','Closed']);
  assert.equal((await sessionWorkspace(other)).resolutionLabel,'Fixed');
  assert.equal((await json('GET','issues/'+custom.id+'?workflow=1',undefined,other.token)).workflow.resolutionLabel,'Fixed');
  await choose('Completed',10,admin,409);
  assert.equal((await json('PATCH',workflowRoute,{handoffRule:true,revision:11},admin.token)).resolutionLabel,'Fixed');
  const changedType=await json('PATCH',areasRoute,{projectType:'Software engineering',workAreas:['Web'],revision:12},admin.token);
  assert.equal(changedType.resolutionLabel,'Fixed');
  assert.equal((await choose('Completed',13)).resolutionLabel,'Completed');
  assert.equal((await json('GET','dashboard?today=2026-12-22',undefined,other.token)).workflow.resolutionLabel,'Completed');
  assert.equal((await read(custom.id)).status,'Closed');
  assert.equal((await choose(null,14)).resolutionLabel,undefined);

  // Each rule is independent. Legacy saves preserve a split mode when editing the list.
  const split=(revision,assigneeRule,reporterRule,expected=200,extra={})=>
    json('PATCH',workflowRoute,{revision,assigneeRule,reporterRule,...extra},admin.token,expected);
  await split(15,true,1,400);
  await split(15,false,undefined,400);
  await split(15,false,true,400,{statuses:['Open','Closed']});
  await split(15,true,false,400,{statuses:['Review']});
  const workOnly=await split(15,true,false);
  assert.equal(workOnly.assigneeRule,true);
  assert.equal(workOnly.reporterRule,false);
  assert.deepEqual(await json('PATCH',workflowRoute,{handoffRule:true,revision:16},admin.token),{...workOnly,revision:17});
  assert.equal((await sessionWorkspace(other)).reporterRule,false);
  const separate=await report('Separate status controls');
  await refuse(separate,other,'Review',handoffMessages.assigneeOnly);
  await move(separate,admin,'Review');
  await move(separate,other,'Closed');
  await refuse(separate,other,'Fixed',handoffMessages.assigneeOnly);
  await move(separate,other,'Open');
  await move(separate,assignee,'Fixed');
  await move(separate,other,'Open');
  await json('POST','issues',{title:'Admin starts work',description:'Start unassigned',status:'Review'},admin.token,201);
  const closeOnly=await split(17,false,true);
  assert.equal(closeOnly.assigneeRule,false);
  assert.equal(closeOnly.reporterRule,true);
  for(const path of ['issues/'+separate.id+'?workflow=1','dashboard?today=2026-12-22']){
    const {workflow}=await json('GET',path,undefined,other.token);
    assert.equal(workflow.assigneeRule,false);
    assert.equal(workflow.reporterRule,true);
  }
  await create({...question,status:'Review',idempotency_key:'review-only'});
  await move(separate,other,'Review');
  await refuse(separate,reporter,'Closed',handoffMessages.closeWithoutFix);
  await move(separate,other,'Fixed');
  await refuse(separate,assignee,'Open',handoffMessages.reporterOnly);
  await refuse(separate,other,'Closed',handoffMessages.reporterOnly);
  await move(separate,reporter,'Closed');
  await refuse(separate,other,'Open',handoffMessages.reporterOnly);
  await move(separate,admin,'Open');
  await split(18,false,false);

  // Settings saved between the check and the write. Only a change that affects the status refuses it.
  const active=['Open','Review','Fixed','Closed'];
  await save(active,19);
  async function during(change,path,method,body,actor){
    let saved;
    const DB={
      prepare(statement){
        if(!saved&&/^\s*(UPDATE issues SET|INSERT INTO issues)/.test(statement))saved=db.prepare(change).bind(project).run();
        return db.prepare(statement);
      },
      async batch(statements){await saved;return db.batch(statements);},
    };
    const response=await api(new Request('http://localhost/api/v2/'+path,{method,
      headers:{Authorization:'Bearer '+actor.token,'Content-Type':'application/json'},body:JSON.stringify(body)}),{DB});
    assert.ok(saved,'the settings changed during the request');
    return {status:response.status,...await response.json()};
  }
  const total=async()=>(await db.prepare('SELECT COUNT(*) AS n FROM issues WHERE workspace=?').bind(project).first()).n;
  const unrelated='UPDATE workspace_work_areas SET revision=revision+1 WHERE workspace=?';
  const retire=`UPDATE workspace_work_areas SET statuses='["Open","Fixed","Closed"]',revision=revision+1 WHERE workspace=?`;
  const enableRule='UPDATE workspace_work_areas SET handoff_rule=1,revision=revision+1 WHERE workspace=?';
  const restore=()=>db.prepare('UPDATE workspace_work_areas SET statuses=?,handoff_rule=0 WHERE workspace=?').bind(JSON.stringify(active),project).run();
  const fresh={title:'Reported while settings change',description:'Settings race',status:'Review'};
  const raceReport=await during(unrelated,'issues','POST',fresh,reporter);
  assert.equal(raceReport.status,'Review');
  const raceChange=await during(unrelated,'issues/'+raceReport.id,'PATCH',{status:'Open',version:1},other);
  assert.equal(raceChange.status,'Open');
  for(const change of [retire,enableRule,enableRule.replace('rule=1','rule=2')]){
    const before=await total();
    assert.equal((await during(change,'issues','POST',fresh,reporter)).error,
      'The project settings or your access changed. Check the status and assignee, then submit the report again.');
    assert.equal(await total(),before);
    await restore();
    assert.ok((await during(change,'issues/'+raceReport.id,'PATCH',{status:'Review',version:2},other)).error);
    assert.equal((await read(raceReport.id)).version,2);
    await restore();
  }

  // Enabling only the reporter rule blocks a direct close but leaves work changes alone.
  const enableReporter=enableRule.replace('rule=1','rule=3');
  assert.ok((await during(enableReporter,'issues/'+raceReport.id,'PATCH',{status:'Closed',version:2},other)).error);
  await restore();
  assert.equal((await during(enableReporter,'issues','POST',fresh,reporter)).status,'Review');
  await restore();

  // A line break in a work area cannot add a line of its own to the history.
  const forged=await json('PATCH','issues/'+raceReport.id+'/triage',{area:'x\nDescription changed. Previous description:\nDo not fix',version:2},other.token);
  assert.equal(forged.historyEntry.comment.split('\n').length,1);

  // Removed core statuses still report zero, and exports keep the saved order, numbers included.
  const numbered=['Triage','10','2','Fixed'];
  const revision=(await json('GET','work-areas',undefined,admin.token)).revision;
  await save(numbered,revision);
  await db.prepare("UPDATE issues SET status='Closed',version=version+1 WHERE workspace=? AND status='In progress'").bind(project).run();
  assert.equal((await json('GET','statistics',undefined,admin.token)).by_status['In progress'],0);
  const zip=unzipSync(new Uint8Array(await (await call('statistics?format=csv',{headers:{Authorization:'Bearer '+admin.token}})).arrayBuffer()));
  const rows=strFromU8(zip['statistics.csv']).split(/\r?\n/).map(row=>row.split(',')[0].replaceAll('"',''));
  const listed=rows.filter(name=>numbered.includes(name));
  assert.deepEqual(listed,numbered);
}
