import {verifyScm,verifyManagedScm,gitlabResponse} from './verify-scm.mjs';
import {verifyBrowserAccounts} from './verify-browser-accounts.mjs';
import {verifyPersonalHome} from './verify-personal-home.mjs';
import {verifyLongDescriptionExport} from './verify-statistics-export.mjs';
import {thumbnail,thumbnailAttempts} from '../server/attachment-thumbnails.mjs';
import {verifyBmpAttachments} from './verify-bmp-attachments.mjs';
import {verifyAdminMfa} from './verify-admin-mfa.mjs';
import {verifyAttachmentRecovery} from './verify-attachment-recovery.mjs';
import {verifyIssueBuilds} from './verify-issue-builds.mjs';
import {verifyReporterFixes} from './verify-reporter-fixes.mjs';
import {verifyAdminHandover} from './verify-admin-handover.mjs';
import {verifyIssueLinks} from './verify-issue-links.mjs';
import {verifyKnowledge} from './verify-knowledge.mjs';
import {verifyIssueWorkflow} from './verify-issue-workflow.mjs';
import {verifyDeadlineEmails} from './verify-deadline-emails.mjs';
import {readTar,verifyProjectLifecycle} from './verify-project-lifecycle.mjs';
import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import {join, resolve} from 'node:path';
import { randomBytes, createHash, pbkdf2Sync } from 'node:crypto';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { unzipSync, strFromU8 } from 'fflate';
import { build } from 'esbuild';
import { buildDefines } from './build-info.mjs';
import { api } from '../server/api.mjs';
// The CSV download is a ZIP of CSV tables. Map each file name to its text without the BOM.
const csvZip=async response=>{
  assert.equal(response.headers.get('Content-Type'),'application/zip');
  return Object.fromEntries(Object.entries(unzipSync(new Uint8Array(await response.arrayBuffer())))
    .map(([name,bytes])=>[name,strFromU8(bytes).replace(/^\uFEFF/,'')]));
};
const csvText=async response=>Object.values(await csvZip(response)).join('\n');
const csvLines=text=>text.trimEnd().split('\r\n');

const setupKey = randomBytes(32).toString('hex');
const proxyKey = randomBytes(32).toString('hex');
const encryptionKey=randomBytes(32).toString('hex');
const password = randomBytes(24).toString('hex');
const coverageDir=process.env.TRACKER_COVERAGE_DIR;
const coveragePlugins=[];
if(coverageDir){
  const {instrument,sourceFiles}=await import('./coverage/instrument.mjs');
  const covered=new Set(sourceFiles);
  coveragePlugins.push({
    name:'worker-coverage',
    setup(bundler){
      bundler.onLoad({filter:/\.m?js$/},async ({path})=>{
        if(covered.has(path))return {contents:instrument(await readFile(path,'utf8'),path).code,loader:'js'};
      });
    },
  });
}
// The disposable Worker is stamped like a release build, so /api/version can be checked.
const testBuild={commit:'0123456789abcdef0123456789abcdef01234567',builtAt:'2026-12-01T08:30:00.000Z'};
// The coverage endpoint exists only in the instrumented disposable Worker.
const bundle=await build({
  stdin:{resolveDir:resolve('server'),contents:`
    import {api} from './api.mjs';
    import {renderThumbnail,bmpToJpeg} from './render-thumbnail.mjs';
    import {backfillBmps} from './bmp-attachments.mjs';
    import {backfillThumbnails} from './attachment-thumbnails.mjs';
    import {maintainProjects} from './project-lifecycle.mjs';
    import {sendDeadlineReminders} from './project-deadlines.mjs';
    import {sendFeedbackEmails,sendReporterFixEmails} from './reporter-fixes.mjs';
    import {runDigestSchedule} from './digest-schedule.mjs';
    const jobs={feedback:sendFeedbackEmails,
      'issue-mail':(env,now)=>runDigestSchedule({...env,TRUSTED_FRONTEND_ORIGIN:'https://tracker.test'},'cron',now),
      'api-digest':(env,now)=>runDigestSchedule({...env,TRUSTED_FRONTEND_ORIGIN:'https://tracker.test'},'api',now),
      bmps:env=>backfillBmps(env,bmpToJpeg),thumbnails:env=>backfillThumbnails(env,renderThumbnail),'deadlines':sendDeadlineReminders,'reporter-fixes':sendReporterFixEmails};
    export default {async fetch(req,env,ctx){
      ${coverageDir?"if(req.url==='http://coverage.invalid/')return Response.json(globalThis.__coverage__);":''}
      if(new URL(req.url).pathname==='/api/test-maintenance'){
        await (jobs[req.headers.get('x-test-job')]??maintainProjects)(env,Number(req.headers.get('x-test-time')));
        return new Response('ok');
      }
      return api(req,env,ctx,renderThumbnail,bmpToJpeg);
    }};
  `},
  conditions:['workerd'],external:['*.wasm'],plugins:coveragePlugins,bundle:true,write:false,platform:'browser',format:'esm',target:'es2022',define:buildDefines(testBuild),
});
const outbox=[];
const knowledgeAttempts=[];
const resetKeys=[];
const confirmationAttempts=[];
const transferAttempts=[];
const deadlineAttempts=[];
const fixEmailAttempts=[];
const feedbackAttempts=[];
const restartAttempts=[];
const reviewInputs=[];
const outlookInputs=[];
const aiRequests=[];
let outlookUnavailable=false;
const outlookFixture='Focus on high-priority outstanding work.';
const providerStarted=Promise.withResolvers();
const finishFirstReview=Promise.withResolvers();
const reviewFixture={health:'Two open issues need triage.',progress:'Testing is underway.',recommendations:'=Review urgent issues first'};
const runtime = new Miniflare(convertV4MiniflareOptions({
  modules: [
    {type:'ESModule',path:'index.js',contents:bundle.outputFiles[0].text},
    {type:'CompiledWasm',path:'lib/photon_rs_bg.wasm',contents:await readFile(new URL(import.meta.resolve('@cf-wasm/photon/photon.wasm')))},
  ],
  compatibilityDate: '2026-05-15',
  d1Databases: ['DB'], r2Buckets: ['BUCKET'],
  outboundService: async request=>{
    if(request.url.startsWith('https://gitlab.com/'))return gitlabResponse(request);
    if(request.url==='https://api.openai.com/v1/chat/completions') {
      const {model,reasoning_effort,store,max_completion_tokens,response_format,messages}=await request.json();
      const name=response_format?.json_schema?.name??'export';
      aiRequests.push({name,model,reasoning_effort,store,max_completion_tokens});
      const input=JSON.parse(messages.at(-1).content);
      if(name==='issue_classification') {
        const schema=response_format.json_schema;
        assert.equal(schema.strict,true);
        assert.ok(schema.schema.properties.area.enum.includes('General'));
        assert.ok(schema.schema.properties.priority.enum.includes('Medium'));
        if(input.title==='Provider unavailable') return new Response(null,{status:503});
        return Response.json({choices:[{message:{content:JSON.stringify({area:'General',priority:'Medium'})}}]});
      }
      if(input.metrics && input.counts) {
        outlookInputs.push(input);
        if(outlookUnavailable) return new Response(null,{status:503});
        return Response.json({choices:[{finish_reason:'stop',message:{content:outlookFixture}}]});
      }
      reviewInputs.push(input);
      if(reviewInputs.length===1) {
        providerStarted.resolve();
        await finishFirstReview.promise;
      }
      const report=input.context==='invalid response'?{}:reviewFixture;
      return Response.json({choices:[{message:{content:JSON.stringify(report)}}]});
    }
    assert.equal(request.url,'https://api.resend.com/emails');
    assert.equal(request.headers.get('Authorization'),'Bearer test-mail-key');
    const mail=await request.json();
    const noticeKey=request.headers.get('Idempotency-Key');
    if(noticeKey?.startsWith('knowledge/')){
      knowledgeAttempts.push({key:noticeKey,mail});
      if(mail.to[0]==='notice-failure@example.invalid')return new Response(null,{status:503});
    }
    if(mail.to[0].startsWith('restart-')){
      restartAttempts.push(mail.to[0]);
      if(restartAttempts.length<=2)return new Response(null,{status:mail.to[0].includes('unknown')?503:403});
    }
    if(mail.to[0]==='feedback-feature@example.invalid'){
      feedbackAttempts.push(request.headers.get('Idempotency-Key'));
      if(feedbackAttempts.length<=1)return new Response(null,{status:503});
    }
    if(mail.to[0]==='digest-alice@example.invalid'){
      fixEmailAttempts.push(request.headers.get('Idempotency-Key'));
      if(fixEmailAttempts.length<=2)return new Response(null,{status:503});
    }
    if(mail.to[0]==='deadline-retry@example.invalid'){
      deadlineAttempts.push(request.headers.get('Idempotency-Key'));
      if(deadlineAttempts.length<=2)return new Response(null,{status:503});
    }
    if(mail.to[0]==='fail@example.invalid') return new Response(null,{status:503});
    // A retry whose body changed under the same idempotency key is refused.
    if(mail.to[0]==='digest-conflict@example.invalid') return Response.json({name:'invalid_idempotent_request'},{status:409});
    // The provider refuses an undeliverable recipient permanently.
    if(mail.to[0].startsWith('rejected-')) return Response.json({name:'validation_error'},{status:422});
    if(mail.subject==='You have been appointed a project administrator'){
      transferAttempts.push(request.headers.get('Idempotency-Key'));
      if(transferAttempts.length===1) return new Response(null,{status:503});
      if(transferAttempts.length===3) return new Response(null,{status:422});
    }
    if(mail.subject==='Your issue tracker workspace is ready'){
      confirmationAttempts.push(request.headers.get('Idempotency-Key'));
      if(confirmationAttempts.length===1) return new Response(null,{status:503});
    }
    if(mail.subject==='Reset your issue tracker password')resetKeys.push(request.headers.get('Idempotency-Key'));
    outbox.push(mail);
    return Response.json({id:'fixture'});
  },
  bindings: {SCM_CONNECTION_KEY:randomBytes(32).toString('hex'),SCM_WEBHOOK_ORIGIN:'https://tracker.test',SCM_PROVIDERS:'gitlab',
    TRUSTED_PROXY_SECRET:proxyKey,ADMIN_MFA_KEY:encryptionKey,OPENAI_API_KEY:'fixture',RESEND_API_KEY:'test-mail-key',WORKSPACE_EMAIL_FROM:'tracker@example.invalid',ADMIN_SETUP_HASH:createHash('sha256').update(setupKey).digest('hex')},
}));
// Miniflare's dispatchFetch() wraps the stream of a Response it then drops, and undici cancels that
// stream once the dropped Response is garbage-collected. A body left unread across another request
// can therefore fail later with "Body is unusable". Reading each body at once keeps it.
const settled = async response => {
  if(response.status<200) return response;
  const body=[204,205,304].includes(response.status) ? null : await response.arrayBuffer();
  return new Response(body,{status:response.status,statusText:response.statusText,headers:response.headers});
};
const dispatch = (...args) => runtime.dispatchFetch(...args).then(settled);
const call = (path,options) => dispatch('http://localhost/api/'+path,options);
// Independent scenarios model different clients. Rate-limit tests set their own explicit addresses.
let scenarioAddress;
async function json(method,path,body,token,expected=200) {
  const response=await call(path,{method,headers:{'Content-Type':'application/json',...(scenarioAddress?{'cf-connecting-ip':scenarioAddress}:{}),...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  const value=await response.json();
  assert.equal(response.status,expected,method+' '+path+': '+(value.error||response.status));
  return value;
}
async function invitedReporterLogin(credentials,workspace,expected) {
  const response=await call('v2/login?workspace='+workspace,{method:'POST',
    headers:{'cf-connecting-ip':'192.0.2.116'},body:JSON.stringify(credentials)});
  const body=await response.json();
  assert.equal(response.status,expected,body.error);
  if(expected===403 || expected===401){
    assert.equal(response.headers.get('Set-Cookie'),null);
    assert.equal(body.access_token,undefined);
  }
  return body;
}
// The disposable D1 database, set once the migrations have run.
let runtimeDatabase;
// A self-service request in a project that verifies email is confirmed through the emailed link.
async function requestAccess(param,account,workspace='issue-tracker') {
  const db=runtimeDatabase;
  const before=outbox.length;
  assert.deepEqual(await json('POST','register'+param,account,null,202),{pending:true,verifyEmail:true});
  // The Worker mails the link after answering.
  const sentAfter=()=>outbox.slice(before).findLast(item=>item.subject==='Confirm your reporter access request' && item.to.includes(account.email.toLowerCase()));
  for(let wait=0;!sentAfter() && wait<200;wait++)await new Promise(resolve=>setTimeout(resolve,10));
  const mail=sentAfter();
  assert.deepEqual(mail.to,[account.email.toLowerCase()]);
  assert.ok(!mail.text.includes(account.password));
  const link=new URL(mail.text.match(/https?:\/\/[^\s]+/)[0]);
  assert.equal(link.pathname,'/projects/'+workspace+'/login');
  const request=new URLSearchParams(link.hash.slice(1)).get('verify-request');
  assert.match(request,/^v1\.\d+\.[a-f0-9]{64}$/);
  // The password typed when requesting is not kept: the mailbox owner chooses it from the link.
  const stored=await db.prepare('SELECT password,pending FROM users WHERE email=? AND pending=3').bind(account.email.toLowerCase()).first();
  assert.deepEqual(stored,{password:'',pending:3});
  // Until the mailbox is confirmed, the request cannot sign in or be confirmed through an invitation route.
  await json('POST','login'+param,{identity:account.email,password:account.password},null,401);
  await json('POST','reporter-verification/set-password'+param,{invitation:'v2.'+request.slice(3),password:account.password},null,400);
  await json('POST','register/verify'+param,{request:request.slice(0,-1)+(request.endsWith('0')?'1':'0'),password:account.password},null,400);
  await json('POST','register/verify'+param,{request},null,400);
  assert.deepEqual(await json('POST','register/verify'+param,{request,password:account.password}),{ok:true});
  await json('POST','register/verify'+param,{request,password:account.password},null,400);
}
function reporterInvitation(email,workspace='issue-tracker',chosenPassword=password) {
  const mail=outbox.findLast(item=>item.subject==='Verify your reporter email' && item.to.includes(email));
  assert.deepEqual(mail.to,[email]);
  assert.equal(mail.cc,undefined);
  assert.equal(mail.bcc,undefined);
  assert.doesNotMatch(mail.text,/initial password:/i);
  assert.ok(!mail.text.includes(chosenPassword));
  const link=new URL(mail.text.match(/https?:\/\/[^\s]+/)[0]);
  assert.equal(link.pathname,'/projects/'+workspace+'/login');
  const invitation=new URLSearchParams(link.hash.slice(1)).get('verify-reporter');
  assert.match(invitation,/^v2\.\d+\.[a-f0-9]{64}$/);
  return {invitation,password:chosenPassword};
}
async function verifyProjectHealth(db,project,actor,reader,otherProject,activeMember){
  const route='v2/project-health', read=(suffix='')=>json('GET',route+suffix,undefined,reader);
  const settings='workspaces/'+project+'/settings';
  const policy={minLength:10,requireUpper:false,requireLower:false,requireNumber:false,requireSymbol:false};
  await json('GET',route,undefined,null,401);
  await json('GET',route+'?workspace=uat',undefined,reader,403);
  await json('GET',route+'?before=invalid',undefined,reader,400);
  assert.deepEqual(await read(),{unresolvedDays:30,items:[],nextBefore:null});
  const day=86400000, now=Date.now(), old=now-30*day;
  const deadline=new Date(now+5*day).toISOString().slice(0,10);
  await json('PATCH',settings,{...policy,deadline},actor);
  const notice={deadline,days:5};
  assert.deepEqual((await json('GET',route,undefined,actor)).deadlineNotice,notice);
  assert.deepEqual(await json('GET',route+'?view=deadline',undefined,actor),{deadlineNotice:notice});
  assert.deepEqual(await read('?view=deadline'),{deadlineNotice:null});
  await json('PATCH',settings,{...policy,deadline:null},actor);
  assert.deepEqual(await json('GET',route+'?view=deadline',undefined,actor),{deadlineNotice:null});
  const {id:inactive}=await db.prepare(`INSERT INTO users(workspace,name,email,password,salt,role,blocked,created)
    VALUES(?,'Former member','former@example.invalid','','','reporter',2,?) RETURNING id`).bind(project,now).first();
  const insert=(number,status,assignee,reporter,created)=>db.prepare(`INSERT INTO issues
    (workspace,number,ref,title,description,priority,area,status,assignee_id,reporter_id,created,updated,version)
    VALUES(?,?,?,?,'','Low','General',?,?,?,?,?,1)`).bind(project,number,'health-'+number,'Health '+number,status,assignee,reporter,created,now);
  await db.batch([
    insert(101,'New',inactive,inactive,old),insert(102,'In progress',null,activeMember,old),
    insert(103,'Fixed',null,inactive,old),insert(104,'Closed',inactive,inactive,old),
    insert(105,'Open',null,activeMember,old),insert(106,'Open',null,activeMember,old+day),
  ]);
  const event=(status,version,time)=>db.prepare(`INSERT INTO events(issue_id,actor_id,status,created,version)
    SELECT id,?,?,?,? FROM issues WHERE workspace=? AND number=105`).bind(activeMember,status,time,version,project);
  await db.batch([event('Fixed',2,old+day),event('Open',3,now-day),event('In progress',4,now)]);
  const {items}=await read();
  assert.deepEqual(items.map(i=>[i.id,i.status,i.inactiveAssignee,i.inactiveReporter,i.unresolvedAgeDays]),[
    [103,'Fixed',0,1,null],[102,'In progress',0,0,30],[101,'Open',1,1,30],
  ]);
  for(const invalid of [0,-1,1.5,'30',36501,null])await json('PATCH',settings,{...policy,unresolvedDays:invalid},actor,400);
  await json('PATCH',settings,{...policy,unresolvedDays:1},reader,403);
  await json('PATCH',settings,{...policy,unresolvedDays:1},actor);
  await json('PATCH',settings,policy,actor);
  const latest=await read();
  assert.equal(latest.unresolvedDays,1);
  assert.equal(latest.items.find(i=>i.id===105).unresolvedAgeDays,1);
  assert.equal(latest.items.find(i=>i.id===106).unresolvedAgeDays,29);
  assert.equal((await json('GET',route,undefined,otherProject)).unresolvedDays,30);
  assert.ok(!(await json('GET',route,undefined,otherProject)).items.some(i=>i.title==='Health 101'));
  await db.batch(Array.from({length:50},(_,i)=>insert(107+i,'Open',null,activeMember,old)));
  const first=await read(), second=await read('?before='+first.nextBefore);
  assert.equal(first.items.length,50);
  assert.deepEqual(second.items.map(i=>i.id),[106,105,103,102,101]);
  assert.equal(second.nextBefore,null);
  await db.batch([
    db.prepare("DELETE FROM events WHERE issue_id=(SELECT id FROM issues WHERE workspace=? AND number=105)").bind(project),
    db.prepare("DELETE FROM issues WHERE workspace=? AND number>=101").bind(project),
    db.prepare("DELETE FROM users WHERE id=?").bind(inactive),
  ]);
  await json('PATCH',settings,{...policy,unresolvedDays:30},actor);
}
async function verifyWorkspaceRenames(db,project,mobileAdmin,siteOwner,adminAccount){
  const identitySettings={minLength:10,requireUpper:false,requireLower:false,requireNumber:false,requireSymbol:false};
  const rename=(project,changes,actor,expected=200)=>json('PATCH','workspaces/'+project+'/settings',
    {...identitySettings,...changes},actor,expected);
  const publicCode='mobile-team', projectName='Mobile testing';
  await json('DELETE','workspaces/issue-tracker/codes/uat',undefined,siteOwner,409);
  await rename('uat',{name:'Wrong project',code:'wrong-project'},mobileAdmin,403);
  await rename(project,{name:projectName,code:'bad--code'},mobileAdmin,400);
  // A right-to-left override would make the name read differently in the directory and in email.
  const hiddenName=await json('PATCH','workspaces/'+project+'/settings',{...identitySettings,name:'Mobile \u202Egnitset'},mobileAdmin,400);
  assert.equal(hiddenName.error,'Use a project name without hidden characters.');
  await rename(project,{name:projectName,code:' Mobile-Team '},mobileAdmin);
  const session=await json('GET','session?workspace='+publicCode,undefined,mobileAdmin);
  assert.equal(session.user.workspace,publicCode);
  assert.equal(session.workspace.name,projectName);
  assert.deepEqual((await json('GET','session?workspace='+project,undefined,mobileAdmin)).workspace,session.workspace);
  assert.equal((await json('GET','workspaces/'+publicCode+'/members',undefined,siteOwner)).some(u=>u.email===adminAccount.email),true);
  await json('GET','workspaces?workspace='+publicCode,undefined,mobileAdmin,403);

  // Historical codes stay with their original project, including under a concurrent claim.
  const occupied='a'.repeat(29)+'-bc';
  await rename(project,{code:occupied},mobileAdmin);
  await rename(project,{code:'a'.repeat(29)+'-1'},mobileAdmin);
  await rename(project,{code:publicCode},mobileAdmin);
  const ownerSettings={storageMiB:null,videoMiB:20};
  const clash=await rename('uat',{...ownerSettings,name:'Unsaved',code:occupied.toUpperCase()},siteOwner,409);
  assert.deepEqual(clash.suggestions,[2,3,4].map(n=>'a'.repeat(29)+'-'+n));
  assert.equal((await json('GET','session')).workspace.name,'Issue tracker');
  const winner=clash.suggestions[0];
  const contenders=await Promise.all([['uat',siteOwner],[publicCode,mobileAdmin]].map(([target,actor])=>
    call('workspaces/'+target+'/settings',{method:'PATCH',headers:{Authorization:'Bearer '+actor},
      body:JSON.stringify({...identitySettings,...ownerSettings,code:winner})})));
  assert.deepEqual(contenders.map(r=>r.status).sort(),[200,409]);
  const retry=await contenders.find(r=>r.status===409).json();
  assert.equal(new Set(retry.suggestions).size,3);
  for(const code of retry.suggestions)assert.equal(await db.prepare('SELECT 1 FROM workspace_codes WHERE code=?').bind(code).first(),null);

  await rename('uat',{...ownerSettings,name:'Site operations',code:'operations'},siteOwner);
  // The data-only migration must leave an intentionally customized default workspace alone.
  await db.prepare(await readFile('drizzle/0019_rename_default_workspace.sql','utf8')).run();

  const renamedOwner=await json('GET','session?workspace=operations',undefined,siteOwner);
  assert.equal(renamedOwner.user.isDefaultWorkspace,true);
  assert.equal(renamedOwner.user.workspace,'operations');
  const renamedDirectory=await json('GET','workspaces?workspace=operations&includeIssueCounts=1',undefined,siteOwner);
  assert.equal(renamedDirectory[0].code,'operations');
  assert.equal(renamedDirectory[0].name,'Site operations');
  assert.ok(renamedDirectory[0].issueCount>0);
  assert.equal((await json('GET','issues/17?workspace=operations',undefined,siteOwner)).title,'Existing UAT ticket');
  await rename('operations',{code:'other-site'},mobileAdmin,403);
  await json('POST','workspaces',{code:occupied,name:'Duplicate alias',admin:adminAccount},siteOwner,409);

  // A project administrator can reserve at most ten codes. The site owner can release earlier ones.
  const held=()=>db.prepare('SELECT count(*) AS n FROM workspace_codes WHERE workspace=?').bind(project).first('n');
  const spare=[];
  while(await held()<10){spare.push('spare-'+spare.length);await rename(project,{code:spare.at(-1)},mobileAdmin);}
  assert.match((await rename(project,{code:'one-too-many'},mobileAdmin,400)).error,/already has 10 workspace codes/);
  await rename(project,{code:publicCode},mobileAdmin);
  await json('DELETE','workspaces/'+publicCode+'/codes/'+spare[0],undefined,mobileAdmin,403);
  for(const code of [publicCode,project])await json('DELETE','workspaces/'+publicCode+'/codes/'+code,undefined,siteOwner,409);
  await json('DELETE','workspaces/'+publicCode+'/codes/'+spare[0],undefined,siteOwner);
  assert.equal(await db.prepare('SELECT 1 FROM workspace_codes WHERE code=?').bind(spare[0]).first(),null);
  await rename(project,{code:'one-too-many'},mobileAdmin);
  await rename(project,{code:publicCode},mobileAdmin);
  assert.equal(await held(),10);
}

async function verifyTrackerFeedback(db,owner){
  const project='external-feedback-test';
  const fictional={name:'External feedback tester',email:'external-feedback@example.invalid',password};
  await json('POST','workspaces',{code:project,name:'External feedback test',admin:fictional},owner,201);
  const login=await call('login?workspace='+project,{method:'POST',
    headers:{'Content-Type':'application/json','cf-connecting-ip':'192.0.2.124'},
    body:JSON.stringify({identity:fictional.email,password,admin:true,api:true})});
  assert.equal(login.status,200);
  const {access_token:member}=await login.json();
  const draft={type:'Bug report',title:'Improve sidebar navigation',description:'Tab skips the workspace menu.'};
  const endpoint='feedback?workspace='+project;
  await json('POST',endpoint,draft,null,401);
  await json('POST',endpoint,{...draft,type:'Other'},member,400);
  await json('POST',endpoint,{...draft,title:' '},member,400);
  for(const contact of [123,'x'.repeat(201)])await json('POST',endpoint,{...draft,contact},member,400);
  const before=(await json('GET','issues',undefined,member)).items;
  const sourceAccount=(await json('GET','session?workspace='+project,undefined,member)).user;
  assert.equal(sourceAccount.email,fictional.email);
  // This upload should be accepted as the user's 30th report and the project's 120th.
  const userBucket=createHash('sha256').update('feedback-user:'+sourceAccount.id).digest('hex');
  const projectBucket=createHash('sha256').update('feedback-project:'+project).digest('hex');
  await db.prepare('INSERT INTO attempts(bucket,total,expires) VALUES(?,29,?),(?,119,?)')
    .bind(userBucket,Date.now()+86400000,projectBucket,Date.now()+86400000).run();
  const form=new FormData();
  for(const [name,value] of Object.entries({...draft,contact:'  @follow-up  ',workspace:project,status:'Closed',assignee_id:1}))form.set(name,value);
  const png=await readFile('public/apple-touch-icon.png');
  form.append('files',new Blob([png],{type:'image/png'}),'menu.png');
  const upload=new Request('http://localhost/api/'+endpoint,{method:'POST',body:form});
  const [response,local]=await Promise.all([
    call(endpoint,{method:'POST',headers:{Authorization:'Bearer '+member,'Content-Type':upload.headers.get('Content-Type')},body:await upload.arrayBuffer()}),
    json('POST','feedback?workspace=operations',{...draft,type:'Feature request',title:'Add keyboard shortcuts',web_commit:'a'.repeat(40)},owner,201),
  ]);
  await json('POST',endpoint,{...draft,web_commit:'not-a-commit'},member,400);
  const external=await response.json();
  assert.equal(response.status,201,external.error);
  assert.deepEqual(external,{ok:true});
  // Attachment bytes have their own daily allowance, since they are stored in the built-in workspace.
  const byteBucket=name=>createHash('sha256').update('feedback-bytes-'+name).digest('hex');
  const usedBytes=name=>db.prepare('SELECT total FROM attempts WHERE bucket=?').bind(byteBucket(name)).first('total');
  const seedBytes=(name,total)=>db.prepare('INSERT OR REPLACE INTO attempts(bucket,total,expires) VALUES(?,?,?)')
    .bind(byteBucket(name),total,Date.now()+86400000).run();
  // A refused upload uses up none of the three allowances, so a smaller one still fits.
  const ownBytes=await usedBytes('user:'+sourceAccount.id), siteBytes=await usedBytes('site');
  assert.equal(ownBytes,png.length);
  const nearlyFull=200*1024*1024-1;
  await seedBytes('project:'+project,nearlyFull);
  const tooLarge=new Request('http://localhost/api/'+endpoint,{method:'POST',body:form});
  const refusedUpload=await call(endpoint,{method:'POST',headers:{Authorization:'Bearer '+member,'Content-Type':tooLarge.headers.get('Content-Type')},body:await tooLarge.arrayBuffer()});
  assert.equal(refusedUpload.status,429);
  assert.ok(Number(refusedUpload.headers.get('Retry-After'))>86000);
  assert.deepEqual([await usedBytes('user:'+sourceAccount.id),await usedBytes('project:'+project),await usedBytes('site')],[ownBytes,nearlyFull,siteBytes]);
  await seedBytes('user:'+sourceAccount.id,50*1024*1024);
  const extra=new Request('http://localhost/api/'+endpoint,{method:'POST',body:form});
  const overBudget=await call(endpoint,{method:'POST',headers:{Authorization:'Bearer '+member,'Content-Type':extra.headers.get('Content-Type')},body:await extra.arrayBuffer()});
  assert.equal(overBudget.status,429);
  assert.match((await overBudget.json()).error,/feedback attachment allowance/);
  assert.deepEqual((await json('GET','issues',undefined,member)).items,before);
  const tickets=(await json('GET','issues?workspace=operations',undefined,owner)).items;
  const saved=tickets.find(i=>i.title===draft.title);
  assert.equal(saved.area,'Bug report');
  assert.equal(saved.description,draft.description);
  assert.equal(saved.status,'Open');
  assert.equal(saved.assignee_id,null);
  assert.equal(saved.reporter,'Issue-tracker feedback');
  const health=await json('GET','project-health?workspace=operations',undefined,owner);
  assert.ok(!health.items.some(issue=>issue.id===saved.id),'the synthetic feedback reporter is intentional');
  const detail=await json('GET','issues/'+saved.id,undefined,owner);
  assert.equal(detail.feedback_contact,'@follow-up');
  assert.ok(!Object.hasOwn(saved,'feedback_contact'));
  assert.ok(!Object.hasOwn(await json('GET','issues/'+local.id,undefined,owner),'feedback_contact'));
  const viewer=randomBytes(32).toString('hex');
  await db.prepare(`INSERT INTO sessions(token,user_id,expires,kind)
    SELECT ?,id,?,'api' FROM users WHERE workspace='issue-tracker' AND role='reporter' AND blocked=0 AND pending=0 LIMIT 1`)
    .bind(createHash('sha256').update(viewer).digest('hex'),Date.now()+600000).run();
  assert.ok(!Object.hasOwn(await json('GET','issues/'+saved.id,undefined,viewer),'feedback_contact'));
  assert.equal(detail.history.length,1);
  assert.equal(detail.history[0].actor,saved.reporter);
  assert.deepEqual(detail.files.map(file=>file.name),['menu.png']);
  const path='files/'+detail.files[0].id;
  await json('GET',path,undefined,member,404);
  const file=await call(path,{headers:{Authorization:'Bearer '+owner}});
  assert.deepEqual(Buffer.from(await file.arrayBuffer()),png);
  assert.equal(local.area,'Feature request');
  // Feedback records the page build it was sent from; the external report above sent none.
  assert.deepEqual([local.web_commit,local.api_commit],['a'.repeat(40),testBuild.commit]);
  assert.deepEqual([saved.web_commit,saved.api_commit],[null,testBuild.commit]);
  assert.notEqual(local.reporter_id,saved.reporter_id);
  assert.equal(Math.abs(local.id-saved.id),1);
  await json('GET','issues/'+saved.id+'?workspace=operations',undefined,member,403);
  assert.match((await json('POST',endpoint,draft,member,429)).error,/Your daily feedback limit/);
  await db.prepare('DELETE FROM attempts WHERE bucket=?').bind(userBucket).run();
  assert.match((await json('POST',endpoint,draft,member,429)).error,/project has reached its daily feedback limit/);
  await db.prepare('DELETE FROM attempts WHERE bucket IN (?,?)').bind(userBucket,projectBucket).run();
  const download=await call('workspaces/operations/export',{headers:{Authorization:'Bearer '+owner}});
  assert.equal(download.status,200);
  const archive=readTar(Buffer.from(await download.arrayBuffer()));
  const records=directory=>[...archive].filter(([path])=>path.startsWith(directory+'/'))
    .flatMap(([,body])=>JSON.parse(body));
  const exported=records('issues').find(issue=>issue.title===draft.title);
  const initialEvent=records('events').find(event=>event.issue_id===exported.id&&event.version===1);
  const members=records('members');
  assert.ok(!Object.hasOwn(exported,'feedback_contact'));
  assert.equal(exported.reporter_id,saved.reporter_id);
  assert.equal(initialEvent.actor_id,saved.reporter_id);
  const attribution=members.find(account=>account.id===exported.reporter_id);
  assert.equal(attribution?.name,'Issue-tracker feedback','external feedback references resolve in the archive');
  assert.equal(attribution.email,'');
  assert.ok(!members.some(account=>account.id===sourceAccount.id||(sourceAccount.email&&account.email===sourceAccount.email)),
    'the source workspace account must not be exported');

  const tick=async time=>{
    const response=await call('test-maintenance',{headers:{'x-test-job':'feedback','x-test-time':String(time)}});
    assert.equal(response.status,200,await response.text());
  };
  const change=(id,status,version)=>json('PATCH','issues/'+id,{status,version,comment:'Private resolution notes'},owner);
  const feedback=async (contact,type='Bug report')=>{
    await json('POST',endpoint,{...draft,title:contact,contact,type},member,201);
    return (await json('GET','issues',undefined,owner)).items.find(i=>i.title===contact).id;
  };
  const bug=await feedback('feedback-bug@example.invalid');
  const feature=await feedback('feedback-feature@example.invalid','Feature request');
  const deleted=await feedback('feedback-deleted@example.invalid');
  const multiple=await feedback('first@example.invalid,second@example.invalid');
  const start=outbox.length;
  for(const id of [saved.id,local.id,bug,feature,deleted,multiple])await change(id,'Fixed',1);
  await change(bug,'Closed',2);
  await change(feature,'Open',2);
  await json('POST','issues/'+deleted+'/delete',{version:2},owner);
  const now=Date.now()+1000;
  await Promise.all([tick(now),tick(now)]);
  assert.deepEqual(outbox.slice(start).map(m=>m.to),[['feedback-bug@example.invalid']]);
  assert.match(outbox.at(-1).subject,new RegExp('#'+bug+' is complete'));
  assert.doesNotMatch(outbox.at(-1).text,/Private|@|Tab skips/);
  await change(feature,'Fixed',3);
  await change(bug,'Open',3);
  await change(bug,'Fixed',4);
  await tick(now+60000);
  assert.equal(feedbackAttempts.length,1);
  await tick(now+2*60000);
  assert.equal(feedbackAttempts.length,1);
  await tick(now+12*60000);
  await tick(now+24*60000);
  assert.equal(feedbackAttempts.length,2);
  assert.equal(new Set(feedbackAttempts).size,1);
  assert.match(feedbackAttempts[0],/^feedback-complete\//);
  assert.deepEqual(outbox.slice(start).map(m=>m.to),[['feedback-bug@example.invalid'],['feedback-feature@example.invalid']]);
  const refused=await feedback('restart-refused@example.invalid');
  const uncertain=await feedback('restart-unknown@example.invalid');
  for(const id of [refused,uncertain])await change(id,'Fixed',1);
  await tick(now+30*60000);
  assert.equal(restartAttempts.length,2);
  for(const id of [refused,uncertain]){
    await change(id,'Open',2);
    await change(id,'Fixed',3);
  }
  await tick(now+2*86400000);
  assert.deepEqual(restartAttempts.slice(2),['restart-refused@example.invalid']);
  assert.deepEqual(outbox.at(-1).to,['restart-refused@example.invalid']);


}

async function verifyFreeWorkspaceSignup(db,ownerEmail) {
  const signup={code:'free-team',name:'Free team',email:'creator@example.invalid',projectType:'Store opening'};
  const verify={code:signup.code,adminName:'First admin',password};
  await json('POST','workspace-signup',{...signup,code:'uat'},null,409);
  // A provider that does not answer may still deliver the code, so the code is kept until it expires.
  // A refusal removes it. The idempotency key lets the retry after a timeout send at most one email.
  const unanswered=await json('POST','workspace-signup',{...signup,email:'fail@example.invalid'},null,503);
  assert.match(unanswered.error,/may not have been sent.*within 15 minutes/);
  assert.equal(await db.prepare("SELECT count(*) AS n FROM workspace_verifications WHERE email='fail@example.invalid'").first('n'),1);
  await db.prepare('DELETE FROM workspace_verifications').run();
  const refusedSignup=await json('POST','workspace-signup',{...signup,email:'rejected-signup@example.invalid'},null,503);
  assert.equal(refusedSignup.error,'Verification email is unavailable. Please try again later.');
  assert.equal((await json('POST','workspace-signup',{...signup,name:'Free\u2066 team'},null,400)).error,'Use a workspace name without hidden characters.');
  // Each address, each client and the whole site have a daily allowance of verification emails.
  const signupBucket=key=>createHash('sha256').update(key).digest('hex');
  for(const [key,total,message] of [['workspace-signup-email-day:limit-check@example.invalid',5,/several verification emails today/],
    ['workspace-signup-site',500,/sign-up is busy/],['workspace-signup-day:198.51.100.90',30,/sign-up is busy/]]){
    await db.prepare('INSERT OR REPLACE INTO attempts(bucket,total,expires) VALUES(?,?,?)').bind(signupBucket(key),total,Date.now()+86400000).run();
    const before=outbox.length;
    const limited=await call('workspace-signup',{method:'POST',headers:{'Content-Type':'application/json','cf-connecting-ip':'198.51.100.90'},
      body:JSON.stringify({...signup,email:'Limit-Check+tag@Example.invalid'})});
    assert.equal(limited.status,429);assert.match((await limited.json()).error,message);
    assert.equal(outbox.length,before);
    await db.prepare('DELETE FROM attempts WHERE bucket=?').bind(signupBucket(key)).run();
  }
  assert.equal(await db.prepare('SELECT count(*) AS n FROM workspace_verifications').first('n'),0);
  const requestProof=async()=>{
    assert.deepEqual(await json('POST','workspace-signup',signup,null,202),{sent:true});
    const mail=outbox.at(-1);
    assert.deepEqual(mail.to,[signup.email]);
    assert.equal(mail.cc,undefined);
    assert.equal(mail.bcc,undefined);
    return mail.text.match(/is ([0-9A-F]{16})\./)[1];
  };
  const expired=await requestProof();
  await db.prepare('UPDATE workspace_verifications SET expires=0').run();
  await json('POST','workspace-signup/verify',{...verify,verificationCode:expired},null,400);
  const proof=await requestProof();
  assert.equal((await json('GET','session?workspace=free-team')).workspace,null);
  await json('POST','workspace-signup/verify',{...verify,code:'uat',verificationCode:proof},null,400);
  await json('POST','workspace-signup/verify',{...verify,verificationCode:'incorrect'},null,400);
  const finish=()=>call('v2/workspace-signup/verify',{method:'POST',body:JSON.stringify({...verify,verificationCode:proof})});
  const attempts=await Promise.all([finish(),finish()]);
  const success=attempts.find(r=>r.status===201);
  assert.ok(success);
  assert.equal(attempts.filter(r=>r.status===201).length,1);
  const confirmations=outbox.filter(mail=>mail.subject==='Your issue tracker workspace is ready');
  assert.equal(confirmations.length,1);
  assert.equal(confirmations[0].cc,undefined);
  assert.deepEqual(confirmations[0].bcc,[ownerEmail]);
  assert.deepEqual(confirmations[0].to,[signup.email]);
  assert.ok(confirmations[0].text.includes(signup.code));
  assert.ok(!JSON.stringify(confirmations[0]).includes(proof));
  assert.deepEqual(confirmationAttempts,['workspace-created/free-team','workspace-created/free-team']);
  const cookie=success.headers.get('set-cookie').split(';')[0];
  assert.match(cookie,/^it_session_free-team=/);
  const signedIn=await (await call('session?workspace=free-team',{headers:{cookie}})).json();
  assert.equal(signedIn.user.email,signup.email);
  assert.equal(signedIn.user.role,'admin');
  assert.ok(signedIn.sessionExpires>Date.now(),'The administrator reminder needs the active browser session expiry');
  assert.equal(signedIn.workspace.name,signup.name);
  const freeAreas=await (await call('work-areas?workspace=free-team',{headers:{cookie}})).json();
  assert.equal(freeAreas.projectType,'Store opening');
  assert.ok(freeAreas.workAreas.includes('Fit-out'));

  await json('POST','workspace-signup/verify',{...verify,verificationCode:proof},null,400);
  assert.deepEqual((await json('POST','workspace-signup',signup,null,409)).suggestions,['free-team-1','free-team-2','free-team-3']);
  const freeLogin=await call('login?workspace=free-team',{method:'POST',headers:{'cf-connecting-ip':'192.0.2.25'},
    body:JSON.stringify({identity:signup.email,password,admin:true,api:true})});
  assert.equal(freeLogin.status,200);
  const {access_token:freeAdmin}=await freeLogin.json();
  await json('GET','workspaces',undefined,freeAdmin,403);
  assert.deepEqual(await db.prepare("SELECT storage_mib, issue_limit FROM workspace_limits WHERE workspace='free-team'").first(),{storage_mib:100,issue_limit:99});
  await db.prepare(`WITH RECURSIVE nums(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM nums WHERE n<98)
    INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,created,updated,version)
    SELECT 'free-team',n,'free-'||n,'Test','Test','Medium','General',CASE WHEN n%2=0 THEN 'Fixed' ELSE 'Closed' END,?,1,1,1 FROM nums`).bind(signedIn.user.id).run();
  const submit=()=>call('v2/issues',{method:'POST',headers:{Authorization:'Bearer '+freeAdmin},body:JSON.stringify({title:'Final slot',description:'Test'})});
  const concurrent=await Promise.all([submit(),submit()]);
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[201,409]);
  assert.match((await concurrent.find(r=>r.status===409).json()).error,/issue limit/);
  await json('POST','issues/99/delete',{version:1},freeAdmin);
  assert.equal((await json('GET','workspaces/free-team/settings?view=editor',undefined,freeAdmin)).issueCount,99);
  assert.equal((await submit()).status,409);
  const addFile=db.prepare("INSERT INTO files(id,issue_id,name,type,size) SELECT ?,id,'file','application/octet-stream',? FROM issues WHERE workspace='free-team' AND number=1");
  await addFile.bind('free-full',100*1024*1024).run();
  await assert.rejects(addFile.bind('free-over',1).run(),/workspace storage quota exceeded/);
  console.log('Passed: verified public signup, scoped administrator login, 100 MiB storage and 99 issues across statuses under concurrent creation.');
}
try {
  const db=await runtime.getD1Database('DB');
  runtimeDatabase=db;
  const migrations=(await readdir('drizzle')).filter(name=>name.endsWith('.sql')).sort();
  const {entries}=JSON.parse(await readFile('drizzle/meta/_journal.json','utf8'));
  assert.deepEqual(entries.map(({tag})=>tag+'.sql'),migrations);
  const renamePosition=entries.findIndex(({tag})=>tag==='0019_rename_default_workspace');
  assert.equal(renamePosition,entries.findIndex(({tag})=>tag==='0018_project_lifecycle')+1);
  assert.equal(entries[renamePosition].idx,19);
  const renameSnapshot=JSON.parse(await readFile('drizzle/meta/0019_snapshot.json','utf8'));
  const lifecycleSnapshot=JSON.parse(await readFile('drizzle/meta/0018_snapshot.json','utf8'));
  assert.equal(renameSnapshot.prevId,lifecycleSnapshot.id);
  const recentMigrations=['0020_project_health','0021_deadline_emails','0022_reporter_fix_digests',
    '0023_project_export_snapshots','0024_attachment_recovery','0025_project_activity','0026_role_credential_revocation','0027_issue_browser','0028_admin_mfa','0029_admin_mfa_recent_steps','0030_issue_build_commits','0031_issue_handoff_rule','0032_attachment_thumbnails','0033_convert_bmp_attachments','0034_r2_thumbnail_storage','0035_thumbnail_render_failures','0036_issue_build_version','0037_fixed_in_build_version',
    '0038_account_lookups','0039_feedback_contact','0040_feedback_delivery','0041_personal_issue_mail','0042_api_token_last_used','0043_issue_revision','0044_personal_mail_fix_days','0045_digest_schedule','0046_member_sessions','0047_project_statuses','0048_comment_revisions','0049_resolution_label','0050_first_admin_handover','0051_scm_pulls','0052_scm_connections',
    '0053_scm_signals','0054_issue_links_and_views','0055_scm_workflows','0056_project_knowledge','0057_knowledge_sharing','0058_knowledge_visibility','0059_knowledge_activity',
    '0060_knowledge_replies','0061_knowledge_notifications','0062_knowledge_files','0063_owner_workspace_key','0064_owner_merge_rule','0065_workflow_assignees'];
  assert.deepEqual(entries.slice(renamePosition+1).map(({idx,tag})=>[idx,tag]),recentMigrations.map((tag,i)=>[20+i,tag]));
  let previous=renameSnapshot;
  for(const tag of recentMigrations){
    const snapshot=JSON.parse(await readFile('drizzle/meta/'+tag.slice(0,4)+'_snapshot.json','utf8'));
    assert.equal(snapshot.prevId,previous.id);
    previous=snapshot;
  }
  assert.equal(previous.tables.workspace_limits.columns.reporter_digest_hour.default,-1);
  const deadlinePosition=entries.findIndex(({tag})=>tag==='0012_project_deadline');
  const reviewsPosition=entries.findIndex(({tag})=>tag==='0013_project_reviews');
  assert.equal(reviewsPosition,deadlinePosition+1);
  assert.equal(entries[deadlinePosition]?.idx,12);
  assert.equal(entries[reviewsPosition]?.idx,13);
  const deadlineSnapshot=JSON.parse(await readFile('drizzle/meta/0012_snapshot.json','utf8'));
  const reviewsSnapshot=JSON.parse(await readFile('drizzle/meta/0013_snapshot.json','utf8'));
  assert.equal(reviewsSnapshot.prevId,deadlineSnapshot.id);
  assert.deepEqual(entries.slice(reviewsPosition+1,reviewsPosition+3).map(({idx,tag})=>[idx,tag]),
    [[14,'0014_member_assignment_roles'],[15,'0015_project_work_areas']]);
  const rolesSnapshot=JSON.parse(await readFile('drizzle/meta/0014_snapshot.json','utf8'));
  const areasSnapshot=JSON.parse(await readFile('drizzle/meta/0015_snapshot.json','utf8'));
  assert.equal(rolesSnapshot.prevId,reviewsSnapshot.id);
  assert.equal(areasSnapshot.prevId,rolesSnapshot.id);
  const verificationEntry=entries.find(entry=>entry.tag.endsWith('_reporter_email_verification'));
  assert.equal(verificationEntry.idx,entries[reviewsPosition+2].idx+1);
  const verificationSnapshot=JSON.parse(await readFile('drizzle/meta/'+String(verificationEntry.idx).padStart(4,'0')+'_snapshot.json','utf8'));
  const predecessorSnapshot=JSON.parse(await readFile('drizzle/meta/'+String(verificationEntry.idx-1).padStart(4,'0')+'_snapshot.json','utf8'));
  assert.equal(verificationSnapshot.prevId,predecessorSnapshot.id);
  const rolloutFixDay=new Date(Date.now()-86400000).toISOString().slice(0,10);
  const yesterdayNoon=Date.parse(rolloutFixDay+'T12:00Z');
  const legacyToken=randomBytes(32).toString('hex');
  const oldPassword='short';
  for(const name of migrations) {
    if(name==='0002_project_workspaces.sql'){
      // A pre-workspace reporter, an active session, and an existing issue number.
      await db.batch([
        db.prepare("INSERT INTO users(id,name,email,password,salt,role,created) VALUES(7,'Legacy tester','legacy@example.invalid','unused','unused','reporter',1)"),
        db.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,7,?)').bind(createHash('sha256').update(legacyToken).digest('hex'),Date.now()+600000),
        db.prepare("INSERT INTO issues(id,ref,title,description,priority,area,status,reporter_id,created,updated,version) VALUES(17,'legacy','Existing UAT ticket','Before migration','High','General','New',7,1,1,1)"),
        db.prepare("INSERT INTO events(issue_id,actor_id,status,created,version) VALUES(17,7,'New',1,1)")
      ]);
    }
    if(name==='0012_project_deadline.sql') {
      // This row already exists on a database upgraded through 0011.
      await db.prepare("INSERT INTO workspace_limits(workspace,issue_limit) VALUES('migration-check',99)").run();
    }
    if(name==='0013_project_reviews.sql') {
      await db.prepare("UPDATE workspace_limits SET deadline='2026-12-31' WHERE workspace='migration-check'").run();
    }
    if(name==='0014_member_assignment_roles.sql') {
      await db.prepare("INSERT INTO project_reviews(workspace,fingerprint,created,author,context,snapshot,report) VALUES('migration-check','older-review',1,'Legacy tester','','{}','{}')").run();
    }
    if(name==='0015_project_work_areas.sql') {
      await db.batch([
        db.prepare('UPDATE users SET assignment_roles=? WHERE id=7').bind(JSON.stringify(['Tester'])),
        db.prepare("INSERT INTO workspace_verifications(token_hash,workspace,name,email,expires) VALUES('migration-check','migration-check','Migration check','migration@example.invalid',1)")
      ]);
    }
    if(name==='0022_reporter_fix_digests.sql'){
      // Exercise a real upgrade of a database already on the public rename migration.
      await db.batch([
        db.prepare("INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,created,updated,version) VALUES('uat',18,'pre-digest','Historical fix','','Medium','General','Fixed',7,?,?,2)").bind(yesterdayNoon,yesterdayNoon),
        db.prepare("INSERT INTO events(issue_id,actor_id,status,created,version,kind) SELECT id,7,'Fixed',?,2,'status' FROM issues WHERE ref='pre-digest'").bind(yesterdayNoon),
      ]);
    }
    if(name==='0025_project_activity.sql'){
      await db.batch([
        db.prepare("INSERT INTO workspaces(code,name,created) VALUES('migration-check','Migration check',1)"),
        db.prepare("UPDATE workspace_limits SET password_min_length=4 WHERE workspace='migration-check'"),
        db.prepare("INSERT INTO users(id,workspace,name,email,password,salt,role,created) VALUES(-7,'migration-check','Earlier account','earlier@example.invalid',?,'old','reporter',1)")
          .bind(pbkdf2Sync(oldPassword,'old',100000,32,'sha256').toString('hex')),
        db.prepare("INSERT INTO api_tokens(user_id,name,token,created,expires) VALUES(-7,'Integration','upgrade-only',1,?)").bind(Date.now()+86400000),
        db.prepare("UPDATE workspace_lifecycle SET warned_at=1,check_at=2 WHERE workspace='migration-check'"),
      ]);
    }
    if(name==='0029_admin_mfa_recent_steps.sql'){
      // An enrollment from before 0029 may already have used the two steps below last_step.
      await db.batch([
        db.prepare("INSERT INTO users(id,workspace,name,email,password,salt,role,created) VALUES(-29,'migration-check','Earlier admin','earlier-admin@example.invalid','unused','unused','admin',1)"),
        db.prepare("INSERT INTO admin_mfa(user_id,secret,last_step) VALUES(-29,'migration-check',100)"),
      ]);
    }
    if(name==='0031_issue_handoff_rule.sql'){
      // A project that saved its work areas before 0030 keeps them and starts with the rule off.
      await db.prepare("INSERT INTO workspace_work_areas(workspace,project_type,work_areas,revision) VALUES('handoff-upgrade','Construction','[\"General\",\"Boring\"]',4)").run();
    }
    if(name==='0050_first_admin_handover.sql'){
      // Until 0050 the first administrator was the lowest-numbered administrator, not the oldest member.
      await db.batch([[-53,'reporter'],[-52,'admin'],[-51,'admin']].map(([id,role])=>db.prepare(`INSERT INTO users(id,workspace,name,email,password,salt,role,created)
        VALUES(?1,'first-admin-upgrade','Member '||?1,'member'||?1,'','',?2,1)`).bind(id,role)));
    }
    const statements=(await readFile('drizzle/'+name,'utf8')).split('--> statement-breakpoint').filter(s=>s.trim());
    await db.batch(statements.map(s=>db.prepare(s)));
  }
  assert.deepEqual(await db.prepare('SELECT last_step,recent_steps FROM admin_mfa WHERE user_id=-29').first(),{last_step:100,recent_steps:3});
  assert.deepEqual(await db.prepare("SELECT project_type,work_areas,revision,handoff_rule FROM workspace_work_areas WHERE workspace='handoff-upgrade'").first(),
    {project_type:'Construction',work_areas:'["General","Boring"]',revision:4,handoff_rule:0});
  await db.prepare("DELETE FROM workspace_work_areas WHERE workspace='handoff-upgrade'").run();
  await db.prepare('DELETE FROM users WHERE id=-29').run();
  assert.deepEqual((await db.prepare("SELECT id FROM users WHERE workspace='first-admin-upgrade' AND first_admin=1").all()).results,[{id:-52}]);
  await db.prepare("DELETE FROM users WHERE workspace='first-admin-upgrade'").run();
  assert.deepEqual(await db.prepare('SELECT day,fixed_count,seen_count,retry_at FROM reporter_fix_days WHERE reporter_id=7').first(),
    {day:rolloutFixDay,fixed_count:1,seen_count:0,retry_at:null});
  assert.equal(await db.prepare("SELECT reporter_digest_hour FROM workspace_limits WHERE workspace='migration-check'").first('reporter_digest_hour'),-1);
  await db.batch([
    db.prepare("DELETE FROM events WHERE issue_id=(SELECT id FROM issues WHERE ref='pre-digest')"),
    db.prepare("DELETE FROM issues WHERE ref='pre-digest'"),
  ]);
  assert.deepEqual(await db.prepare("SELECT issue_limit,deadline,require_reporter_verification FROM workspace_limits WHERE workspace='migration-check'").first(),
    {issue_limit:99,deadline:'2026-12-31',require_reporter_verification:1});
  assert.equal(await db.prepare('SELECT verification_hash FROM users WHERE id=7').first('verification_hash'),null);
  assert.equal(await db.prepare("SELECT author FROM project_reviews WHERE workspace='migration-check'").first('author'),'Legacy tester');
  assert.equal(await db.prepare('SELECT assignment_roles FROM users WHERE id=7').first('assignment_roles'),'["Tester"]');
  assert.equal(await db.prepare("SELECT project_type FROM workspace_verifications WHERE workspace='migration-check'").first('project_type'),'Software engineering');
  await db.batch([
    db.prepare("DELETE FROM project_reviews WHERE workspace='migration-check'"),
    db.prepare("DELETE FROM workspace_verifications WHERE workspace='migration-check'"),
    db.prepare("UPDATE users SET assignment_roles='[]' WHERE id=7")
  ]);
  assert.equal(await db.prepare("SELECT password_min_length FROM workspace_limits WHERE workspace='migration-check'").first('password_min_length'),10);
  const upgraded=await db.prepare("SELECT warned_at,check_at FROM workspace_lifecycle WHERE workspace='migration-check'").first();
  assert.equal(upgraded.warned_at,null);assert.ok(upgraded.check_at>Date.now()+60*86400000);
  const oldLoginResponse=await call('login?workspace=migration-check',{method:'POST',headers:{'cf-connecting-ip':'192.0.2.217'},
    body:JSON.stringify({identity:'Earlier@EXAMPLE.invalid',password:oldPassword,api:true})});
  assert.equal(oldLoginResponse.status,200);
  // A hash from before v2 trimmed the password. Signing in with a password that has no surrounding
  // spaces replaces it with v3, whose salt derives from the old one.
  const v3Of=(secret,salt)=>{let bits=Buffer.from(secret);for(let round=0;round<6;round++)bits=pbkdf2Sync(bits,salt+':'+round,100000,32,'sha256');return bits.toString('hex');};
  assert.deepEqual(await db.prepare('SELECT password,salt FROM users WHERE id=-7').first(),{password:v3Of(oldPassword,'v3:old'),salt:'v3:old'});
  const oldLogin=await oldLoginResponse.json();
  // A v2 hash is replaced by the stronger v3 form at the next successful sign-in.
  await db.prepare("UPDATE users SET password=?,salt='v2:upgrade' WHERE id=-7").bind(pbkdf2Sync(oldPassword,'v2:upgrade',100000,32,'sha256').toString('hex')).run();
  const v2Login=()=>call('login?workspace=migration-check',{method:'POST',headers:{'cf-connecting-ip':'192.0.2.218'},
    body:JSON.stringify({identity:'earlier@example.invalid',password:oldPassword,api:true})});
  assert.equal((await v2Login()).status,200);
  assert.deepEqual(await db.prepare('SELECT password,salt FROM users WHERE id=-7').first(),{password:v3Of(oldPassword,'v3:upgrade'),salt:'v3:upgrade'});
  assert.equal((await v2Login()).status,200);
  await json('POST','account/password',{currentPassword:oldPassword,password:'newshort'},oldLogin.access_token,400);
  // A reporter manages only their own logins from a signed-in browser.
  const selfSecret=randomBytes(32).toString('hex');
  await db.prepare("INSERT INTO sessions(token,user_id,expires,kind) VALUES(?,-7,?,'browser')")
    .bind(createHash('sha256').update(selfSecret).digest('hex'),Date.now()+600000).run();
  const selfSessions=(target='')=>call('account/sessions'+target+'?workspace=migration-check',{
    method:target?'DELETE':'GET',headers:{cookie:'it_session_migration-check='+selfSecret,origin:'http://localhost'},
  });
  await json('GET','account/sessions',undefined,oldLogin.access_token,403);
  await json('DELETE','account/sessions/all',undefined,oldLogin.access_token,403);
  const ownLogins=await (await selfSessions()).json();
  assert.equal(ownLogins.length,4);
  const currentLogin=ownLogins.find(row=>row.current);
  assert.equal(currentLogin.kind,'browser');
  assert.equal((await selfSessions('/'+currentLogin.id)).status,404);
  const handle=raw=>createHash('sha256').update('member-session:'+createHash('sha256').update(raw).digest('hex')).digest('hex');
  assert.equal((await selfSessions('/'+handle(legacyToken))).status,404);
  assert.deepEqual(await (await selfSessions('/'+handle(oldLogin.access_token))).json(),{terminated:1});
  await json('GET','issues',undefined,oldLogin.access_token,401);
  assert.deepEqual(await (await selfSessions('/all')).json(),{terminated:2});
  assert.deepEqual((await (await selfSessions()).json()).map(row=>row.id),[currentLogin.id]);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM api_tokens WHERE user_id=-7').first('n'),1);
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE user_id=-7'),db.prepare('DELETE FROM api_tokens WHERE user_id=-7'),
    db.prepare('DELETE FROM users WHERE id=-7'),db.prepare("DELETE FROM workspace_limits WHERE workspace='migration-check'"),
    db.prepare("DELETE FROM workspaces WHERE code='migration-check'"),
  ]);
  await json('GET','issues',undefined,null,401);
  // Simulate a session already observed this minute so activity writes are not due.
  await db.prepare('UPDATE sessions SET last_seen=? WHERE user_id=7').bind(Date.now()+60000).run();
  // Exercise the real handler and D1 SQL. A second storage call fails the regression check.
  for(const route of ['issues?workspace=issue-tracker','issues/17?workspace=uat']){
    let reads=0;
    const DB={prepare:query=>({bind:(...values)=>({all:async()=>{
      reads++;
      return db.prepare(query).bind(...values).all();
    }})})};
    const response=await api(new Request('http://localhost/api/v2/'+route,{
      headers:{authorization:'Bearer '+legacyToken},
    }),{DB});
    assert.equal(response.status,200);
    assert.equal(reads,1,route);
    const body=await response.json();
    assert.equal((body.items?.[0]??body).title,'Existing UAT ticket');
  }
  await verifyScm(db);
  await verifyManagedScm(db,dispatch);
  const legacy=await json('GET','issues/17',undefined,legacyToken);
  assert.equal(legacy.due_date,null);assert.equal(legacy.due_time,null);
  assert.equal(legacy.web_commit,null);assert.equal(legacy.api_commit,null);
  // Older writers can leave number null. In that case the public issue number is its row ID.
  await db.prepare('UPDATE issues SET number=NULL WHERE id=17').run();
  assert.deepEqual(await json('GET','issues/17',undefined,legacyToken),legacy);
  await db.prepare('UPDATE issues SET number=17 WHERE id=17').run();
  const home=await json('GET','session');
  assert.deepEqual(home.build,testBuild);
  // The version needs no sign-in and no workspace, and answers on both API prefixes.
  for(const path of ['http://localhost/api/version','http://localhost/api/v2/version']){
    const version=await dispatch(path);
    assert.equal(version.status,200);
    assert.equal(version.headers.get('cache-control'),'no-store');
    assert.deepEqual(await version.json(),testBuild);
  }
  assert.equal(home.workspace.name,'Issue tracker');
  assert.equal(home.workspace.code,'issue-tracker');
  assert.deepEqual((await db.prepare("SELECT code FROM workspace_codes WHERE workspace='issue-tracker' ORDER BY code").all()).results,
    [{code:'issue-tracker'},{code:'uat'}]);
  for(const alias of ['uat','issue-tracker']){
    assert.deepEqual((await json('GET','session?workspace='+alias)).workspace,home.workspace);
    assert.equal((await json('GET','issues/17?workspace='+alias,undefined,legacyToken)).title,legacy.title);
  }
  assert.equal(legacy.title,'Existing UAT ticket');
  assert.deepEqual(await db.prepare('SELECT number,status,created,updated,version FROM issues WHERE id=17').first(),
    {number:17,status:'Open',created:1,updated:1,version:1});
  assert.deepEqual(legacy.history.map(e=>[e.status,e.version,e.actor_id,e.created]),[['Open',1,7,1]]);
  assert.equal(await db.prepare('SELECT status FROM events WHERE issue_id=17').first('status'),'New');
  const account={name:'QA reporter',email:'qa@example.invalid',password};
  await requestAccess('',account);
  await json('POST','login',{identity:account.email,password,api:true},null,403);
  await json('GET','admin/storage',undefined,null,401);
  await json('POST','admin/setup',{...account,setupKey:'incorrect'},null,403);
  const owner={name:'QA administrator',email:'owner@example.invalid',password,setupKey};
  await json('POST','admin/setup',owner);
  await json('POST','admin/setup',owner,null,409);
  const {access_token:admin}=await json('POST','login',{identity:owner.name,password,admin:true,api:true});
  const reporter=(await json('GET','users',undefined,admin)).find(u=>u.email===account.email);
  await json('PATCH','users/'+reporter.id,{approve:true},admin);
  await json('POST','login',{identity:account.name,password,admin:true},null,401);
  const {access_token:token}=await json('POST','login',{identity:account.email,password,api:true});
  const sessionsPath='users/'+reporter.id+'/sessions';
  await json('GET',sessionsPath,undefined,token,403);
  const login=await call('login',{method:'POST',headers:{origin:'http://localhost','Content-Type':'application/json',
    'user-agent':'Mozilla/5.0 (Windows NT 10.0) Chrome/158.0 Safari/537.36','cf-connecting-ip':'2001:db8::42','x-client-ip':'192.0.2.1'},
    body:JSON.stringify({identity:account.email,password})});
  assert.equal(login.status,200);
  await db.prepare("INSERT INTO sessions(token,user_id,expires,kind) VALUES('expired',?,1,'browser')").bind(reporter.id).run();
  const sessions=await json('GET',sessionsPath,undefined,admin);
  assert.equal(sessions.length,2);
  const browser=sessions.find(s=>s.kind==='browser');
  assert.ok(browser.lastSeen>0);
  assert.match(browser.id,/^[a-f0-9]{64}$/);
  assert.deepEqual(browser,{id:browser.id,current:false,kind:'browser',client:'Chrome 158',os:'Windows',loginIp:'2001:db8::42',lastSeen:browser.lastSeen,online:true});
  await db.prepare("UPDATE sessions SET last_seen=1 WHERE user_id=? AND kind='browser'").bind(reporter.id).run();
  assert.equal((await json('GET',sessionsPath,undefined,admin)).at(-1).online,false);
  const sessionCookie=login.headers.get('set-cookie').split(';')[0];
  assert.equal((await call('issues',{headers:{cookie:sessionCookie}})).status,200);
  assert.equal((await json('GET',sessionsPath,undefined,admin))[0].online,true);
  const personalSessions=await call('as/'+reporter.id+'/account/sessions',{headers:{cookie:sessionCookie}});
  assert.equal((await personalSessions.json()).find(s=>s.current).id,browser.id);
  await json('DELETE',sessionsPath+'/all',undefined,token,403);
  const ownerPath='users/'+(await json('GET','session',undefined,admin)).user.id+'/sessions';
  const ownerCurrent=(await json('GET',ownerPath,undefined,admin)).find(s=>s.current);
  await json('DELETE',ownerPath+'/'+ownerCurrent.id,undefined,admin,404);
  await json('DELETE',ownerPath+'/'+browser.id,undefined,admin,404);
  assert.deepEqual(await json('DELETE',sessionsPath+'/'+browser.id,undefined,admin),{terminated:1});
  assert.equal((await call('issues',{headers:{cookie:sessionCookie}})).status,401);
  await json('DELETE',sessionsPath+'/'+browser.id,undefined,admin,404);
  scenarioAddress='192.0.2.217';
  const firstOwnerLogin=await json('POST','login',{identity:owner.name,password,admin:true,api:true});
  const secondOwnerLogin=await json('POST','login',{identity:owner.name,password,admin:true,api:true});
  scenarioAddress=undefined;
  assert.ok((await json('DELETE',ownerPath+'/all',undefined,admin)).terminated>=2);
  for(const revoked of [firstOwnerLogin,secondOwnerLogin])await json('GET','issues',undefined,revoked.access_token,401);
  assert.equal((await json('GET',ownerPath,undefined,admin)).length,1);
  assert.equal((await json('GET',sessionsPath,undefined,admin)).length,1);
  // Members can email reset links to each other, but the site owner resets only through owner recovery.
  await json('POST','users/'+(await json('GET','session',undefined,admin)).user.id+'/password-reset',{},token,403);
  const cookieWithApiCredential=await call('tokens',{method:'POST',headers:{cookie:'it_session='+token,origin:'http://localhost','Content-Type':'application/json'},
    body:JSON.stringify({name:'Cookie bypass attempt',validity_days:30})});
  assert.equal(cookieWithApiCredential.status,401);
  const browserSecret=randomBytes(32).toString('hex');
  await db.prepare('INSERT INTO sessions(token,user_id,expires,kind) VALUES(?,?,?,?)').bind(createHash('sha256').update(browserSecret).digest('hex'),reporter.id,Date.now()+600000,'browser').run();
  const browserCookie='it_session='+browserSecret;
  // Simulate an account changing after the initial session lookup but before the
  // token request finishes uploading. Only this disposable database is affected.
  const interrupted=await api(new Request('http://localhost/api/tokens',{
    method:'POST',duplex:'half',headers:{cookie:browserCookie,origin:'http://localhost','Content-Type':'application/json'},
    body:new ReadableStream({async pull(controller){
      await db.prepare('UPDATE users SET blocked=1 WHERE id=?').bind(reporter.id).run();
      controller.enqueue(new TextEncoder().encode(JSON.stringify({name:'Interrupted',validity_days:30})));
      controller.close();
    }},{highWaterMark:0}),
  }),{DB:db});
  assert.equal(interrupted.status,409);
  assert.equal(await db.prepare('SELECT id FROM api_tokens WHERE user_id=?').bind(reporter.id).first(),null);
  await db.prepare('UPDATE users SET blocked=0 WHERE id=?').bind(reporter.id).run();
  const namedResponse=await call('tokens',{method:'POST',headers:{cookie:browserCookie,origin:'http://localhost','Content-Type':'application/json'},
    body:JSON.stringify({name:'Verification agent',validity_days:30})});
  const named=await namedResponse.json();assert.equal(namedResponse.status,201,named.error);
  assert.equal(named.name,'Verification agent');assert.equal(named.access_token.length,64);
  assert.ok(named.expires>named.created);
  assert.deepEqual((await (await call('tokens',{headers:{cookie:browserCookie}})).json()).map(({name})=>name),['Verification agent']);
  await json('GET','tokens',undefined,token,403);
  const tokenMetadata=async()=> (await (await call('tokens',{headers:{cookie:browserCookie}})).json())[0];
  assert.equal((await tokenMetadata()).last_used,null);
  await json('GET','issues?workspace=other',undefined,named.access_token,403);
  assert.equal((await tokenMetadata()).last_used,null);
  const firstUse=Date.now();
  const page=await json('GET','issues',undefined,named.access_token);
  assert.ok(Array.isArray(page.items));
  assert.ok(page.items.every(item=>['useDue','namedToken','workspace'].every(key=>!Object.hasOwn(item,key))));
  assert.ok((await tokenMetadata()).last_used>=firstUse);
  const resetUsage=()=>db.prepare('UPDATE api_tokens SET last_used=NULL WHERE id=?').bind(named.id).run();
  await resetUsage();
  await json('GET','users',undefined,token);
  await json('GET','admin/storage',undefined,token,403);
  const emptyStorage = await json('GET','admin/storage',undefined,admin);
  assert.ok(emptyStorage.databaseBytes > 0);
  assert.equal(emptyStorage.imageBytes + emptyStorage.videoBytes, 0);
  const form=new FormData();
  form.set('title','Verify evidence and status history');form.set('description','Test ticket.');form.set('priority','High');
  form.set('assignee_id',String(reporter.id));form.set('due_date','2028-02-29');form.set('due_time','00:00');
  const png=await readFile('public/apple-touch-icon.png');
  for(const name of ['before.png','after.png']) form.append('files',new Blob([png],{type:'image/png'}),name);
  const video = Buffer.from('000000186674797069736f6d00000200', 'hex');
  form.append('files', new Blob([video], {type:'video/mp4'}), 'clip.mp4');
  form.append('files', new Blob(['Initial log'],{type:'text/plain'}),'initial.log');
  const upload=new Request('http://localhost/api/issues',{method:'POST',body:form});
  const response=await call('issues',{method:'POST',headers:{Authorization:'Bearer '+named.access_token,'Content-Type':upload.headers.get('Content-Type')},body:await upload.arrayBuffer()});
  const issue=await response.json();assert.equal(response.status,201,issue.error);
  assert.ok((await tokenMetadata()).last_used>=firstUse);
  await resetUsage();
  await json('GET','issues/'+issue.id,undefined,named.access_token);
  assert.ok((await tokenMetadata()).last_used>=firstUse);
  assert.equal((await call('tokens/'+named.id,{method:'DELETE',headers:{cookie:browserCookie,origin:'http://localhost'}})).status,200);
  await json('GET','issues',undefined,named.access_token,401);
  const path='issues/'+issue.id;
  assert.equal(issue.id,18);
  assert.equal(issue.status,'Open');
  assert.equal(issue.attachment_count,4);
  const withEvidence=await json('GET','v2/dashboard?today=2028-02-29',undefined,token);
  const summaries=[withEvidence.recent[0],withEvidence.due.items[0]];
  for(const filter of ['mine=1','assignment=mine','q=Verify+evidence']){
    const {items}=await json('GET','v2/issue-search?'+filter,undefined,token);
    summaries.push(items[0]);
  }
  for(const [index,item] of summaries.entries()){
    assert.equal(item.id,issue.id);
    assert.equal(item.attachment_count,4);
    assert.ok(!Object.hasOwn(item,'files'));
    // Dashboard rows leave out the description; search rows carry it in full.
    if(index<2)assert.ok(!Object.hasOwn(item,'description'));
    else assert.equal(item.description,issue.description);
  }
  // An older Worker can still write New between the D1 migration and the release.
  await db.prepare("UPDATE issues SET status='New' WHERE id=17").run();
  for(const label of ['Open','New']){
    const list=await json('GET','issues?status='+label,undefined,token);
    const paged=await json('GET','v2/issues?limit=2&status='+label,undefined,token);
    assert.deepEqual(list.items.map(i=>[i.id,i.status]),[[18,'Open'],[17,'Open']]);
    assert.deepEqual(list.items.map(i=>i.attachment_count),[4,0]);
    assert.equal(list.nextBefore,null);
    assert.deepEqual(paged.items,list.items);
  }
  assert.deepEqual(await json('POST','issues/analyze',{title:'测试问题',description:'页面加载很慢。'},token),{area:'General',priority:'Medium'});
  await json('POST','issues/analyze',{title:'Provider unavailable',description:'Synthetic test.'},token,503);
  const reviewRoute='v2/project-reviews';
  const requestReview={context:'Retail checkout UAT',language:'en'};
  await json('GET',reviewRoute,undefined,null,401);
  assert.deepEqual(await json('GET',reviewRoute,undefined,token),{items:[],nextBefore:null});
  const daily=reviewRoute+'/daily';
  await json('GET',daily,undefined,null,401);
  const aiBucket=createHash('sha256').update('ai-site').digest('hex');
  await db.prepare('INSERT OR REPLACE INTO attempts(bucket,total,expires) VALUES(?,?,?)').bind(aiBucket,2000,Date.now()+86400000).run();
  await json('POST',reviewRoute,requestReview,token,429);
  assert.equal(reviewInputs.length,0);
  assert.equal(await db.prepare('SELECT COUNT(*) FROM project_reviews WHERE report IS NULL').first('COUNT(*)'),0);
  await db.prepare('DELETE FROM attempts WHERE bucket=?').bind(aiBucket).run();
  const generation=json('POST',reviewRoute,requestReview,token,201);
  await Promise.race([providerStarted.promise,generation.then(()=>assert.fail('Provider was never called'))]);
  const otherRequest={context:'Release readiness',language:'fr'};
  try {
    assert.equal((await json('GET',daily,undefined,admin)).pending,true);
    const waiting=await json('POST',reviewRoute,otherRequest,admin,202);
    assert.equal(waiting.pending,true);
    assert.equal(reviewInputs.length,1);
  } finally {finishFirstReview.resolve();}
  const {review:firstReview}=await generation;
  assert.equal(firstReview.author,account.name);
  assert.equal(firstReview.snapshot.total,2);
  assert.deepEqual(firstReview.report,reviewFixture);
  const today=reviewInputs[0].day;
  assert.equal((await json('GET',daily+'?day='+today,undefined,admin)).review.id,firstReview.id);
  assert.equal(reviewInputs[0].previous,null);
  assert.deepEqual(reviewInputs[0].priorityIssueSample.map(i=>i.number).sort(),[17,18]);

  // A changed ticket, requester, language or focus must not spend a second call.
  await db.prepare("UPDATE issues SET status='In progress' WHERE id=17").run();
  assert.deepEqual(await json('POST',reviewRoute,otherRequest,admin),{reused:true,review:firstReview});
  await db.prepare("UPDATE issues SET status='New' WHERE id=17").run();
  await db.prepare("UPDATE project_reviews SET fingerprint='old-evidence-hash' WHERE id=?").bind(firstReview.id).run();
  assert.deepEqual(await json('POST',reviewRoute,requestReview,token),{reused:true,review:firstReview});
  assert.equal(reviewInputs.length,1);

  // Move the existing review just before UTC midnight, preserving its history.
  const yesterday=Date.parse(today+'T00:00:00Z')-1;
  await db.prepare('UPDATE project_reviews SET created=? WHERE id=?').bind(yesterday,firstReview.id).run();
  assert.equal((await json('GET',daily,undefined,admin)).review,null);
  await json('POST',reviewRoute,{context:'invalid response'},token,503);
  assert.equal(await db.prepare('SELECT COUNT(*) FROM project_reviews WHERE report IS NULL').first('COUNT(*)'),0);
  const next=await json('POST',reviewRoute,otherRequest,admin,201);
  assert.notEqual(next.review.id,firstReview.id);
  assert.equal(reviewInputs.at(-1).previous.report.recommendations,reviewFixture.recommendations);
  assert.deepEqual((await json('GET',reviewRoute+'?before='+next.review.id,undefined,admin)).items,[{...firstReview,created:yesterday}]);
  for (const format of ['csv','xlsx']) {
    const route='v2/statistics?includeReviews=1&format='+format;
    await json('GET',route,undefined,token,403);
    await json('POST',route,undefined,token,403);
    const file=await call(route,{method:'POST',headers:{Authorization:'Bearer '+admin}});
    assert.equal(file.status,200);
    if(format==='csv') {
      const csv=await csvZip(file);
      assert.deepEqual(Object.keys(csv),['statistics.csv','outlook.csv','issues.csv','reviews.csv']);
      assert.ok(csv['issues.csv'].startsWith('"Issue number"') && csv['issues.csv'].includes('"Existing UAT ticket"'));
      assert.ok(csv['reviews.csv'].includes('"Retail checkout UAT"'));
      assert.ok(csv['reviews.csv'].includes(`"'=Review urgent issues first"`));
      assert.match(csv['outlook.csv'],/Deadline assessment/);
      assert.ok(csv['outlook.csv'].includes(outlookFixture));
    } else {
      const archive=unzipSync(new Uint8Array(await file.arrayBuffer()));
      assert.match(strFromU8(archive['xl/workbook.xml']),/AI project reviews/);
      assert.ok(archive['xl/worksheets/sheet3.xml'] && !archive['xl/worksheets/sheet4.xml']);
      assert.doesNotMatch(strFromU8(archive['xl/workbook.xml']),/Issue counts/);
      assert.match(strFromU8(archive['xl/worksheets/sheet2.xml']),/<autoFilter ref="A1:F\d+"\/>/);
      const strings=strFromU8(archive['xl/sharedStrings.xml']);
      assert.match(strings,/Deadline assessment/);
      assert.ok(strings.includes(outlookFixture));
      assert.match(Object.values(archive).map(str=>strFromU8(str)).join(''),/Retail checkout UAT/);
    }
  }
  // Hold the ZIP open across edits to records that already existed at export time.
  const detailedExport=()=>api(new Request('http://localhost/api/v2/statistics?includeReviews=1&format=csv',{
    headers:{authorization:'Bearer '+admin},
  }),{DB:db});
  const openSnapshots=()=>db.prepare("SELECT COUNT(*) AS n FROM project_export_runs WHERE workspace LIKE ':statistics:%'").first('n');
  assert.equal(await openSnapshots(),0);
  const pendingZip=await detailedExport();
  assert.equal(pendingZip.status,200);
  assert.equal(await openSnapshots(),1);
  // Small records share one packed row instead of one row each.
  const packedIssueRows=()=>db.prepare(`SELECT COUNT(*) AS n FROM project_export_rows r JOIN project_export_runs run ON run.id=r.run_id
    WHERE run.workspace LIKE ':statistics:%' AND r.section='issues'`).first('n');
  assert.equal(await packedIssueRows(),1);
  const editRecords=(title,context)=>db.batch([
    db.prepare("UPDATE issues SET title=? WHERE id=17 AND workspace='issue-tracker'").bind(title),
    db.prepare('UPDATE project_reviews SET context=? WHERE id=?').bind(context,firstReview.id),
  ]);
  try{
    await editRecords('New title during download','New context during download');
    const tables=await csvZip(pendingZip);
    assert.match(tables['issues.csv'],/Existing UAT ticket/);
    assert.match(tables['reviews.csv'],/Retail checkout UAT/);
    assert.doesNotMatch(Object.values(tables).join(''),/during download/);
  }finally{await editRecords('Existing UAT ticket',firstReview.context);}
  assert.equal(await openSnapshots(),0);
  // Large records span several packed rows and still come out complete and in order.
  const {results:uatIssues}=await db.prepare("SELECT id,description FROM issues WHERE workspace='issue-tracker' ORDER BY id").all();
  assert.ok(uatIssues.length>=2);
  const restoreDescriptions=()=>db.batch(uatIssues.map(({id,description})=>
    db.prepare('UPDATE issues SET description=? WHERE id=?').bind(description,id)));
  try{
    await db.batch(uatIssues.map(({id})=>db.prepare('UPDATE issues SET description=? WHERE id=?').bind('large '+id+' '+'x'.repeat(1_000_000),id)));
    const largeZip=await detailedExport();
    assert.equal(await packedIssueRows(),uatIssues.length);
    const order=[...(await csvZip(largeZip))['issues.csv'].matchAll(/"large (\d+) /g)].map(match=>Number(match[1]));
    assert.deepEqual(order,uatIssues.map(({id})=>id));
  }finally{await restoreDescriptions();}
  assert.equal(await openSnapshots(),0);
  const cancelled=await detailedExport();
  await cancelled.body.cancel();
  assert.equal(await openSnapshots(),0);
  assert.equal(reviewInputs.length,3);
  assert.equal(outlookInputs.length,2);
  assert.ok(outlookInputs.every(input=>Object.keys(input).sort().join(',')==='counts,metrics'));
  assert.doesNotMatch(JSON.stringify(outlookInputs),/Existing UAT ticket|Retail checkout UAT|QA reporter/);
  const verifyExport=async (method,expected)=>{
    const file=await call('v2/statistics?format=csv',{method,headers:{Authorization:'Bearer '+admin}});
    assert.equal(file.status,200);
    const csv=(await csvZip(file))['outlook.csv'];
    assert.match(csv,/Deadline assessment/);
    assert.match(csv,expected);
  };
  await verifyExport('GET',/Not requested/);
  assert.equal(outlookInputs.length,2,'Plain export must not call the provider');
  outlookUnavailable=true;
  try {
    await verifyExport('POST',/Unavailable for this export/);
  } finally {
    outlookUnavailable=false;
  }
  assert.equal(outlookInputs.length,3);
  const aiTokenLimits={issue_classification:100,project_review:950,export:200};
  assert.deepEqual([...new Set(aiRequests.map(request=>request.name))].sort(),Object.keys(aiTokenLimits).sort());
  for(const request of aiRequests) {
    assert.deepEqual(request,{
      name:request.name,model:'gpt-6-luna',reasoning_effort:'none',store:false,
      max_completion_tokens:aiTokenLimits[request.name],
    });
  }
  const attempts=encodeURIComponent(JSON.stringify([[1,Date.now()]]));
  const sampleFile=await call('v2/sample/statistics?format=csv&includeReviews=1&attempts='+attempts);
  assert.equal(sampleFile.status,200);
  // Anyone can request a sample workbook, so each client address has an allowance.
  const sampleBucket=createHash('sha256').update('sample-statistics:198.51.100.77').digest('hex');
  await db.prepare('INSERT OR REPLACE INTO attempts(bucket,total,expires) VALUES(?,?,?)').bind(sampleBucket,30,Date.now()+600000).run();
  const sampleLimited=await call('v2/sample/statistics?format=xlsx',{headers:{'cf-connecting-ip':'198.51.100.77'}});
  assert.equal(sampleLimited.status,429);assert.ok(Number(sampleLimited.headers.get('Retry-After'))>0);
  assert.equal((await call('v2/sample/statistics?format=csv',{headers:{'cf-connecting-ip':'198.51.100.78'}})).status,200);
  const sampleCsv=await csvText(sampleFile);
  assert.match(sampleCsv,/Account access rollout/);
  assert.match(sampleCsv,/Sample visitor/);
  assert.doesNotMatch(sampleCsv,/Existing UAT ticket|Retail checkout UAT|QA reporter/);
  const sampleExcel=await call('v2/sample/statistics?format=xlsx&includeReviews=1&language=zh-CN');
  const demoArchive=unzipSync(new Uint8Array(await sampleExcel.arrayBuffer()));
  assert.match(strFromU8(demoArchive['xl/workbook.xml']),/AI project reviews/);
  assert.match(Object.values(demoArchive).map(bytes=>strFromU8(bytes)).join(''),/报表功能发布/);
  const localizedCsv=await call('v2/sample/statistics?format=csv&includeReviews=1&language=zh-CN&attempts='+attempts);
  assert.match(await csvText(localizedCsv),/示例访客/);
  assert.equal(reviewInputs.length,3);
  const totals=await json('GET','statistics',undefined,admin);
  assert.deepEqual(totals.by_status,{Open:2,'In progress':0,'Needs clarification':0,Fixed:0,Closed:0});
  for (const format of ['csv', 'xlsx']) {
    const endpoint = 'v2/statistics?format=' + format;
    await json('GET', endpoint, undefined, undefined, 401);
    await json('GET', endpoint, undefined, token, 403);
    const download = await call(endpoint, {headers:{Authorization:'Bearer '+admin}});
    assert.equal(download.status, 200);
    assert.match(download.headers.get('Content-Disposition'), new RegExp('issue-tracker-statistics-.+\\.' + (format==='csv'?'zip':format)));
    assert.match(download.headers.get('Cache-Control'), /no-store/);
    if (format === 'xlsx') {
      const bytes = new Uint8Array(await download.arrayBuffer());
      assert.deepEqual([...bytes.slice(0,4)], [80,75,3,4]);
    } else {
      const files = await csvZip(download);
      assert.deepEqual(Object.keys(files), ['statistics.csv','outlook.csv'], 'Issue list needs the details option');
      const counts = csvLines(files['statistics.csv']), outlook = csvLines(files['outlook.csv']);
      const row = (lines,label) => lines.find(line => line.startsWith('"'+label+'",'));
      assert.equal(outlook.filter(line => line.includes('"Average issues resolved per day"')).length, 1);
      assert.equal(row(outlook,'Project start (UTC)'),'"Project start (UTC)","1970-01-01"'); // Legacy UAT start
      assert.equal(row(outlook,'Issues raised'),'"Issues raised",2');
      assert.equal(Number(row(counts,'All issues').split(',').at(-1)), 2);
      assert.ok(Number(row(counts,'Open').split(',').at(-1)) > 0);
      assert.ok(!counts.some(line => line.includes('"New"')));
    }
  }
  await json('GET', 'v2/statistics?format=pdf', undefined, admin, 400);
  assert.equal((await json('PATCH','v2/issues/17',{status:'New',version:1},token)).version,1);
  assert.equal((await json('GET','issues/17',undefined,token)).history.length,1);
  assert.ok((await json('GET','activity',undefined,token)).every(e=>e.status==='Open'));
  await json('PATCH',path,{status:'Fixed',version:1},token,400);
  await json('PATCH',path,{status:'Fixed',version:1,comment:'   '},token,400);
  await json('PATCH',path,{status:'In progress',version:1},token);
  await json('PATCH',path,{status:'Closed',version:1},token,409);
  const latest=await json('GET',path,undefined,token);
  assert.equal(latest.assignee,reporter.name);assert.equal(latest.due_date,'2028-02-29');assert.equal(latest.due_time,'00:00');
  assert.equal(latest.files.length,4);assert.deepEqual(latest.history.map(e=>e.status),['In progress','Open']);
  const usage = await json('GET','admin/storage',undefined,admin);
  assert.equal(usage.imageBytes, 2 * png.length);
  assert.equal(usage.videoBytes, video.length);
  assert.equal(usage.imageCount, 2);
  assert.equal(usage.videoCount, 1);
  const file=await call('files/'+latest.files.find(f=>f.type==='image/png').id,{headers:{Authorization:'Bearer '+token}});
  assert.equal(file.headers.get('Content-Type'),'image/png');assert.deepEqual(Buffer.from(await file.arrayBuffer()),png);
  assert.equal(file.headers.get('Accept-Ranges'),'bytes');
  // Safari plays video only through byte ranges, so a range must return exactly those bytes.
  const pngId=latest.files.find(f=>f.type==='image/png').id;
  const previewPath='files/'+pngId+'/thumbnail';
  assert.equal((await call(previewPath)).status,401);
  const preview=await call(previewPath,{headers:{Authorization:'Bearer '+token}});
  assert.equal(preview.headers.get('Content-Type'),'image/jpeg');
  // A preview never changes for its file, so only this browser keeps it, and it is never shared.
  const [,previewAge]=preview.headers.get('Cache-Control').match(/^private, max-age=(\d+), immutable$/);
  assert.ok(previewAge>86000&&previewAge<=86400,'a kept preview does not outlive the one-day login that read it');
  assert.equal((await call(previewPath)).headers.get('Cache-Control'),'no-store');
  const bytes=Buffer.from(await preview.arrayBuffer());
  assert.equal(bytes.readUInt16BE(0),0xffd8);
  assert.deepEqual(await db.prepare('SELECT size_bytes,preview FROM file_thumbnails WHERE file_id=?').bind(pngId).first(),{size_bytes:bytes.length,preview:null});
  const thumbnailBucket=await runtime.getR2Bucket('BUCKET');
  const key='thumbnails/'+pngId+'.jpg';
  assert.deepEqual(Buffer.from(await (await thumbnailBucket.get(key)).arrayBuffer()),bytes);
  await thumbnailBucket.delete(key);
  assert.deepEqual(Buffer.from(await (await call(previewPath,{headers:{Authorization:'Bearer '+token}})).arrayBuffer()),bytes);
  assert.ok(await thumbnailBucket.head(key));
  const secondImage=latest.files.filter(f=>f.type==='image/png')[1];
  // Seed a legacy preview distinguishable from the encoder output.
  const legacyBytes=Buffer.concat([bytes,Buffer.from('legacy')]);
  await db.prepare('UPDATE file_thumbnails SET preview=? WHERE file_id=?').bind(legacyBytes,secondImage.id).run();
  await assert.rejects(thumbnail({DB:db,BUCKET:{put:async()=>{throw Error('R2 unavailable');}}},secondImage.id),/R2 unavailable/);
  assert.equal(await db.prepare('SELECT length(preview) AS size FROM file_thumbnails WHERE file_id=?')
    .bind(secondImage.id).first('size'),legacyBytes.length);
  await call('test-maintenance',{headers:{'x-test-job':'thumbnails'}});
  const cached=await db.prepare('SELECT size_bytes,preview FROM file_thumbnails WHERE file_id=?').bind(secondImage.id).first();
  assert.deepEqual(cached,{size_bytes:legacyBytes.length,preview:null});
  const savedPreview=await call('files/'+secondImage.id+'/thumbnail',{headers:{Authorization:'Bearer '+token}});
  assert.deepEqual(Buffer.from(await savedPreview.arrayBuffer()),legacyBytes);
  // A codec fault may be memory pressure, so it is retried before the preview is given up.
  const thumbnailState=()=>db.prepare('SELECT size_bytes,failures,retry_at>0 AS waiting FROM file_thumbnails WHERE file_id=?').bind(pngId).first();
  const requeue=()=>db.prepare('UPDATE file_thumbnails SET size_bytes=NULL,preview=NULL,retry_at=0 WHERE file_id=?').bind(pngId).run();
  const thumbnailEnv={DB:db,BUCKET:thumbnailBucket};
  await requeue();
  await assert.rejects(thumbnail(thumbnailEnv,pngId),/renderer unavailable/);
  assert.deepEqual(await thumbnailState(),{size_bytes:null,failures:0,waiting:0});
  const trap=()=>{throw new WebAssembly.RuntimeError('unreachable');};
  for(let attempt=1;attempt<thumbnailAttempts;attempt++){
    assert.equal(await thumbnail(thumbnailEnv,pngId,trap),null);
    assert.deepEqual(await thumbnailState(),{size_bytes:null,failures:attempt,waiting:1});
    assert.equal(await thumbnail(thumbnailEnv,pngId,()=>assert.fail('rendered before the retry time')),null);
    await db.prepare('UPDATE file_thumbnails SET retry_at=0 WHERE file_id=?').bind(pngId).run();
  }
  assert.equal(await thumbnail(thumbnailEnv,pngId,trap),null);
  assert.deepEqual(await thumbnailState(),{size_bytes:0,failures:0,waiting:0});
  // A successful render clears earlier faults.
  await requeue();
  assert.equal(await thumbnail(thumbnailEnv,pngId,trap),null);
  await requeue();
  assert.equal((await thumbnailState()).failures,1);
  assert.deepEqual(Buffer.from(await (await call(previewPath,{headers:{Authorization:'Bearer '+token}})).arrayBuffer()),bytes);
  assert.deepEqual(await thumbnailState(),{size_bytes:bytes.length,failures:0,waiting:0});
  // A full batch of legacy empty BLOBs must give way to the next queued image.
  const legacyFailures=Array.from({length:4},()=>crypto.randomUUID());
  await db.batch([
    ...legacyFailures.map(id=>db.prepare(`INSERT INTO files(id,issue_id,name,type,size,event_version)
      SELECT ?,issue_id,'legacy.png','image/png',size,event_version FROM files WHERE id=?`).bind(id,pngId)),
    db.prepare('UPDATE file_thumbnails SET preview=zeroblob(0),retry_at=-2 WHERE file_id IN (?,?,?,?)').bind(...legacyFailures),
    db.prepare('UPDATE file_thumbnails SET size_bytes=NULL,retry_at=-1 WHERE file_id=?').bind(pngId),
  ]);
  await call('test-maintenance',{headers:{'x-test-job':'thumbnails'}});
  assert.equal(await db.prepare(`SELECT COUNT(*) AS n FROM file_thumbnails
    WHERE file_id IN (?,?,?,?) AND size_bytes=0 AND preview IS NULL`).bind(...legacyFailures).first('n'),4);
  assert.equal((await thumbnailState()).size_bytes,null);
  await call('test-maintenance',{headers:{'x-test-job':'thumbnails'}});
  assert.deepEqual(await thumbnailState(),{size_bytes:bytes.length,failures:0,waiting:0});
  await db.prepare('DELETE FROM files WHERE id IN (?,?,?,?)').bind(...legacyFailures).run();
  // Both requests see the last attempt. The slower decoder fails after a successful publish.
  await requeue();
  await db.prepare('UPDATE file_thumbnails SET failures=? WHERE file_id=?').bind(thumbnailAttempts-1,pngId).run();
  const entered=Promise.withResolvers(),resume=Promise.withResolvers();
  const slow=thumbnail({DB:db,BUCKET:{async get(id){
    entered.resolve();
    await resume.promise;
    return thumbnailBucket.get(id);
  }}},pngId,trap);
  await entered.promise;
  try{await thumbnail(thumbnailEnv,pngId,()=>new Uint8Array(bytes));}
  finally{resume.resolve();}
  assert.equal(await slow,null);
  assert.deepEqual(await thumbnailState(),{size_bytes:bytes.length,failures:0,waiting:0});
  const preserved=await thumbnail(thumbnailEnv,pngId,()=>assert.fail('re-rendered a saved preview'));
  assert.deepEqual(Buffer.from(await new Response(preserved).arrayBuffer()),bytes);
  // A decode that ends the Worker records nothing afterwards. The attempt was counted first, so the image
  // waits its turn like any other failure and is given up after the same number of tries.
  await requeue();
  const crash=()=>new Promise(()=>{});
  const endless={DB:db,BUCKET:{get:id=>thumbnailBucket.get(id),put:crash}};
  for(let attempt=1;attempt<=thumbnailAttempts;attempt++){
    void thumbnail(endless,pngId,()=>new Uint8Array(bytes));
    while((await thumbnailState()).failures<attempt)await new Promise(resolve=>setTimeout(resolve,5));
    assert.deepEqual(await thumbnailState(),{size_bytes:null,failures:attempt,waiting:1});
    await db.prepare('UPDATE file_thumbnails SET retry_at=0 WHERE file_id=?').bind(pngId).run();
  }
  assert.equal(await thumbnail(thumbnailEnv,pngId,()=>assert.fail('rendered after the last attempt')),null);
  assert.deepEqual(await thumbnailState(),{size_bytes:0,failures:0,waiting:0});
  // An unavailable bucket says nothing about the image, so it does not use up an attempt.
  await requeue();
  await assert.rejects(thumbnail({DB:db,BUCKET:{get:id=>thumbnailBucket.get(id),put:async()=>{throw Error('R2 unavailable');}}},
    pngId,()=>new Uint8Array(bytes)),/R2 unavailable/);
  assert.deepEqual(await thumbnailState(),{size_bytes:null,failures:0,waiting:0});
  await thumbnail(thumbnailEnv,pngId,()=>new Uint8Array(bytes));
  // A 100 × 100 WebP canvas around a 16383 × 16383 frame would need gigabytes to decode.
  const bomb=Buffer.from('524946462c00000057454250565038580a000000000000006300006300005650384c0e0000002ffebfff0f000000000000000000','hex');
  const bombId=crypto.randomUUID();
  await thumbnailBucket.put(bombId,bomb);
  await db.prepare("INSERT INTO files(id,issue_id,name,type,size,event_version) SELECT ?,issue_id,'canvas.webp','image/webp',?,event_version FROM files WHERE id=?")
    .bind(bombId,bomb.length,pngId).run();
  assert.equal((await call('files/'+bombId+'/thumbnail',{headers:{Authorization:'Bearer '+token}})).status,404);
  assert.deepEqual(await db.prepare('SELECT size_bytes,failures FROM file_thumbnails WHERE file_id=?').bind(bombId).first(),{size_bytes:0,failures:0});
  await db.prepare('DELETE FROM files WHERE id=?').bind(bombId).run();
  // An image the renderer rejects by its header is recorded at once, without retries.
  const oversized=crypto.randomUUID(), header=Buffer.alloc(33);
  Buffer.from('89504e470d0a1a0a0000000d49484452','hex').copy(header);
  header.writeUInt32BE(4032,16);header.writeUInt32BE(3024,20);header.writeUInt8(8,24);header.writeUInt8(6,25);
  await thumbnailBucket.put(oversized,header);
  await db.prepare("INSERT INTO files(id,issue_id,name,type,size,event_version) SELECT ?,issue_id,'photo.png','image/png',?,event_version FROM files WHERE id=?")
    .bind(oversized,header.length,pngId).run();
  assert.equal((await call('files/'+oversized+'/thumbnail',{headers:{Authorization:'Bearer '+token}})).status,404);
  assert.deepEqual(await db.prepare('SELECT size_bytes,failures FROM file_thumbnails WHERE file_id=?').bind(oversized).first(),{size_bytes:0,failures:0});
  await db.prepare('DELETE FROM files WHERE id=?').bind(oversized).run();
  const ranged=range=>call('files/'+pngId,{headers:{Authorization:'Bearer '+token,Range:range}});
  for(const [range,start,end] of [['bytes=0-7',0,7],['bytes=8-',8,png.length-1],['bytes=-4',png.length-4,png.length-1],['bytes=2-9999',2,png.length-1]]){
    const part=await ranged(range);
    assert.equal(part.status,206,range);
    assert.equal(part.headers.get('Content-Range'),'bytes '+start+'-'+end+'/'+png.length);
    assert.equal(part.headers.get('Content-Length'),String(end-start+1));
    assert.deepEqual(Buffer.from(await part.arrayBuffer()),png.subarray(start,end+1));
  }
  const beyond=await ranged('bytes='+png.length+'-');
  assert.equal(beyond.status,416);assert.equal(beyond.headers.get('Content-Range'),'bytes */'+png.length);
  for(const range of ['bytes=0-1,4-5','items=0-1','bytes=5-2','bytes=-']){
    const whole=await ranged(range);
    assert.equal(whole.status,200,range);assert.deepEqual(Buffer.from(await whole.arrayBuffer()),png);
  }
  await json('GET','files/'+latest.files[0].id,undefined,null,401);
  const concurrent=await Promise.all(['Open','Closed'].map(status=>call(path,{method:'PATCH',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({status,version:2})})));
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409]);
  assert.equal((await json('GET',path,undefined,token)).history.length,3);
  const reason = 'Restored the missing click handler.';
  await json('PATCH',path,{status:'Fixed',version:3,comment:'  '+reason+'  '},token);
  await json('PATCH',path,{status:'Fixed',version:4},token);
  assert.equal((await json('PATCH',path,{status:'New',version:4},token)).status,'Open');
  await json('PATCH',path,{status:'Fixed',version:5},token,400);
  const secondReason = 'Also restored keyboard activation.';
  await json('PATCH',path,{status:'Fixed',version:5,comment:secondReason},token);
  const fixed = await json('GET',path,undefined,token);
  assert.equal(fixed.version,6);
  assert.deepEqual(fixed.history.filter(e=>e.status==='Fixed').map(e=>e.comment),[secondReason,reason]);
  // A comment sent with an unchanged status is refused, never dropped silently.
  await json('PATCH',path,{status:'Fixed',version:6,comment:'This would be lost'},token,400);
  assert.equal((await json('GET',path,undefined,token)).version,6);
  function evidenceRequest(status,version,comment,authorization=token) {
    const body=new FormData();
    body.set('status',status);body.set('version',String(version));
    if(comment) body.set('comment',comment);
    body.append('files',new Blob([png],{type:'image/png'}),'after.png');
    body.append('files',new Blob([video],{type:'video/mp4'}),'recording.mp4');
    body.append('files',new Blob(['Verified steps'],{type:'text/plain'}),'notes.txt');
    return new Request('http://localhost/api/'+path,{method:'PATCH',headers:{Authorization:'Bearer '+authorization},body});
  }
  const uploadEvidence=async (...args)=>{
    const request=evidenceRequest(...args);
    return dispatch(request.url,{method:request.method,headers:Object.fromEntries(request.headers),body:await request.arrayBuffer()});
  };
  assert.equal((await uploadEvidence('Open',6)).status,400);
  assert.equal((await uploadEvidence('Closed',5)).status,409);
  await json('PATCH',path,{status:'Open',version:6},token);
  assert.equal((await uploadEvidence('Fixed',7)).status,400);
  const bucket=await runtime.getR2Bucket('BUCKET');
  const initialObjects=(await bucket.list()).objects.length;
  const attemptedSizes=[];
  const failedUpload = await api(evidenceRequest('Fixed',7,'Repaired'),{DB:db,BUCKET:{
    put: async (key,bytes,options)=>{
      attemptedSizes.push(bytes.byteLength);
      if(bytes.byteLength===video.length) throw Error('Simulated write failure');
      return bucket.put(key,bytes,options);
    },
    delete:key=>bucket.delete(key)
  }});
  assert.equal(failedUpload.status,500);
  assert.deepEqual(attemptedSizes,[png.length,video.length]);
  assert.equal((await bucket.list()).objects.length,initialObjects);
  assert.equal((await json('GET',path,undefined,token)).version,7);
  const racing=await Promise.all([uploadEvidence('Fixed',7,'Verified fix'),uploadEvidence('Fixed',7,'Tested patch')]);
  assert.deepEqual(racing.map(r=>r.status).sort(),[200,409]);
  assert.equal((await bucket.list()).objects.length,initialObjects+3);
  assert.equal((await uploadEvidence('Closed',8)).status,200);
  assert.equal((await uploadEvidence('Closed',9)).status,200);
  const resolved=await json('GET',path,undefined,token);
  assert.equal(resolved.version,10);
  const report=await call('statistics?format=csv',{method:'POST',headers:{Authorization:'Bearer '+admin}});
  assert.equal(report.status,200);
  // Outlook measures are label and value rows in outlook.csv.
  const reportRows=csvLines((await csvZip(report))['outlook.csv']);
  const measure=label=>reportRows.find(line=>line.startsWith('"'+label+'",')).slice(label.length+3);
  assert.deepEqual(['Resolution events','Average issues resolved per day','Currently fixed','Currently closed',
    'Fixed or closed','Outstanding issues'].map(label=>Number(measure(label))),
  [3,3 / Number(measure('Calendar days (inclusive)')),0,1,1,1]);
  assert.ok(measure('AI analysis').includes(outlookFixture));
  assert.equal(resolved.history[0].kind,'evidence');
  assert.deepEqual(resolved.files.map(f=>f.event_version),[1,1,1,1,8,8,8,9,9,9,10,10,10]);
  assert.equal(resolved.attachment_count,resolved.files.length);
  assert.deepEqual(resolved.files.slice(-3).map(f=>f.name),['after (4).png','recording (3).mp4','notes (3).txt']);
  assert.equal((await json('GET','issue-search?status=Closed',undefined,token)).items[0].attachment_count,13);
  const document=resolved.files.find(f=>f.name==='notes.txt');
  const download=await call('files/'+document.id,{headers:{Authorization:'Bearer '+token}});
  assert.match(download.headers.get('Content-Disposition'),/attachment;.*notes.txt/);
  assert.equal(download.headers.get('Content-Type'),'application/octet-stream');
  assert.equal(await download.text(),'Verified steps');
  const withDocuments=await json('GET','admin/storage',undefined,admin);
  assert.equal(withDocuments.otherCount,4);
  assert.equal(withDocuments.otherBytes,3*Buffer.byteLength('Verified steps')+Buffer.byteLength('Initial log'));
  assert.equal((await json('GET','statistics',undefined,admin)).total,2);
  const created=await json('POST','users',{name:'New tester',email:'new@example.invalid'},admin,201);assert.equal(created.role,'reporter');
  const invite=reporterInvitation(created.email);
  assert.equal(created.pending,true);
  const awaiting=(await json('GET','users',undefined,admin)).find(user=>user.id===created.id);
  assert.equal(awaiting.awaitingVerification,true);
  assert.deepEqual(awaiting.assignment_roles,[]);
  const credentials={identity:created.email,password};
  for(const api of [false,true]){
    await invitedReporterLogin({...credentials,api},'uat',401);
  }
  await json('PATCH','users/'+created.id,{approve:true},admin,404);
  await json('POST','reporter-verification?workspace=elsewhere',invite,null,400);
  await json('POST','reporter-verification',{invitation:invite.invitation.slice(0,-4)+'xxxx'},null,400);
  await json('PATCH','users/'+created.id,{blocked:true},admin);
  await json('POST','reporter-verification',invite,null,400);
  await json('PATCH','users/'+created.id,{blocked:false},admin);
  assert.match((await json('POST','reporter-verification',{invitation:invite.invitation},null,409)).error,/Reload this invitation page/);
  await json('POST','reporter-verification/set-password',invite);
  const verified=(await json('GET','users',undefined,admin)).find(user=>user.id===created.id);
  assert.equal(verified.awaitingVerification,false);
  assert.deepEqual(verified.assignment_roles,[]);
  await json('POST','reporter-verification',invite,null,400);
  assert.ok((await invitedReporterLogin({...credentials,api:true},'uat',200)).access_token);
  // Positive sign-ins through one trusted proxy still use separate visitor buckets.
  const proxyAddress='198.51.100.6', visitors=['203.0.113.31','203.0.113.32'];
  for(const address of visitors){
    const signedIn=await call('v2/login',{method:'POST',headers:{'Content-Type':'application/json',
      'cf-connecting-ip':proxyAddress,'x-client-ip':address,'x-proxy-secret':proxyKey},
      body:JSON.stringify({...credentials,api:true})});
    assert.equal(signedIn.status,200);
    assert.ok((await signedIn.json()).access_token);
  }
  const signInBucket=address=>createHash('sha256').update('auth-ip:'+address).digest('hex');
  for(const address of visitors) assert.equal(await db.prepare('SELECT total FROM attempts WHERE bucket=?')
    .bind(signInBucket(address)).first('total'),1);
  assert.equal(await db.prepare('SELECT total FROM attempts WHERE bucket=?').bind(signInBucket(proxyAddress)).first(),null);
  // A provider that does not answer may still have sent the invitation, so it is kept and the
  // administrator is told. One the provider refuses is removed.
  const uncertain={name:'Mail failure',email:'fail@example.invalid',password};
  const kept=await json('POST','users',uncertain,admin,201);
  assert.equal(kept.deliveryUncertain,true);assert.equal(kept.pending,true);
  await json('DELETE','users/'+kept.id+'/invitation',undefined,admin);
  const refused={name:'Mail refused',email:'rejected-invite@example.invalid',password};
  await json('POST','users',refused,admin,503);
  assert.equal(await db.prepare('SELECT id FROM users WHERE email IN (?,?)').bind(uncertain.email,refused.email).first(),null);
  const old={name:'Expired invite',email:'expired@example.invalid',password};
  const expired=await json('POST','users',old,admin,201);
  const stale=reporterInvitation(old.email);
  await db.prepare('UPDATE users SET created=1 WHERE id=?').bind(expired.id).run();
  await json('POST','reporter-verification',stale,null,400);
  await json('DELETE','users/'+expired.id+'/invitation',undefined,admin);
  const newInvitation=await json('POST','users',old,admin,201);
  await json('POST','reporter-verification',stale,null,400);
  // Outstanding invitations from an older deployment have a password that was emailed.
  const oldCredential=await db.prepare('SELECT password,salt FROM users WHERE id=?').bind(created.id).first();
  const legacyInvitation=reporterInvitation(old.email);
  legacyInvitation.invitation=legacyInvitation.invitation.slice(3);
  const legacyProofHash=createHash('sha256').update(legacyInvitation.invitation.split('.')[1]).digest('hex');
  await db.prepare('UPDATE users SET password=?,salt=?,verification_hash=? WHERE id=?')
    .bind(oldCredential.password,oldCredential.salt,legacyProofHash,newInvitation.id).run();
  await json('POST','reporter-verification',{invitation:legacyInvitation.invitation},null,409);
  await json('POST','reporter-verification',{...legacyInvitation,password:'new-'+password});
  await invitedReporterLogin({identity:old.email,password},'uat',401);
  await invitedReporterLogin({identity:old.email,password:'new-'+password},'uat',200);
  // An administrator can activate an invitation directly, setting the password the invitee signs in with.
  const direct={name:'Approved directly',email:'direct@example.invalid'};
  const approvable=await json('POST','users',direct,admin,201);
  const directLink=reporterInvitation(direct.email);
  const approvePath='users/'+approvable.id+'/approve-invitation';
  await invitedReporterLogin({identity:direct.email,password},'uat',401);
  await json('POST',approvePath,{password},token,403);
  await json('POST',approvePath,{password:'short'},admin,400);
  await json('POST',approvePath,{password},admin);
  assert.equal((await json('GET','users',undefined,admin)).find(user=>user.id===approvable.id).awaitingVerification,false);
  // Only an outstanding invitation can be approved, never an active member.
  await json('POST',approvePath,{password},admin,404);
  await json('POST','reporter-verification/set-password',{...directLink,password:'other-'+password},null,400);
  await invitedReporterLogin({identity:direct.email,password},'uat',200);
  const project='mobile-app', param='?workspace='+project;
  const otherOwner={name:'Mobile admin',email:owner.email,password};
  await json('POST','workspaces',{code:project,name:'Mobile App',admin:otherOwner},admin,201);
  await json('POST','workspaces',{code:project,name:'Duplicate',admin:otherOwner},admin,409);
  await json('POST','workspaces',{code:'orphan',name:'Invalid first admin',admin:{}},admin,400);
  assert.deepEqual(await json('GET','workspaces',undefined,admin),[{code:project,name:'Mobile App'}]);
  await json('POST','admin/setup'+param,{...otherOwner,setupKey},null,403);
  await json('POST','register?workspace=unknown',account,null,404);
  await json('POST','workspaces',{code:'UAT',name:'Reserved',admin:otherOwner},admin,409);
  const guestProjectSession=await json('GET','session'+param);
  assert.equal(guestProjectSession.user,null);
  assert.equal(guestProjectSession.workspace.name,'Mobile App');
  const {access_token:subAdmin}=await json('POST','login'+param,{identity:owner.email,password,admin:true,api:true});
  assert.equal((await json('GET','session'+param,undefined,subAdmin)).workspace.name,'Mobile App');
  await json('GET','workspaces',undefined,subAdmin,403);
  await json('POST','workspaces',{code:'extra',name:'Extra',admin:otherOwner},subAdmin,403);
  await json('GET','issues'+param,undefined,token,403);
  await json('GET','issues?workspace=uat',undefined,subAdmin,403);
  await json('GET','issues/17',undefined,subAdmin,404);
  await json('PATCH','issues/17',{status:'Closed',version:1},subAdmin,404);
  await json('GET','files/'+latest.files[0].id,undefined,subAdmin,404);
  await json('GET','files/'+document.id,undefined,subAdmin,404);
  assert.deepEqual(await json('GET','activity',undefined,subAdmin),[]);
  await json('GET','admin/site-storage',undefined,subAdmin,403);
  const siteUsage=await json('GET','admin/site-storage',undefined,admin);
  const ownerUsage=await json('GET','admin/storage',undefined,admin);
  assert.ok(siteUsage.databaseBytes>ownerUsage.databaseBytes);
  assert.equal(siteUsage.imageBytes,ownerUsage.imageBytes);
  assert.equal((await json('GET','admin/storage',undefined,subAdmin)).imageBytes,0);
  assert.equal((await json('GET','statistics',undefined,subAdmin)).total,0);
  await json('POST','login'+param,{identity:account.email,password},null,401);
  await requestAccess(param,account,project);
  const mobileUsers=await json('GET','users',undefined,subAdmin);
  assert.equal(mobileUsers.length,2);
  const ownerMembers='workspaces/'+project+'/members';
  assert.deepEqual(await json('GET',ownerMembers,undefined,admin),mobileUsers);
  await json('GET',ownerMembers,undefined,subAdmin,403);
  await json('GET',ownerMembers+'/'+reporter.id+'/sessions',undefined,admin,404);
  await json('DELETE',ownerMembers+'/'+reporter.id+'/sessions/all',undefined,admin,404);
  await json('DELETE',ownerMembers+'/'+mobileUsers[0].id+'/sessions/all',undefined,subAdmin,403);
  await json('GET','users/'+mobileUsers[0].id+'/sessions',undefined,subAdmin,403);
  await json('GET','workspaces/uat/members',undefined,token,403);
  await json('GET','workspaces/missing/members',undefined,admin,404);
  await json('PATCH',ownerMembers+'/'+reporter.id,{blocked:true},admin,404);
  const invitee={name:'Invited member',email:'member@example.invalid',password};
  await json('POST',ownerMembers,invitee,subAdmin,403);
  const invited=await json('POST',ownerMembers,invitee,admin,201);
  reporterInvitation(invitee.email,project);
  await json('DELETE','workspaces/uat/members/'+invited.id+'/invitation',undefined,admin,404);
  await json('DELETE',ownerMembers+'/'+invited.id+'/invitation',undefined,admin);
  assert.deepEqual(await json('GET',ownerMembers,undefined,admin),mobileUsers);
  for (const format of ['xlsx','csv']) {
    await json('GET', 'v2/statistics?workspace='+project+'&format='+format, undefined, admin, 403);
  }
  assert.deepEqual(await json('GET',reviewRoute,undefined,subAdmin),{items:[],nextBefore:null});
  await json('POST',reviewRoute,requestReview,subAdmin,400);
  const scopedExport=await call('v2/statistics?includeReviews=1&format=csv',{headers:{Authorization:'Bearer '+subAdmin}});
  assert.doesNotMatch(await csvText(scopedExport),/Retail checkout UAT|Existing UAT ticket/);
  const projectCsv=await call('v2/statistics?format=csv', {headers:{Authorization:'Bearer '+subAdmin}});
  const projectFiles=await csvZip(projectCsv);
  const projectOutlook=csvLines(projectFiles['outlook.csv']), projectCounts=csvLines(projectFiles['statistics.csv']);
  assert.ok(projectOutlook.includes('"Project","Mobile App"') && projectOutlook.includes('"Project code","'+project+'"'));
  for (const status of ['Open','In progress','Fixed','Closed','All issues']) assert.ok(projectCounts.includes('"'+status+'",0,0,0,0'));
  assert.ok(!projectFiles['statistics.csv'].includes('Mobile App'));
  const mobileReporter=mobileUsers.find(u=>u.email===account.email);
  await json('PATCH','users/'+mobileReporter.id,{approve:true},admin,404);
  await json('PATCH','users/'+reporter.id,{blocked:true},subAdmin,404);
  await json('POST','login'+param,{identity:account.email,password,api:true},null,403);
  await json('PATCH','users/'+mobileReporter.id,{approve:true},subAdmin);
  await json('PATCH',ownerMembers+'/'+mobileReporter.id,{blocked:true},admin);
  await json('PATCH',ownerMembers+'/'+mobileReporter.id,{blocked:false},admin);
  await json('PATCH',ownerMembers+'/'+mobileReporter.id,{password},admin);
  const {access_token:mobileToken}=await json('POST','login'+param,{identity:account.email,password,api:true});
  const cookieLogin=async (scope)=> (await call('login'+scope,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({identity:account.email,password})})).headers.get('set-cookie').split(';')[0];
  const cookieHeader={cookie:[await cookieLogin(''),await cookieLogin(param)].join('; ')};
  assert.equal((await (await call('session',{headers:cookieHeader})).json()).user.workspace,'issue-tracker');
  assert.equal((await (await call('session'+param,{headers:cookieHeader})).json()).user.workspace,project);
  const switchTargets=async headers=>(await (await call('session',{headers})).json()).workspace.otherWorkspaces;
  const [homeCookie,mobileCookie]=cookieHeader.cookie.split('; ');
  assert.deepEqual(await switchTargets(cookieHeader),[{id:mobileReporter.id,code:project,name:'Mobile App'}]);
  assert.equal(await switchTargets({cookie:homeCookie}),undefined);
  assert.equal(await switchTargets({...cookieHeader,authorization:'Bearer '+token}),undefined);
  assert.deepEqual(await switchTargets({cookie:homeCookie+'; it_session_mobile-app='+mobileToken}),[]);
  assert.deepEqual(await switchTargets({cookie:homeCookie+'; '+mobileCookie.replace('mobile-app','wrong')}),[]);
  for(const alias of ['uat','issue-tracker']){
    const detail=await call('issues/17?workspace='+alias,{headers:cookieHeader});
    assert.equal(detail.status,200);
    assert.equal((await detail.json()).title,'Existing UAT ticket');
  }
  assert.deepEqual(await (await call('issues'+param,{headers:cookieHeader})).json(),{items:[],nextBefore:null});
  assert.equal((await call('issues/17'+param,{headers:cookieHeader})).status,404);
  assert.equal((await call('issues/17'+param,{headers:{...cookieHeader,authorization:'Bearer '+legacyToken}})).status,403);
  assert.equal((await call('issues?limit=0',{headers:{...cookieHeader,authorization:'Bearer expired'}})).status,401);
  assert.equal((await call('issues/17',{headers:{cookie:'it_session='+token}})).status,401);
  const signedOut=await call('logout'+param,{method:'POST',headers:{...cookieHeader,origin:'http://localhost'}});
  // Signing out also clears saved attachment previews from this browser.
  assert.equal(signedOut.headers.get('Clear-Site-Data'),'"cache"');
  assert.equal((await (await call('session'+param,{headers:cookieHeader})).json()).user,null);
  assert.equal((await (await call('session',{headers:cookieHeader})).json()).user.workspace,'issue-tracker');
  const assignees=await json('GET','v2/assignees',undefined,mobileToken);
  assert.deepEqual(assignees,mobileUsers.map(({id,name})=>({id,name,assignment_roles:[]})).sort((a,b)=>a.name.localeCompare(b.name)));
  const rolesPath='workspaces/'+project+'/member-roles';
  const memberRoles={id:mobileReporter.id,assignment_roles:['tester','Tester','iOS developer','Release engineer'],previous_roles:[]};
  const expectedRoles=['Tester','iOS developer','Release engineer'];
  await json('PATCH',rolesPath,memberRoles,mobileToken,403);
  await json('PATCH','workspaces/uat/member-roles',memberRoles,subAdmin,403);
  await json('PATCH',rolesPath,{...memberRoles,id:reporter.id},subAdmin,409);
  await json('PATCH',rolesPath,{...memberRoles,assignment_roles:[{}]},subAdmin,400);
  const rolesSaved=await json('PATCH',rolesPath,memberRoles,subAdmin);
  assert.deepEqual(rolesSaved,{id:mobileReporter.id,assignment_roles:expectedRoles});
  await json('PATCH',rolesPath,{...memberRoles,assignment_roles:[]},subAdmin,409);
  const configured=await json('GET','workspaces/'+project+'/settings',undefined,subAdmin);
  assert.deepEqual(configured.members.find(u=>u.id===mobileReporter.id).assignment_roles,expectedRoles);
  assert.deepEqual((await json('GET','v2/assignees',undefined,mobileToken)).find(u=>u.id===mobileReporter.id).assignment_roles,expectedRoles);
  const signedInMember=(await json('GET','session',undefined,mobileToken)).user;
  assert.equal(signedInMember.role,'reporter');
  assert.deepEqual(signedInMember.assignment_roles,expectedRoles);
  await json('PATCH',rolesPath,{...memberRoles,assignment_roles:[],previous_roles:expectedRoles},subAdmin);
  await json('GET','v2/assignees',undefined,null,401);
  await json('POST','issues',{title:'Invalid assignment',description:'Details',assignee_id:reporter.id},mobileToken,400);
  const originalDescription='## Mobile only\n\n1. **Sign in**\n2. Choose `保存` 🐞\n\n[Guide](https://example.org/help)';
  const createdIssues=await Promise.all(['One','Two'].map(title=>json('POST','issues',{title,description:originalDescription,due_date:'2028-02-29',due_time:''},mobileToken,201)));
  assert.ok(createdIssues.every(i=>i.description===originalDescription));
  assert.ok(createdIssues.every(i=>i.due_date==='2028-02-29' && i.due_time===null && i.assignee_id===null));
  assert.deepEqual(createdIssues.map(i=>i.id).sort(),[1,2]);
  await verifyProjectHealth(db,project,subAdmin,mobileToken,admin,mobileReporter.id);
  const separate=await json('POST',reviewRoute,requestReview,mobileToken,201);
  assert.notEqual(separate.review.id,next.review.id);
  assert.equal((await json('POST',reviewRoute,otherRequest,subAdmin)).review.id,separate.review.id);
  assert.equal(reviewInputs.length,4);
  await json('POST','workspaces',{code:'web',name:'Web project',projectType:'Construction',admin:otherOwner},admin,201);
  const {access_token:webAdmin}=await json('POST','v2/login?workspace=web',{identity:otherOwner.email,password,admin:true,api:true});
  const webIssue=await json('POST','v2/issues',{title:'Independent one',description:'Web only',area:'Electrical'},webAdmin,201);
  assert.equal(webIssue.id,1);
  const configPath='workspaces/web/work-areas';
  const initialAreas=await json('GET','work-areas',undefined,webAdmin);
  assert.equal(initialAreas.projectType,'Construction');
  assert.ok(initialAreas.workAreas.includes('Inspections'));
  const constructionReport=await call('v2/statistics?format=csv',{headers:{Authorization:'Bearer '+webAdmin}});
  assert.equal(constructionReport.status,200);
  assert.match(await csvText(constructionReport),/Largest outstanding module groups: Electrical \(1\)/);
  const areaChange={projectType:'Tunnel construction',workAreas:['Boring','boring','Track laying'],revision:initialAreas.revision};
  const transient=(await json('POST','v2/login?workspace=web',{identity:otherOwner.email,password,admin:true,api:true})).access_token;
  const guardedDB={prepare(query){
    const statement=db.prepare(query);
    if(!query.includes('INSERT INTO workspace_work_areas'))return statement;
    return {bind(...args){const bound=statement.bind(...args);return {async first(){
      await db.prepare('DELETE FROM sessions WHERE token=?').bind(createHash('sha256').update(transient).digest('hex')).run();
      return bound.first();
    }};}};
  }};
  const revokedAreaWrite=await api(new Request('http://localhost/api/v2/'+configPath,{method:'PATCH',
    headers:{Authorization:'Bearer '+transient,'Content-Type':'application/json'},body:JSON.stringify(areaChange)}),{DB:guardedDB});
  assert.equal(revokedAreaWrite.status,409,'revocation between authorization and the write prevents a change');
  assert.deepEqual(await json('GET','work-areas',undefined,webAdmin),initialAreas);
  const webAdminId=(await json('GET','session',undefined,webAdmin)).user.id;
  const archivalDB={prepare(query){
    const statement=db.prepare(query);
    if(!query.startsWith('UPDATE users SET assignment_roles='))return statement;
    return {bind(...args){const bound=statement.bind(...args);return {async run(){
      await db.prepare("UPDATE workspace_lifecycle SET delete_at=? WHERE workspace='web'").bind(Date.now()+86400000).run();
      return bound.run();
    }};}};
  }};
  const archivedRoleWrite=await api(new Request('http://localhost/api/v2/workspaces/web/member-roles',{method:'PATCH',
    headers:{Authorization:'Bearer '+webAdmin,'Content-Type':'application/json'},
    body:JSON.stringify({id:webAdminId,assignment_roles:['Tester'],previous_roles:[]})}),{DB:archivalDB});
  assert.equal(archivedRoleWrite.status,409,'an archive racing an assignment role update prevents the change');
  await db.prepare("UPDATE workspace_lifecycle SET delete_at=NULL WHERE workspace='web'").run();
  assert.deepEqual((await json('GET','v2/assignees',undefined,webAdmin)).find(u=>u.id===webAdminId).assignment_roles,[]);
  await json('PATCH',configPath,areaChange,subAdmin,403);
  await json('PATCH','workspaces/'+project+'/work-areas',areaChange,mobileToken,403);
  await json('PATCH',configPath,{...areaChange,workAreas:['A'.repeat(61)]},webAdmin,400);
  const savedAreas=await json('PATCH',configPath,areaChange,webAdmin);
  assert.deepEqual(savedAreas.workAreas,['General','Boring','Track laying']);
  assert.deepEqual(await json('GET','work-areas',undefined,webAdmin),savedAreas);
  assert.deepEqual((await json('GET','workspaces/web/settings',undefined,webAdmin)).areaSettings,savedAreas);
  await json('PATCH',configPath,areaChange,webAdmin,409);
  assert.equal((await json('GET','work-areas',undefined,mobileToken)).projectType,'Software engineering');
  assert.equal((await json('GET','issues/1',undefined,webAdmin)).area,webIssue.area);

  const maxCustomAreas=Array.from({length:100},(_,i)=>'Construction area '+(i+1));
  maxCustomAreas[0]='electrical';
  const maxAreasChange={projectType:savedAreas.projectType,workAreas:maxCustomAreas,revision:savedAreas.revision};
  await json('PATCH',configPath,{...maxAreasChange,workAreas:[...maxCustomAreas,'Too many']},webAdmin,400);
  const maxAreas=await json('PATCH',configPath,maxAreasChange,webAdmin);
  assert.deepEqual(maxAreas.workAreas,['General',...maxCustomAreas]);
  assert.deepEqual((await json('GET','work-areas',undefined,webAdmin)).workAreas,maxAreas.workAreas);
  const largestArea=maxCustomAreas.at(-1);
  const extra=await json('POST','v2/issues',{title:'Maximum area list test',description:'Web only',area:largestArea},webAdmin,201);
  for (const format of ['csv','xlsx']) {
    const file=await call('v2/statistics?format='+format,{headers:{Authorization:'Bearer '+webAdmin}});
    assert.equal(file.status,200,'Export works with 100 custom areas and General');
    const contents=format==='csv' ? await csvText(file)
      : strFromU8(unzipSync(new Uint8Array(await file.arrayBuffer()))['xl/sharedStrings.xml']);
    assert.ok(contents.includes('Largest outstanding module groups: '+largestArea+' (1), Other (1).'));
  }
  // Remove the disposable fixture so later activity assertions see only the original issue.
  await db.batch([
    db.prepare("DELETE FROM events WHERE issue_id IN (SELECT id FROM issues WHERE workspace='web' AND number=?)").bind(extra.id),
    db.prepare("DELETE FROM issues WHERE workspace='web' AND number=?").bind(extra.id)
  ]);
  await json('PATCH',configPath,{...areaChange,revision:maxAreas.revision},webAdmin);

  await json('PATCH','v2/issues/1',{status:'Closed',version:1},webAdmin);
  const adminsRoute='workspaces/'+project+'/admins';
  await json('GET',adminsRoute,undefined,subAdmin,403);
  await json('GET',adminsRoute,undefined,mobileToken,403);
  const adminList=await json('GET',adminsRoute,undefined,admin);
  assert.equal(adminList.length,1);
  assert.equal(adminList[0].email,otherOwner.email);
  assert.ok(!('password' in adminList[0]));
  await json('PATCH',adminsRoute+'/'+mobileReporter.id,{blocked:true},admin,404);
  await json('PATCH','workspaces/web/admins/'+adminList[0].id,{blocked:true},admin,404);
  const spare=await json('POST',adminsRoute,{name:'Second lead',email:'lead2@example.invalid',password},admin,201);
  const spareLogin={identity:spare.email,password,api:true,admin:true};
  const spareSession=await json('POST','login'+param,spareLogin);
  await json('PATCH','users/'+spare.id,{blocked:true},subAdmin,404);
  await json('PATCH',adminsRoute+'/'+spare.id,{password:'short'},admin,400);
  const newPassword='new-'+password;
  await json('PATCH',adminsRoute+'/'+spare.id,{password:newPassword},admin);
  await json('GET','issues',undefined,spareSession.access_token,401);
  await json('POST','login'+param,spareLogin,null,401);
  const replacement=await json('POST','login'+param,{...spareLogin,password:newPassword});
  await json('PATCH',adminsRoute+'/'+spare.id,{blocked:true},admin);
  await json('GET','issues',undefined,replacement.access_token,401);
  await json('POST','login'+param,{...spareLogin,password:newPassword},null,401);
  await json('PATCH',adminsRoute+'/'+spare.id,{blocked:false},admin);
  await json('POST','login'+param,{...spareLogin,password:newPassword});
  assert.equal((await json('GET','v2/issues/1',undefined,mobileToken)).status,'Open');
  assert.equal((await json('GET','v2/issues/1',undefined,webAdmin)).title,'Independent one');
  assert.equal((await json('GET','activity',undefined,mobileToken)).length,2);
  assert.equal((await json('GET','statistics',undefined,admin)).total,2);
  assert.ok((await json('GET','issues',undefined,token)).items.every(i=>i.description!==originalDescription));
  await json('PATCH','users/'+reporter.id,{blocked:true},admin);
  assert.equal((await json('GET','issues',undefined,mobileToken)).items.length,2);
  await json('GET','issues',undefined,token,401);
  await json('POST','login',{identity:account.email,password},null,401);
  await json('PATCH','users/'+reporter.id,{blocked:false},admin);
  const restored=await json('POST','login',{identity:account.name,password,api:true});
  await json('POST','logout',{},restored.access_token);
  await json('GET','issues',undefined,restored.access_token,401);
  const triagePath='v2/issues/1/triage', commentsPath='v2/issues/1/comments';
  const triage={version:1,assignee_id:mobileReporter.id,priority:'High'};
  await json('PATCH',triagePath,triage,null,401);
  await json('PATCH',triagePath+'?workspace=web',triage,mobileToken,403);
  await json('PATCH',triagePath,{...triage,assignee_id:reporter.id},subAdmin,400);
  const pending={name:'Review pending',email:'pending@example.invalid',password};
  await requestAccess(param,pending,project);
  const applicant=(await json('GET','users',undefined,subAdmin)).find(u=>u.email===pending.email);
  await json('PATCH',triagePath,{...triage,assignee_id:applicant.id},subAdmin,400);
  await json('PATCH','users/'+mobileReporter.id,{blocked:true},subAdmin);
  const available=await json('GET','v2/assignees',undefined,subAdmin);
  for(const id of [applicant.id,mobileReporter.id]){
    assert.ok(!available.some(u=>u.id===id));
    await json('POST','issues',{title:'Inactive assignee',description:'Details',assignee_id:id},subAdmin,400);
  }
  await json('PATCH',triagePath,triage,subAdmin,400);
  await json('PATCH','users/'+mobileReporter.id,{blocked:false},subAdmin);
  const mobileLogin=()=>json('POST','login'+param,{identity:account.email,password,api:true});
  const {access_token:activeMobile}=await mobileLogin();
  await json('PATCH',triagePath,{version:1,due_date:'2027-02-29'},activeMobile,400);
  await json('PATCH',triagePath,{version:1,title:' '},activeMobile,400);
  await json('PATCH',triagePath,{version:1,description:'x'.repeat(12001)},activeMobile,400);
  const editedText={title:'Submission fails',description:'- Open **two windows**.\r\n- Try "Submit" again.'};
  const editForm=new FormData();
  for(const [name,value] of Object.entries({...triage,...editedText,area:'Mobile login',due_date:'2028-02-29',due_time:'09:30'})){
    editForm.set(name,String(value));
  }
  editForm.append('files',new Blob([png],{type:'image/png'}),'login.png');
  const editRequest=new Request('http://localhost/api/'+triagePath,{method:'PATCH',headers:{Authorization:'Bearer '+activeMobile},body:editForm});
  const editResponse=await call(triagePath,{method:editRequest.method,headers:Object.fromEntries(editRequest.headers),body:await editRequest.arrayBuffer()});
  const assigned=await editResponse.json();
  assert.equal(editResponse.status,200,assigned.error);
  assert.equal(assigned.title,editedText.title);
  assert.equal(assigned.description,editedText.description);
  // The history keeps the replaced title and description.
  assert.match(assigned.historyEntry.comment,/^Title: (One|Two) → Submission fails\n/);
  assert.ok(assigned.historyEntry.comment.endsWith('\nDescription changed. Previous description:\n'+originalDescription));
  assert.equal(assigned.status,'Open');
  assert.equal(assigned.area,'Mobile login');
  assert.equal(assigned.due_date,'2028-02-29');
  assert.equal(assigned.due_time,'09:30');
  assert.equal(assigned.historyEntry.actor_id,mobileReporter.id);
  assert.equal(assigned.addedFiles.length,1);
  assert.equal(assigned.attachment_count,1);
  assert.equal(assigned.addedFiles[0].name,'login.png');
  assert.equal(assigned.addedFiles[0].event_version,2);
  await json('PATCH',triagePath,{version:1,area:'Stale',description:'**Stale**'},activeMobile,409);
  assert.equal(assigned.assignee_id,mobileReporter.id);
  assert.equal(assigned.assignee,mobileReporter.name);
  assert.equal(assigned.priority,'High');assert.equal(assigned.version,2);
  const unchanged=await json('PATCH',triagePath,{...triage,...editedText,version:2},subAdmin);
  assert.equal(unchanged.version,2);assert.equal(unchanged.historyEntry,null);
  // Line endings alone are not an edit: a form sends CRLF, a JSON client usually LF.
  const resent=await json('PATCH',triagePath,{version:2,description:editedText.description.replaceAll('\r\n','\n')},subAdmin);
  assert.equal(resent.historyEntry,null);assert.equal(resent.description,editedText.description);
  // Search current Markdown source, excluding the replaced description kept in history.
  for(const [q,expected] of [['**Sign in**',[2]],['**two windows**',[1]],['<strong>two windows',[]]]){
    const result=await json('GET','v2/issue-search?'+new URLSearchParams({q}),undefined,activeMobile);
    assert.deepEqual(result.items.map(i=>i.id),expected,q);
  }
  const exportIssues=async format=>{
    const response=await call('v2/statistics?includeReviews=1&format='+format,{headers:{Authorization:'Bearer '+subAdmin}});
    assert.equal(response.status,200);
    return response;
  };
  const csvIssues=(await csvZip(await exportIssues('csv')))['issues.csv'];
  assert.ok(csvIssues.includes('"'+originalDescription+'"'));
  // A Markdown bullet starts with a spreadsheet formula prefix. Preserve CSV quoting and protection.
  assert.ok(csvIssues.includes(`"'- Open **two windows**.\r\n- Try ""Submit"" again."`));
  const excel=await exportIssues('xlsx');
  const workbook=unzipSync(new Uint8Array(await excel.arrayBuffer()));
  const strings=strFromU8(workbook['xl/sharedStrings.xml']);
  assert.ok(strings.includes(originalDescription));
  assert.ok(strings.includes(editedText.description));
  await json('POST',commentsPath,{version:2,comment:'   '},activeMobile,400);
  await json('POST',commentsPath,{version:1,comment:'Old view'},activeMobile,409);
  await json('POST',commentsPath+'?workspace=web',{version:2,comment:'Wrong scope'},activeMobile,403);
  const firstPage=await json('GET','issues?limit=1',undefined,subAdmin);
  assert.deepEqual(firstPage.items.map(i=>i.id),[2]);assert.equal(firstPage.nextBefore,2);
  const lastPage=await json('GET','issues?limit=1&before='+firstPage.nextBefore,undefined,activeMobile);
  assert.deepEqual(lastPage.items.map(i=>i.id),[1]);assert.equal(lastPage.nextBefore,null);
  assert.equal(lastPage.items[0].attachment_count,1);
  assert.deepEqual((await json('GET','issues?limit=3',undefined,legacyToken)).items.map(i=>i.id),[18,17]);
  await json('GET','issues?limit=501',undefined,activeMobile,400);
  await json('GET','issues?limit=0',undefined,activeMobile,400);
  await json('GET','issues?limit=1&before=-1',undefined,activeMobile,400);
  assert.deepEqual(await json('GET','activity?days=30',undefined,activeMobile),[]);
  const trend=await json('GET','activity?days=30',undefined,webAdmin);
  assert.equal(trend.reduce((n,day)=>n+day.resolutions,0),1);
  assert.ok(trend.every(day=>day.created%86400000===0));
  // The API stores Markdown source. The comment limit counts the formatting too.
  const note='## Confirmed on mobile <QA>\n\n**Retry** [log](https://example.org/log)\n\n```\n'.padEnd(3996,'x')+'\n```';
  assert.equal(note.length,4000);
  await json('POST',commentsPath,{version:2,comment:note+'!'},activeMobile,400);
  const commented=await json('POST',commentsPath,{version:2,comment:note},activeMobile);
  assert.equal(commented.historyEntry.kind,'comment');
  assert.equal(commented.historyEntry.comment,note);
  const released=await json('PATCH',triagePath,{version:3,title:'Submission fails in two windows',priority:'Low',assignee_id:null,due_date:null,due_time:null},subAdmin);
  assert.equal(released.assignee,null);assert.equal(released.version,4);
  assert.equal(released.due_date,null);assert.equal(released.due_time,null);
  assert.equal(released.area,'Mobile login');
  assert.match(released.historyEntry.comment,/^Title: Submission fails → Submission fails in two windows\n/);
  assert.doesNotMatch(released.historyEntry.comment,/Description changed/);
  assert.equal(released.description,editedText.description);
  const discussed=await json('GET','issues/1',undefined,activeMobile);
  assert.equal(discussed.description,editedText.description);
  assert.deepEqual(discussed.history.map(e=>e.kind),['triage','comment','triage','status']);
  assert.deepEqual(discussed.files,assigned.addedFiles);
  for(const change of [assigned,commented,released])assert.deepEqual(change.files,discussed.files);
  assert.deepEqual(discussed.history.slice(0,3),[released.historyEntry,commented.historyEntry,assigned.historyEntry]);
  assert.equal(discussed.history[1].comment,note);
  assert.equal(discussed.history[1].actor_id,mobileReporter.id);
  assert.match(discussed.history[2].comment,/Assignee: Unassigned/);
  assert.equal((await json('GET','issues/1',undefined,webAdmin)).version,2);
  const postPath=commentsPath+'/3';
  await json('PATCH',postPath+'?workspace=web',{version:4,comment:'Other workspace'},activeMobile,403);
  await json('PATCH',postPath,{version:4,comment:'Admin rewrite'},subAdmin,403);
  await json('DELETE',commentsPath+'/1',{version:4,reason:'Status'},subAdmin,404);
  await json('PATCH',commentsPath+'/2',{version:4,comment:'Triage'},activeMobile,404);
  await json('PATCH',postPath,{version:4,comment:'  '},activeMobile,400);
  await json('PATCH',postPath,{version:4,comment:note+'!'},activeMobile,400);
  const corrected=await json('PATCH',postPath,{version:4,comment:'Revised **note**'},activeMobile);
  assert.equal(corrected.historyEntry.comment_version,3);
  await json('DELETE',postPath,{version:4},activeMobile,409);
  assert.equal((await json('PATCH',postPath,{version:5,comment:'Revised **note**'},activeMobile)).version,5);
  await db.prepare("UPDATE events SET created=1 WHERE issue_id=(SELECT id FROM issues WHERE workspace=? AND number=1) AND version=3").bind(project).run();
  await json('PATCH',postPath,{version:5,comment:'Second correction'},activeMobile);
  const revised=(await json('GET','issues/1',undefined,subAdmin)).history[1];
  assert.equal(revised.version,3);
  assert.equal(revised.comment,'Second correction');
  assert.deepEqual(revised.revisions.map(r=>r.comment),[note,'Revised **note**']);
  assert.equal(revised.edited_at>1,true);
  await json('DELETE',postPath,{version:6,reason:'Too late'},activeMobile,403);
  await json('DELETE',postPath,{version:6,reason:'  '},subAdmin,400);
  await json('DELETE',postPath,{version:6,reason:'Duplicate'},subAdmin);
  const removedPost=(await json('GET','issues/1',undefined,activeMobile)).history[1];
  assert.equal(removedPost.comment,null);
  assert.equal(removedPost.revisions,undefined);
  assert.equal(removedPost.deleted.reason,'Duplicate');
  assert.notEqual(removedPost.deleted.actor_id,mobileReporter.id);
  const feed=await json('GET','activity',undefined,activeMobile);
  assert.ok(feed.some(e=>e.kind==='comment-delete'&&e.comment==='Duplicate'));
  assert.ok(!feed.some(e=>[note,'Revised **note**','Second correction'].includes(e.comment)));
  await json('PATCH',postPath,{version:7,comment:'Restore'},activeMobile,404);
  await json('DELETE',postPath,{version:7,reason:'Repeat'},subAdmin,404);
  const commentForm=new FormData();
  commentForm.set('version','7');
  // Reuse the 4,000-character Markdown comment above. Multipart expands its line breaks.
  commentForm.set('comment',note);
  for(const name of ['login.png','login.png','trace.log','trace.log']){
    commentForm.append('files',name.endsWith('.png')?new Blob([png],{type:'image/png'}):new Blob(['trace']),name);
  }
  const postRequest=new Request('http://localhost/api/'+commentsPath,{method:'POST',headers:{Authorization:'Bearer '+activeMobile},body:commentForm});
  const posted=await call(commentsPath,{method:'POST',headers:Object.fromEntries(postRequest.headers),body:await postRequest.arrayBuffer()});
  assert.equal(posted.status,200);
  const withFiles=await posted.json();
  assert.equal(withFiles.historyEntry.kind,'comment');
  assert.equal(withFiles.historyEntry.comment,note);
  assert.deepEqual(withFiles.addedFiles.map(f=>f.name),['login (2).png','login (3).png','trace.log','trace (2).log']);
  assert.ok(withFiles.addedFiles.every(f=>f.event_version===8));
  assert.deepEqual((await json('GET','issues/1',undefined,subAdmin)).files,[...assigned.addedFiles,...withFiles.addedFiles]);
  await json('DELETE',commentsPath+'/8',{version:8},activeMobile);
  assert.equal((await json('GET','issues/1',undefined,activeMobile)).history[0].deleted.actor_id,mobileReporter.id);
  // Both a browser and a tool must lose access after the account password changes.
  const scopedCookie=await cookieLogin(param), otherCookie=await cookieLogin('');
  const cookieRequest=(path,cookie,options={})=>call(path,{...options,headers:{cookie,...options.headers}});
  for(const headers of [{},{origin:'https://unrelated.invalid'},{'sec-fetch-site':'cross-site'}]){
    assert.equal((await cookieRequest('account/logout-all'+param,scopedCookie,{method:'POST',headers})).status,403);
  }
  assert.equal((await cookieRequest('issues'+param,scopedCookie)).status,200);
  const replacementPassword=' rotated-'+password+' ';
  await json('POST','account/password',{currentPassword:'incorrect',password:replacementPassword},activeMobile,403);
  const rotated=await call('account/password',{method:'POST',headers:{'Content-Type':'application/json',
    ...(scenarioAddress?{'cf-connecting-ip':scenarioAddress}:{}),Authorization:'Bearer '+activeMobile},
    body:JSON.stringify({currentPassword:password,password:replacementPassword})});
  assert.equal(rotated.status,200);
  // A password change ends this browser's session, so it also clears saved attachment previews.
  assert.equal(rotated.headers.get('Clear-Site-Data'),'"cache"');
  await json('GET','issues',undefined,activeMobile,401);
  assert.equal((await cookieRequest('issues'+param,scopedCookie)).status,401);
  assert.equal((await cookieRequest('issues',otherCookie)).status,200);
  await json('POST','login'+param,{identity:account.email,password},null,401);
  await json('POST','login'+param,{identity:account.email,password:replacementPassword.trim()},null,401);
  const fresh=await json('POST','login'+param,{identity:account.email,password:replacementPassword,api:true});
  await json('POST','account/logout-all',{},fresh.access_token);
  await json('GET','issues',undefined,fresh.access_token,401);
  await json('GET','issues',undefined,subAdmin);
  // Quota tests seed counters directly so the suite stays independent of upload volume.
  const bucketKey=value=>createHash('sha256').update(value).digest('hex');
  const seedLimit=async (key,total)=>{
    const expires=Date.now()+600000;
    await db.prepare('INSERT OR REPLACE INTO attempts(bucket,total,expires) VALUES(?,?,?)')
      .bind(bucketKey(key),total,expires).run();
    return expires;
  };
  const quotaLogin=await json('POST','login',{identity:account.email,password,api:true});
  // Simulate a transport error after a successful commit. Every recorded attachment must still download.
  const ambiguous=await api(evidenceRequest('Closed',10,null,quotaLogin.access_token),{
    DB:{prepare:q=>db.prepare(q),batch:async statements=>{await db.batch(statements);throw Error('Acknowledgement unavailable');}},
    BUCKET:bucket
  });
  assert.equal(ambiguous.status,500);
  const committed=await json('GET',path,undefined,admin);
  assert.equal(committed.version,11);
  const committedFiles=committed.files.filter(f=>f.event_version===11);assert.equal(committedFiles.length,3);
  for(const f of committedFiles) assert.ok(await bucket.head(f.id));
  // Revocation during upload must stop the D1 commit and remove every staged object.
  const temporary=await json('POST','login',{identity:account.email,password,api:true});
  const beforeRevocation=(await bucket.list()).objects.length;
  const revoked=await api(evidenceRequest('Closed',11,null,temporary.access_token),{DB:db,BUCKET:{
    put:async (id,file)=>{await bucket.put(id,file);await db.prepare('DELETE FROM sessions WHERE token=?').bind(bucketKey(temporary.access_token)).run();},
    delete:ids=>bucket.delete(ids)
  }});
  assert.equal(revoked.status,409);
  assert.equal((await bucket.list()).objects.length,beforeRevocation);
  // An upload over what is left of the hour is refused without using it up.
  const almostFull=128*1024*1024-1;
  await seedLimit('upload:'+reporter.id,almostFull);
  assert.equal((await uploadEvidence('Closed',11,null,quotaLogin.access_token)).status,429);
  assert.equal((await db.prepare('SELECT total FROM attempts WHERE bucket=?').bind(bucketKey('upload:'+reporter.id)).first()).total,almostFull);
  await seedLimit('upload:'+reporter.id,128*1024*1024);
  const limited=await uploadEvidence('Closed',11,null,quotaLogin.access_token);
  assert.equal(limited.status,429);assert.ok(Number(limited.headers.get('Retry-After'))>0);
  assert.equal((await json('GET',path,undefined,admin)).version,11);
  // Failed guesses lock an account for the client that made them, not for everyone.
  const signInFrom=(address,identity=account.name,cookie)=>call('login'+param,{method:'POST',
    headers:{'Content-Type':'application/json','cf-connecting-ip':address,...(cookie?{cookie,'sec-fetch-site':'same-origin'}:{})},
    body:JSON.stringify({identity,password:replacementPassword})});
  // Limits count the name or email as typed, so a full bucket says nothing about which account,
  // if any, it names: the same person's email has its own allowance.
  const identityKey=identity=>'identity:'+project+':'+identity.toLowerCase();
  await seedLimit('auth-account:'+identityKey(account.name)+':198.51.100.7',20);
  assert.equal((await signInFrom('198.51.100.7')).status,429);
  assert.equal((await signInFrom('198.51.100.7',account.email)).status,200);
  const remembered=await signInFrom('203.0.113.9');
  assert.equal(remembered.status,200);
  const knownBrowser=remembered.headers.getSetCookie().find(value=>value.startsWith('it_device=')).split(';')[0];
  // One host holds a whole IPv6 /64. Its addresses share one client allowance, so it cannot
  // reach the account-wide ceiling and lock the account for everyone else.
  const guessFrom=address=>call('login'+param,{method:'POST',headers:{'Content-Type':'application/json','cf-connecting-ip':address},
    body:JSON.stringify({identity:account.name,password:'incorrect-'+replacementPassword})});
  for(let host=1;host<=21;host++)assert.equal((await guessFrom('2001:db8:5:7::'+host.toString(16))).status,host<=20?401:429);
  assert.equal((await signInFrom('::ffff:198.51.100.7')).status,429);
  assert.equal((await signInFrom('2001:db8:5:8::1')).status,200);
  // Once failures from every client exhaust the shared ceiling, a correct password from an unknown
  // browser is answered exactly like a wrong guess. A browser that signed in before still gets in.
  const sharedExpiry=await seedLimit('auth-account-all:'+identityKey(account.name),100);
  // Both replies must count down to the same expiry, even across a second boundary.
  async function checkRetryAfter(request){
    const start=Date.now();
    const response=await request();
    const end=Date.now();
    assert.equal(response.status,429);
    const retry=response.headers.get('Retry-After');
    assert.match(retry,/^[1-9]\d*$/);
    assert.ok(Number(retry)>=Math.ceil((sharedExpiry-end)/1000));
    assert.ok(Number(retry)<=Math.ceil((sharedExpiry-start)/1000));
    return response;
  }
  // Check the very first sign-in at the limit, before another failure can increment the counter.
  const unknownBrowser=await checkRetryAfter(()=>signInFrom('203.0.113.12'));
  const wrong=await checkRetryAfter(()=>guessFrom('203.0.113.11'));
  assert.deepEqual(await unknownBrowser.json(),await wrong.json());
  assert.equal((await signInFrom('203.0.113.9',account.name,'it_device='+'0'.repeat(64))).status,429);
  assert.equal((await signInFrom('203.0.113.13',account.name,knownBrowser)).status,200);
  // The owner's sign-in leaves the shared count in place for the rest of its window.
  assert.equal((await signInFrom('203.0.113.14')).status,429);
  await db.prepare('DELETE FROM attempts WHERE bucket=?').bind(bucketKey('auth-account-all:'+identityKey(account.name))).run();
  // A project starts with the administrator provisioned by the site owner.
  const webParam='?workspace=web', webDirectory='workspaces/web/admins';
  const firstWeb=(await json('GET','session',undefined,webAdmin)).user;
  const promotePath=id=>'v2/users/'+id+'/promote';
  const candidates=[];
  for (const name of ['Robin','Kim','Ari']) {
    const candidate=await json('POST','users',{name,email:name+'@example.invalid',password},webAdmin,201);
    await json('POST','reporter-verification'+webParam,reporterInvitation(candidate.email,'web'));
    candidates.push(candidate);
  }
  const [robin,kim,ari]=candidates;
  const signInWeb=(u,asAdmin=false)=>json('POST','login'+webParam,{identity:u.email,password,api:true,admin:asAdmin});
  const oldRobin=(await signInWeb(robin)).access_token;
  // Another reporter may triage the issue but not rewrite its text. Resending the current text is allowed.
  const webTriage='v2/issues/1/triage', webCurrent=await json('GET','issues/1',undefined,oldRobin);
  await json('PATCH',webTriage,{version:webCurrent.version,title:'Rewritten by another reporter'},oldRobin,403);
  await json('PATCH',webTriage,{version:webCurrent.version,description:'Rewritten'},oldRobin,403);
  assert.equal((await json('PATCH',webTriage,{version:webCurrent.version,title:webCurrent.title,description:webCurrent.description},oldRobin)).historyEntry,null);
  await json('POST',promotePath(kim.id),{},oldRobin,403);
  await json('POST',promotePath(robin.id),{},null,401);
  await json('POST',promotePath(reporter.id),{},webAdmin,404);
  await json('POST',promotePath(robin.id),{},subAdmin,404);
  await json('POST',promotePath(applicant.id),{},subAdmin,409);
  await json('PATCH','users/'+robin.id,{blocked:true},webAdmin);
  await json('POST',promotePath(robin.id),{},webAdmin,409);
  await json('PATCH','users/'+robin.id,{blocked:false},webAdmin);
  async function namedRobinToken(){
    const browser=await call('login'+webParam,{method:'POST',headers:{'cf-connecting-ip':'192.0.2.171'},
      body:JSON.stringify({identity:robin.email,password})});
    assert.equal(browser.status,200);
    const cookie=browser.headers.get('set-cookie').split(';')[0];
    const token=await call('tokens'+webParam,{method:'POST',headers:{cookie,'sec-fetch-site':'same-origin'},
      body:JSON.stringify({name:'Role change test',validity_days:1})});
    assert.equal(token.status,201);
    return (await token.json()).access_token;
  }
  const firstNamedToken=await namedRobinToken();
  const freshReporter=(await signInWeb(robin)).access_token;
  await json('POST',promotePath(robin.id),{},webAdmin);
  await json('GET','users',undefined,freshReporter,401);
  await json('GET','issues',undefined,firstNamedToken,401);
  const promoted=(await signInWeb(robin,true)).access_token;
  await json('GET','users',undefined,promoted);
  await json('POST',promotePath(kim.id),{},promoted,403);
  const promotedToken=await namedRobinToken();
  await json('POST',promotePath(robin.id),{},webAdmin); // A retry keeps the new credentials.
  await json('GET','users',undefined,promotedToken);
  await json('GET','users',undefined,promoted);
  const post=(path,body,token)=>call(path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
  // Fill four slots before two promotions compete for the fifth.
  for(const name of ['Morgan','Taylor']){
    await json('POST',webDirectory,{name,email:name+'@example.invalid',password},admin,201);
  }
  const raced=await Promise.all([kim,ari].map(u=>post(promotePath(u.id),{},webAdmin)));
  assert.deepEqual(raced.map(r=>r.status).sort(),[200,409]);
  const additional=raced[0].ok?kim:ari;
  const waiting=raced[0].ok?ari:kim;
  const transferPath=id=>'v2/users/'+id+'/transfer';
  const outgoingToken=(await signInWeb(additional,true)).access_token;
  const recipientToken=(await signInWeb(waiting)).access_token;
  await json('POST',transferPath(waiting.id),{},recipientToken,403);
  await json('POST',transferPath(reporter.id),{},outgoingToken,409);
  await json('POST',transferPath(reporter.id),{},admin,403);
  // The first administrator's role moves only by an accepted handover.
  await json('POST',transferPath(waiting.id),{},webAdmin,403);
  assert.equal(transferAttempts.length,0);
  const beforeTransfer=outbox.length;
  await json('POST',transferPath(waiting.id),{},outgoingToken);
  for(let wait=0;outbox.length===beforeTransfer && wait<200;wait++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(outbox.length,beforeTransfer+1);
  const notice=outbox.at(-1);
  assert.deepEqual(notice.to,[waiting.email]);
  assert.equal(notice.cc,undefined);
  assert.match(notice.text,/appointed a project administrator for “Web project”/);
  assert.ok(notice.text.includes('http://localhost/projects/web/admin'));
  assert.equal(transferAttempts.length,2);
  assert.ok(transferAttempts[0]);
  assert.equal(transferAttempts[1],transferAttempts[0]);
  await json('GET','users',undefined,outgoingToken,401);
  await json('GET','users',undefined,recipientToken,401);
  const afterTransfer=await json('GET','users',undefined,webAdmin);
  assert.equal(afterTransfer.filter(u=>u.role==='admin').length,5);
  assert.equal(afterTransfer.find(u=>u.id===additional.id).role,'reporter');
  const successor=(await signInWeb(waiting,true)).access_token;
  // The provider rejects the second transfer notification. The new admin can still sign in.
  await json('POST',transferPath(additional.id),{},successor);
  for(let wait=0;transferAttempts.length<3 && wait<200;wait++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(transferAttempts.length,3);
  assert.notEqual(transferAttempts[2],transferAttempts[0]);
  const additionalSession=(await signInWeb(additional,true)).access_token;
  const peerPassword='peer-'+password;
  await json('PATCH','v2/users/'+additional.id,{password:peerPassword},webAdmin);
  await json('GET','users',undefined,additionalSession,401);
  await json('POST','login'+webParam,{identity:additional.email,password,api:true,admin:true},null,401);
  await json('POST','login'+webParam,{identity:additional.email,password:peerPassword,api:true,admin:true});
  const waitingSession=(await signInWeb(waiting)).access_token;
  const memberPassword='member-'+password;
  await json('PATCH','v2/users/'+waiting.id,{password:memberPassword},promoted);
  await json('GET','issues',undefined,waitingSession,401);
  await json('POST','login'+webParam,{identity:waiting.email,password,api:true},null,401);
  await json('POST','login'+webParam,{identity:waiting.email,password:memberPassword,api:true});
  // Peers reset reporters and each other, never the first administrator: that account alone
  // promotes reporters, and a peer who set its password could take it over and sign it out.
  const firstWebCredential=await db.prepare('SELECT password,salt FROM users WHERE id=?').bind(firstWeb.id).first();
  assert.match((await json('PATCH','v2/users/'+firstWeb.id,{password:'takeover-'+password},promoted,403)).error,/first project administrator/i);
  assert.deepEqual(await db.prepare('SELECT password,salt FROM users WHERE id=?').bind(firstWeb.id).first(),firstWebCredential);
  await json('GET','users',undefined,webAdmin);
  assert.equal((await json('GET',webDirectory,undefined,admin)).length,5);
  const extraAdmin={name:'Extra lead',email:'extra-lead@example.invalid',password};
  await json('POST',webDirectory,extraAdmin,admin,409);
  await json('PATCH',webDirectory+'/'+firstWeb.id,{role:'reporter'},admin,409);
  await json('PATCH',webDirectory+'/'+robin.id,{role:'reporter'},webAdmin,403);
  const waitingCredential=await db.prepare('SELECT password,salt FROM users WHERE id=?').bind(waiting.id).first();
  let releaseResetBody,markResetBodyRead;
  const resetBodyReleased=new Promise(resolve=>{releaseResetBody=resolve;});
  const resetBodyRead=new Promise(resolve=>{markResetBodyRead=resolve;});
  const resetBytes=new TextEncoder().encode(JSON.stringify({password:'stale-'+password}));
  let resetBodySent=false;
  const delayedReset=api(new Request('http://localhost/api/v2/users/'+waiting.id,{
    method:'PATCH',headers:{Authorization:'Bearer '+promoted,'Content-Type':'application/json'},duplex:'half',
    body:new ReadableStream({async pull(controller){
      if(resetBodySent)return;
      resetBodySent=true;markResetBodyRead();await resetBodyReleased;
      controller.enqueue(resetBytes);controller.close();
    }},{highWaterMark:0}),
  }),{DB:db,BUCKET:bucket});
  await resetBodyRead;
  await json('PATCH',webDirectory+'/'+robin.id,{blocked:true},admin);
  releaseResetBody();
  const revokedReset=await delayedReset;
  assert.equal(revokedReset.status,409);
  assert.match((await revokedReset.json()).error,/access changed/i);
  assert.deepEqual(await db.prepare('SELECT password,salt FROM users WHERE id=?').bind(waiting.id).first(),waitingCredential);
  await json('POST',promotePath(waiting.id),{},webAdmin,409);
  await json('PATCH',webDirectory+'/'+robin.id,{blocked:false},admin);
  const demotedSession=(await signInWeb(robin,true)).access_token;
  const beforeDemotionToken=await namedRobinToken();
  await json('PATCH',webDirectory+'/'+robin.id,{role:'reporter'},admin);
  await json('GET','users',undefined,demotedSession,401);
  await json('GET','issues',undefined,beforeDemotionToken,401);
  const restoredToken=await namedRobinToken();
  await json('PATCH',webDirectory+'/'+robin.id,{role:'reporter'},admin,409);
  await json('GET','issues',undefined,restoredToken);
  const restoredReporter=await signInWeb(robin);
  assert.equal(restoredReporter.user.id,robin.id);assert.equal(restoredReporter.user.role,'reporter');
  await json('GET','users',undefined,restoredReporter.access_token);
  const mixed=await Promise.all([post(webDirectory,extraAdmin,admin),post(promotePath(waiting.id),{},webAdmin)]);
  assert.equal(mixed.filter(response=>response.ok).length,1);
  assert.equal(mixed.filter(response=>response.status===409).length,1);
  assert.equal((await json('GET',webDirectory,undefined,admin)).length,5);
  // A reporter can predate the UAT owner. Promoting that account must never transfer ownership.
  const uatOwner=(await json('GET','session',undefined,admin)).user;
  assert.ok(reporter.id < uatOwner.id);
  await json('POST',promotePath(reporter.id),{},admin);
  await json('GET','users',undefined,quotaLogin.access_token,401);
  const uatLead=await json('POST','login',{identity:account.email,password,admin:true,api:true});
  assert.equal(uatLead.user.role,'project-admin');
  const delegated=uatLead.access_token;
  assert.equal(await db.prepare('SELECT role FROM users WHERE id=?').bind(reporter.id).first('role'),'project-admin');
  // Model an existing account and session from before the rename.
  await db.prepare("UPDATE users SET role='sub-admin' WHERE id=?").bind(reporter.id).run();
  assert.equal((await json('GET','session',undefined,delegated)).user.role,'project-admin');
  assert.equal((await json('GET','users',undefined,delegated)).find(u=>u.id===reporter.id).role,'project-admin');
  assert.equal((await json('POST','login',{identity:account.email,password,admin:true,api:true})).user.role,'project-admin');
  await json('GET','statistics',undefined,delegated);
  await json('GET','workspaces',undefined,delegated,403);
  await json('POST','workspaces',{code:'forbidden',name:'No access',admin:otherOwner},delegated,403);
  await json('GET',webDirectory,undefined,delegated,403);
  await json('PATCH',webDirectory+'/'+firstWeb.id,{blocked:true},delegated,403);
  await json('GET','users?workspace=web',undefined,delegated,403);
  await json('PATCH','users/'+uatOwner.id,{password:'forbidden-'+password},delegated,404);
  await json('POST',promotePath(created.id),{},delegated,403);
  await json('POST','v2/users/'+created.id+'/transfer',{},delegated,403);
  await json('PATCH','users/'+uatOwner.id,{role:'reporter'},delegated,403);
  // A delegated administrator's export keeps the roster, including the site owner's name for issue
  // history, but not the email of the site owner, whose account they cannot manage.
  const exportedMembers=async token=>{
    const response=await call('workspaces/uat/export',{headers:{Authorization:'Bearer '+token}});
    assert.equal(response.status,200);
    return [...readTar(Buffer.from(await response.arrayBuffer()))].filter(([path])=>path.startsWith('members/')).flatMap(([,body])=>JSON.parse(body));
  };
  const delegatedCopy=await exportedMembers(delegated);
  const ownerRow=delegatedCopy.find(member=>member.id===uatOwner.id);
  assert.equal(ownerRow.email,'');assert.equal(ownerRow.name,uatOwner.name);
  assert.ok(delegatedCopy.filter(member=>member.id!==uatOwner.id && member.workspace==='issue-tracker').every(member=>member.email.includes('@')));
  assert.equal((await exportedMembers(admin)).find(member=>member.id===uatOwner.id).email,uatOwner.email);
  await json('PATCH','users/'+uatOwner.id,{role:'reporter'},admin,409);
  for(const name of ['Casey','Jordan']){
    const member=await json('POST','users',{name,email:name+'@example.invalid',password},admin,201);
    await json('POST','reporter-verification',reporterInvitation(member.email));
    await json('POST',promotePath(member.id),{},admin);
  }
  const uatFinalSlot=await Promise.all([created.id,7].map(id=>post(promotePath(id),{},admin)));
  assert.deepEqual(uatFinalSlot.map(r=>r.status).sort(),[200,409]);
  const uatUsers=await json('GET','users',undefined,admin);
  assert.equal(uatUsers.filter(u=>u.role==='admin').length,1);
  assert.equal(uatUsers.filter(u=>u.role==='project-admin').length,4);
  const uatAdmins='workspaces/uat/admins';
  const delegatedAdmins=await json('GET',uatAdmins,undefined,admin);
  assert.ok(delegatedAdmins.some(u=>u.id===reporter.id));
  assert.ok(delegatedAdmins.every(u=>u.id!==uatOwner.id));
  await json('PATCH',uatAdmins+'/'+uatOwner.id,{password},admin,404);
  await json('PATCH',uatAdmins+'/'+reporter.id,{password},admin);
  await json('GET','users',undefined,delegated,401);
  await json('PATCH','users/'+reporter.id,{role:'reporter'},admin);
  await json('GET','users',undefined,delegated,401);
  const returned=await json('POST','login',{identity:account.email,password,api:true});
  assert.equal(returned.user.role,'reporter');
  await json('GET','users',undefined,returned.access_token);
  await json('POST',promotePath(uatFinalSlot[0].ok?7:created.id),{},admin);
  await json('GET','workspaces',undefined,admin);
  const settingsPath='workspaces/web/settings', fileList='workspaces/web/attachments';
  await json('GET',settingsPath,undefined,returned.access_token,403);
  await json('PATCH',settingsPath,{minLength:4,requireUpper:false,requireLower:false,requireNumber:false,requireSymbol:false},returned.access_token,403);
  assert.equal((await json('GET',settingsPath,undefined,webAdmin)).minLength,10);
  for(const roleToken of [webAdmin,returned.access_token]){
    await json('GET',fileList,undefined,roleToken,403);
    await json('DELETE',fileList+'/'+document.id,undefined,roleToken,403);
  }
  await json('GET','workspaces/missing/settings',undefined,admin,404);
  const defaults=await json('GET',settingsPath,undefined,admin);
  assert.equal(defaults.videoMiB,20);assert.equal(defaults.storageMiB,null);assert.equal(defaults.minLength,10);
  assert.equal(defaults.issueLimit,99);
  await json('PATCH',settingsPath,{issueLimit:null},webAdmin,403);
  await json('PATCH',settingsPath,{issueLimit:0},admin,400);
  await json('PATCH',settingsPath,{issueLimit:1,previous:{issueLimit:99}},admin);
  await json('PATCH',settingsPath,{issueLimit:null,previous:{issueLimit:99}},admin,409);
  assert.equal((await json('GET',settingsPath+'?view=editor',undefined,webAdmin)).issueLimit,1);
  await json('POST','v2/issues',{title:'Over quota',description:'Blocked'},webAdmin,409);
  const requestLimit={issueLimit:250,reason:'More testing',contact:'team@example.invalid'};
  await json('POST','issue-limit-requests',requestLimit,returned.access_token,403);
  for(const invalid of [{issueLimit:1.5},{issueLimit:1},{reason:' '},{contact:''}])
    await json('POST','issue-limit-requests',{...requestLimit,...invalid},webAdmin,400);
  assert.equal((await json('POST','issue-limit-requests',requestLimit,webAdmin,201)).emailed,true);
  const requestIssue=await db.prepare("SELECT workspace,title,description,feedback_contact FROM issues WHERE title LIKE 'Issue limit request%'").first();
  assert.equal(requestIssue.workspace,'issue-tracker');
  assert.match(requestIssue.title,/web.*250/);
  assert.match(requestIssue.description,/More testing/);
  assert.equal(requestIssue.feedback_contact,requestLimit.contact);
  assert.equal(outbox.at(-1).subject,requestIssue.title);
  assert.deepEqual(outbox.at(-1).to,[owner.email]);
  assert.match(outbox.at(-1).text,/team@example.invalid/);
  await json('PATCH',settingsPath,{issueLimit:null,previous:{issueLimit:1}},admin);
  await json('PATCH',settingsPath,{issueLimit:99,previous:{issueLimit:null}},admin);
  assert.equal(defaults.deadline,null);assert.equal(defaults.settingsVersion,2);
  // Two editors opened the same settings. A different field can still be saved
  // after the first editor, but stale overlapping changes roll back together.
  await json('PATCH',settingsPath,{deadline:'2029-01-01',previous:{deadline:null}},webAdmin);
  await json('PATCH',settingsPath,{unresolvedDays:45,previous:{unresolvedDays:defaults.unresolvedDays}},admin);
  await json('PATCH',settingsPath,{name:'Stale edit',deadline:'2029-02-01',previous:{name:defaults.name,deadline:null}},webAdmin,409);
  const merged=await json('GET',settingsPath,undefined,admin);
  assert.equal(merged.name,defaults.name);assert.equal(merged.deadline,'2029-01-01');assert.equal(merged.unresolvedDays,45);
  await json('PATCH',settingsPath,{deadline:null,unresolvedDays:defaults.unresolvedDays,previous:{deadline:'2029-01-01',unresolvedDays:45}},admin);
  await json('PATCH',settingsPath,{minLength:9},webAdmin,400);
  const scopedEditor=await json('GET',settingsPath+'?view=editor',undefined,webAdmin);
  const {usedBytes,fileCount,...editorFields}=defaults;
  assert.deepEqual(scopedEditor,editorFields);
  const usageView=await json('GET',settingsPath+'?view=usage',undefined,admin);
  assert.deepEqual({usedBytes:usageView.usedBytes,fileCount:usageView.fileCount},{usedBytes,fileCount});
  assert.equal(usageView.storageMiB,null);
  assert.equal(usageView.imageBytes+usageView.videoBytes+usageView.otherBytes,usedBytes);
  // The project's own administrator sees the same usage, but not another project's.
  assert.deepEqual(await json('GET',settingsPath+'?view=usage',undefined,webAdmin),usageView);
  const {minLength,requireUpper,requireLower,requireNumber,requireSymbol}=defaults;
  assert.deepEqual(await json('GET',settingsPath+'?view=policy',undefined,admin),
    {minLength,requireUpper,requireLower,requireNumber,requireSymbol});
  await json('GET',settingsPath+'?view=editor',undefined,null,401);
  for(const view of ['editor','policy','usage']){
    await json('GET',settingsPath+'?view='+view,undefined,subAdmin,403);
    await json('GET',settingsPath+'?view='+view,undefined,returned.access_token,403);
  }
  const settings={deadline:'2028-02-29',name:'Web QA',storageMiB:1,videoMiB:21,minLength:10,
    requireUpper:false,requireLower:false,requireNumber:false,requireSymbol:false};
  assert.equal(defaults.requireReporterVerification,true);
  for(const invalid of [{requireReporterVerification:0},{deadline:'2027-02-29'},{deadline:'2028-13-01'},{storageMiB:0},{storageMiB:-2},{videoMiB:33},{videoMiB:1.5}]){
    await json('PATCH',settingsPath,{...settings,...invalid},admin,400);
  }
  await json('PATCH',settingsPath,settings,admin);
  assert.equal((await json('GET',settingsPath+'?view=usage',undefined,webAdmin)).storageMiB,1);
  const strictPolicy={minLength:10,requireUpper:true,requireLower:true,requireNumber:true,requireSymbol:true};
  await json('PATCH',settingsPath,strictPolicy,webAdmin);
  const savedPolicy=await json('GET',settingsPath,undefined,webAdmin);
  assert.deepEqual(Object.fromEntries(Object.keys(strictPolicy).map(key=>[key,savedPolicy[key]])),strictPolicy);
  assert.equal(savedPolicy.deadline,settings.deadline);
  await json('PATCH',settingsPath,{...strictPolicy,deadline:null},webAdmin);
  assert.equal((await json('GET',settingsPath,undefined,webAdmin)).deadline,null);
  assert.equal(savedPolicy.storageMiB,1);assert.equal(savedPolicy.videoMiB,21);assert.equal(savedPolicy.name,'Web QA');
  await json('POST','users'+webParam,{name:'Policy pass',email:'policy-pass@example.invalid',password:'Aa1!password'},webAdmin,201);
  const pendingWebInvitation=reporterInvitation('policy-pass@example.invalid','web','Aa1!password');
  await json('POST','reporter-verification'+webParam,{...pendingWebInvitation,password:'abcd'},null,400);
  await json('PATCH',settingsPath,{...strictPolicy,requireReporterVerification:false},webAdmin);
  // Older clients saving unrelated settings must preserve the current policy.
  await json('PATCH',settingsPath,strictPolicy,webAdmin);
  assert.equal((await json('GET',settingsPath,undefined,webAdmin)).requireReporterVerification,false);
  assert.equal((await json('GET','workspaces/uat/settings',undefined,admin)).requireReporterVerification,true);
  await invitedReporterLogin({identity:'policy-pass@example.invalid',password:'Aa1!password'},'web',401);
  const beforeInvite=outbox.length;
  const immediate=await json('POST','users'+webParam,{name:'No invitation',email:'no-invite@example.invalid',password:'Aa1!password'},webAdmin,201);
  assert.equal(immediate.pending,false);
  assert.equal(outbox.length,beforeInvite);
  await invitedReporterLogin({identity:immediate.email,password:'Aa1!password'},'web',200);
  {
    // A reporter's invitation is an access request for someone else, even when an admin can create
    // an account directly. The invitee confirms the address, then an administrator approves it.
    const peer=restoredReporter.access_token;
    const before=outbox.length;
    assert.deepEqual(await json('POST','users',{name:'Peer invite',email:'peer-invite@example.invalid',role:'admin',password:'Ignored123!'},peer,202),
      {pending:true,verifyEmail:true});
    const invite=await db.prepare("SELECT id,name,email,role,pending FROM users WHERE email='peer-invite@example.invalid'").first();
    assert.equal(invite.pending,3);
    assert.equal(invite.role,'reporter');
    // The answer is the same for an address that already has an account, and nothing is sent to it.
    assert.deepEqual(await json('POST','users',{name:'Probe peer',email:immediate.email},peer,202),{pending:true,verifyEmail:true});
    assert.equal(await db.prepare("SELECT 1 FROM users WHERE name='Probe peer'").first(),null);
    // A name an active member already uses is refused, whatever the address, and costs no allowance.
    const inviteCount=()=>db.prepare('SELECT total FROM attempts WHERE bucket=?').bind(createHash('sha256').update('reporter-invite-sender:'+restoredReporter.user.id).digest('hex')).first('total');
    const invitesBefore=await inviteCount();
    for(const email of ['name-clash@example.invalid',immediate.email])
      assert.equal((await json('POST','users',{name:immediate.name.toUpperCase(),email},peer,409)).error,'This name is already in use. Choose another name.');
    assert.equal(await inviteCount(),invitesBefore);
    // The name of a pending request is not disclosed.
    assert.deepEqual(await json('POST','users',{name:invite.name,email:'other-peer@example.invalid'},peer,202),{pending:true,verifyEmail:true});
    assert.ok(!(await json('GET','users',undefined,peer)).some(u=>u.id===invite.id));
    await json('POST','users/'+invite.id+'/approve-invitation',{password},peer,403);
    await json('POST','users/'+invite.id+'/password-reset',{},peer,404);
    const sent=outbox.slice(before).find(m=>m.to.includes(invite.email));
    assert.equal(sent.subject,'Confirm your reporter access request');
    assert.doesNotMatch(sent.text,/Your administrator invited you/);
    const request=new URLSearchParams(new URL(sent.text.match(/https?:\/\/[^\s]+/)[0]).hash.slice(1)).get('verify-request');
    assert.deepEqual(await json('POST','register/verify'+webParam,{request,password:'Peer-password1!'}),{ok:true});
    // Confirming only queues the request: it signs in after an administrator approves it.
    assert.match((await json('POST','login'+webParam,{identity:invite.email,password:'Peer-password1!',api:true},null,403)).error,/awaiting approval/);
    assert.ok(!(await json('GET','users',undefined,peer)).some(u=>u.id===invite.id));
    await json('PATCH','users/'+invite.id,{approve:true},webAdmin);
    const directory=await json('GET','users',undefined,peer);
    assert.deepEqual(directory.find(u=>u.id===invite.id),{name:invite.name,id:invite.id,role:'reporter'});
    assert.ok(directory.every(u=>Object.keys(u).sort().join(',')==='id,name,role'));
    assert.ok(directory.some(u=>u.id===firstWeb.id && u.role==='admin'));
    await json('POST','users/'+reporter.id+'/password-reset',{},peer,404);
    await json('PATCH','users/'+invite.id,{password},peer,403);
    await json('PATCH','users/'+invite.id,{blocked:true},peer,403);
    await json('PATCH','users/'+firstWeb.id,{role:'reporter'},peer,403);
    await json('POST',transferPath(invite.id),{},peer,403);
    await json('GET','statistics?format=csv',undefined,peer,403);
    const signedIn=await json('POST','login'+webParam,{identity:invite.email,password:'Peer-password1!',api:true});
    const resetPath='users/'+invite.id+'/password-reset';
    const requestReset=async()=>{
      const result=await json('POST',resetPath,{email:robin.email},peer);
      assert.deepEqual(result,{ok:true,deliveryUncertain:false});
      const mail=outbox.at(-1);
      assert.deepEqual(mail.to,[invite.email]);
      assert.equal(mail.subject,'Reset your issue tracker password');
      const link=new URL(mail.text.match(/https?:\/\/[^\s]+/)[0]);
      assert.equal(link.pathname,'/projects/web/login');
      return new URLSearchParams(link.hash.slice(1)).get('reset-password');
    };
    const reset={token:await requestReset(),password:'Fresh-password1!'};
    await json('POST','password-reset',reset,null,400);
    await json('POST','password-reset'+webParam,{...reset,password:'weak'},null,400);
    await json('GET','users',undefined,signedIn.access_token);
    const otherLink=await requestReset();
    const resets=await Promise.all([reset,reset].map(body=>call('v2/password-reset'+webParam,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
    })));
    assert.deepEqual(resets.map(r=>r.status).sort(),[200,400]);
    assert.equal(resets.find(r=>r.status===200).headers.get('Clear-Site-Data'),'"cache"');
    await json('GET','users',undefined,signedIn.access_token,401);
    await json('POST','password-reset'+webParam,{...reset,token:otherLink},null,400);
    await invitedReporterLogin({identity:invite.email,password:reset.password},'web',200);
    const expired=await requestReset();
    await json('POST',resetPath,{},peer,429);
    assert.equal(resetKeys.length,3);
    const expiry=await db.prepare('UPDATE attempts SET expires=0 WHERE bucket=?').bind(resetKeys.at(-1).slice('password-reset/'.length)).run();
    assert.equal(expiry.meta.changes,1);
    await json('POST','password-reset'+webParam,{token:expired,password:'Expired-password1!'},null,400);
    const bucketKey=name=>createHash('sha256').update(name).digest('hex');
    const seedBucket=(name,total)=>db.prepare('INSERT OR REPLACE INTO attempts(bucket,total,expires) VALUES(?,?,?)')
      .bind(bucketKey(name),total,Date.now()+86400000).run();
    // Each member has a daily allowance per project. Another workspace's resets to the same
    // address do not use it up.
    const firstEmail=(await db.prepare('SELECT email FROM users WHERE id=?').bind(firstWeb.id).first('email')).toLowerCase();
    await seedBucket('reset-mailbox-day:other-project:'+firstEmail,5);
    await json('POST','users/'+firstWeb.id+'/password-reset',{},peer);
    await seedBucket('reset-mailbox-day:web:'+firstEmail,5);
    assert.match((await json('POST','users/'+firstWeb.id+'/password-reset',{},peer,429)).error,/This member has received several/);
    // Each sender also has a daily allowance, so one member cannot use up the project's resets.
    const peerId=(await json('GET','session',undefined,peer)).user.id;
    await seedBucket('reset-sender-day:'+peerId,10);
    assert.match((await json('POST','users/'+firstWeb.id+'/password-reset',{},peer,429)).error,/several password reset emails today/);
    // Reporters' invitations have their own allowances: a full administrator allowance doesn't
    // stop them, and each reporter has a daily limit.
    await seedBucket('reporter-invite-project:web',100);
    assert.deepEqual(await json('POST','users',{name:'Budget peer',email:'budget-peer@example.invalid'},peer,202),{pending:true,verifyEmail:true});
    await db.prepare('DELETE FROM attempts WHERE bucket=?').bind(bucketKey('reporter-invite-project:web')).run();
    await seedBucket('reporter-invite-sender:'+peerId,10);
    assert.match((await json('POST','users',{name:'One more peer',email:'one-more-peer@example.invalid'},peer,429)).error,/several invitations today/);
  }
  await json('PATCH',settingsPath,{...strictPolicy,requireReporterVerification:true},webAdmin);
  await json('POST','reporter-verification'+webParam,pendingWebInvitation);
  // Invitations are mail from the site's sender. Each mailbox, whatever its case or +tag, and
  // each project has a daily allowance, so inviting and cancelling cannot flood an address.
  const inviteBucket=key=>createHash('sha256').update(key).digest('hex');
  const seedInvites=(key,total)=>db.prepare('INSERT OR REPLACE INTO attempts(bucket,total,expires) VALUES(?,?,?)')
    .bind(inviteBucket(key),total,Date.now()+86400000).run();
  const beforeFlood=outbox.length;
  await seedInvites('reporter-invite-mailbox:flood@example.invalid',5);
  assert.match((await json('POST','users'+webParam,{name:'Flood target',email:'Flood+again@Example.invalid',password:'Aa1!password'},webAdmin,429)).error,
    /several invitations today/);
  await seedInvites('reporter-invite-project:web',100);
  assert.match((await json('POST','users'+webParam,{name:'Project limit',email:'project-limit@example.invalid',password:'Aa1!password'},webAdmin,429)).error,
    /today’s invitation limit/);
  assert.equal(outbox.length,beforeFlood);
  assert.equal(await db.prepare("SELECT 1 FROM users WHERE workspace='web' AND email IN ('Flood+again@Example.invalid','project-limit@example.invalid')").first(),null);
  await db.prepare('DELETE FROM attempts WHERE bucket IN (?,?)').bind(inviteBucket('reporter-invite-mailbox:flood@example.invalid'),inviteBucket('reporter-invite-project:web')).run();
  assert.deepEqual((await json('GET','session'+webParam)).passwordPolicy,strictPolicy);
  const webSession=(await json('GET','session',undefined,webAdmin)).workspace;
  assert.equal(webSession.name,settings.name);assert.equal(webSession.videoMiB,21);
  assert.equal((await json('GET','workspaces/uat/settings',undefined,admin)).videoMiB,20);
  const makeUpload=async(blob,name)=>{
    const body=new FormData();
    body.set('title','Quota test');body.set('description','Upload verification');body.append('files',blob,name);
    const upload=new Request('http://localhost/api/issues',{method:'POST',body});
    return call('issues',{method:'POST',headers:{Authorization:'Bearer '+webAdmin,'Content-Type':upload.headers.get('Content-Type')},body:await upload.arrayBuffer()});
  };
  const quotaFile=new Blob([new Uint8Array(700000)]);
  const beforeIssues=(await json('GET','issues',undefined,webAdmin)).items.length;
  const uploads=await Promise.all([1,2].map(()=>makeUpload(quotaFile,'trace.bin')));
  assert.deepEqual(uploads.map(r=>r.status).sort(),[201,413]);
  assert.match((await uploads.find(r=>r.status===413).json()).error,/storage is full/);
  assert.equal((await json('GET','issues',undefined,webAdmin)).items.length,beforeIssues+1);
  const listing=await json('GET',fileList,undefined,admin);
  const trace=listing.items.find(f=>f.name==='trace.bin');
  assert.ok(trace);assert.equal(trace.size,700000);
  const quotaReport=async()=>(await json('GET','issue-search',undefined,webAdmin)).items.find(i=>i.id===trace.number);
  assert.equal((await quotaReport()).attachment_count,1);
  const beforeRemoval=await json('GET','issue-latest',undefined,webAdmin);
  const otherWorkspace=await json('GET','issue-latest',undefined,admin);
  await json('DELETE','workspaces/uat/attachments/'+trace.id,undefined,admin,404);
  assert.deepEqual(await json('GET','issue-latest',undefined,admin),otherWorkspace);
  assert.ok(await bucket.head(trace.id));
  await json('DELETE',fileList+'/'+trace.id,undefined,admin);
  assert.deepEqual(await json('GET','issue-latest',undefined,webAdmin),{...beforeRemoval,issueRevision:beforeRemoval.issueRevision+1});
  assert.equal((await quotaReport()).attachment_count,0);
  assert.equal(await bucket.head(trace.id),null);
  const cleaned=await json('GET','issues/'+trace.number,undefined,webAdmin);
  assert.equal(cleaned.files.length,0);assert.equal(cleaned.history.length,1);
  const afterCleanup=await json('POST','issues/'+trace.number+'/comments',{version:cleaned.version,comment:'Checked'},webAdmin);
  assert.deepEqual(afterCleanup.files,[]);
  assert.equal((await json('GET',settingsPath,undefined,admin)).usedBytes,defaults.usedBytes);
  await json('PATCH',settingsPath,{...settings,storageMiB:30},admin);
  const largerClip=new Blob([video,new Uint8Array(20*1024**2)],{type:'video/mp4'});
  const largerUpload=await makeUpload(largerClip,'longer.mp4');
  assert.equal(largerUpload.status,201,await largerUpload.text());
  console.log('Passed: admin-managed password policy, owner-managed storage limits and scoped D1/R2 cleanup.');
  // The issue list is always a page of at most 500, and the cursor reaches every other issue exactly once.
  await json('POST','workspaces',{code:'bulk',name:'Bulk project',admin:{name:'Bulk lead',email:'bulk-lead@example.invalid',password}},admin,201);
  // Signs in from an address of its own: the checks above already use this run's 60 sign-ins
  // per address (auth-ip) from the default one.
  const bulkLogin=await call('login?workspace=bulk',{method:'POST',headers:{'Content-Type':'application/json','cf-connecting-ip':'192.0.2.60'},
    body:JSON.stringify({identity:'bulk-lead@example.invalid',password,api:true})});
  assert.equal(bulkLogin.status,200);
  const bulk=await bulkLogin.json();
  await json('PATCH','workspaces/bulk/settings',{issueLimit:null,previous:{issueLimit:99}},admin);
  await db.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<1205)
    INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,created,updated,version)
    SELECT 'bulk',i,'bulk-'||i,'Seeded '||i,'Bulk seed','Low','General',CASE WHEN i%2=0 THEN 'Closed' ELSE 'Open' END,?,i,i,1 FROM n`).bind(bulk.user.id).run();
  // Exercise compression in the actual Worker. This sheet exceeds fflate's
  // 160,000-byte threshold for starting a Web Worker, even with short descriptions.
  const bulkExcel=await call('v2/statistics?format=xlsx&includeReviews=1',{headers:{Authorization:'Bearer '+bulk.access_token}});
  assert.equal(bulkExcel.status,200);
  const bulkFiles=unzipSync(new Uint8Array(await bulkExcel.arrayBuffer()));
  const issueSheet=bulkFiles['xl/worksheets/sheet2.xml'];
  assert.ok(issueSheet.length>=160_000);
  assert.equal(strFromU8(issueSheet).match(/<row\b/g).length,1206);
  assert.match(strFromU8(bulkFiles['xl/sharedStrings.xml']),/Seeded 1205/);
  assert.equal(await openSnapshots(),0);
  const issueDirectory='workspaces?includeIssueCounts=1', bulkIssues='workspaces/bulk/issues';
  const directory=await json('GET',issueDirectory,undefined,admin);
  assert.equal(directory[0].code,'issue-tracker');
  assert.ok(directory[0].issueCount>0);
  assert.deepEqual(directory.find(item=>item.code==='bulk'),{code:'bulk',name:'Bulk project',issueCount:1205,deleteAt:null,
    lifecycleId:await db.prepare("SELECT id FROM workspace_lifecycle WHERE workspace='bulk'").first('id')});
  assert.deepEqual((await json('GET',bulkIssues,undefined,admin)).items[0],{number:1205,title:'Seeded 1205',status:'Open'});
  const lastIssuePage=await json('GET',bulkIssues+'?offset=1200',undefined,admin);
  assert.deepEqual(lastIssuePage.items.map(item=>item.number),[5,4,3,2,1]);
  assert.equal(lastIssuePage.hasMore,false);
  await json('GET',issueDirectory,undefined,bulk.access_token,403);
  await json('GET',bulkIssues,undefined,bulk.access_token,403);
  await json('GET','workspaces/missing/issues',undefined,admin,404);
  const pages=[];
  for(let cursor=null;;){
    const page=await json('GET','issues'+(cursor===null?'':'?before='+cursor),undefined,bulk.access_token);
    pages.push(page);cursor=page.nextBefore;
    if(cursor===null) break;
  }
  assert.deepEqual(pages.map(page=>page.items.length),[500,500,205]);
  assert.deepEqual(pages.map(page=>page.nextBefore),[706,206,null]);
  assert.deepEqual(pages.flatMap(page=>page.items.map(i=>i.id)),Array.from({length:1205},(_,n)=>1205-n));
  const closedFirst=await json('GET','issues?status=Closed',undefined,bulk.access_token);
  assert.equal(closedFirst.items.length,500);assert.equal(closedFirst.items[0].id,1204);
  assert.equal((await json('GET','issues?status=Closed&before='+closedFirst.nextBefore,undefined,bulk.access_token)).items.length,102);
  await json('GET','issues?limit=501',undefined,bulk.access_token,400);
  assert.equal((await json('GET','issues?limit=500',undefined,bulk.access_token)).items.length,500);
  const bulkRead=(route,status)=>json('GET',route,undefined,bulk.access_token,status);
  const browseDay=new Date().toISOString().slice(0,10), browseStart=Date.parse(browseDay+'T00:00:00Z');
  await db.prepare(`UPDATE issues SET created=?+number,updated=1234,
    due_date=CASE WHEN number<=105 THEN ? END,
    area=CASE WHEN number<=60 THEN printf('Work %02d',number) ELSE area END WHERE workspace='bulk'`).bind(browseStart,browseDay).run();
  await db.prepare("UPDATE issues SET description='Ångström [*?]' WHERE workspace='bulk' AND number=37").run();
  const overviewPath='dashboard?today='+browseDay;
  const browseOverview=await bulkRead(overviewPath);
  assert.deepEqual(browseOverview.priorityCounts,{High:0,Medium:0,Low:1205});
  assert.equal(browseOverview.unresolvedWithoutDueDate,550);
  const undated=await bulkRead('issue-search?status=Open&status=In+progress&due=none');
  assert.equal(undated.total,browseOverview.unresolvedWithoutDueDate);
  assert.ok(undated.items.every(i=>!i.due_date&&i.status==='Open'));
  for(const [priority,count] of Object.entries(browseOverview.priorityCounts)){
    assert.equal((await bulkRead('issue-search?priority='+priority)).total,count);
  }
  await bulkRead('issue-search?due=unknown',400);
  assert.deepEqual(browseOverview.counts,{Closed:602,Open:603});
  assert.deepEqual(browseOverview.recent.map(i=>i.id),[1205,1204,1203,1202,1201]);
  assert.deepEqual(browseOverview.reported,[{created:browseStart,n:1205}]);
  assert.equal(browseOverview.due.items.length,50);
  assert.ok(browseOverview.recent.concat(browseOverview.due.items).every(i=>!Object.hasOwn(i,'description')));
  const dueNext=await bulkRead('issue-due?'+new URLSearchParams({today:browseDay,after:browseOverview.due.next}));
  assert.deepEqual(dueNext.items.map(i=>i.id),[101,103,105]);assert.equal(dueNext.next,null);
  await json('GET',overviewPath,undefined,undefined,401);
  await bulkRead(overviewPath+'&workspace=uat',403);
  await bulkRead('dashboard?today=2020-02-31',400);
  for(const after of ['broken','[["2026-01-01"],"",1]','["2026-01-01",[],1]'])
    await bulkRead('issue-due?'+new URLSearchParams({today:browseDay,after}),400);
  const combined=await bulkRead('issue-search?status=Open&status=Closed');
  assert.equal(combined.total,1205);
  assert.deepEqual(combined.items.slice(0,2).map(i=>i.id),[1205,1204]);
  const grouped=await bulkRead('issue-search?status=Resolved&status=Open&status=Fixed');
  assert.equal(grouped.total,combined.total);
  await bulkRead('issue-search?status=Open&status=Invalid',400);
  const browseFiltered='issue-search?mine=1&status=Resolved&priority=Low&assignment=none&order=updated';
  const browseFirst=await bulkRead(browseFiltered+'&areas=1');
  assert.equal(browseFirst.items.length,50);assert.equal(browseFirst.items[0].id,1204);
  assert.equal(browseFirst.areas.length,50);assert.ok(browseFirst.nextArea);
  const browseAreas=await bulkRead('issue-areas?'+new URLSearchParams({mine:'1',after:browseFirst.nextArea}));
  assert.equal(browseAreas.areas.length,11);assert.equal(browseAreas.nextArea,null);
  const browseNext=await bulkRead(browseFiltered+'&after='+encodeURIComponent(browseFirst.next));
  assert.equal(browseNext.items[0].id,1104);assert.ok(!Object.hasOwn(browseNext,'areas'));
  // Only the first page counts every match; later pages keep the cost of a page read.
  assert.ok(Number.isSafeInteger(browseFirst.total)&&browseFirst.total>browseFirst.items.length);
  assert.ok(!Object.hasOwn(browseNext,'total'));
  for(const params of [{q:'ÅNGSTRÖM [*?]'},{q:'bulk-037'},{area:'Work 37'},{q:'custom label',areaAlias:'Work 37'}]){
    const matches=await bulkRead('issue-search?'+new URLSearchParams(params));
    assert.deepEqual(matches.items.map(i=>i.id),[37]);assert.equal(matches.next,null);assert.equal(matches.total,1);
    assert.equal(typeof matches.items[0].description,'string');
  }
  await bulkRead('issue-search?workspace=uat',403);await bulkRead('issue-search?after=42',400);
  // Searches fold non-ASCII case in either direction. Each distinct letter costs a pass over
  // every candidate row, so one search may fold at most 24 of them.
  await db.prepare("UPDATE issues SET title='Проверка платёжного шлюза в İzmir' WHERE workspace='bulk' AND number=38").run();
  await db.prepare("UPDATE issues SET title='ΚΟΣΜΟΣ',description='ο κόσμος' WHERE workspace='bulk' AND number=39").run();
  for(const q of ['ΚΟΣΜΟΣ','κοσμος','κοσμοσ','ΚΌΣΜΟΣ'])
    assert.deepEqual((await bulkRead('issue-search?'+new URLSearchParams({q}))).items.map(i=>i.id),[39],q);
  const alphabet='ЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ';
  for(const [q,expected] of [['ПРОВЕРКА ПЛАТЁЖНОГО ШЛЮЗА',[38]],['пРоВеРкА',[38]],['İzmir',[38]],['*',[37]],['?',[37]],[']',[37]],
    [alphabet.slice(0,24),[]]]){
    assert.deepEqual((await bulkRead('issue-search?'+new URLSearchParams({q}))).items.map(i=>i.id),expected,q);
  }
  assert.equal((await bulkRead('issue-search?'+new URLSearchParams({q:alphabet.slice(0,25)}),400)).error,'Search for a shorter phrase.');
  // Text searches have a per-account allowance; filters and paging do not.
  const searchBucket=createHash('sha256').update('issue-search:'+bulk.user.id).digest('hex');
  await db.prepare('INSERT OR REPLACE INTO attempts(bucket,total,expires) VALUES(?,300,?)').bind(searchBucket,Date.now()+600000).run();
  await bulkRead('issue-search?q=seeded',429);
  const latestIssue=await bulkRead('issue-latest');
  assert.deepEqual(latestIssue,{latestNumber:1205,issueRevision:0,workflowRevision:0});
  await db.prepare("UPDATE issues SET version=version+1, updated=1235 WHERE workspace='bulk' AND number=1").run();
  assert.deepEqual(await bulkRead('issue-latest'),{latestNumber:1205,issueRevision:1,workflowRevision:0});
  await bulkRead('issue-latest?workspace=uat',403);
  // A slower edit started earlier but commits after the browser saw the first edit.
  await db.prepare("UPDATE issues SET version=version+1, updated=1234 WHERE workspace='bulk' AND number=3").run();
  assert.deepEqual(await bulkRead('issue-latest'),{latestNumber:1205,issueRevision:2,workflowRevision:0});
  const closedPage=await bulkRead('issue-search?status=Closed');
  assert.equal(closedPage.latestNumber,latestIssue.latestNumber);
  assert.equal(closedPage.issueRevision,2);
  const openPage=await bulkRead('issue-search?status=Open');
  assert.equal(openPage.items.length,50);
  assert.equal(openPage.total,(await bulkRead(overviewPath)).counts.Open);
  await db.prepare('DELETE FROM attempts WHERE bucket=?').bind(searchBucket).run();
  await db.prepare("UPDATE issues SET priority='High' WHERE workspace='bulk' AND number<=51").run();
  const multiFilter='issue-search?priority=High&priority=Low&area=Work+51&area=Work+52';
  const both=await bulkRead(multiFilter);
  assert.deepEqual(both.items.map(i=>i.id),[52,51]);
  assert.equal(both.total,2);
  assert.deepEqual((await bulkRead(multiFilter+'&status=Open')).items.map(i=>i.id),[51]);
  await bulkRead('issue-search?priority=High&priority=Unknown',400);
  const ranked=await bulkRead('issue-search?order=priority');
  assert.deepEqual(ranked.items.map(i=>i.id),Array.from({length:50},(_,i)=>51-i));
  const rankedMore=await bulkRead('issue-search?order=priority&after='+encodeURIComponent(ranked.next));
  assert.deepEqual(rankedMore.items.slice(0,2).map(i=>i.id),[1,1205]);
  const memberId=await db.prepare(`INSERT INTO users(workspace,name,email,password,salt,role,created)
    VALUES('bulk','William Tester','browse@example.invalid','','','reporter',?) RETURNING id`).bind(Date.now()).first('id');
  const memberKey=randomBytes(32).toString('hex');
  await db.prepare("INSERT INTO sessions(token,user_id,expires,kind) VALUES(?,?,?,'api')").bind(
    createHash('sha256').update(memberKey).digest('hex'),memberId,Date.now()+600000).run();
  await db.prepare("UPDATE issues SET assignee_id=? WHERE workspace='bulk' AND number=7").bind(memberId).run();
  await db.prepare("UPDATE issues SET reporter_id=? WHERE workspace='bulk' AND number=9").bind(memberId).run();
  const memberRead=route=>json('GET',route,undefined,memberKey);
  assert.deepEqual((await memberRead(overviewPath)).due.items.map(i=>i.id),[7,9]);
  const personal=await memberRead('issue-search?mine=1&areas=1');
  assert.deepEqual(personal.items.map(i=>i.id),[9]);assert.deepEqual(personal.areas,['Work 09']);
  assert.deepEqual((await memberRead('issue-search?assignment=mine')).items.map(i=>i.id),[7]);
  // A user can work on someone else's reports. Neither assignment nor a teammate's later
  // changes count. The same issue can also match several different time periods.
  await db.prepare(`INSERT INTO events(issue_id,actor_id,status,kind,created,version)
    SELECT id,?,status,'comment',1000,2 FROM issues WHERE workspace='bulk' AND number BETWEEN 10 AND 62`).bind(memberId).run();
  for(const [actor,created,version] of [[memberId,1999,3],[memberId,2000,4],[bulk.user.id,2100,5]]){
    await db.prepare(`INSERT INTO events(issue_id,actor_id,status,kind,created,version)
      SELECT id,?,status,'triage',?,? FROM issues WHERE workspace='bulk' AND number=10`).bind(actor,created,version).run();
  }
  const workQuery='issue-worked?start=1000&end=2000';
  const firstWork=await memberRead(workQuery);
  assert.equal(firstWork.items.length,50);
  assert.equal(firstWork.total,53);
  assert.equal('workTotal' in firstWork.items[0],false);
  assert.equal(firstWork.items[0].workedAt,1999);
  assert.deepEqual(firstWork.items[0].workActions.sort((a,b)=>b.lastAt-a.lastAt),[
    {kind:'triage',status:null,count:1,lastAt:1999},
    {kind:'comment',status:null,count:1,lastAt:1000},
  ]);
  const remainingWork=await memberRead(workQuery+'&after='+encodeURIComponent(firstWork.next));
  assert.deepEqual([...firstWork.items,...remainingWork.items].map(i=>i.id),[10,...Array.from({length:52},(_,i)=>62-i)]);
  assert.equal(remainingWork.next,null);
  assert.equal(remainingWork.total,undefined);
  assert.equal((await memberRead('issue-worked')).items[0].workedAt,2000);
  assert.deepEqual((await bulkRead('issue-worked')).items.map(i=>i.id),[10]);
  // A later change by another actor and an out-of-range comment must not change this summary.
  for(const [version,actor,kind,status] of [
    [1,memberId,'status','Open'],[3,memberId,'status','In progress'],[4,memberId,'comment','In progress'],
    [5,memberId,'comment','In progress'],[6,memberId,'status','Fixed'],[7,bulk.user.id,'status','Open'],
    [8,memberId,'comment','Open'],
  ]){
    await db.prepare(`INSERT INTO events(issue_id,actor_id,status,kind,created,version)
      SELECT id,?,?,?,1000+?,? FROM issues WHERE workspace='bulk' AND number=11`).bind(actor,status,kind,version,version).run();
  }
  const [workedIssue]=(await memberRead('issue-worked?start=1001&end=1008')).items;
  assert.equal(workedIssue.status,'Open');
  assert.equal(workedIssue.workedAt,1006);
  assert.deepEqual(workedIssue.workActions.sort((a,b)=>b.lastAt-a.lastAt),[
    {kind:'status',status:'Fixed',count:1,lastAt:1006},
    {kind:'comment',status:null,count:2,lastAt:1005},
    {kind:'status',status:'In progress',count:1,lastAt:1003},
    {kind:'report',status:null,count:1,lastAt:1001},
  ]);
  // The issue was reopened by someone else, and the member commented again later.
  const fixes=await memberRead('issue-worked?action=fixed');
  assert.equal(fixes.total,1);
  assert.deepEqual(fixes.items.map(i=>[i.id,i.status,i.workedAt]),[[11,'Open',1006]]);
  assert.deepEqual(fixes.items[0].workActions,[{kind:'status',status:'Fixed',count:1,lastAt:1006}]);
  assert.deepEqual(await memberRead('issue-worked?action=fixed&start=1007&end=1010'),{items:[],next:null,total:0});
  assert.deepEqual((await bulkRead('issue-worked?action=fixed')).items,[]);
  const comments='issue-worked?action=comment&start=1000&end=1008';
  const firstComments=await memberRead(comments);
  assert.equal(firstComments.total,53);
  assert.equal(firstComments.items[0].workedAt,1005);
  assert.deepEqual(firstComments.items[0].workActions,[{kind:'comment',status:null,count:3,lastAt:1005}]);
  const lastComments=await memberRead(comments+'&after='+encodeURIComponent(firstComments.next));
  assert.deepEqual(lastComments.items.map(i=>[i.id,i.workedAt]),[[13,1000],[12,1000],[10,1000]]);
  assert.equal(lastComments.next,null);
  const eitherAction=comments+'&action=fixed';
  const combinedWork=await memberRead(eitherAction);
  assert.equal(combinedWork.total,53);
  assert.equal(combinedWork.items[0].workedAt,1006);
  assert.deepEqual(combinedWork.items[0].workActions.sort((a,b)=>b.lastAt-a.lastAt),[
    {kind:'status',status:'Fixed',count:1,lastAt:1006},
    {kind:'comment',status:null,count:3,lastAt:1005},
  ]);
  const combinedTail=await memberRead(eitherAction+'&after='+encodeURIComponent(combinedWork.next));
  assert.deepEqual(combinedTail.items,lastComments.items);
  const overlappingWork=await memberRead('issue-worked?action=status&action=fixed&start=1006&end=1008');
  assert.deepEqual(overlappingWork,fixes);
  const disjointWork=await memberRead('issue-worked?action=fixed&action=triage&start=1000&end=2000');
  assert.deepEqual(disjointWork.items.map(i=>[i.id,i.workedAt]),[[10,1999],[11,1006]]);
  assert.deepEqual((await memberRead('issue-worked?action=status')).items[0].workActions.map(a=>a.status).sort(),['Fixed','In progress']);
  assert.deepEqual((await memberRead('issue-worked?action=report')).items.map(i=>[i.id,i.workedAt]),[[11,1001]]);
  assert.deepEqual((await memberRead('issue-worked?start=0&end=1000')).items,[]);
  await bulkRead('issue-worked?workspace=uat',403);
  await json('GET','issue-worked',undefined,undefined,401);
  for(const invalid of ['start=1','end=2','start=2&end=1','start=bad&end=2','after=[1]','action=bogus','action=comment&action=bogus'])
    await bulkRead('issue-worked?'+invalid,400);
  // The project administrator created the bulk issues. A regular member can filter by that creator.
  const participants=await memberRead('issue-search?people=1');
  assert.equal(participants.people.find(p=>p.id===bulk.user.id&&p.role==='reporter').name,'Bulk lead');
  assert.equal((await memberRead('issue-search?reporter='+bulk.user.id)).total,1204);
  assert.deepEqual(participants.people.map(p=>[p.role,p.id]).sort(),
    [['assignment',memberId],['reporter',memberId],['reporter',bulk.user.id]].sort());
  for(const q of ['william','wilam','willam']){
    const matches=await bulkRead('issue-search?q='+q);
    assert.deepEqual(matches.items.map(i=>i.id),[9,7]);
    assert.equal(matches.total,2);
  }
  // A word that an issue contains is not a misspelled name. The filters do not change that.
  await db.prepare("UPDATE issues SET description='Reviewed by the willam team' WHERE workspace='bulk' AND number=40").run();
  const literal=await bulkRead('issue-search?q=willam');
  assert.deepEqual(literal.items.map(i=>i.id),[40]);
  assert.equal(literal.total,1);
  assert.deepEqual((await bulkRead('issue-search?q=willam&status=Open')).items,[]);
  assert.deepEqual((await bulkRead('issue-search?q=wilam')).items.map(i=>i.id),[9,7]);
  assert.equal((await bulkRead('issue-search?reporter='+bulk.user.id+'&reporter='+memberId)).total,1205);
  assert.equal((await bulkRead('issue-search?assignment=none&assignment='+memberId)).total,1205);
  const narrowed=await bulkRead('issue-search?excludeReporter='+memberId+'&assignment='+memberId+'&q=wilam');
  assert.deepEqual(narrowed.items.map(i=>i.id),[7]);
  const range=start=>start+','+(start+86400000);
  const byDate=await bulkRead('issue-search?created='+range(browseStart-3*86400000)+'&created='+range(browseStart+1204));
  assert.deepEqual(byDate.items.map(i=>i.id),[1205,1204]);
  assert.equal((await bulkRead('issue-search?created='+range(browseStart+1204-86400000))).total,1203);
  const end=browseStart+1204;
  for(const hours of [47,48,49,720]){
    const matches=await bulkRead('issue-search?created='+(end-hours*3600000)+','+end);
    assert.equal(matches.total,1203);
    assert.equal(matches.items[0].id,1203);
  }
  for(const invalid of ['created=86400000,0','created=0,0','reporter=0','excludeReporter=-1','assignment=abc','created=12,15','created=bad'])
    await bulkRead('issue-search?'+invalid,400);
  // A restored legacy issue's public number comes from its global row ID. Place
  // it directly after a cursor, between newer numbered issues and the bulk seed.
  const addMixed=db.prepare(`INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,created,updated,version)
    VALUES('bulk',?,?,'Mixed numbering','Fixture','Low','General','Open',?,1,1,1) RETURNING id`);
  const legacyPublic=await addMixed.bind(null,'bulk-legacy',bulk.user.id).first('id');
  for(const delta of [1,2])await addMixed.bind(legacyPublic+delta,'bulk-post-restore-'+delta,bulk.user.id).first();
  const mixedFirst=await bulkRead('issues?limit=2');
  assert.deepEqual(mixedFirst.items.map(i=>i.id),[legacyPublic+2,legacyPublic+1]);
  const mixedNext=await bulkRead('issues?limit=2&before='+mixedFirst.nextBefore);
  assert.deepEqual(mixedNext.items.map(i=>i.id),[legacyPublic,1205]);
  assert.deepEqual((await bulkRead('issues?limit=2&status=Open&before='+mixedFirst.nextBefore)).items.map(i=>i.id),[legacyPublic,1205]);
  assert.deepEqual((await bulkRead('issues?limit=2&before='+mixedNext.nextBefore)).items.map(i=>i.id),[1204,1203]);
  assert.equal((await bulkRead('issues/'+legacyPublic)).id,legacyPublic);


  // Deleting closes the issue with an automatic comment. Only its reporter or an administrator may do it.
  const deleter=await json('POST','users',{name:'Delete tester',email:'delete-tester@example.invalid',password},admin,201);
  await json('POST','reporter-verification',reporterInvitation(deleter.email));
  const {access_token:bystander}=await json('POST','login',{identity:deleter.email,password,api:true});
  const owned=await json('POST','issues',{title:'Duplicate report',description:'Not a defect'},returned.access_token,201);
  const resolutionsBefore=(await json('GET','activity?days=30',undefined,admin)).reduce((n,day)=>n+day.resolutions,0);
  const deletePath='issues/'+owned.id+'/delete';
  await json('POST',deletePath,{version:1},bystander,403);
  await json('POST',deletePath,{version:1},null,401);
  await json('PATCH',deletePath,{version:1},returned.access_token,405);
  await json('POST',deletePath,{},returned.access_token,400);
  await json('POST',deletePath,{version:99},returned.access_token,409);
  await json('POST',deletePath,{version:1},subAdmin,404);
  const deletedIssue=await json('POST',deletePath,{version:1},returned.access_token);
  assert.equal(deletedIssue.status,'Closed');assert.equal(deletedIssue.version,2);
  const trail=await json('GET','issues/'+owned.id,undefined,returned.access_token);
  assert.deepEqual(trail.history.map(e=>e.kind),['deletion','status']);
  assert.equal(trail.history[0].status,'Closed');assert.equal(trail.history[0].actor,returned.user.name);
  assert.equal(trail.history[0].comment,'This issue does not need a fix because it was deleted by '+returned.user.name+'.');
  assert.equal((await json('GET','activity?days=30',undefined,admin)).reduce((n,day)=>n+day.resolutions,0),resolutionsBefore);
  await json('POST',deletePath,{version:1},returned.access_token,409);
  assert.equal((await json('POST',deletePath,{version:2},admin,409)).error,'This issue is already deleted.');
  // A deleted issue is already resolved, so moving it from Closed to Fixed is not a new resolution.
  // Reopening it and fixing it again is.
  const resolutionTotal=async()=>(await json('GET','activity?days=30',undefined,admin)).reduce((n,day)=>n+day.resolutions,0);
  const issuePath='issues/'+owned.id;
  await json('PATCH',issuePath,{status:'Fixed',version:2,comment:'Fixed after it was deleted'},returned.access_token);
  assert.equal(await resolutionTotal(),resolutionsBefore);
  await json('PATCH',issuePath,{status:'Open',version:3},returned.access_token);
  await json('PATCH',issuePath,{status:'Fixed',version:4,comment:'Fixed again'},returned.access_token);
  assert.equal(await resolutionTotal(),resolutionsBefore+1);
  const another=await json('POST','issues',{title:'Obsolete request',description:'Cancelled'},bystander,201);
  assert.equal((await json('POST','issues/'+another.id+'/delete',{version:1},admin)).status,'Closed');
  assert.match((await json('GET','issues/'+another.id,undefined,admin)).history[0].comment,/deleted by QA administrator\./);
  const anotherPath='issues/'+another.id;
  await json('POST',anotherPath+'/comments',{version:2,comment:'Still obsolete'},bystander);
  await json('PATCH',anotherPath+'/triage',{version:3,area:'Archive'},admin);
  await json('POST',anotherPath+'/delete',{version:4},bystander,409);
  const afterDuplicate=await json('GET',anotherPath,undefined,admin);
  assert.equal(afterDuplicate.version,4);
  assert.deepEqual(afterDuplicate.history.map(e=>e.kind),['triage','comment','deletion','status']);
  await json('PATCH',anotherPath,{version:4,status:'Open'},admin);
  assert.equal((await json('POST',anotherPath+'/delete',{version:5},admin)).version,6);
  const changeAccess=(workspace,id,previousAccessStatus,accessStatus,actor=admin,status=200)=>
    json('PATCH','workspaces/'+workspace+'/members/'+id,{previousAccessStatus,accessStatus},actor,status);
  await changeAccess('uat',deleter.id,'active','inactive',subAdmin,403);
  await changeAccess(project,deleter.id,'active','inactive',admin,409);
  await changeAccess(project,mobileUsers.find(u=>u.role==='admin').id,'active','deleted',admin,409);
  const siteOwner=(await json('GET','session',undefined,admin)).user;
  await changeAccess('uat',siteOwner.id,'active','inactive',admin,400);
  const memberBrowser=await call('login',{method:'POST',headers:{'cf-connecting-ip':'192.0.2.102'},
    body:JSON.stringify({identity:deleter.email,password})});
  const memberCookie=memberBrowser.headers.get('set-cookie').split(';')[0];
  const memberTokenResponse=await call('tokens',{method:'POST',headers:{cookie:memberCookie,origin:'http://localhost','Content-Type':'application/json'},
    body:JSON.stringify({name:'Member access test',validity_days:7})});
  assert.equal(memberTokenResponse.status,201);
  const memberToken=await memberTokenResponse.json();
  await changeAccess('uat',deleter.id,'active','inactive');
  await json('GET','issues',undefined,bystander,401);
  await invitedReporterLogin({identity:deleter.email,password},'uat',401);
  assert.ok(!(await json('GET','assignees',undefined,admin)).some(u=>u.id===deleter.id));
  await changeAccess('uat',deleter.id,'active','deleted',admin,409);
  await changeAccess('uat',deleter.id,'inactive','blocked');
  await changeAccess('uat',deleter.id,'blocked','active');
  assert.ok((await json('GET','assignees',undefined,admin)).some(u=>u.id===deleter.id));
  await json('GET','issues',undefined,bystander,401);
  await json('GET','issues',undefined,memberToken.access_token,401);
  assert.equal((await call('issues',{headers:{cookie:memberCookie}})).status,401);
  const reactivatedMember=await invitedReporterLogin({identity:deleter.email,password,api:true},'uat',200);
  await json('GET','issues',undefined,reactivatedMember.access_token);
  await changeAccess('uat',deleter.id,'active','deleted');
  await json('GET','issues',undefined,reactivatedMember.access_token,401);
  await json('PATCH','users/'+deleter.id,{blocked:false},admin,404);
  await changeAccess('uat',deleter.id,'active','blocked',admin,409);
  await changeAccess('uat',deleter.id,'deleted','active',admin,409);
  assert.equal((await json('GET','workspaces/uat/members',undefined,admin)).find(u=>u.id===deleter.id).accessStatus,'deleted');
  assert.equal((await json('GET','issues/'+another.id,undefined,admin)).reporter,deleter.name);
  const bulkAdmins='workspaces/bulk/admins';
  const retiredBulkAdmin=await json('POST',bulkAdmins,{name:'Former lead',email:'former-lead@example.invalid',password},admin,201);
  await changeAccess('bulk',retiredBulkAdmin.id,'active','deleted');
  assert.ok(!(await json('GET',bulkAdmins,undefined,admin)).some(u=>u.id===retiredBulkAdmin.id));
  await json('PATCH',bulkAdmins+'/'+retiredBulkAdmin.id,{blocked:false},admin,404);
  // A deleted administrator no longer counts toward the five slots.
  for(const rank of ['Second','Third','Fourth','Fifth']){
    await json('POST',bulkAdmins,{name:rank+' lead',email:rank.toLowerCase()+'-lead@example.invalid',password},admin,201);
  }
  // Rejecting an access request deletes it, so the name and email are free for the real person.
  await json('DELETE','users/'+applicant.id,undefined,returned.access_token,403);
  await json('DELETE','users/'+applicant.id,undefined,admin,404);
  await json('DELETE','users/'+mobileReporter.id,undefined,subAdmin,404);
  await json('DELETE','users/'+applicant.id,undefined,subAdmin);
  await json('DELETE','users/'+applicant.id,undefined,subAdmin,404);
  assert.ok(!(await json('GET','users',undefined,subAdmin)).some(u=>u.email===pending.email));
  await requestAccess(param,pending,project);
  assert.ok((await json('GET','users',undefined,subAdmin)).some(u=>u.email===pending.email&&u.pending));
  // Requests nobody answers expire after 30 days and release their name and email.
  const staleCreated=Date.now()-31*86400000;
  const staleId=await db.prepare('UPDATE users SET created=? WHERE email=? AND workspace=? RETURNING id').bind(staleCreated,pending.email,project).first('id');
  // An expired request cannot be approved even if no sign-in has triggered cleanup yet.
  await json('PATCH','users/'+staleId,{approve:true},subAdmin,404);
  const unconfirmedId=await db.prepare(`INSERT INTO users(workspace,name,email,password,salt,role,created,pending)
    VALUES(?,'Stale request','stale-request@example.invalid','','','reporter',?,3) RETURNING id`)
    .bind(project,Date.now()-2*86400000).first('id');
  await json('POST','users/'+unconfirmedId+'/approve-invitation',{password},subAdmin,404);
  // Measure the cleanup batch on a first sign-in from a new address. The bulk workspace
  // already has hundreds of issues. No foreign key check should scan them on each deletion.
  let sweep;
  const measuredDB={prepare:q=>db.prepare(q),async batch(commands){
    const results=await db.batch(commands);
    if(commands.length===1)sweep=results[0].meta;
    return results;
  }};
  const cleanup=await api(new Request('http://localhost/api/login'+param,{method:'POST',
    headers:{'Content-Type':'application/json','cf-connecting-ip':'192.0.2.50'},
    body:JSON.stringify({identity:'nobody',password})}),{DB:measuredDB});
  assert.equal(cleanup.status,401);
  assert.ok(sweep.changes>=2);
  assert.ok(sweep.rows_read<50,'Expired requests should use indexed account and foreign key lookups');
  assert.ok(!(await json('GET','users',undefined,subAdmin)).some(u=>u.email===pending.email));
  assert.equal(await db.prepare('SELECT 1 FROM users WHERE id=?').bind(unconfirmedId).first(),null);
  // The setup key restores the site owner's access, and nothing else can.
  scenarioAddress='192.0.2.181';
  const recovered='recovered-'+password;
  await json('POST','admin/recover',{identity:owner.name,password:recovered},null,403);
  await json('POST','admin/recover',{identity:owner.name,password:recovered,setupKey:'incorrect'},null,403);
  await json('POST','admin/recover'+param,{identity:otherOwner.email,password:recovered,setupKey},null,403);
  await json('POST','admin/recover',{identity:'nobody',password:recovered,setupKey},null,404);
  await json('POST','admin/recover',{identity:created.email,password:recovered,setupKey},null,404);
  await json('POST','admin/recover',{identity:owner.name,password:'short',setupKey},null,400);
  await json('GET','users',undefined,admin);
  const recovery=await call('v2/admin/recover',{method:'POST',headers:{'Content-Type':'application/json','cf-connecting-ip':scenarioAddress},
    body:JSON.stringify({identity:owner.email,password:recovered,setupKey})});
  assert.equal(recovery.status,200);
  assert.equal(recovery.headers.get('Clear-Site-Data'),'"cache"');
  await json('GET','users',undefined,admin,401);
  await json('POST','login',{identity:owner.name,password,admin:true},null,401);
  const ownerAgain=await json('POST','login',{identity:owner.name,password:recovered,admin:true,api:true});
  assert.equal(ownerAgain.user.role,'admin');
  await json('GET','workspaces',undefined,ownerAgain.access_token);
  const {access_token:mobileAdmin}=await json('POST','login'+param,{identity:otherOwner.email,password,admin:true,api:true});
  console.log('Passed: UAT owner plus two workspace-only project-admins, role changes and independent site-owner permissions.');
  console.log('Passed: scoped reporter promotions, first-administrator authority, role-change revocation and concurrent five-slot enforcement.');
  console.log('Passed: triage permissions, assignment eligibility, comment history, optimistic versions, origin checks, scoped password rotation, session revocation and quotas.');
  console.log('Passed: legacy migration, project provisioning, approvals, scoped sessions and tokens, per-project numbering, statistics, uploads, concurrent resolution updates, attachment cleanup, download permissions and revocation.');
  await verifyBmpAttachments({db,bucket,call,token:ownerAgain.access_token});
  await verifyFreeWorkspaceSignup(db,owner.email);
  await verifyWorkspaceRenames(db,project,mobileAdmin,ownerAgain.access_token,otherOwner);
  console.log('Passed: workspace renames, legacy links, scoped admin access and concurrent code claims with three available suggestions.');
  await verifyTrackerFeedback(db,ownerAgain.access_token);
  await verifyProjectLifecycle({db,bucket,call,json,owner:ownerAgain.access_token,password,outbox});
  await verifyAdminMfa({db,call,json,owner:ownerAgain.access_token,password,encryptionKey});
  await verifyDeadlineEmails({db,call,outbox,attempts:deadlineAttempts});
  await verifyReporterFixes({db,call,json,outbox,attempts:fixEmailAttempts});
  await verifyIssueWorkflow({db,call,json,api});
  await verifyIssueLinks({db,json});
  await verifyKnowledge({db,json,call,knowledgeAttempts});
  await verifyAdminHandover({db,call,json,owner:ownerAgain.access_token,password,outbox});
  console.log('Passed: issue workflow rule off by default, revisioned saves, each role\'s status changes, Closed only through Fixed, mid-flow issues and the setting racing a status change.');
  await verifyAttachmentRecovery({db,bucket,call});
  await verifyIssueBuilds({db,call,apiCommit:testBuild.commit});
  await verifyBrowserAccounts({db,call,password});
  await verifyPersonalHome({db,call,password,outbox});
  await verifyLongDescriptionExport({db,call,outlookFixture});
  console.log('Passed: detailed Excel exports, long descriptions, saved reviews, POST, record and UTF-8 byte limits, CSV and summary fallbacks, and snapshot cleanup.');
  console.log('Passed: home page lists only signed-in accounts of the same person, scoped issues and emailed project links.');
  console.log('Passed: browser account selection, handoff, expiry, actor isolation and browser-only logout.');
  console.log('Passed: reporter fix counts, scoped login acknowledgements, scheduled delivery and retries.');
  console.log('Passed: all six UTC deadline milestones, active administrators, retry and concurrent delivery.');
  console.log('Passed: archive notices, login cancellation, scoped exports, reactivation, expiry and retryable project deletion.');
  if(coverageDir){
    const response=await runtime.dispatchFetch('http://coverage.invalid/');
    const counters=await response.json();
    for(const moduleName of ['api','project-lifecycle','project-deadlines','reporter-fixes']){
      assert.ok(Object.values(counters[resolve('server/'+moduleName+'.mjs')]?.s??{}).some(count=>count>0),
        'Missing Worker execution counters for '+moduleName);
    }
    await writeFile(join(coverageDir,'worker.json'),JSON.stringify(counters));
  }
} finally { await runtime.dispose(); }


