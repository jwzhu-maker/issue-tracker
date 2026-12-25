import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {changeIssueLink} from '../server/issue-links.mjs';

// Links between issues and members' saved views, against the disposable Worker and D1.
export async function verifyIssueLinks({db,json}){
  const created=Date.parse('2026-01-05T09:00Z');
  async function project(code){
    await db.prepare('INSERT INTO workspaces(code,name,created) VALUES(?,?,?)').bind(code,'Links '+code,created).run();
    return async (name,role='reporter')=>{
      const {id}=await db.prepare(`INSERT INTO users(workspace,name,email,role,password,salt,created)
        VALUES(?,?,?,?,'','',?) RETURNING id`).bind(code,name,name+'@example.invalid',role,created).first();
      const token=randomBytes(32).toString('hex');
      await db.prepare("INSERT INTO sessions(token,user_id,expires,kind) VALUES(?,?,?,'api')")
        .bind(createHash('sha256').update(token).digest('hex'),id,Date.now()+3600000).run();
      return {id,token};
    };
  }
  const member=await project('link-check'), outside=await project('link-other');
  const ana=await member('link-ana'), ben=await member('link-ben'), stranger=await outside('link-stranger');
  await db.prepare("UPDATE workspaces SET current_code='linked' WHERE code='link-check'").run();
  const report=(title,by=ana)=>json('POST','issues',{title,description:'Link check'},by.token,201);
  const read=(id,by=ana)=>json('GET','issues/'+id,undefined,by.token);
  const link=async(id,issue,relation,expected=200,by=ana)=>
    json('POST',`issues/${id}/links`,{version:(await read(id)).version,issue,relation},by.token,expected);

  // An internal ID that differs from the public number exposes any mix-up between the two.
  const foreign=await report('In another project',stranger);
  const [login,checkout,refund]=[await report('Login fails'),await report('Checkout blocked'),await report('Refund total')];
  assert.deepEqual([foreign.id,login.id,checkout.id,refund.id],[1,1,2,3]);
  assert.deepEqual((await read(1)).links,[]);

  // Added from the higher number, a link reads correctly from both sides and is recorded on both.
  const saved=await link(2,1,'blocked_by',200,ben);
  assert.deepEqual(saved.links,[{id:1,title:'Login fails',status:'Open',relation:'blocked_by'}]);
  assert.equal(saved.version,2);
  assert.deepEqual({...saved.historyEntry,created:0},{issue_id:2,actor_id:ben.id,kind:'triage',fixed_in_build_version:null,
    version:2,actor:'link-ben',status:'Open',comment:'Link added: Blocked by LINKED-001',created:0});
  const other=await read(1);
  assert.deepEqual(other.links,[{id:2,title:'Checkout blocked',status:'Open',relation:'blocks'}]);
  assert.equal(other.version,2);
  assert.deepEqual([other.history[0].comment,other.history[0].actor,other.history[0].kind],['Link added: Blocks LINKED-002','link-ben','triage']);
  assert.equal(other.updated,saved.updated);

  // Each relation has its inverse, and blockers are listed first.
  await link(3,1,'duplicates');
  await link(3,2,'relates_to');
  assert.deepEqual((await read(1)).links.map(l=>[l.id,l.relation]),[[2,'blocks'],[3,'duplicated_by']]);
  assert.deepEqual((await read(2)).links.map(l=>[l.id,l.relation]),[[1,'blocked_by'],[3,'relates_to']]);
  assert.deepEqual((await read(3)).links.map(l=>[l.id,l.relation]),[[1,'duplicates'],[2,'relates_to']]);
  // The linked issue's current status and title are shown, not a copy.
  await json('PATCH','issues/1',{status:'Fixed',comment:'Fixed the session check.',version:(await read(1)).version},ana.token);
  assert.equal((await read(2)).links[0].status,'Fixed');

  // Refusals write nothing.
  const versions=async()=>(await db.prepare("SELECT number,version FROM issues WHERE workspace='link-check' ORDER BY number").all()).results;
  const before=await versions();
  assert.match((await link(1,2,'relates_to',409)).error,/already linked/);
  assert.match((await link(2,1,'blocks',409)).error,/already linked/);
  assert.match((await link(1,1,'relates_to',400)).error,/itself/);
  await link(1,99,'relates_to',404);
  for(const relation of [undefined,'','related','constructor','__proto__',5])await link(1,3,relation,400);
  for(const issue of [undefined,null,'2',0,-1,1.5])await json('POST','issues/1/links',{version:3,issue,relation:'blocks'},ana.token,400);
  await json('POST','issues/1/links',{version:1,issue:3,relation:'blocks'},ana.token,409);
  await json('POST','issues/1/links',{issue:3,relation:'blocks'},ana.token,400);
  await json('POST','issues/99/links',{version:1,issue:3,relation:'blocks'},ana.token,404);
  await json('PATCH','issues/1/links',{version:1},ana.token,405);
  await json('DELETE','issues/1/links',{version:1},ana.token,405);
  // Issue 1 of the stranger's project is a different issue, so the link cannot be read or removed there.
  assert.deepEqual((await read(1,stranger)).links,[]);
  await json('DELETE','issues/1/links/2',{version:1},stranger.token,404);
  assert.deepEqual(await versions(),before);

  // Simultaneous requests: one link is written, and neither issue gets an unexplained version.
  const extra=await report('Raced link'), body={version:1,issue:3,relation:'blocks'};
  const raced=await Promise.allSettled([ana,ben].map(by=>json('POST',`issues/${extra.id}/links`,body,by.token)));
  assert.equal(raced.filter(r=>r.status==='fulfilled').length,1);
  assert.equal((await read(extra.id)).version,2);

  // Removing works from either side and is recorded on both.
  const removed=await json('DELETE','issues/1/links/2',{version:(await read(1)).version},ben.token);
  assert.deepEqual(removed.links.map(l=>l.id),[3]);
  assert.equal(removed.historyEntry.comment,'Link removed: Blocks LINKED-002');
  assert.equal((await read(2)).history[0].comment,'Link removed: Blocked by LINKED-001');
  await json('DELETE','issues/1/links/2',{version:(await read(1)).version},ana.token,404);
  // Every version of every issue has its event, which exports and restores rely on.
  assert.equal(await db.prepare(`SELECT count(*) AS n FROM issues i WHERE i.workspace='link-check'
    AND (i.version<>(SELECT max(version) FROM events WHERE issue_id=i.id) OR i.version<>(SELECT count(*) FROM events WHERE issue_id=i.id))`).first('n'),0);

  // An issue holds up to 50 links, counted from both ends.
  const hub=await report('Hub');
  await db.batch(Array.from({length:50},(_,k)=>db.prepare(`INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,created,updated,version)
    VALUES('link-check',?,?,'Spoke','Spoke','Low','General','Open',?,1,1,1)`).bind(100+k,'spoke-'+k,ana.id)));
  await db.prepare(`INSERT INTO issue_links(source,target,kind) SELECT h.id,s.id,'relates_to' FROM issues h,issues s
    WHERE h.workspace='link-check' AND h.number=? AND s.workspace='link-check' AND s.number>=100`).bind(hub.id).run();
  assert.equal((await read(hub.id)).links.length,50);
  assert.match((await link(hub.id,1,'relates_to',400)).error,/up to 50/);
  assert.match((await link(1,hub.id,'relates_to',400)).error,/up to 50/);

  // Another member's change can land between the checks and the write. `meanwhile` runs exactly there.
  const sql=(query,...args)=>db.prepare(query).bind(...args);
  const find=number=>sql("SELECT id AS internalId,version FROM issues WHERE workspace='link-check' AND number=?",number).first();
  const linkDuring=async(number,issue,meanwhile)=>changeIssueLink({sql,find,number,other:null,user:ana,now:created,
    db:{batch:async statements=>{await meanwhile();return db.batch(statements);}},guard:{sql:'1=1',args:[]},
    fail:(status,message)=>{throw Object.assign(Error(message),{status});},issueKey:String,
    body:{version:(await find(number)).version,issue,relation:'relates_to'}});
  const hubId=(await find(hub.id)).internalId, spoke=await find(149);
  const hubLinks=()=>sql('SELECT count(*) AS n FROM issue_links WHERE source=?1 OR target=?1',hubId).first('n');
  const unlinkSpoke=()=>sql('DELETE FROM issue_links WHERE source=? AND target=?',hubId,spoke.internalId).run();
  const linkSpoke=()=>sql("INSERT INTO issue_links(source,target,kind) VALUES(?,?,'relates_to')",hubId,spoke.internalId).run();
  // The 50th link is taken meanwhile, whichever side the request started from.
  for(const [number,issue] of [[1,hub.id],[hub.id,1]]){
    await unlinkSpoke();
    const unchanged=await versions();
    await assert.rejects(linkDuring(number,issue,linkSpoke),{status:409});
    assert.equal(await hubLinks(),50);
    assert.deepEqual(await versions(),unchanged);
  }
  // With room for one more, the same request succeeds.
  await unlinkSpoke();
  await linkDuring(1,hub.id,async()=>{});
  assert.equal(await hubLinks(),50);
  // The other issue is deleted meanwhile.
  await assert.rejects(linkDuring(1,149,()=>sql('DELETE FROM issues WHERE id=?',spoke.internalId).run()),{status:409});

  // Saved views belong to one member.
  const view={status:['Open','Needs clarification'],priority:['High'],area:['Checkout'],due:['none'],assignment:['mine','none',String(ben.id)],
    reporter:[String(ana.id)],created:{mode:'week',from:'2026-01-01',to:'2026-01-07',today:'2026-01-07'},excludeReporters:true,q:' total ',order:'priority',layout:'board'};
  assert.deepEqual(await json('GET','issue-views',undefined,ana.token),[]);
  const first=await json('POST','issue-views',{name:' My triage ',view},ana.token,201);
  assert.deepEqual(first,{id:first.id,name:'My triage',view:{...view,created:{mode:'week'},q:'total'}});
  // The same name, whatever its letter case, replaces the view and keeps its ID.
  const replaced=await json('POST','issue-views',{name:'MY TRIAGE',view:{...view,created:{mode:'specific',days:['2026-02-02','2026-02-01','2026-02-02']},layout:'list'}},ana.token,201);
  assert.equal(replaced.id,first.id);
  assert.deepEqual(replaced.view.created,{mode:'specific',days:['2026-02-01','2026-02-02']});
  assert.deepEqual(await json('GET','issue-views',undefined,ana.token),[replaced]);
  assert.deepEqual(await json('GET','issue-views',undefined,ben.token),[]);
  await json('DELETE','issue-views/'+first.id,undefined,ben.token,404);
  for(const name of [undefined,'','  ','x'.repeat(61),5])await json('POST','issue-views',{name,view},ana.token,400);
  for(const change of [{status:'Open'},{status:[5]},{priority:['Urgent']},{due:['soon']},{assignment:['1 OR 1=1']},{reporter:['mine']},
    {created:undefined},{created:{mode:'range',from:'2026-02-02',to:'2026-02-01'}},{created:{mode:'specific',days:['2026-02-30T']}},{excludeReporters:1},
    {q:'x'.repeat(513)},{order:'random'},{layout:'grid'},{area:Array(201).fill('A')}])
    await json('POST','issue-views',{name:'Bad',view:{...view,...change}},ana.token,400);
  await db.batch(Array.from({length:29},(_,k)=>db.prepare('INSERT INTO issue_views(user_id,name,view) SELECT user_id,?,view FROM issue_views WHERE id=?').bind('View '+k,first.id)));
  assert.match((await json('POST','issue-views',{name:'One more',view},ana.token,409)).error,/up to 30/);
  await json('POST','issue-views',{name:'view 3',view},ana.token,201);
  await json('DELETE','issue-views/'+first.id,undefined,ana.token);
  assert.equal((await json('GET','issue-views',undefined,ana.token)).length,29);
  await json('PATCH','issue-views',{},ana.token,405);
  // Deleting the account deletes its views. Deleting issues deletes their links.
  await db.batch([db.prepare("DELETE FROM events WHERE issue_id IN (SELECT id FROM issues WHERE workspace='link-check')"),
    db.prepare("DELETE FROM issues WHERE workspace='link-check'"),db.prepare('DELETE FROM sessions WHERE user_id=?').bind(ana.id),
    db.prepare('DELETE FROM users WHERE id=?').bind(ana.id)]);
  assert.equal(await db.prepare('SELECT (SELECT count(*) FROM issue_links)+(SELECT count(*) FROM issue_views) AS n').first('n'),0);
  console.log('Passed: links between issues from both sides, simultaneous changes, limits, project isolation and personal saved views.');
}
