import assert from 'node:assert/strict';
import {fixture,sign} from './scm-fixture.mjs';
import {seal} from '../server/scm/security.mjs';

export const source='a'.repeat(40),merge='b'.repeat(40),next='c'.repeat(40);
export const both={reviews:true,checks:true};
export async function setup(t){
  const f=await fixture(t);
  const {db,env,call}=f;
  const lifecycle=db.prepare("SELECT id FROM workspace_lifecycle WHERE workspace='app'").get().id;
  const issue=db.prepare("SELECT id FROM issues WHERE workspace='app' AND number=7").get().id;
  const settings=(body,as=1,status=200)=>call('scm/workflows',body?'POST':'GET',body??undefined,as,status);
  const action=(body,as=2,status=200)=>call('issues/7/workflows','POST',body,as,status);
  const suggestions=async(as=2)=>(await f.pulls(7,as)).workflows||[];
  const inbox=(body,as=2,status=200)=>call('scm/updates',body?'POST':'GET',body,as,status);
  async function connect(provider='gitlab',readers=[1,2],policy={}){
    const id=crypto.randomUUID();
    const row={id,lifecycle,workspace:'app',provider};
    const credentials=await seal(env,row,{token:'test-token',secret:'test-secret'});
    db.prepare(`INSERT INTO scm_connections(id,workspace,lifecycle,provider,path,repository,credentials,readers,state,
      creator,created,verified,reviews,checks,synced) VALUES (?,'app',?,?,?,?,?,?,'active',1,?,?,1,1,?)`)
      .run(id,lifecycle,provider,'group/'+provider,id,credentials,JSON.stringify(readers),Date.now(),Date.now(),Date.now());
    if(policy===null)return {id};
    const setup=await settings({operation:'policy',connection:id,revision:1,approved:true,enable:true,
      disclose:true,confirmDisclosure:true,staging:'QA',production:'Live',signed:true,...policy});
    return {id,...setup};
  }
  function pull(c,number=1,head=source,state='Merged',destination='main',mergedAt=Date.now()-1000){
    const now=Date.now();
    const snapshot={provider:'GitLab',repository:'private-group/app',title:'APP-007 private title',number:String(number),
      url:'https://gitlab.com/private-group/app/-/merge_requests/'+number,state,author:'Developer',updated:now};
    const p=db.prepare(`INSERT INTO scm_pulls(workspace,lifecycle,binding,external,snapshot,verified,due,head,destination,merged_commit,merged_at)
      VALUES('app',?,?,?,?,?,?,?,?,?,?) RETURNING id`).get(lifecycle,c.id,String(number),JSON.stringify(snapshot),now,now+3600000,
      head,destination,state==='Merged'?merge:null,mergedAt).id;
    db.prepare("INSERT INTO scm_links(issue,pull,code) VALUES(?,?,'app')").run(issue,p);
    for(const [kind,result] of Object.entries({reviews:{approvals:1,state:'approved'},checks:{total:2,passed:2,state:'passed'}}))
      db.prepare('INSERT INTO scm_signals(pull,kind,source,summary,verified) VALUES(?,?,?,?,?)').run(p,kind,head,JSON.stringify(result),now);
    return p;
  }
  const config=(ids,extra={})=>({name:'Release to QA',repositories:ids,branches:['main'],trigger:'merged',
    approvals:1,checks:true,target:'Fixed',note:'Implemented the requested change and verified the fix.',...extra});
  const preview=(config,mode='suggest',extra={})=>settings({config,mode,operation:'preview',...extra});
  async function save(config,mode='suggest',extra={}){
    const {token}=await preview(config,mode,extra);
    return settings({config,mode,operation:'save',confirmAutomatic:true,token,...extra});
  }
  const writes=(enabled=true,revision=0)=>settings({operation:'project',writes:enabled,confirmWrites:enabled,revision});
  const deliver=async(c,fields={},code=202,key=c.signingKey,time=String(Math.floor(Date.now()/1000)))=>{
    const body=JSON.stringify({version:1,id:crypto.randomUUID(),source,environment:'QA',occurred:Date.now(),outcome:'deployed',...fields});
    const signature=sign(key,[c.id,time,body].join('\n'));
    await f.hook('release/'+c.id,{'x-scm-signature':signature,'x-scm-time':time},body,code);
  };
  const ticket=()=>db.prepare('SELECT * FROM issues WHERE id=?').get(issue);
  const events=()=>db.prepare('SELECT * FROM events WHERE issue_id=? ORDER BY version').all(issue);
  const log=()=>db.prepare('SELECT * FROM scm_actions WHERE issue=? ORDER BY id').all(issue);
  const top=async(as=2)=>{
    const list=await suggestions(as);
    assert.equal(list.length,1);
    return list[0];
  };
  return {...f,connect,issue,lifecycle,settings,config,action,suggestions,top,inbox,preview,save,pull,writes,deliver,ticket,events,log};
}
