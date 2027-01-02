import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import authProxy from '../routing/auth-proxy.js';
import {accessRoute,pageArrival,pageRelayPath,withWorkerLog} from '../server/access-log.mjs';
import {api,requestClient} from '../server/api.mjs';

function capture(t) {
  const records=[];
  t.mock.method(console,'info',line=>records.push(JSON.parse(line)));
  return records;
}

function configureProxy(t) {
  const previous=process.env.TRUSTED_PROXY_SECRET;
  t.after(()=>{
    if(previous===undefined)delete process.env.TRUSTED_PROXY_SECRET;
    else process.env.TRUSTED_PROXY_SECRET=previous;
  });
  process.env.TRUSTED_PROXY_SECRET='private-proxy-key';
  return {TRUSTED_PROXY_SECRET:process.env.TRUSTED_PROXY_SECRET};
}

test('frontend visits log only recognized fields and never send proxy credentials to pages',async t=>{
  const records=capture(t);
  const env=configureProxy(t);
  const previous=process.env.VERCEL_ENV;
  t.after(()=>{
    if(previous===undefined)delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV=previous;
  });
  process.env.VERCEL_ENV='production';
  const requests=[];
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    requests.push(new Request(url,init));
    return new Response(null,{status:204});
  });
  const {proxy,rewrites,skipMiddlewareRequestBody}=JSON.parse(await readFile('vercel.json','utf8'));
  // Attachments pass through the proxy and can exceed the request body it may receive.
  assert.equal(skipMiddlewareRequestBody,true);
  for(const route of ['/', '/index.html', ...rewrites.map(rule=>rule.source)])
    assert.ok(proxy.matcher.includes(route),route);
  const response=authProxy(new Request('https://example.test/projects/private-name/login?invite=private-token',{
    headers:{'x-real-ip':'192.0.2.8','user-agent':'Linux Firefox/134.5 private-data',referer:'https://private.test'},
  }));
  assert.equal(response.headers.get('x-middleware-request-x-proxy-secret'),null);
  assert.equal(records.length,1);
  const [visit]=records;
  assert.equal(visit.route,'/projects/:project/login');
  assert.equal(visit.ip,'192.0.2.8');
  assert.equal(visit.browser,'Firefox 134');
  assert.equal(visit.os,'Linux');
  assert.equal(visit.status,undefined);
  assert.doesNotMatch(JSON.stringify(records),/private/);
  assert.equal(requests.length,1);
  const [relay]=requests;
  assert.equal(relay.url,new URL(rewrites[0].destination).origin+pageRelayPath);
  assert.ok(!pageRelayPath.startsWith('/api/'));
  assert.equal(relay.redirect,'error');
  assert.equal(relay.body,null);
  const headers=Object.fromEntries(relay.headers);
  delete headers['x-proxy-secret'];
  assert.doesNotMatch(JSON.stringify(headers),/private/);
  const client=await requestClient(relay,env);
  assert.deepEqual(pageArrival(relay,client),visit);
  assert.equal(pageArrival(relay,await requestClient(relay,{})),null);
  assert.equal(pageArrival(relay,client,Date.now()+70000),null);
  relay.headers.set('x-tracker-page','/projects/private-name/login');
  assert.equal(pageArrival(relay,client),null);
  authProxy(new Request('https://example.test/api/version',{headers:{'x-real-ip':'192.0.2.8'}}));
  assert.equal(requests.length,1,'API requests already reach the Worker');
});

test('Vercel replaces spoofed headers and the Worker correlates the actual API denial',async t=>{
  const records=capture(t),env=configureProxy(t);
  const url='https://example.test/api/v2/as/456/account/sessions/private-id?workspace=private-code';
  const spoofed=crypto.randomUUID();
  const request=new Request(url,{method:'POST',headers:{
    'x-real-ip':'2001:db8::1','x-client-ip':'192.0.2.99','x-tracker-request-id':spoofed,
    'x-proxy-secret':'private-fake',authorization:'Bearer private-key',cookie:'session=private-cookie',
    origin:'https://private.test','user-agent':'private-client',
  },body:'private-body'});
  const headers=authProxy(request).headers;
  const upstream=new Headers(request.headers);
  for(const key of ['x-tracker-request-id','x-proxy-secret','x-client-ip'])
    upstream.set(key,headers.get('x-middleware-request-'+key));
  upstream.set('cf-connecting-ip','198.51.100.1');
  const req=new Request(request,{headers:upstream});
  const client=await requestClient(req,env);
  const response=await withWorkerLog(req,client,()=>api(req,env,{},undefined,undefined,client));
  assert.equal(response.status,403);
  assert.equal(req.bodyUsed,false);
  assert.deepEqual(records.map(r=>r.layer),['vercel','worker']);
  const [arrival,result]=records;
  assert.equal(result.requestId,arrival.requestId);
  assert.notEqual(result.requestId,spoofed);
  assert.equal(result.event,'http.access');
  assert.equal(result.ip,'2001:db8::1');
  assert.equal(result.ipSource,'proxy');
  assert.equal(result.route,'/api/account/sessions');
  assert.equal(result.status,403);
  assert.ok(result.durationMs>=0 && Number.isFinite(Date.parse(result.time)));
  assert.doesNotMatch(JSON.stringify(records),/private|456\/|192\.0\.2\.99/);
});

test('untrusted forwarded identity is ignored, including on rate limits and errors',async t=>{
  const records=capture(t);
  const id=crypto.randomUUID();
  const req=new Request('https://example.test/private-path',{headers:{
    'cf-connecting-ip':'203.0.113.2','x-tracker-request-id':id,'x-client-ip':'192.0.2.99',
    'x-forwarded-for':'192.0.2.99','x-proxy-secret':'private-fake',
  }});
  const client=await requestClient(req,{TRUSTED_PROXY_SECRET:'private-real'});
  for(const status of [200,404,405,429]){
    const res=new Response('private-response',{status});
    assert.equal(await withWorkerLog(req,client,()=>res),res);
    assert.equal(res.bodyUsed,false);
  }
  await assert.rejects(withWorkerLog(req,client,()=>{throw Error('private-error');}),/private-error/);
  assert.deepEqual(records.map(r=>r.status),[200,404,405,429,500]);
  for(const r of records){
    assert.equal(r.ip,'203.0.113.2');
    assert.equal(r.ipSource,'cloudflare');
    assert.notEqual(r.requestId,id);
    assert.equal(r.route,'unknown');
  }
  assert.doesNotMatch(JSON.stringify(records),/private|192\.0\.2\.99/);
});

test('invalid addresses are discarded and a logging failure preserves the response',async t=>{
  const req=new Request('https://example.test/',{headers:{'cf-connecting-ip':'private','x-client-ip':'dead:beef','x-proxy-secret':'key'}});
  const client=await requestClient(req,{TRUSTED_PROXY_SECRET:'key'});
  assert.deepEqual(client,{ip:null,source:'unknown'});
  t.mock.method(console,'info',()=>{throw Error('Unavailable');});
  const response=new Response('ok');
  assert.equal(await withWorkerLog(req,client,()=>response),response);
});

test('log routes never include raw resource names or unknown path segments',()=>{
  for(const [path,route] of [
    ['/','/'],['/admin/','/admin'],['/api/v2/browser/login','/api/browser/login'],
    ['/api/scm/hooks/github/private','/api/scm/hooks'],['/api/as/789/issues/42','/api/issues'],
    ['/api/workspaces/private/members/1/sessions/private','/api/workspaces'],
    ['/api/v2/private','/api/unknown'],['/private','unknown'],
  ])assert.equal(accessRoute(path),route);
});
