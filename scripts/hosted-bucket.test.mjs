import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import test from 'node:test';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {uploadMetadata} from '../server/attachment-recovery.mjs';

// On Sites the API Worker reaches R2 through a binding served by another Worker, so every
// argument to BUCKET.put() is serialized across that boundary. A multipart File cannot be
// serialized there: put() throws DataCloneError and each upload fails with HTTP 500. The local
// R2 binding accepts a File, so the other API checks cannot catch this. Here BUCKET is an RPC
// entrypoint in a second Worker that owns the bucket, as on Sites.
const storageWorker=`import {WorkerEntrypoint} from 'cloudflare:workers';
export class Storage extends WorkerEntrypoint {
  async put(key,value,options){const object=await this.env.BUCKET.put(key,value,options);return object&&{key:object.key,size:object.size};}
  async delete(keys){await this.env.BUCKET.delete(keys);}
}
export default {fetch(){return new Response(null,{status:404});}};`;

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2n8AAAAASUVORK5CYII=','base64');

test('attachments reach a bucket served by another Worker from every upload path',async t=>{
  const bundle=await build({stdin:{contents:"import {api} from './server/api.mjs'; export default {fetch:api}",resolveDir:process.cwd()},
    bundle:true,write:false,platform:'browser',format:'esm',target:'es2022'});
  const runtime=new Miniflare(convertV4MiniflareOptions({workers:[
    {name:'api',modules:true,compatibilityDate:'2026-05-15',script:bundle.outputFiles[0].text,
      d1Databases:{DB:'00000000-0000-4000-8000-000000000000'},
      serviceBindings:{BUCKET:{name:'storage',entrypoint:'Storage'}}},
    {name:'storage',modules:true,compatibilityDate:'2026-05-15',script:storageWorker,
      r2Buckets:{BUCKET:'site-creator-r2'}},
  ]}));
  t.after(()=>runtime.dispose());
  const db=await runtime.getD1Database('DB','api'),bucket=await runtime.getR2Bucket('BUCKET','storage');
  for(const name of (await readdir('drizzle')).filter(n=>n.endsWith('.sql')).sort()){
    const text=await readFile(join('drizzle',name),'utf8');
    await db.batch(text.split('--> statement-breakpoint').filter(s=>s.trim()).map(s=>db.prepare(s)));
  }
  const now=Date.now(),token=randomBytes(32).toString('hex');
  await db.prepare("INSERT INTO workspaces(code,name,created) VALUES('hosted-bucket','Hosted bucket',?)").bind(now).run();
  const actor=await db.prepare(`INSERT INTO users(workspace,name,email,password,salt,role,created)
    VALUES('hosted-bucket','Upload Tester','uploads@example.invalid','','','admin',?) RETURNING id`).bind(now).first('id');
  await db.prepare("INSERT INTO sessions(token,user_id,expires,kind) VALUES(?,?,?,'api')")
    .bind(createHash('sha256').update(token).digest('hex'),actor,now+86400000).run();

  const send=async(path,method,fields,files)=>{
    const form=new FormData();
    for(const [name,value] of Object.entries(fields))form.set(name,value);
    for(const [name,type,bytes] of files)form.append('files',new Blob([bytes],{type}),name);
    // Encode the form here, so the dispatched request keeps its multipart boundary.
    const encoded=new Request('http://local.test/',{method,body:form});
    const response=await runtime.dispatchFetch('http://local.test/api/'+path,{method,body:await encoded.arrayBuffer(),
      headers:{authorization:'Bearer '+token,'content-type':encoded.headers.get('content-type')}});
    const value=await response.json();
    assert.equal(response.status,method==='POST'?201:200,method+' '+path+': '+(value.error??response.status));
    return value;
  };
  const stored=async(issueId,version,expected)=>{
    const rows=(await db.prepare('SELECT id,name,type,size FROM files WHERE issue_id=? AND event_version=? ORDER BY rowid')
      .bind(issueId,version).all()).results;
    // Types the tracker does not preview are kept as downloads.
    const storedType=type=>type.startsWith('image/')?type:'application/octet-stream';
    assert.deepEqual(rows.map(({name,type,size})=>[name,type,size]),expected.map(([name,type,bytes])=>[name,storedType(type),bytes.length]));
    for(const [index,row] of rows.entries()){
      const object=await bucket.get(row.id);
      assert.ok(object,'Missing R2 object for '+row.name);
      assert.deepEqual(Buffer.from(await object.arrayBuffer()),Buffer.from(expected[index][2]));
      assert.deepEqual(object.customMetadata,uploadMetadata);
    }
  };

  const report=[['screenshot.png','image/png',png],['console.txt','text/plain',Buffer.from('TypeError at submit')]];
  const created=await send('issues','POST',{title:'Cannot submit application',description:'Attached a screenshot.'},report);
  const issueId=await db.prepare('SELECT id FROM issues WHERE workspace=? AND number=?').bind('hosted-bucket',created.id).first('id');
  await stored(issueId,1,report);

  const triage=[['steps.txt','text/plain',Buffer.from('1. Open two application windows.')]];
  const triaged=await send('issues/'+created.id+'/triage','PATCH',{version:'1'},triage);
  assert.equal(triaged.addedFiles.length,1);
  await stored(issueId,2,triage);

  const evidence=[['after.png','image/png',png]];
  const fixed=await send('issues/'+created.id,'PATCH',{status:'Fixed',version:'2',comment:'Submits with two windows open.'},evidence);
  assert.equal(fixed.status,'Fixed');
  await stored(issueId,3,evidence);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM pending_uploads').first('n'),0);
});
