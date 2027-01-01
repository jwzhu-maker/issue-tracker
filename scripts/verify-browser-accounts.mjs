import assert from 'node:assert/strict';
import {createHash,pbkdf2Sync,randomBytes} from 'node:crypto';

// All requests share a cookie jar, as they would in two tabs of the same profile.
export async function verifyBrowserAccounts({db,call,password}){
  const workspace='tab-accounts', alias='tabs-renamed', now=Date.now();
  const sql=(query,...args)=>db.prepare(query).bind(...args);
  await sql('INSERT INTO workspaces(code,name,created) VALUES(?,?,?)',workspace,'Test accounts',now).run();
  await sql('UPDATE workspaces SET current_code=? WHERE code=?',alias,workspace).run();
  await sql('INSERT INTO workspace_work_areas(workspace,project_type,handoff_rule) VALUES(?,?,1)',workspace,'Software engineering').run();
  async function member(name,role='reporter',code=workspace){
    const email=name+'@example.invalid',salt='v2:'+randomBytes(16).toString('hex');
    const hash=pbkdf2Sync(password,salt,100000,32,'sha256').toString('hex');
    const id=await sql('INSERT INTO users(workspace,name,email,role,password,salt,created) VALUES(?,?,?,?,?,?,?) RETURNING id',
      code,name,email,role,hash,salt,now).first('id');
    return {name,email,id};
  }
  const tester=await member('TabTester'),developer=await member('TabDeveloper'),admin=await member('TabAdmin','admin');
  const other=await member('TabOther','reporter','issue-tracker');
  const jar=new Map();
  const cookie=()=>Array.from(jar,([name,token])=>name+'='+token).join('; ');
  const fetch=(path,{code=alias,method='GET',headers={},body}={})=>call('v2/'+path+'?workspace='+code,{
    method,headers:{cookie:cookie(),'sec-fetch-site':'same-origin','cf-connecting-ip':'192.0.2.215','Content-Type':'application/json',...headers},
    body:body===undefined?undefined:JSON.stringify(body)
  });
  const as=(member,path)=>'as/'+member.id+'/'+path;
  const send=async(member,path,method='GET',body,expected=200,headers={})=>{
    const response=await fetch(as(member,path),{method,body,headers});
    const data=await response.json();
    assert.equal(response.status,expected,path+': '+(data.error??response.status));
    return data;
  };
  const discovery=async(mode='auto',code=alias)=>(await fetch('session',{headers:{'X-Tracker-Accounts':mode},code})).json();
  async function login(user,legacy=false,code=alias){
    const response=await fetch(legacy?'login':'browser/login',{code,method:'POST',body:{identity:user.email,password}});
    assert.equal(response.status,200);
    const data=await response.json();
    assert.equal(data.user.id,user.id);
    assert.equal(data.access_token,undefined);
    const session=response.headers.getSetCookie().find(v=>v.startsWith(legacy?'it_session':'it_account_'));
    assert.match(session,/; HttpOnly; SameSite=Lax; Max-Age=604800/);
    const [name,token]=session.split(';')[0].split('=');
    if(!legacy){
      assert.equal(name,'it_account_'+user.id);
      assert.match(session,/; Path=\/api;/);
    }
    jar.set(name,token);
    return name;
  }
  // A legacy first login remains valid under both codes without reauthentication.
  assert.deepEqual((await discovery()).browserAccounts,[]);
  const roles=['Tester','Web developer'];
  await sql('UPDATE users SET assignment_roles=? WHERE id=?',JSON.stringify(roles),tester.id).run();
  const first=await login(tester,true);
  assert.equal(first,'it_session_'+workspace);
  const automatic=(await discovery()).user;
  assert.equal(automatic.id,tester.id);
  assert.deepEqual(automatic.assignment_roles,roles);
  assert.equal((await discovery('new')).user,null);
  assert.equal((await send(tester,'session')).user.id,tester.id);
  const second=await login(developer);
  const foreign=await login(other,false,'uat');
  assert.deepEqual((await discovery('auto','uat')).workspace.otherWorkspaces,[]);
  await sql('UPDATE users SET email=? WHERE id=?',developer.email,other.id).run();
  assert.deepEqual((await discovery('auto','uat')).workspace.otherWorkspaces,
    [{id:developer.id,code:alias,name:'Test accounts'}]);
  await sql('UPDATE users SET email=? WHERE id=?',other.email,other.id).run();
  const both=await discovery('auto',workspace);
  assert.equal(both.user,null);
  assert.deepEqual(both.browserAccounts,[developer,tester]);
  assert.deepEqual((await discovery('auto','uat')).browserAccounts,[other]);
  assert.equal((await send(developer,'session')).user.id,developer.id);
  assert.equal((await send(tester,'session')).user.id,tester.id);
  assert.equal((await fetch(as(other,'issues'))).status,403);
  assert.equal((await fetch(as(other,'dashboard'))).status,403);
  assert.equal((await fetch('as/0/session')).status,400);
  assert.equal((await fetch(as(tester,'login'),{method:'POST'})).status,400);
  assert.equal((await fetch(as(tester,'issues'),{headers:{authorization:'Bearer '+jar.get(second)}})).status,400);
  const issue=await send(tester,'issues','POST',{title:'Report from tab one',description:'Check the developer handoff.',assignee_id:developer.id},201);
  const path='issues/'+issue.id;
  const opened=await send(developer,path);
  assert.equal(opened.reporter_id,tester.id);
  const fix={version:opened.version,status:'Fixed',comment:'Corrected the reported problem.'};
  await send(tester,path,'PATCH',fix,403);
  await send(developer,path,'PATCH',fix);
  const fixed=await send(tester,path);
  assert.equal(fixed.history[0].actor_id,developer.id);
  const close={version:fixed.version,status:'Closed'};
  await send(developer,path,'PATCH',close,403);
  await send(tester,path,'PATCH',close);
  assert.equal((await send(developer,path)).history[0].actor_id,tester.id);
  // Having an admin cookie must not elevate either reporter. A relabelled
  // cookie or a stale selection must not authenticate the wrong actor.
  const third=await login(admin);
  const settings='workspaces/'+alias+'/settings';
  await send(admin,settings);
  await send(developer,settings,'GET',undefined,403);
  const wrong={cookie:second+'='+jar.get(third)+'; '+first+'='+jar.get(first)};
  for(const route of [path,'issues','assignees'])await send(developer,route,'GET',undefined,401,wrong);
  // Signing out ends only this account's sessions that the browser presents, never another account's.
  await send(developer,'logout','POST',{},200,wrong);
  await send(developer,'issues','POST',{title:'Wrong',description:'Must fail'},401,wrong);
  assert.equal((await send(admin,'session')).user.id,admin.id);
  await sql('UPDATE users SET blocked=1 WHERE id=?',admin.id).run();
  assert.deepEqual((await discovery()).browserAccounts,[developer,tester]);
  await send(admin,'issues','GET',undefined,401);
  await sql('UPDATE sessions SET expires=? WHERE user_id=?',now-1,developer.id).run();
  assert.equal((await discovery()).user.id,tester.id);
  assert.equal((await send(developer,'session')).user,null);
  await send(developer,path,'GET',undefined,401);
  // A lapsed account still signs out: its session is revoked and the cookie cleared.
  await send(developer,'logout','POST',{});
  assert.equal(await sql('SELECT 1 FROM sessions WHERE user_id=?',developer.id).first(),null);
  await send(developer,'issues','POST',{title:'Stale',description:'Must fail'},401);
  await login(developer);
  const signedOut=await fetch(as(tester,'logout'),{method:'POST'});
  assert.equal(signedOut.status,200);
  assert.match(signedOut.headers.get('set-cookie'),/^it_session_tab-accounts=; Path=\/; .*Max-Age=0/);
  await send(tester,path,'GET',undefined,401);
  assert.equal((await send(developer,'session')).user.id,developer.id);
  // An account whose own cookie is gone must not take the workspace cookie of another login with it.
  const workspaceLogin='it_session_tab-accounts='+jar.get(second);
  const orphan=await fetch(as(tester,'logout'),{method:'POST',headers:{cookie:workspaceLogin}});
  assert.equal(orphan.status,200);
  assert.equal(orphan.headers.get('set-cookie'),null);
  assert.equal((await send(developer,'session','GET',undefined,200,{cookie:workspaceLogin})).user.id,developer.id);
  // The account's own workspace cookie still goes, even after the session has lapsed.
  const own=await login(tester);
  await sql('UPDATE sessions SET expires=? WHERE user_id=?',now-1,tester.id).run();
  const lapsed=await fetch(as(tester,'logout'),{method:'POST',headers:{cookie:'it_session_tab-accounts='+jar.get(own)}});
  assert.match(lapsed.headers.get('set-cookie'),/^it_session_tab-accounts=; Path=\/; .*Max-Age=0/);
  const named=await login(tester);
  assert.equal((await send(tester,path)).status,'Closed');
  // Neither an API token nor a login on another browser is part of this jar.
  const device=await fetch('browser/login',{method:'POST',headers:{cookie:''},body:{identity:tester.email,password}});
  const deviceCookie=device.headers.get('set-cookie').split(';')[0];
  const token=await send(developer,'tokens','POST',{name:'Keep this integration',validity_days:30},201);
  const authorization='Bearer '+token.access_token;
  const logout=as(developer,'logout-browser');
  assert.equal((await fetch(logout,{method:'POST',headers:{origin:'https://untrusted.example'}})).status,403);
  assert.equal((await fetch('logout-browser',{method:'POST',headers:{authorization}})).status,401);
  assert.equal((await send(tester,'session')).user.id,tester.id);
  const all=await fetch(logout,{method:'POST'});
  assert.equal(all.status,200);
  assert.equal(all.headers.get('Clear-Site-Data'),'"cache"');
  for(const name of [first,second,third,named,foreign,'it_device']){
    assert.ok(all.headers.getSetCookie().some(v=>v.startsWith(name+'=;') && v.includes('Max-Age=0')),name);
  }
  // Replay the original cookie values to verify that the database also revoked them.
  assert.deepEqual((await discovery()).browserAccounts,[]);
  assert.deepEqual((await discovery('auto','uat')).browserAccounts,[]);
  await send(tester,'issues','GET',undefined,401);
  await send(developer,'issues','GET',undefined,401);
  await send(tester,'issues','GET',undefined,200,{cookie:deviceCookie});
  assert.equal((await fetch('issues',{headers:{authorization}})).status,200);
  assert.equal(await sql('SELECT count(*) AS n FROM sessions WHERE token=?',createHash('sha256').update(jar.get(third)).digest('hex')).first('n'),0);
}
