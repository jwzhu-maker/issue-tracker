import assert from 'node:assert/strict';
import {maintainProjects,threeMonthsAfter} from '../server/project-lifecycle.mjs';

export function readTar(buffer){
  const files=new Map();
  for(let offset=0;buffer[offset];){
    const name=buffer.toString('utf8',offset,offset+100).split('\0')[0];
    const size=parseInt(buffer.toString('ascii',offset+124,offset+136),8);
    files.set(name,buffer.subarray(offset+512,offset+512+size));
    offset+=512+Math.ceil(size/512)*512;
  }
  return files;
}

export async function verifyProjectLifecycle({db,bucket,call,json,owner,password,outbox}){
  const project='archive-test', path='workspaces/'+project, day=86400000;
  const lead={email:'lifecycle-admin@example.invalid',name:'Lifecycle admin',password};
  const member={email:'lifecycle-member@example.invalid',name:'Lifecycle member',password};
  await json('POST','workspaces',{code:project,name:'Retention test',admin:lead},owner,201);
  await json('POST',path+'/admins',{email:'second-admin@example.invalid',name:'Second',password},owner,201);
  await json('PATCH',path+'/settings',{minLength:8,requireUpper:false,requireLower:false,requireNumber:false,requireSymbol:false,
    storageMiB:null,videoMiB:20,requireReporterVerification:false},owner);
  await json('POST',path+'/members',member,owner,201);
  const login=async(account,status=200)=>{
    const response=await call('login?workspace='+project,{method:'POST',headers:{'cf-connecting-ip':'192.0.2.190'},
      body:JSON.stringify({identity:account.email,password,api:true})});
    const body=await response.json();
    assert.equal(response.status,status,body.error);
    return body.access_token;
  };
  const admin=await login(lead), reporter=await login(member);
  const mode=(status,actor,expected=200)=>json('PATCH',path+'/lifecycle',{status},actor,expected);
  const row=()=>db.prepare('SELECT * FROM workspace_lifecycle WHERE workspace=?').bind(project).first();
  const exported=actor=>call(path+'/export',{headers:{Authorization:'Bearer '+actor}});
  assert.equal((await exported(reporter)).status,403);
  await mode('Archive',reporter,403);
  await json('PATCH','workspaces/web/lifecycle',{status:'Archive'},admin,403);
  await json('PATCH','workspaces/uat/lifecycle',{status:'Archive'},owner,403);
  const issue=await json('POST','issues',{title:'Backup ticket',description:'Visible in the export'},reporter,201);
  const file=crypto.randomUUID(), bytes='attachment bytes';
  await bucket.put(file,bytes);
  await db.prepare("INSERT INTO files(id,issue_id,name,type,size) SELECT ?,id,'notes.txt','text/plain',? FROM issues WHERE workspace=? AND number=?")
    .bind(file,bytes.length,project,issue.id).run();

  const tick=async now=>{
    const result=await call('test-maintenance',{method:'POST',headers:{'x-test-time':String(now)}});
    assert.equal(result.status,200);
  };
  const now=Date.now();
  const dueNotice=()=>db.prepare('UPDATE workspace_lifecycle SET activity_at=?,check_at=?,warned_at=NULL WHERE workspace=?')
    .bind(now-100*day,now,project).run();
  const notices=()=>outbox.filter(m=>m.subject==='Your project will be archived in two weeks');
  await dueNotice();await tick(now);await tick(now);
  assert.equal(notices().length,1);
  assert.deepEqual(notices()[0].to,[lead.email,'second-admin@example.invalid']);
  assert.equal((await row()).check_at,now+14*day);
  assert.equal((await row()).delete_at,null);
  await login(member);
  assert.equal((await row()).warned_at,null);
  assert.ok((await row()).check_at>now+60*day);

  await dueNotice();await tick(now);
  await tick(now+14*day-1);assert.equal((await row()).delete_at,null);
  await tick(now+14*day);
  assert.equal((await row()).delete_at,threeMonthsAfter(now+14*day));
  await login(member,403);
  assert.equal((await call('issues',{headers:{Authorization:'Bearer '+reporter}})).status,401);
  const archivedAdmin=await login(lead);
  assert.equal((await row()).delete_at,threeMonthsAfter(now+14*day));
  assert.equal((await json('GET','issues/'+issue.id,undefined,archivedAdmin)).title,'Backup ticket');
  const exportResponse=await exported(archivedAdmin);
  assert.equal(exportResponse.status,200);
  const files=readTar(Buffer.from(await exportResponse.arrayBuffer()));
  for(const [path,bytes] of files){
    if(path.endsWith('.json')){
      const content=bytes.toString('utf8');
      assert.equal(content,JSON.stringify(JSON.parse(content),null,2)+'\n',path);
    }
  }
  assert.equal(files.get('attachments/'+file).toString(),bytes);
  assert.equal(JSON.parse(files.get('issues/1.json'))[0].title,'Backup ticket');
  assert.equal(JSON.parse(files.get('members/1.json')).length,3);
  assert.doesNotMatch(files.get('members/1.json').toString(),/password|verification_hash|salt/);
  await mode('Active',archivedAdmin);
  assert.equal((await row()).delete_at,null);
  await login(member);
  await mode('Archive',admin);
  assert.ok(Math.abs((await row()).delete_at-threeMonthsAfter(Date.now()))<5000);
  await db.prepare('UPDATE workspace_lifecycle SET check_at=?,delete_at=? WHERE workspace=?').bind(now,now,project).run();
  await json('GET','issues/'+issue.id,undefined,archivedAdmin,401);
  await mode('Active',admin,401);
  // An R2 outage cannot discard the only copy of the object key.
  await maintainProjects({DB:db,BUCKET:{delete:async()=>{throw Error('simulated R2 outage');}}},now);
  assert.ok(await db.prepare('SELECT id FROM files WHERE id=?').bind(file).first());
  await tick(now+3600000);await tick(now+3600000);
  assert.equal(await row(),null);
  assert.equal(await bucket.head(file),null);
  for(const name of ['issues','users','project_reviews','workspace_codes','workspace_limits','workspace_work_areas']){
    assert.equal(await db.prepare('SELECT 1 FROM '+name+' WHERE workspace=?').bind(project).first(),null);
  }
  assert.equal((await json('GET','session?workspace='+project)).workspace,null);
  assert.equal((await json('GET','issues/17?workspace=uat',undefined,owner)).title,'Existing UAT ticket');
  assert.equal(await db.prepare("SELECT 1 FROM workspace_lifecycle WHERE workspace='uat'").first(),null);
  assert.equal(new Date(threeMonthsAfter(Date.UTC(2023,10,30))).toISOString(),'2024-02-29T00:00:00.000Z');
}
