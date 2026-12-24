import test from 'node:test';
import assert from 'node:assert/strict';
import {references} from '../server/scm/index.mjs';
import {normalize} from '../server/scm/github.mjs';

test('match complete issue keys and deduplicate normalized numbers across title and branch',()=>{
  assert.deepEqual(references('[Mobile-App-7] UAT-1000', 'feature/MOBILE-APP-007-login'),
    [{code:'mobile-app',number:7},{code:'uat',number:1000}]);
  assert.deepEqual(references('uat-0 uat-007abc #7 _uat-007 uat-9007199254740992'),[]);
  assert.deepEqual(references('other-uat-007'),[{code:'other-uat',number:7}]);
});

test('derive trusted GitHub links from the configured destination and prefer merged over closed',()=>{
  const repo={path:'team/site',repository:99};
  const pr={number:7,base:{repo:{id:99,full_name:'Team/site'}},title:'a',state:'open',
    head:{ref:'uat-7'},draft:true,html_url:'https://example.invalid'};
  const read=()=>normalize(pr,repo,'7');
  assert.equal(read().state,'Draft');
  assert.equal(read().url,'https://github.com/team/site/pull/7');
  pr.state='closed';
  assert.equal(read().state,'Closed');
  pr.merged_at='2026-01-01';
  assert.equal(read().state,'Merged');
  pr.base.repo.id=100;
  assert.throws(read,/Unexpected/);
});

test('the panel renders untrusted titles as text and ignores results after navigation',async t=>{
  const {JSDOM}=await import('jsdom');
  const {watchDevelopment}=await import('../public/development.js');
  const dom=new JSDOM('<dialog open><section></section><textarea>unsaved</textarea></dialog>',{pretendToBeVisual:true});
  t.after(()=>dom.window.close());
  const panel=dom.window.document.querySelector('section');
  const esc=value=>String(value).replaceAll('<','&lt;').replaceAll('>','&gt;');
  const pr={title:'<img src=x>',repository:'example/demo',number:'7',url:'https://github.com/example/demo/pull/7',
    provider:'GitHub',state:'Open',verified:1,author:'dev'};
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  const load=async()=>({enabled:true,pulls:[pr]});
  watchDevelopment(panel,load,esc,()=>{},()=>true);
  await tick();
  assert.equal(panel.querySelector('img'),null);
  assert.match(panel.querySelector('a').textContent,/<img src=x>/);
  assert.equal(panel.querySelector('a').rel,'noopener noreferrer');
  assert.equal(dom.window.document.querySelector('textarea').value,'unsaved');
  let current=true;
  watchDevelopment(panel,async()=>({enabled:false}),esc,()=>{},()=>current);
  current=false;
  await tick();
  assert.ok(panel.querySelector('a'));
});

for(const stale of ['success','403']){
test(`a stale ${stale} cannot override a newer refresh or cross workspace boundaries`,async t=>{
  const {DatabaseSync}=await import('node:sqlite');
  const {readFile,readdir}=await import('node:fs/promises');
  const {webhook}=await import('../server/scm/index.mjs');
  const {github}=await import('../server/scm/github.mjs');
  const raw=new DatabaseSync(':memory:');
  t.after(()=>raw.close());
  for(const name of (await readdir('drizzle')).filter(n=>n.endsWith('.sql')).sort())
    raw.exec((await readFile('drizzle/'+name,'utf8')).replaceAll('--> statement-breakpoint',''));
  for(const workspace of ['mobile-app','other']){
    raw.prepare('INSERT INTO workspaces(code,name,created) VALUES(?,?,1)').run(workspace,workspace);
    const user=raw.prepare(`INSERT INTO users(workspace,name,email,password,salt,role,created)
      VALUES(?,'Member','member@example.invalid','','','reporter',1) RETURNING id`).get(workspace);
    raw.prepare(`INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,created,updated,version)
      VALUES(?,7,?,'Login','','High','General','Open',?,1,1,1)`).run(workspace,workspace,user.id);
  }
  const lifecycle=raw.prepare("SELECT id FROM workspace_lifecycle WHERE workspace='mobile-app'").get().id;
  const DB={
    prepare:sql=>({bind:(...args)=>({
      first:()=>raw.prepare(sql).get(...args),
      run:()=>raw.prepare(sql).run(...args),
    })}),
    batch:queries=>queries.map(q=>q.run()),
  };
  const env={DB,SCM_REPOSITORIES:JSON.stringify([{provider:'github',path:'org/app',installation:1,repository:2,lifecycle,readers:[]}])};
  t.mock.method(github,'receive',async(_req,_bytes,_env,[repo])=>[{repo,external:'99'}]);
  const pending=Promise.withResolvers();
  const started=Promise.withResolvers();
  const merged={number:'99',author:'Member',title:'MOBILE-APP-007 OTHER-007',branch:'unrelated',state:'Merged'};
  let loads=0;
  t.mock.method(github,'load',async()=>{
    if(++loads===1){started.resolve();return pending.promise;}
    if(loads===3)throw Object.assign(new Error('Forbidden'),{status:403});
    return merged;
  });
  const jobs=[];
  const deliver=()=>webhook(new Request('https://tracker.test',{method:'POST'}),env,{waitUntil:job=>jobs.push(job)},'github');
  await deliver();
  await started.promise;
  await deliver();
  await jobs[1];
  if(stale==='403')pending.reject(Object.assign(new Error('Forbidden'),{status:403}));
  else pending.resolve({...merged,title:'Unrelated',state:'Open'});
  await jobs[0];
  const links=raw.prepare(`SELECT i.workspace,i.version,p.snapshot,p.verified FROM scm_links x JOIN scm_pulls p ON x.pull=p.id
    JOIN issues i ON x.issue=i.id`).all();
  assert.equal(links.length,1);
  assert.equal(links[0].workspace,'mobile-app');
  assert.equal(links[0].version,1);
  assert.ok(links[0].verified>0);
  assert.equal(JSON.parse(links[0].snapshot).state,'Merged');
  // A failure that still owns its lease must hide the binding.
  await deliver();
  await jobs[2];
  assert.equal(raw.prepare('SELECT verified FROM scm_pulls').get().verified,null);
  raw.exec("UPDATE workspace_lifecycle SET delete_at=123 WHERE workspace='mobile-app'");
  await deliver();
  assert.equal(jobs.length,3);
});
}
