import assert from 'node:assert/strict';
import {createHash,pbkdf2Sync,randomBytes} from 'node:crypto';

// The home page spans projects, so each check asks whether it shows an account this browser did not prove.
export async function verifyPersonalHome({db,call,password,outbox}){
  const now=Date.now(),day=86400000,date=offset=>new Date(now+offset*day).toISOString().slice(0,10),today=date(0);
  const sql=(query,...args)=>db.prepare(query).bind(...args);
  const salt='v2:'+randomBytes(16).toString('hex'),hash=pbkdf2Sync(password,salt,100000,32,'sha256').toString('hex');
  const email='home-person@example.invalid';
  async function account(code,name,{role='reporter',mail=email,...flags}={}){
    await sql('INSERT OR IGNORE INTO workspaces(code,name,created) VALUES(?,?,?)',code,name,now).run();
    return sql('INSERT INTO users(workspace,name,email,role,password,salt,created,blocked,pending) VALUES(?,?,?,?,?,?,?,?,?) RETURNING id',
      code,'Person '+mail+' in '+name,mail,role,hash,salt,now,flags.blocked??0,flags.pending??0).first('id');
  }
  const work=await account('home-work','Home work',{role:'admin'});
  const flat=await account('home-flat','Flat renovation',{mail:'Home-Person@example.invalid'});
  const unseen=await account('home-unseen','Never signed in');
  const expired=await account('home-expired','Session expired');
  const blocked=await account('home-blocked','Blocked account',{blocked:1});
  const pending=await account('home-pending','Pending account',{pending:1});
  const archived=await account('home-archived','Archived project');
  const stranger=await account('home-stranger','Someone else',{mail:'home-stranger@example.invalid'});
  const colleague=await account('home-work','Home work',{mail:'home-colleague@example.invalid'});
  await sql('UPDATE workspaces SET current_code=? WHERE code=?','flat-renamed','home-flat').run();
  await sql('INSERT INTO workspace_work_areas(workspace,project_type,handoff_rule) VALUES(?,?,0)','home-flat','Home renovation').run();

  const jar=new Map();
  async function session(id,expires=now+day,name='it_account_'+id){
    const token=randomBytes(32).toString('hex');
    await sql("INSERT INTO sessions(token,user_id,expires,kind) VALUES(?,?,?,'browser')",createHash('sha256').update(token).digest('hex'),id,expires).run();
    jar.set(name,token);
  }
  for(const id of [work,blocked,pending,archived,stranger])await session(id);
  await session(expired,now-1);
  await session(flat,now+day,'it_session_home-flat');
  await sql('UPDATE workspace_lifecycle SET delete_at=? WHERE workspace=?',now+day,'home-archived').run();
  const request=(path,{id=work,code='home-work',method='GET',headers={},query=''}={})=>
    call('v2/'+(id?'as/'+id+'/':'')+path+'?workspace='+code+query,{method,
      headers:{cookie:Array.from(jar,([name,token])=>name+'='+token).join('; '),'sec-fetch-site':'same-origin',
        'cf-connecting-ip':'192.0.2.231','Content-Type':'application/json',...headers},body:method==='POST'?'{}':undefined});
  const home=async options=>{
    const response=await request('home',{query:'&today='+today,...options});
    const data=await response.json();
    assert.equal(response.status,200,data.error);
    return data;
  };

  let next=0;
  const insert=(workspace,title,reporter,{assignee=null,status='Open',due=null}={})=>sql(`INSERT INTO issues
    (workspace,number,ref,title,description,priority,area,status,assignee_id,reporter_id,due_date,created,updated,version)
    VALUES(?,?,?,?,'','Low','General',?,?,?,?,?,?,1)`,workspace,++next,'home-'+next,title,status,assignee,reporter,due,now,now+next);
  const issue=(...args)=>insert(...args).run();
  await issue('home-work','No date',work);
  await issue('home-work','Assigned, due today',colleague,{assignee:work,due:today});
  await issue('home-work','Already fixed',work,{status:'Fixed'});
  await issue('home-work','Colleague only',colleague);
  await issue('home-flat','Order tiles',flat,{assignee:flat,due:date(-2)});
  await issue('home-unseen','Hidden project issue',unseen);
  await issue('home-stranger','Another person',stranger,{due:today});

  const listed=await home();
  assert.deepEqual(listed.projects.map(({code,name,admin,open,overdue})=>({code,name,admin,open,overdue})),[
    {code:'flat-renamed',name:'Flat renovation',admin:false,open:1,overdue:1},
    {code:'home-work',name:'Home work',admin:true,open:2,overdue:0}]);
  assert.equal(listed.projects[0].projectType,'Home renovation');
  assert.deepEqual(listed.issues.map(({title,account,assigned,reported})=>({title,account,assigned,reported})),[
    {title:'Order tiles',account:flat,assigned:true,reported:true},
    {title:'Assigned, due today',account:work,assigned:true,reported:false},
    {title:'No date',account:work,assigned:false,reported:true}]);
  assert.equal(listed.total,3);
  // The same list opens from either project, and a stranger in the same browser sees only their own.
  assert.deepEqual(await home({id:flat,code:'flat-renamed'}),listed);
  assert.deepEqual((await home({id:stranger,code:'home-stranger'})).projects.map(p=>p.code),['home-stranger']);
  const {user,personalHome}=await (await request('session')).json();
  assert.equal(user.id,work);
  assert.equal(personalHome,true);

  // The totals cover every issue even when the list stops at its limit.
  await db.batch(Array.from({length:110},(_,n)=>insert('home-work','Backlog '+n,work)));
  const long=await home();
  assert.equal(long.issues.length,100);
  assert.equal(long.total,113);
  assert.equal(long.issues[0].title,'Order tiles');

  for(const bad of ['','2026-02-30','today'])assert.equal((await request('home',{query:'&today='+bad})).status,400);
  assert.equal((await request('home',{method:'POST'})).status,405);
  assert.equal((await request('home',{headers:{cookie:''},query:'&today='+today})).status,401);
  const bearer=randomBytes(32).toString('hex');
  await sql("INSERT INTO sessions(token,user_id,expires,kind) VALUES(?,?,?,'api')",createHash('sha256').update(bearer).digest('hex'),work,now+day).run();
  for(const [path,method] of [['home','GET'],['home/project-links','POST']]){
    const refused=await request(path,{id:0,method,headers:{cookie:'',authorization:'Bearer '+bearer},query:'&today='+today});
    assert.equal(refused.status,403,path);
  }

  // The email names every active project, including one this browser never signed in to; the response names none.
  const before=outbox.length;
  const sent=await request('home/project-links',{method:'POST'});
  assert.equal(sent.status,202);
  assert.deepEqual(await sent.json(),{deliveryUncertain:false});
  const [mail]=outbox.slice(before);
  assert.deepEqual(mail.to,[email]);
  for(const link of ['/projects/home-work/login','/projects/flat-renamed/login','/projects/home-unseen/login','/projects/home-expired/login'])assert.ok(mail.text.includes(link),link);
  for(const hidden of ['home-blocked','home-pending','home-archived','home-stranger'])assert.ok(!mail.text.includes(hidden),hidden);
  for(let n=1;n<5;n++)assert.equal((await request('home/project-links',{method:'POST'})).status,202);
  assert.equal((await request('home/project-links',{id:flat,code:'flat-renamed',method:'POST'})).status,429);
  assert.equal(outbox.length,before+5);
}
