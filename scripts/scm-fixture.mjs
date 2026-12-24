import assert from 'node:assert/strict';
import {createHash,createHmac,randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readdir,readFile} from 'node:fs/promises';
import {api} from '../server/api.mjs';

export const sign=(secret,data)=>'sha256='+createHmac('sha256',secret).update(data).digest('hex');
export const sha=data=>createHash('sha256').update(data).digest('hex');

export async function fixture(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  for(const name of (await readdir('drizzle')).filter(n=>n.endsWith('.sql')).sort())
    db.exec((await readFile('drizzle/'+name,'utf8')).replaceAll('--> statement-breakpoint',''));
  const prepare=(query,params=[])=>{
    const stmt=db.prepare(query);
    const execute=()=>{
      const results=stmt.all(...params);
      return {results,meta:{changes:db.prepare('SELECT changes() AS n').get().n}};
    };
    return {bind:(...values)=>prepare(query,values),run:execute,all:execute,
      first:column=>{const row=stmt.get(...params);return (column?row?.[column]:row)??null;}};
  };
  const DB={prepare,batch:queries=>{
    db.exec('BEGIN');
    try{
      const rows=queries.map(q=>q.all());
      db.exec('COMMIT');
      return rows;
    }catch(error){db.exec('ROLLBACK');throw error;}
  }};
  const env={DB,SCM_CONNECTION_KEY:randomBytes(32).toString('hex'),SCM_WEBHOOK_ORIGIN:'https://worker.test'};
  db.exec(`INSERT INTO workspaces(code,name,created) VALUES ('app','App',1),('web','Web',1)`);
  const tokens={};
  for(const [id,workspace,role] of [[1,'app','admin'],[2,'app','reporter'],[3,'web','admin'],[4,'app','project-admin']]){
    db.prepare(`INSERT INTO users(id,name,email,workspace,password,salt,role,created)
      VALUES (?,?,?,?,'','',?,1)`).run(id,'User '+id,'member'+id+'@test.example',workspace,role);
    tokens[id]=randomBytes(32).toString('hex');
    db.prepare(`INSERT INTO sessions(token,user_id,expires,kind) VALUES (?,?,?,'browser')`)
      .run(sha(tokens[id]),id,Date.now()+3600000);
  }
  for(const [workspace,user] of [['app',1],['web',3]]){
    for(const n of [7,8])db.prepare(`INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,created,updated,version)
      VALUES(?,?,?,'Test','','High','General','Open',?,1,1,1)`).run(workspace,n,workspace+n,user);
  }
  const tasks=[];
  const ctx={waitUntil:task=>tasks.push(task)};
  async function drain(){while(tasks.length)await tasks.shift();}
  async function call(path='',method='GET',body,as=1,status=200){
    const workspace=as===3?'web':'app';
    const url='https://tracker.test/api/v2/as/'+as+'/'+(path.startsWith('issues/')?path:'scm/connections'+path);
    const req=new Request(url+(url.includes('?')?'&':'?')+'workspace='+workspace,
      {method,body:JSON.stringify(body),headers:{origin:'https://tracker.test',cookie:'it_account_'+as+'='+tokens[as]}});
    const response=await api(req,env,ctx);
    const result=await response.json();
    assert.equal(response.status,status,method+' '+path+' '+response.status+' '+JSON.stringify(result));
    return result;
  }
  const pulls=(n=7,as=2)=>call('issues/'+n+'/pull-requests','GET',undefined,as);
  async function hook(path,headers,body,status=202){
    const req=new Request('https://worker.test/api/scm/hooks/'+path,{method:'POST',headers,body});
    const res=await api(req,env,ctx);
    assert.equal(res.status,status,path+' '+res.status+' '+await res.text());
  }
  return {env,db,call,pulls,hook,tokens,ctx,drain,clearLimits:()=>db.exec('DELETE FROM attempts')};
}
