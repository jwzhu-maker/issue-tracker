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
test('the CloudFormation Lambda delivers events, sweeps open pages and repairs a missed closure',async t=>{
  const {env,setup,ctx,db,call,pulls,path}=await setupRelay(t);
  const template=await readFile('public/codecommit-relay.yaml','utf8');
  const source=template.split('ZipFile: |\n')[1].split('\n  DeliveryPolicy:')[0].replace(/^          /gm,'');
  let counter=0,cursor,closed=false,denied=false;
  const visits=[],closedVisits=[];
  const shim={};
  for(const command of ['GetRepository','GetPullRequest','ListPullRequests','GetSecretValue','UpdateItem','GetItem']){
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
          return {pullRequest:{pullRequestId:input.pullRequestId,title:input.pullRequestId==='42'?'APP-007':'APP-008',
            pullRequestStatus:finished?'CLOSED':'OPEN',authorArn:'arn:aws:iam::123456789012:user/tester',
            lastActivityDate:new Date(input.pullRequestId==='45'?1:Date.now()),
            pullRequestTargets:[{repositoryName:name,sourceReference:'refs/heads/feature/a',mergeMetadata:{isMerged:closed}}]}};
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
  Object.assign(shim,{CodeCommitClient:Client,DynamoDBClient:Client,SecretsManagerClient:Client});
  const exports={};
  runInNewContext(source,{exports,require:module=>module==='node:crypto'?{createHmac}:shim,
    process:{env:{TABLE:'state',SIGNING_SECRET:'arn',DESTINATION:setup.hook,ACCOUNT:account,REPOSITORY:name,REPOSITORY_ID:repository,AWS_REGION:region}},
    AbortSignal,fetch:(url,opts)=>{
      assert.equal(url,setup.hook);
      assert.equal(opts.redirect,'error');
      assert.doesNotMatch(opts.body,/arn:aws/);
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
  denied=true;
  await assert.rejects(exports.handler({}),/AccessDeniedException/);
  assert.deepEqual(await pulls(),{enabled:false});
});
