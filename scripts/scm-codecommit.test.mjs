import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {createHmac} from 'node:crypto';
import {api} from '../server/api.mjs';
import {fixture,sign} from './scm-fixture.mjs';

const account='123456789012',region='us-east-1',name='mobile-api',repository='a7e099b3-cff6-4780-b825-bf0462269a4d';
const input={provider:'codecommit',account,region,path:name,repository,approved:true};
const base={version:1,account,region,name,repository};
const pull={number:'42',title:'Fix APP-007',branch:'feature/APP-008',status:'OPEN',merged:false,author:'developer',updated:Date.now()};

async function setupRelay(t){
  const f=await fixture(t);
  const {call,hook}=f;
  const setup=await call('','POST',input);
  const path='/'+setup.id;
  const send=async(sequence,extra,status=202,time=Math.floor(Date.now()/1000),secret=setup.secret)=>{
    const raw=JSON.stringify({...base,...extra});
    await hook('codecommit'+path,{'x-scm-sequence':String(sequence),'x-scm-time':String(time),
      'x-scm-signature':sign(secret,[setup.id,time,sequence,raw].join('\n'))},raw,status);
  };
  await call(path,'PATCH',{revision:1,readers:[2],approved:true});
  return {...f,setup,send,path};
}

test('CodeCommit verifies freshness, identity and signature before activating or storing anything',async t=>{
  const {send,db,call,pulls}=await setupRelay(t);
  await call('','POST',{...input,region:'us-imaginary-1'},1,400);
  await send(1,{kind:'heartbeat'},401,Math.floor(Date.now()/1000)-350);
  await send(2,{kind:'heartbeat'},401,undefined,'not-the-secret');
  await send(3,{kind:'heartbeat',region:'us-east-2'},403);
  await send(4,{kind:'heartbeat',account:'444444444444'},403);
  await send(5,{kind:'heartbeat',repository:'different'},403);
  await send(6,{kind:'heartbeat',name:'different'},403);
  await send(7,{kind:'pull',pull},409);
  assert.equal((await call()).connections[0].state,'pending');
  assert.deepEqual(await pulls(),{enabled:false});
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_pulls').get().n,0);
  await send(8,{kind:'heartbeat'},200);
  await send(9,{kind:'pull',pull:{...pull,number:'1/../'}} ,400);
  await send(10,{kind:'pull',pull:{...pull,author:'arn:aws:iam::123456789012:root'}},400);
  await send(11,{kind:'pull',pull});
  const [row]=(await pulls()).pulls;
  assert.equal(row.state,'Open');
  assert.equal(row.url,'https://us-east-1.console.aws.amazon.com/codesuite/codecommit/repositories/mobile-api/pull-requests/42/details?region=us-east-1');
  assert.equal((await pulls(8)).pulls.length,1);
  assert.deepEqual(await pulls(7,3),{enabled:false});
});

test('the relay cannot start a repository-wide sweep from Development',async t=>{
  const {send,call,path,pulls,db}=await setupRelay(t);
  await send(1,{kind:'heartbeat'},200);
  await send(2,{kind:'pull',pull});
  const {revision}=await call(path,'PATCH',{revision:3,readers:[1,2],approved:true});
  const visible=await pulls(7,1);
  assert.equal(visible.pulls.length,1);
  assert.equal(visible.syncTargets,undefined);
  const initial=db.prepare('SELECT cursor FROM scm_connections').get();
  await call(path+'/sync-issue','POST',{revision,issue:7},1,400);
  assert.deepEqual(db.prepare('SELECT cursor FROM scm_connections').get(),initial);
});

test('delayed and duplicate CodeCommit messages cannot regress merges or resurrect deleted links',async t=>{
  const {send,pulls,call,path,db,setup}=await setupRelay(t);
  await send(1,{kind:'heartbeat'},200);
  await send(3,{kind:'pull',pull:{...pull,status:'CLOSED',merged:true}});
  await send(2,{kind:'pull',pull});
  await send(3,{kind:'denied'});
  assert.equal((await pulls()).pulls[0].state,'Merged');
  await send(4,{kind:'pull',pull:{...pull,status:'CLOSED'}});
  assert.equal((await pulls()).pulls[0].state,'Closed');
  await send(6,{kind:'pull',pull:{...pull,title:'Other',branch:'feature/new'}});
  await send(5,{kind:'pull',pull});
  assert.equal((await pulls()).pulls.length,0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_pulls').get().n,0);
  const replacement=await call(path+'/rotate','POST',{...input,revision:3});
  await send(7,{kind:'heartbeat'},401,undefined,setup.secret);
  await send(1,{kind:'heartbeat'},200,undefined,replacement.secret);
  await send(2,{kind:'pull',pull},202,undefined,replacement.secret);
  assert.equal((await pulls()).pulls.length,1);
  await send(3,{kind:'denied'},202,undefined,replacement.secret);
  assert.deepEqual(await pulls(),{enabled:false});
  assert.equal((await call()).connections[0].state,'denied');
});

// Execute the deployed Lambda source with only its AWS clients and HTTPS boundary
// substituted. A signature or serialization change must agree with the Worker.
test('the signed v2 relay drops mismatched signals, handles older senders and never stores review text or build logs',async t=>{
  const {send,pulls,db,call,path}=await setupRelay(t);
  await send(1,{kind:'heartbeat'},200);
  await call(path,'PATCH',{revision:3,signals:{reviews:true,checks:true},signalApproval:true});
  const source='c'.repeat(40),other='d'.repeat(40);
  const event={version:2,kind:'pull',pull:{...pull,source},settingsRevision:4,signals:{
    reviews:{source,updated:Date.now(),approvals:2,satisfied:true,body:'private review body'},
    checks:{source:other,status:'SUCCEEDED',buildId:'test:'+repository,updated:Date.now(),logs:'private log'},
  }};
  await send(2,event);
  const read=async()=>(await pulls()).pulls[0].signals;
  assert.equal((await read()).reviews.state,'approved');
  assert.equal((await read()).checks.state,'unavailable');
  assert.doesNotMatch(db.prepare('SELECT group_concat(summary) AS s FROM scm_signals').get().s,/private/);
  await send(4,{...event,pull:{...pull,source:other}});
  await send(3,event);
  assert.equal((await read()).reviews.state,'unavailable');
  assert.equal((await read()).checks.state,'passed');
  await send(5,{kind:'pull',pull});
  assert.equal((await read()).reviews.state,'unavailable');
  assert.equal((await read()).checks.state,'unavailable');
  assert.equal((await pulls()).pulls[0].state,'Open');
  await call(path,'PATCH',{revision:4,signals:{reviews:false,checks:false}});
  await send(6,event);
  assert.equal(await read(),undefined);
  assert.equal(db.prepare('SELECT count(*) AS n FROM scm_signals').get().n,0);
});

test('the CloudFormation Lambda delivers events, sweeps open pages and repairs a missed closure',async t=>{
  const {env,setup,ctx,db,call,pulls,path}=await setupRelay(t);
  const template=await readFile('public/codecommit-relay.yaml','utf8');
  const source=template.split('ZipFile: |\n')[1].split('\n  DeliveryPolicy:')[0].replace(/^          /gm,'');
  let counter=0,cursor,closed=false,denied=false,reviewDenied=false,buildCount=0,reviewCount=0;
  const commit='9'.repeat(40),buildId='app-ci:'+repository;
  const otherRevision='app-ci:b'+repository.slice(1),otherRepository='app-ci:c'+repository.slice(1);
  let partial=false;
  const visits=[],closedVisits=[];
  const shim={};
  for(const command of ['GetRepository','GetPullRequest','ListPullRequests','GetSecretValue','UpdateItem','GetItem',
    'GetPullRequestApprovalStates','EvaluatePullRequestApprovalRules','ListBuildsForProject','BatchGetBuilds']){
    shim[command+'Command']=class{constructor(input){this.input=input;this.name=command;}};
  }
  class Client{
    async send({name:op,input}){
      switch(op){
        case 'GetSecretValue':return {SecretString:setup.secret};
        case 'GetRepository':
          if(denied)throw Object.assign(new Error('denied'),{name:'AccessDeniedException'});
          return {repositoryMetadata:{repositoryId:repository,accountId:account,repositoryName:name}};
        case 'ListPullRequests':
          assert.equal(input.repositoryName,name);
          if(input.pullRequestStatus==='CLOSED'){
            closedVisits.push(input.nextToken);
            return input.nextToken?{pullRequestIds:['44']}:{pullRequestIds:['45'],nextToken:'closed2'};
          }
          assert.equal(input.pullRequestStatus,'OPEN');
          visits.push(input.nextToken);
          return closed?{pullRequestIds:[]}:{pullRequestIds:input.nextToken?['43']:['42'],nextToken:input.nextToken?undefined:'page2'};
        case 'GetPullRequest':{
          const finished=closed||Number(input.pullRequestId)>43;
          return {pullRequest:{pullRequestId:input.pullRequestId,revisionId:'rev-42',title:input.pullRequestId==='42'?'APP-007':'APP-008',
            pullRequestStatus:finished?'CLOSED':'OPEN',authorArn:'arn:aws:iam::123456789012:user/tester',
            lastActivityDate:new Date(input.pullRequestId==='45'?1:Date.now()),
            pullRequestTargets:[{repositoryName:name,sourceCommit:commit,sourceReference:'refs/heads/feature/a',mergeMetadata:{isMerged:closed}}]}};
        }
        case 'GetPullRequestApprovalStates':
          reviewCount++;
          if(reviewDenied)throw Object.assign(Error('denied'),{name:'AccessDeniedException'});
          assert.equal(input.revisionId,'rev-42');
          return {approvals:[{userArn:'arn:aws:iam::123456789012:user/private',approvalState:'APPROVE'},
            {userArn:'arn:aws:iam::123456789012:user/other',approvalState:'REVOKE'}]};
        case 'EvaluatePullRequestApprovalRules':
          assert.equal(input.revisionId,'rev-42');
          return {evaluation:{approved:true}};
        case 'ListBuildsForProject':
          buildCount++;
          assert.equal(input.projectName,'app-ci');
          return {ids:[otherRevision,otherRepository,buildId]};
        case 'BatchGetBuilds':{
          assert.deepEqual([...input.ids],[otherRevision,otherRepository,buildId]);
          const run={projectName:'app-ci',id:buildId,buildNumber:13,resolvedSourceVersion:commit,
            source:{type:'CODECOMMIT',location:'https://git-codecommit.us-east-1.amazonaws.com/v1/repos/'+name},
            buildStatus:'FAILED',startTime:new Date(),environment:{secret:'do not send'}};
          if(partial)return {builds:[{...run,buildStatus:'SUCCEEDED'}],buildsNotFound:[otherRevision,otherRepository]};
          return {builds:[{...run,id:otherRevision,buildNumber:15,resolvedSourceVersion:'3'.repeat(40),buildStatus:'SUCCEEDED'},
            {...run,id:otherRepository,buildNumber:14,source:{...run.source,location:'other'},buildStatus:'SUCCEEDED'},run]};
        }
        case 'GetItem':return {Item:cursor};
        case 'UpdateItem':
          if(input.UpdateExpression.startsWith('ADD'))return {Attributes:{counterValue:{N:String(++counter)}}};
          cursor={scanToken:input.ExpressionAttributeValues[':token'],restartId:input.ExpressionAttributeValues[':restart'],
            closedToken:input.ExpressionAttributeValues[':closed']};
          return {};
        default:assert.fail(op);
      }
    }
  }
  Object.assign(shim,{CodeCommitClient:Client,DynamoDBClient:Client,SecretsManagerClient:Client,CodeBuildClient:Client});
  const exports={};
  runInNewContext(source,{exports,require:module=>module==='node:crypto'?{createHmac}:shim,
    process:{env:{TABLE:'state',SIGNING_SECRET:'arn',DESTINATION:setup.hook,ACCOUNT:account,REPOSITORY:name,
      REPOSITORY_ID:repository,AWS_REGION:region,ENABLE_REVIEWS:'true',BUILD_PROJECT:'app-ci'}},
    AbortSignal,fetch:(url,opts)=>{
      assert.equal(url,setup.hook);
      assert.equal(opts.redirect,'error');
      assert.doesNotMatch(opts.body,/arn:aws|do not send|userArn|approvalRules/);
      return api(new Request(url,opts),env,ctx);
    }});
  await exports.handler({});
  assert.equal((await pulls()).pulls[0].author,'tester');
  await exports.handler({});
  assert.deepEqual(visits,[undefined,'page2']);
  assert.deepEqual(closedVisits,[undefined,'closed2']);
  assert.deepEqual((await pulls(8)).pulls.map(p=>[p.number,p.state]),[['43','Open'],['44','Closed']]);
  await call(path+'/sync','POST',{revision:3});
  await exports.handler({});
  assert.equal((await call()).connections[0].scanning,1);
  await exports.handler({});
  assert.equal((await call()).connections[0].scanning,0);
  closed=true;
  await exports.handler({detail:{pullRequestId:'43'}});
  assert.equal((await pulls(8)).pulls[0].state,'Merged');
  assert.equal((await pulls()).pulls[0].state,'Open');
  db.exec('UPDATE scm_pulls SET due=0');
  await exports.handler({});
  assert.equal((await pulls()).pulls[0].state,'Merged');
  assert.equal(buildCount+reviewCount,0);
  await call(path,'PATCH',{revision:4,signals:{reviews:true,checks:true},signalApproval:true});
  await exports.handler({});
  assert.equal(buildCount,1);
  const signals=(await pulls()).pulls[0].signals;
  assert.equal(signals.reviews.approvals,1);
  assert.equal(signals.reviews.satisfied,true);
  assert.equal(signals.checks.state,'failed');
  assert.equal(signals.checks.source,commit);
  assert.match(signals.checks.url,/codebuild\/123456789012\/projects\/app-ci\/build\/app-ci%3A/);
  reviewDenied=true;
  await exports.handler({detail:{pullRequestId:'42'}});
  assert.equal((await pulls()).pulls[0].signals.reviews.state,'unavailable');
  assert.equal((await call()).connections[0].health.reviews.error,'access');
  assert.equal((await pulls()).pulls[0].signals.checks.state,'failed');
  partial=true;
  await exports.handler({detail:{pullRequestId:'42'}});
  assert.equal((await pulls()).pulls[0].signals.checks.state,'unavailable');
  denied=true;
  await assert.rejects(exports.handler({}),/AccessDeniedException/);
  assert.deepEqual(await pulls(),{enabled:false});
});

test('CodeCommit only accepts workflow fields from a current settings revision and signed version 2 payload',async t=>{
  const {setup,send,db,call,pulls}=await setupRelay(t);
  await send(1,{kind:'heartbeat'},200);
  await call('scm/workflows','POST',{operation:'policy',connection:setup.id,revision:3,enable:true,approved:true});
  const source='9'.repeat(40),mergedCommit='8'.repeat(40);
  const payload={kind:'pull',version:2,pull:{...pull,source,destination:'main',mergedCommit,status:'CLOSED',merged:true}};
  await send(2,{...payload,settingsRevision:3});
  assert.equal(db.prepare('SELECT head FROM scm_pulls').get().head,null);
  await send(3,{...payload,settingsRevision:4});
  const row=db.prepare('SELECT head,merged_commit,destination FROM scm_pulls').get();
  assert.deepEqual({...row},{head:source,merged_commit:mergedCommit,destination:'main'});
  assert.doesNotMatch(JSON.stringify(await pulls()),/main|99999999|88888888/);
});
