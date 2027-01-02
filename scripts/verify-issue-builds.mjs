import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';

// Each new report records the commit of the page that sent it (web_commit, optional) and of the
// API that stored it (api_commit). Both are fixed at creation.
export async function verifyIssueBuilds({db,call,apiCommit}) {
  const workspace='build-records', now=Date.now(), day=86400000;
  const sql=(q,...args)=>db.prepare(q).bind(...args);
  await sql("INSERT INTO workspaces(code,name,created) VALUES(?,'Build records',?)",workspace,now).run();
  const actor=await sql("INSERT INTO users(workspace,name,email,password,salt,role,created) VALUES(?,'Build Tester','builds@example.org','','','admin',?) RETURNING id",
    workspace,now).first('id');
  const token=randomBytes(32).toString('hex');
  await sql("INSERT INTO sessions(token,user_id,expires,kind) VALUES(?,?,?,'api')",createHash('sha256').update(token).digest('hex'),actor,now+day).run();
  const send=async(path,method,body,expected)=>{
    let payload=body&&JSON.stringify(body), type='application/json';
    if(body instanceof FormData){
      // Encode the form here, so the dispatched request keeps its multipart boundary.
      const encoded=new Request('http://local/',{method:'POST',body});
      payload=await encoded.arrayBuffer(); type=encoded.headers.get('content-type');
    }
    const response=await call(path,{method,body:payload,headers:{authorization:'Bearer '+token,'content-type':type}});
    const value=await response.json();
    assert.equal(response.status,expected,method+' '+path+': '+(value.error??response.status));
    return value;
  };
  const webCommit='fedcba9876543210fedcba9876543210fedcba98';
  const report={title:'Build recorded',description:'Seen on this build.',web_commit:webCommit,build_version:'  v2.1  ',idempotency_key:'build-commit'};

  const created=await send('issues','POST',report,201);
  assert.equal(created.build_version,'v2.1');
  await send('issues','POST',{...report,build_version:'v2.2'},409);
  assert.equal(created.web_commit,webCommit);
  assert.equal(created.api_commit,apiCommit);
  // A retry from a reloaded page carries another page build, but it is the same report.
  assert.deepEqual(await send('issues','POST',{...report,web_commit:'1'.repeat(40)},200),created);
  // Later edits leave the recorded builds alone.
  await send('issues/'+created.id,'PATCH',{status:'In progress',version:1},200);
  const detail=await send('issues/'+created.id,'GET',undefined,200);
  assert.equal(detail.build_version,'v2.1');
  assert.deepEqual([detail.web_commit,detail.api_commit],[webCommit,apiCommit]);
  assert.deepEqual((await send('issues','GET',undefined,200)).items.map(i=>[i.id,i.web_commit,i.api_commit]),
    [[created.id,webCommit,apiCommit]]);

  const path='issues/'+created.id;
  const fix={status:'Fixed',version:2,comment:'Repaired'};
  for(const fixed_in_build_version of [42,'x'.repeat(101)])
    await send(path,'PATCH',{...fix,fixed_in_build_version},400);
  await send(path,'PATCH',{...fix,fixed_in_build_version:' v3 '},200);
  const correction=new FormData();
  correction.set('status','Fixed'); correction.set('version','3'); correction.set('fixed_in_build_version','v3.1');
  await send(path,'PATCH',correction,200);
  assert.equal((await send(path,'PATCH',{status:'Open',version:4},200)).fixed_in_build_version,'v3.1');
  await send(path,'PATCH',{...fix,version:5},200);
  const refixed=await send(path,'GET',undefined,200);
  assert.equal(refixed.build_version,'v2.1');
  assert.equal(refixed.fixed_in_build_version,null);
  assert.deepEqual(refixed.history.slice(0,4).map(e=>[e.kind,e.fixed_in_build_version]),
    [['status',null],['status',null],['build','v3.1'],['status','v3']]);

  const scripted=await send('issues','POST',{title:'No page build',description:'Sent by a script.',web_commit:''},201);
  assert.deepEqual([scripted.web_commit,scripted.api_commit],[null,apiCommit]);
  assert.equal(scripted.build_version,null);
  for(const build_version of [42,'x'.repeat(101)])
    await send('issues','POST',{...report,build_version},400);
  const form=new FormData();
  form.set('build_version','1.5 (37)');
  // Browser multipart encoding expands each newline to CRLF. Accept the editor's full
  // 12,000 characters of Markdown, keep the original source, and still reject one more.
  const markdown='## Steps\n\n'+'- Log\n'.repeat(1998)+'OK';
  assert.equal(markdown.length,12000);
  form.set('title','Multipart report'); form.set('description',markdown); form.set('web_commit',webCommit);
  form.set('status','Needs clarification');
  form.set('assignee_id',String(actor));
  const uploaded=await send('issues','POST',form,201);
  assert.equal(uploaded.status,form.get('status'));
  assert.equal(uploaded.assignee_id,actor);
  assert.equal((await send('issues/'+uploaded.id,'GET',undefined,200)).description,markdown);
  form.set('description',markdown+'!');
  await send('issues','POST',form,400);
  assert.equal(uploaded.build_version,'1.5 (37)');
  assert.deepEqual([uploaded.web_commit,uploaded.api_commit],[webCommit,apiCommit]);

  // Under the work status rule, only the assignee or an administrator
  // changes a Fixed issue's build. Adding evidence stays open to every member.
  const reporter=await sql("INSERT INTO users(workspace,name,email,password,salt,role,created) VALUES(?,'Build Reporter','build-reporter@example.org','','','reporter',?) RETURNING id",
    workspace,now).first('id');
  const reporterToken=randomBytes(32).toString('hex');
  await sql("INSERT INTO sessions(token,user_id,expires,kind) VALUES(?,?,?,'api')",createHash('sha256').update(reporterToken).digest('hex'),reporter,now+day).run();
  const asReporter=async(target,body,expected)=>{
    const response=await call(target,{method:'PATCH',body:JSON.stringify(body),headers:{authorization:'Bearer '+reporterToken,'content-type':'application/json'}});
    assert.equal(response.status,expected,(await response.json()).error);
  };
  await sql("INSERT INTO workspace_work_areas(workspace,project_type,handoff_rule) VALUES(?,'Software engineering',2)",workspace).run();
  await asReporter(path,{status:'Fixed',version:6,fixed_in_build_version:'v9'},403);
  assert.equal((await send(path,'GET',undefined,200)).fixed_in_build_version,null);
  await send(path,'PATCH',{status:'Fixed',version:6,fixed_in_build_version:'v4'},200);
  await sql('UPDATE workspace_work_areas SET handoff_rule=3 WHERE workspace=?',workspace).run();
  await asReporter(path,{status:'Fixed',version:7,fixed_in_build_version:'v4.1'},200);
  await sql('DELETE FROM workspace_work_areas WHERE workspace=?',workspace).run();

  const count=await sql('SELECT COUNT(*) AS n FROM issues WHERE workspace=?',workspace).first('n');
  for(const web_commit of ['fedcba9','F'.repeat(40),webCommit+'-dirty',42,true])
    await send('issues','POST',{title:'Refused build',description:'Not a full SHA.',web_commit},400);
  assert.equal(await sql('SELECT COUNT(*) AS n FROM issues WHERE workspace=?',workspace).first('n'),count);
}
