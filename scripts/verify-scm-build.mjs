import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {readFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHmac,generateKeyPairSync,randomBytes,createHash} from 'node:crypto';
import {readBuildInfo} from './build-info.mjs';
import assert from 'node:assert/strict';

// Run after npm run build. Use the production modules, migrations, schedule and
// limiter with disposable bindings. Outbound requests never leave Miniflare.
const dir=resolve('dist/server');
const config=JSON.parse(await readFile(dir+'/wrangler.json'));
const files=(await readdir(dir,{recursive:true})).filter(f=>/\.(?:m?js|wasm)$/.test(f)&&f!==config.main);
const modules=await Promise.all([config.main,...files].map(async file=>({
  type:file.endsWith('.wasm')?'CompiledWasm':'ESModule',path:resolve(dir,file),contents:await readFile(resolve(dir,file)),
})));
const auth={1:randomBytes(32).toString('hex'),2:randomBytes(32).toString('hex')};
const origin='https://worker.test';
const source='d'.repeat(40);
const repo={id:543,path_with_namespace:'sample/test'};
const token=randomBytes(16).toString('hex');
const mr={title:'SMOKE-7 Improve page',iid:5,target_project_id:543,project_id:543,author:{username:'dev'},source_branch:'feat/a',
  sha:source,state:'opened',updated_at:new Date().toISOString()};
let calls=0;
const limiter=config.ratelimits.find(v=>v.name==='SCM_HOOK_LIMITER');
assert.ok(limiter,'Worker build must include the webhook rate limiter');
assert.ok(config.triggers.crons.includes('1-59/5 * * * *'));
const githubRepo={id:351,full_name:'test/site',permissions:{admin:true}};
const gp={number:92,title:'SMOKE-7',state:'open',base:{repo:githubRepo,ref:'main'},head:{ref:'feature/branch',sha:source},user:{login:'dev'},updated_at:new Date().toISOString()};
let conclusion='failure';
const ghSecret=randomBytes(32).toString('hex');
const githubKey=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'});
const bucketRepo={uuid:'{'+crypto.randomUUID()+'}',full_name:'sample/store'};
const bp={id:70,title:'SMOKE-7',state:'OPEN',destination:{repository:bucketRepo},source:{branch:{name:'topic'},commit:{hash:source}},
  participants:[{user:{uuid:'reviewer'},approved:true}],author:{display_name:'Dev'}};
const options={
  modules,modulesRoot:dir,compatibilityDate:config.compatibility_date,compatibilityFlags:config.compatibility_flags,
  d1Databases:['DB'],r2Buckets:['BUCKET'],ratelimits:{[limiter.name]:{namespace_id:limiter.namespace_id,simple:limiter.simple}},
  bindings:{SCM_CONNECTION_KEY:randomBytes(32).toString('hex'),SCM_WEBHOOK_ORIGIN:origin,SCM_PROVIDERS:'github,gitlab,bitbucket,codecommit',
    GITHUB_APP_ID:'5001',GITHUB_APP_CLIENT_ID:'testABC',GITHUB_APP_PRIVATE_KEY:githubKey,
    GITHUB_WEBHOOK_SECRET:ghSecret,SCM_WORKSPACES:'smoke',SCM_AUTOMATION_WORKSPACE:'smoke'},
  outboundService:async req=>{
    const u=new URL(req.url);
    if(u.hostname==='github.com'){
      if(u.pathname==='/login/device/code')return Response.json({device_code:'device-secret',user_code:'GHTEST',expires_in:600});
      if(u.pathname==='/login/oauth/access_token')return Response.json({access_token:'gh-test'});
    }
    if(u.hostname==='api.github.com'){
      const path=u.pathname;
      if(path==='/app')return Response.json({id:5001,client_id:'testABC',permissions:{pull_requests:'read'}});
      if(path==='/repos/test/site')return Response.json(githubRepo);
      if(path==='/repos/test/site/installation')return Response.json({id:7001,permissions:{pull_requests:'read'}});
      if(path==='/app/installations/7001/access_tokens'){
        const grant=await req.json();
        assert.deepEqual(grant.repository_ids,[351]);
        if(grant.permissions.checks){
          assert.deepEqual(grant.permissions,{checks:'read',statuses:'read'});
          return Response.json({token:'gh-checks-only'});
        }
        assert.deepEqual(grant.permissions,{pull_requests:'read'});
        return Response.json({token:'gh-pr-only'});
      }
      if(path.startsWith('/repos/test/site/commits/'+source+'/')){
        assert.equal(req.headers.get('Authorization'),'Bearer gh-checks-only');
        if(path.endsWith('/status'))return Response.json({sha:source,total_count:0,statuses:[]});
        if(path.endsWith('/check-suites'))return Response.json({total_count:0,check_suites:[]});
        if(path.endsWith('/check-runs'))return Response.json({total_count:1,check_runs:[{head_sha:source,status:'completed',conclusion}]});
      }
      assert.equal(req.headers.get('Authorization'),'Bearer gh-pr-only');
      if(path==='/repos/test/site/pulls')return Response.json([gp]);
      if(path==='/repos/test/site/pulls/92')return Response.json(gp);
      if(path==='/repos/test/site/pulls/92/reviews')return Response.json([{user:{id:1},state:'APPROVED',commit_id:source}]);
    }
    if(u.hostname==='api.bitbucket.org'){
      assert.equal(req.headers.get('Authorization'),'Bearer '+token);
      if(u.pathname==='/2.0/repositories/sample/store')return Response.json(bucketRepo);
      if(u.pathname.endsWith('/pullrequests'))return Response.json({values:[bp]});
      if(u.pathname.endsWith('/pullrequests/70'))return Response.json(bp);
      if(u.pathname.endsWith('/commit/'+source+'/statuses'))return Response.json({values:[{key:'ci',state:'FAILED'}]});
    }
    assert.equal(u.hostname,'gitlab.com');
    assert.equal(req.headers.get('PRIVATE-TOKEN'),token);
    if(u.pathname==='/api/v4/projects/sample%2Ftest')return Response.json(repo);
    if(u.pathname==='/api/v4/projects/543/merge_requests')return Response.json([mr]);
    if(u.pathname==='/api/v4/projects/543/merge_requests/5'){calls++;return Response.json(mr);}
    if(u.pathname.endsWith('/5/approvals'))return Response.json({project_id:543,iid:5,approved_by:[{user:{id:2}}]});
    if(u.pathname.endsWith('/5/approval_state'))return Response.json({rules:[]});
    if(u.pathname.endsWith('/5/pipelines'))return Response.json([{id:123,sha:source,status:'failed'}]);
    if(u.pathname.endsWith('/123/jobs'))return Response.json([{status:'failed',commit:{id:source}}]);
    return new Response(null,{status:404});
  },
};
const mf=new Miniflare(convertV4MiniflareOptions(options));
try{
  const db=await mf.getD1Database('DB');
  const read=async(path,method='GET',body,as=1)=>{
    const url=origin+'/api/v2/as/'+as+'/'+path+'?workspace=smoke';
    const res=await mf.dispatchFetch(url,{method,headers:{origin,cookie:'it_account_'+as+'='+auth[as],
      'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
    const data=await res.json();
    assert.equal(res.status,200,method+' '+path+' '+res.status+' '+data.error);
    assert.match(res.headers.get('cache-control')||'',/no-store/);
    return data;
  };
  const root=resolve('dist/.openai/drizzle');
  const journal=JSON.parse(await readFile(root+'/meta/_journal.json','utf8')).entries;
  assert.ok(journal.some(entry=>entry.tag==='0053_scm_signals'));
  assert.ok(journal.some(entry=>entry.tag==='0055_scm_workflows'));
  for(const entry of journal){
    const sql=await readFile(root+'/'+entry.tag+'.sql','utf8');
    await db.batch(sql.split('--> statement-breakpoint').filter(s=>s.trim()).map(s=>db.prepare(s)));
  }
  await db.prepare("INSERT INTO workspaces(code,name,created) VALUES ('smoke','Test',1)").run();
  for(const i of [1,2]){
    await db.prepare("INSERT INTO users(id,workspace,name,email,password,salt,role,created,first_admin) VALUES (?,'smoke',?,?,'','',?,1,?)")
      .bind(i,'User'+i,'test'+i+'@test.invalid',i===1?'admin':'reporter',i===1?1:0).run();
    await db.prepare("INSERT INTO sessions(token,user_id,expires,kind) VALUES (?,?,?,'browser')")
      .bind(createHash('sha256').update(auth[i]).digest('hex'),i,Date.now()+1800000).run();
  }
  await db.prepare("INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,created,updated,version) VALUES ('smoke',7,'smoke7','Test','','High','General','Open',1,1,1,1)").run();
  const build=await (await mf.dispatchFetch(origin+'/api/version')).json();
  const {commit}=readBuildInfo();
  assert.equal(build.commit,commit,'Rebuild the Worker before checking repository connections');
  const route='scm/connections',pulls='issues/7/pull-requests';
  const visible=()=>read(pulls,'GET',undefined,2);
  const expectState=async expected=>{
    for(let n=0;n<30;n++)if((await visible()).pulls?.[0]?.state===expected)return;
    assert.fail('PR never updated to '+expected);
  };
  const sign=(secret,value)=>'sha256='+createHmac('sha256',secret).update(value).digest('hex');
  const postHook=async(hook,body,headers,status=202)=>{
    const res=await mf.dispatchFetch(hook,{method:'POST',headers:{'content-type':'application/json',...headers},body});
    const data=await res.text();
    assert.equal(res.status,status,data);
  };
  const allow=async(c,revision)=>read(route+'/'+c.id,'PATCH',{revision,readers:[2],approved:true});
  const enable=async c=>{
    assert.equal((await visible()).pulls[0].signals,undefined);
    await read(route+'/'+c.id,'PATCH',{revision:3,signalApproval:true,signals:{reviews:true,checks:true}});
  };
  const verifySignals=async expected=>{
    let signals;
    for(let attempt=0;attempt<60;attempt++){
      signals=(await visible()).pulls[0].signals;
      if(signals?.checks?.state===expected&&signals?.reviews?.approvals===1)break;
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    assert.equal(signals?.reviews?.approvals,1);
    assert.equal(signals?.checks?.state,expected);
    assert.equal(signals?.reviews?.source,source);
    assert.equal(signals?.checks?.source,source);
  };
  const finish=async(c,provider,revision=4)=>{
    const result=await visible();
    assert.equal(result.pulls.length,1);
    assert.equal(result.pulls[0].provider,provider);
    assert.deepEqual(await read(pulls),{enabled:false});
    await read(route+'/'+c.id,'DELETE',{revision});
    assert.deepEqual(await visible(),{enabled:false});
    assert.equal(await db.prepare('SELECT count(*) AS n FROM scm_pulls').first('n'),0);
    assert.equal(await db.prepare('SELECT count(*) AS n FROM scm_signals').first('n'),0);
    assert.equal(await db.prepare('SELECT count(*) AS n FROM scm_releases').first('n'),0);
    console.log('Verified',provider,'and removed connection');
  };

  const setup=await read(route,'POST',{provider:'gitlab',token,path:repo.path_with_namespace,approved:true});
  const current=await read(route);
  assert.deepEqual(current.providers,['github','gitlab','bitbucket','codecommit']);
  assert.equal(current.connections[0].state,'pending');
  for(const secret of [token,setup.secret])assert.ok(!JSON.stringify(current).includes(secret));
  await allow(setup,1);
  const deliver=(secret,delivery,status)=>postHook(setup.hook,
    JSON.stringify({object_kind:'merge_request',project:repo,object_attributes:mr}),
    {'x-gitlab-token':secret,'idempotency-key':delivery,'x-gitlab-event':'Merge Request Hook'},status);
  await deliver('wrong','bad',401);
  await deliver(setup.secret,'one',202);
  await expectState('Open');
  assert.deepEqual(await read(pulls),{enabled:false});
  await deliver(setup.secret,'one',202);
  assert.equal(calls,1);
  mr.state='merged';
  await deliver(setup.secret,'two',202);
  await expectState('Merged');
  await enable(setup);
  await verifySignals('failed');
  // A new reference without a webhook should be discoverable from the empty issue.
  await db.prepare("INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,created,updated,version) VALUES ('smoke',8,'smoke8','Test','','High','General','Open',1,1,1,1)").run();
  await read(route+'/'+setup.id,'PATCH',{revision:4,readers:[1,2],approved:true,signalApproval:true});
  const emptyIssue='issues/8/pull-requests';
  const empty=await read(emptyIssue);
  assert.deepEqual(empty.pulls,[]);
  const [discovery]=empty.syncTargets;
  assert.equal(discovery.id,setup.id);
  mr.title='SMOKE-7 SMOKE-008 Improve page';
  const discovered=await read(route+'/'+discovery.id+'/sync-issue','POST',{revision:discovery.revision,issue:8});
  assert.equal(discovered.queued,1);
  for(let n=0;n<30;n++)if((await read(emptyIssue)).pulls.length)break;
  assert.equal((await read(emptyIssue)).pulls[0].title,mr.title);
  await read(route+'/'+setup.id,'PATCH',{revision:5,readers:[2],approved:true,signalApproval:true});
  await finish(setup,'GitLab',6);

  const gh=await read(route,'POST',{provider:'github',path:'test/site',approved:true});
  assert.equal(gh.userCode,'GHTEST');
  await read(route+'/'+gh.id+'/verify','POST',{revision:1});
  await allow(gh,2);
  await expectState('Open');
  gp.state='closed';
  gp.merged_at=new Date().toISOString();
  const event=JSON.stringify({action:'closed',repository:githubRepo,installation:{id:7001},pull_request:gp});
  await postHook(origin+'/api/scm/hooks/github',event,{'x-github-event':'pull_request','x-hub-signature-256':sign(ghSecret,event),'x-github-delivery':'github-test'});
  await expectState('Merged');
  await enable(gh);
  await verifySignals('failed');
  conclusion='success';
  const rerun=JSON.stringify({repository:githubRepo,installation:{id:7001},check_run:{head_sha:source}});
  await postHook(origin+'/api/scm/hooks/github',rerun,{'x-github-event':'check_run','x-hub-signature-256':sign(ghSecret,rerun),
    'x-github-delivery':'github-rerun'});
  await verifySignals('passed');
  assert.deepEqual(await read(pulls),{enabled:false});
  await read(route+'/'+gh.id,'PATCH',{revision:4,readers:[1,2],approved:true,signalApproval:true});
  // A manual issue refresh should fetch new checks even without a webhook or
  // PR timestamp change, leaving the repository settings revision untouched.
  const [target]=(await read(pulls)).syncTargets;
  assert.equal(target.id,gh.id);
  conclusion='failure';
  const sync=await read(route+'/'+target.id+'/sync-issue','POST',{revision:target.revision,issue:7});
  assert.equal(sync.queued,1);
  await verifySignals('failed');
  conclusion='success';
  const workflows='scm/workflows';
  const policy=await read(workflows,'POST',{operation:'policy',connection:gh.id,revision:5,enable:true,
    disclose:true,approved:true,confirmDisclosure:true,production:'prod',signed:true});
  assert.ok(policy.signingKey);
  assert.equal(JSON.stringify(await read(workflows)).includes(policy.signingKey),false);
  await postHook(origin+'/api/scm/hooks/github',event,{'x-github-event':'pull_request',
    'x-hub-signature-256':sign(ghSecret,event),'x-github-delivery':'github-workflow'});
  await verifySignals('passed');
  await read(workflows,'POST',{operation:'project',revision:0,writes:true,confirmWrites:true});
  const draft={mode:'suggest',config:{repositories:[gh.id],target:'Fixed',trigger:'production',
    name:'Ship to production',checks:true,approvals:1,branches:['main']}};
  const preview=()=>read(workflows,'POST',{...draft,operation:'preview'});
  assert.equal((await preview()).results[0].reason,'release');
  const time=String(Math.floor(Date.now()/1000));
  const body=JSON.stringify({id:'deploy-1',version:1,source,environment:'prod',occurred:Date.now(),outcome:'deployed'});
  const report=()=>postHook(policy.url,body,{'x-scm-time':time,
    'x-scm-signature':sign(policy.signingKey,[gh.id,time,body].join('\n'))});
  await report();
  await report();
  const proposed=await preview();
  assert.equal(proposed.results[0].reason,'ready');
  assert.equal(await db.prepare('SELECT count(*) AS n FROM events').first('n'),0);
  await read(workflows,'POST',{...draft,token:proposed.token,operation:'save'});
  const view=await visible();
  assert.equal(view.pulls[0].deployments[0].outcome,'deployed');
  assert.ok(view.workflows[0].canApply);
  const act=({rule,revision,version,token},operation)=>read('issues/7/workflows','POST',
    {rule,revision,version,token,operation,comment:'Released'},2);
  await act(view.workflows[0],'apply');
  const applied=(await visible()).workflows[0];
  assert.ok(applied.canUndo);
  assert.equal(applied.from,'Fixed');
  await act(applied,'undo');
  assert.equal((await visible()).workflows[0].state,'undone');
  assert.equal(await db.prepare("SELECT count(*) AS n FROM scm_actions WHERE action IN ('apply','undo')").first('n'),2);
  assert.equal(await db.prepare("SELECT count(*) AS n FROM events WHERE kind='status'").first('n'),2);
  // Run the built scheduled handler, including the normal discovery cycle.
  const tick=async()=>{
    const result=await (await mf.getWorker()).scheduled({cron:'1-59/5 * * * *'});
    assert.equal(result.outcome,'ok');
  };
  await tick();await tick();
  const pilot={mode:'automatic',config:{...draft.config,note:'Release verified by the project.',
    targetAssignee:'author',authors:[{provider:'github',login:'dev',member:2}]}};
  const dryRun=await read(workflows,'POST',{operation:'preview',...pilot});
  assert.equal(dryRun.results[0].targetAssignee,'User2');
  const rule=await read(workflows,'POST',{operation:'save',...pilot,token:dryRun.token,confirmAutomatic:true});
  await tick();
  assert.equal(await db.prepare('SELECT count(*) AS n FROM events').first('n'),2,'no retroactive automation');
  const deployment=JSON.stringify({action:'created',repository:githubRepo,installation:{id:7001},
    deployment_status:{id:223,state:'success',updated_at:new Date().toISOString()},
    deployment:{id:332,sha:source,environment:'prod'}});
  const notify=()=>postHook(origin+'/api/scm/hooks/github',deployment,{'x-github-event':'deployment_status',
    'x-hub-signature-256':sign(ghSecret,deployment),'x-github-delivery':'github-deployed'});
  await notify();await tick();await notify();await tick();
  const automated=(await read(pulls)).workflows.find(r=>r.rule===rule.id);
  assert.equal(automated.state,'applied');
  assert.equal(automated.version,5);
  const assigned=()=>db.prepare("SELECT assignee_id FROM issues WHERE ref='smoke7'").first('assignee_id');
  assert.equal(await assigned(),2);
  assert.equal(await db.prepare("SELECT count(*) AS n FROM scm_actions WHERE issue IS NOT NULL AND action='automatic'").first('n'),1);
  await read(workflows,'POST',{operation:'pause',...rule});
  const paused=(await read(pulls)).workflows.find(r=>r.rule===rule.id);
  assert.ok(paused.canUndo);
  await read('issues/7/workflows','POST',{...paused,operation:'undo'});
  assert.equal(await assigned(),null);
  assert.equal(await db.prepare("SELECT count(*) AS n FROM events WHERE kind='status'").first('n'),4);
  await read(route+'/'+gh.id,'PATCH',{revision:6,readers:[2],approved:true,signalApproval:true});
  await finish(gh,'GitHub',7);

  const bb=await read(route,'POST',{provider:'bitbucket',path:'sample/store',approved:true,token});
  await allow(bb,1);
  const bbEvent=async key=>{
    const raw=JSON.stringify({repository:bucketRepo,pullrequest:bp});
    await postHook(bb.hook,raw,{'x-event-key':key,'x-hub-signature':sign(bb.secret,raw),'x-request-uuid':key});
  };
  await bbEvent('pullrequest:created');
  await expectState('Open');
  bp.state='DECLINED';
  await bbEvent('pullrequest:rejected');
  await expectState('Closed');
  await enable(bb);
  await verifySignals('failed');
  await finish(bb,'Bitbucket');

  const aws={account:'123456789012',region:'us-east-1',repository:crypto.randomUUID(),name:'site'};
  const cc=await read(route,'POST',{provider:'codecommit',...aws,path:aws.name,approved:true});
  await allow(cc,1);
  const deliverAws=async(seq,extra,status=202)=>{
    const time=Math.floor(Date.now()/1000);
    const raw=JSON.stringify({version:1,...aws,...extra});
    await postHook(cc.hook,raw,{'x-scm-time':String(time),'x-scm-sequence':String(seq),
      'x-scm-signature':sign(cc.secret,[cc.id,time,seq,raw].join('\n'))},status);
  };
  const initial={kind:'pull',pull:{number:'3',title:'SMOKE-7',branch:'feat/test',author:'developer',status:'OPEN',merged:false,updated:Date.now()}};
  await deliverAws(1,{kind:'heartbeat'},200);
  await deliverAws(2,initial);
  await expectState('Open');
  await deliverAws(4,{kind:'pull',pull:{...initial.pull,status:'CLOSED',merged:true}});
  await deliverAws(3,initial);
  await expectState('Merged');
  await enable(cc);
  const updated=Date.now();
  await deliverAws(5,{version:2,kind:'pull',settingsRevision:4,pull:{...initial.pull,source,status:'CLOSED',merged:true},
    signals:{reviews:{source,approvals:1,satisfied:true,updated},
      checks:{source,updated,status:'FAILED',buildId:'site-ci:'+crypto.randomUUID()}}});
  await verifySignals('failed');
  await finish(cc,'AWS CodeCommit');
  assert.equal(await db.prepare('SELECT count(*) AS n FROM scm_connections').first('n'),0);
  assert.equal(await db.prepare('SELECT count(*) AS n FROM scm_receipts').first('n'),0);
  assert.deepEqual(await db.prepare("SELECT status,version FROM issues WHERE workspace='smoke' AND number=7").first(),{status:'Open',version:7});
  console.log('Verified packaged Worker',commit,'with',journal.length,'migrations and four simulated providers.');
}finally{await mf.dispose();}
