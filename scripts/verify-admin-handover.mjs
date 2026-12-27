import assert from 'node:assert/strict';
import {createHash,pbkdf2Sync,randomBytes} from 'node:crypto';

const DAY=86400000;
// The first administrator hands over their role only when the new holder accepts, and members can
// leave a project. Through every success, refusal, race and failure one first administrator remains.
export async function verifyAdminHandover({db,call,json,owner,password,outbox}){
  const project='handover-check',created=Date.now();
  await db.prepare('INSERT INTO workspaces(code,name,created) VALUES(?,?,?)').bind(project,'Handover project',created).run();
  const hash=pbkdf2Sync(password,'handover',100000,32,'sha256').toString('hex');
  async function signIn(id,kind='browser'){
    const token=randomBytes(32).toString('hex');
    await db.prepare('INSERT INTO sessions(token,user_id,expires,kind) VALUES(?,?,?,?)')
      .bind(createHash('sha256').update(token).digest('hex'),id,Date.now()+3600000,kind).run();
    return token;
  }
  async function account(name,role,first=0){
    const email='handover-'+name+'@example.invalid';
    const {id}=await db.prepare(`INSERT INTO users(workspace,name,email,role,password,salt,created,first_admin)
      VALUES(?,?,?,?,?,'handover',?,?) RETURNING id`).bind(project,name,email,role,hash,created,first).first();
    return {id,name,email,token:await signIn(id)};
  }
  const early=await account('early','reporter');
  const lead=await account('lead','admin',1), peer=await account('peer','admin'), next=await account('next','reporter');
  const spare=await account('spare','reporter'), blocked=await account('blocked','reporter');
  await db.prepare('UPDATE users SET blocked=1 WHERE id=?').bind(blocked.id).run();
  const path=member=>'users/'+member.id+'/handover';
  const role=member=>db.prepare('SELECT role,first_admin AS first,blocked FROM users WHERE id=?').bind(member.id).first();
  const session=token=>json('GET','session',undefined,token);
  const pending=()=>db.prepare('SELECT from_user,to_user FROM admin_handovers WHERE workspace=?').bind(project).first();
  async function holds(member){
    const {results}=await db.prepare("SELECT id,role,blocked FROM users WHERE workspace=? AND first_admin=1").bind(project).all();
    assert.deepEqual(results,[{id:member.id,role:'admin',blocked:0}]);
  }
  async function mailed(member,subject){
    for(let wait=0;wait<200;wait++){
      const mail=outbox.findLast(sent=>sent.to[0]===member.email && sent.subject===subject);
      if(mail)return mail;
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    assert.fail('No email to '+member.name+': '+subject);
  }

  // Only the first administrator or the site owner may ask, and only an active member of the project.
  await json('POST',path(spare),{},peer.token,403);
  await json('POST',path(spare),{},next.token,403);
  for(const member of [blocked,lead,{id:999999}])await json('POST',path(member),{},lead.token,409);
  assert.equal(await pending(),null);
  assert.equal((await session(lead.token)).firstAdmin,true);
  assert.equal(Object.hasOwn(await session(peer.token),'firstAdmin'),false);

  // Asking changes nobody's role, and one request waits at a time.
  const {expires}=await json('POST',path(next),{},lead.token,201);
  assert.ok(expires>Date.now()+6*DAY && expires<=Date.now()+7*DAY);
  await holds(lead);
  assert.deepEqual(await role(next),{role:'reporter',first:0,blocked:0});
  assert.ok((await mailed(next,'You have been asked to take over a project')).text.includes('/projects/'+project+'/login'));
  await json('POST',path(spare),{},lead.token,409);
  const roster=await json('GET','users',undefined,lead.token);
  assert.deepEqual(roster.filter(u=>u.firstAdmin).map(u=>u.id),[lead.id]);
  assert.deepEqual(roster.filter(u=>u.handoverExpires).map(u=>[u.id,u.handoverExpires]),[[next.id,expires]]);
  assert.deepEqual((await session(next.token)).adminHandover,{name:'lead',expires});
  assert.equal(Object.hasOwn(await session(spare.token),'adminHandover'),false);
  // Nobody else can answer it, and the first administrator still cannot step down alone.
  for(const actor of [spare,lead,peer])await json('POST','admin-handover/accept',{},actor.token,409);
  await json('POST','users/'+next.id+'/transfer',{},lead.token,403);
  assert.match((await json('POST','account/leave',{currentPassword:password},lead.token,409)).error,/hand over/);
  await holds(lead);

  // Decline, then cancel. A peer cannot cancel.
  await json('POST','admin-handover/decline',{},next.token);
  await mailed(lead,'Your handover request was declined');
  await json('POST','admin-handover/accept',{},next.token,409);
  await json('POST',path(next),{},lead.token,201);
  await json('DELETE',path(next),undefined,peer.token,409);
  await json('DELETE',path(next),undefined,lead.token);
  await json('POST','admin-handover/accept',{},next.token,409);
  await json('POST','admin-handover/decline',{},next.token,409);
  // An expired request cannot be accepted, and a new one replaces it.
  await json('POST',path(next),{},lead.token,201);
  await db.prepare('UPDATE admin_handovers SET created=created-? WHERE workspace=?').bind(7*DAY,project).run();
  assert.equal(Object.hasOwn(await session(next.token),'adminHandover'),false);
  await json('POST','admin-handover/accept',{},next.token,409);
  await json('POST',path(next),{},lead.token,201);
  // Archiving pauses it.
  await db.prepare('UPDATE workspace_lifecycle SET delete_at=? WHERE workspace=?').bind(Date.now()+DAY,project).run();
  assert.notEqual((await call('admin-handover/accept',{method:'POST',headers:{Authorization:'Bearer '+next.token},body:'{}'})).status,200);
  await db.prepare('UPDATE workspace_lifecycle SET delete_at=NULL WHERE workspace=?').bind(project).run();
  // Archiving also signed the reporters out.
  for(const member of [next,spare,early])member.token=await signIn(member.id);
  await holds(lead);

  // If any step fails, all of them roll back: the outgoing administrator keeps the role and session.
  await db.prepare(`CREATE TRIGGER fail_promotion BEFORE UPDATE OF first_admin ON users WHEN NEW.first_admin=1 AND NEW.id=${next.id}
    BEGIN SELECT RAISE(ABORT,'simulated failure'); END`).run();
  await json('POST','admin-handover/accept',{},next.token,500);
  await db.prepare('DROP TRIGGER fail_promotion').run();
  await holds(lead);
  assert.deepEqual(await role(next),{role:'reporter',first:0,blocked:0});
  assert.equal((await session(lead.token)).user.role,'admin');
  assert.deepEqual(await pending(),{from_user:lead.id,to_user:next.id});

  // Accepting swaps both roles once, however often it is sent, and signs both people out.
  const answers=await Promise.all([1,2,3].map(()=>call('admin-handover/accept',
    {method:'POST',headers:{Authorization:'Bearer '+next.token,'Content-Type':'application/json'},body:'{}'})));
  const accepted=answers.filter(response=>response.status===200);
  assert.equal(accepted.length,1);
  assert.deepEqual(await accepted[0].json(),{ok:true,signInRequired:true});
  await holds(next);
  assert.deepEqual(await role(lead),{role:'reporter',first:0,blocked:0});
  assert.equal(await pending(),null);
  await mailed(lead,'You have handed over your project');
  await json('GET','users',undefined,next.token,401);
  await json('GET','issues',undefined,lead.token,401);
  next.token=await signIn(next.id);lead.token=await signIn(lead.id);

  // The successor holds every first-administrator power. The original creator, although their
  // account is older, is an ordinary member even after becoming an administrator again.
  await json('POST','users/'+lead.id+'/promote',{},peer.token,403);
  await json('POST','users/'+lead.id+'/promote',{},next.token);
  lead.token=await signIn(lead.id);
  await holds(next);
  await json('POST','users/'+spare.id+'/promote',{},lead.token,403);
  await json('PATCH','users/'+next.id,{password:'takeover-'+password},lead.token,403);
  // So can a reporter who joined before the first administrator.
  await json('POST','users/'+early.id+'/transfer',{},lead.token);
  await holds(next);
  assert.equal((await role(early)).role,'admin');
  lead.token=await signIn(lead.id);

  // An administrator who takes over keeps their session, and the project has one administrator fewer.
  await json('POST',path(peer),{},next.token,201);
  assert.deepEqual(await json('POST','admin-handover/accept',{},peer.token),{ok:true,signInRequired:false});
  await holds(peer);
  assert.equal((await session(peer.token)).firstAdmin,true);
  assert.equal((await role(next)).role,'reporter');
  next.token=await signIn(next.id);

  // The site owner can ask on behalf of a first administrator who is unavailable. The member still
  // has to accept, and the owner's built-in workspace has no handover.
  const ownerPath=member=>'workspaces/'+project+'/members/'+member.id;
  await db.prepare('UPDATE users SET blocked=1 WHERE id=?').bind(peer.id).run();
  await json('POST',ownerPath(spare)+'/handover',{},owner,201);
  await json('DELETE',ownerPath(spare)+'/handover',undefined,owner);
  await json('POST',ownerPath(spare)+'/handover',{},owner,201);
  assert.equal((await role(peer)).first,1);
  await json('POST','admin-handover/accept',{},spare.token);
  await holds(spare);
  assert.deepEqual(await role(peer),{role:'reporter',first:0,blocked:1});
  spare.token=await signIn(spare.id);
  await json('POST','users/1/handover',{},owner,403);
  assert.equal((await json('POST','account/leave',{currentPassword:password},owner,403)).error,'The site owner cannot leave this workspace.');

  // Leaving needs the password, ends every credential, frees the seat and keeps the issue history.
  const issue=await json('POST','issues',{title:'Reported before leaving',description:'History stays'},next.token,201);
  await db.prepare("INSERT INTO api_tokens(user_id,name,token,created,expires) VALUES(?,'Leaving','leaving-token',?,?)").bind(next.id,created,Date.now()+DAY).run();
  await json('POST',path(next),{},spare.token,201);
  await json('POST','account/leave',{currentPassword:'wrong-'+password},next.token,403);
  await json('POST','account/leave',{currentPassword:password},next.token);
  assert.equal((await role(next)).blocked,3);
  assert.equal(await pending(),null);
  for(const table of ['sessions','api_tokens'])
    assert.equal(await db.prepare('SELECT count(*) AS n FROM '+table+' WHERE user_id=?').bind(next.id).first('n'),0);
  await json('GET','issues',undefined,next.token,401);
  assert.equal((await json('GET','issues/'+issue.id,undefined,spare.token)).reporter,'next');
  assert.equal((await json('GET','users',undefined,spare.token)).find(u=>u.id===next.id).accessStatus,'deleted');
  await json('POST',path(next),{},spare.token,409);

  // Accepting and leaving at the same moment never leaves the project without a first administrator.
  await json('POST',path(lead),{},spare.token,201);
  const post=(route,body,token)=>call(route,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const race=await Promise.all([post('admin-handover/accept',{},lead.token),post('account/leave',{currentPassword:password},lead.token)]);
  assert.equal(race.filter(response=>response.status===200).length,1);
  await holds(race[0].status===200?lead:spare);

  // The original creator can leave after handing over. An additional administrator can too.
  await json('POST','account/leave',{currentPassword:password},early.token,401);
  await json('POST','account/leave',{currentPassword:password},await signIn(early.id));
  assert.equal((await role(early)).blocked,3);

  // Repeated requests cannot flood a member's mailbox.
  const holder=race[0].status===200?lead:spare;
  const last=await account('last','reporter'), token=await signIn(holder.id);
  let status=201;
  for(let n=0;n<12 && status!==429;n++){
    status=(await post(path(last),{},token)).status;
    if(status===201)await json('DELETE',path(last),undefined,token);
  }
  assert.equal(status,429);
  console.log('Passed: accepted, declined, cancelled and expired first-administrator handovers, rollback, races, site-owner requests and leaving a project.');
}
