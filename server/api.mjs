export const statuses = ['New','Open','In progress','Fixed','Closed'];
export const priorities = ['High','Medium','Low'];
const DAY = 86400000;
const enc = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const digest = async s => hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
async function passwordHash(password,salt) {
  const key = await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
  return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode(salt),iterations:100000},key,256));
}
function fail(status,message) { throw Object.assign(new Error(message),{status}); }
const json = (value,status=200,headers={}) => Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
function field(value,label,max=200) {
  if(typeof value!=='string'||!value.trim()||value.trim().length>max) fail(400,'Enter a valid '+label+' (up to '+max+' characters).');
  return value.trim();
}
async function payload(req,limit) {
  if(Number(req.headers.get('content-length'))>limit) fail(413,'Upload exceeds the size limit.');
  const reader=req.body?.getReader(), chunks=[]; let size=0;
  if(!reader) fail(400,'Request body required.');
  while(true){const {done,value}=await reader.read();if(done) break;size+=value.length;if(size>limit){await reader.cancel();fail(413,'Upload exceeds the size limit.');}chunks.push(value);}
  return new Blob(chunks);
}
async function readJSON(req) {
  try { const value=JSON.parse(await (await payload(req,32768)).text());if(!value||Array.isArray(value)||typeof value!=='object') fail(400,'Expected an object.');return value; }
  catch(e){if(e.status) throw e;fail(400,'Enter valid JSON.');}
}
const publicUser = u => ({id:u.id,name:u.name,email:u.email,role:u.role,blocked:Boolean(u.blocked)});
const projection = 'SELECT i.*,u.name AS reporter FROM issues i JOIN users u ON u.id=i.reporter_id';
async function handle(req,env) {
  const url=new URL(req.url), p=url.pathname.replace(/\/$/,''), method=req.method;
  const origin = req.headers.get('origin');
  if (!['GET', 'HEAD'].includes(method) && origin &&
      origin !== url.origin && origin !== env.TRUSTED_FRONTEND_ORIGIN) {
    fail(403, 'Cross-origin changes are restricted.');
  }
  const db=env.DB, sql=(q,...args)=>db.prepare(q).bind(...args), now=Date.now();
  const token=(req.headers.get('authorization')||'').replace(/^Bearer /i,'') || (req.headers.get('cookie')||'').match(/(?:^|;\s*)it_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  const key=token?.length===64?await digest(token):'';
  const user=key?await sql('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>? AND u.blocked=0',key,now).first():null;
  const admin=()=>{if(user?.role!=='admin') fail(403,'Administrator access required.');};
  const cookie='; Path=/; HttpOnly; SameSite=Lax'+(url.protocol==='https:'?'; Secure':'');
  async function session(u,api=false) {
    const raw=random(), ttl=api?1:7;
    await sql('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)',await digest(raw),u.id,now+ttl*DAY).run();
    return json({user:publicUser(u),...(api?{access_token:raw,expires_in:86400}:{})},200,api?{}:{'Set-Cookie':'it_session='+raw+cookie+'; Max-Age='+ttl*86400});
  }
  if(p==='/api/session'&&method==='GET') return json({user:user?publicUser(user):null});
  if(p==='/api/logout'&&method==='POST') {if(key) await sql('DELETE FROM sessions WHERE token=?',key).run();return json({ok:true},200,{'Set-Cookie':'it_session='+cookie+'; Max-Age=0'});}
  if(['/api/login','/api/register','/api/admin/setup'].includes(p)&&method==='POST') {
    const b=await readJSON(req), bucket=await digest((req.headers.get('cf-connecting-ip')||'local')+':'+Math.floor(now/600000));
    const hit=await sql('INSERT INTO attempts(bucket,total,expires) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET total=total+1 RETURNING total',bucket,now+600000).first();
    if(hit.total>60) fail(429,'Too many attempts. Try again in ten minutes.');
    await db.batch([sql('DELETE FROM attempts WHERE expires<?',now),sql('DELETE FROM sessions WHERE expires<?',now)]);
    if(p==='/api/login') {
      const identity=field(b.identity,'name or email',254), pw=field(b.password,'password',256);
      const u=await sql('SELECT * FROM users WHERE name=? COLLATE NOCASE OR email=? COLLATE NOCASE',identity,identity).first();
      const hash=await passwordHash(pw,u?.salt||'invalid-account');
      if(!u||hash!==u.password||u.blocked||(b.admin&&u.role!=='admin')) fail(401,'Check your credentials and account access.');
      return session(u,b.api===true);
    }
    const setup=p==='/api/admin/setup';
    if(setup&&(!env.ADMIN_SETUP_HASH||await digest(String(b.setupKey||''))!==env.ADMIN_SETUP_HASH)) fail(403,'The administrator setup key is incorrect.');
    const u=await createUser(b,setup?'admin':'reporter',setup);
    return session(u);
  }
  async function createUser(b,role,firstOnly=false) {
    const name=field(b.name,'name',60), email=field(b.email,'email',254).toLowerCase(), pw=field(b.password,'password',256);
    if(name.includes('@')||!/^\S+@\S+\.\S+$/.test(email)||pw.length<10) fail(400,'Use a name without @, a valid email, and a password of at least 10 characters.');
    const salt=random(), hash=await passwordHash(pw,salt);
    try {
      const u=await sql('INSERT INTO users(name,email,password,salt,role,created) SELECT ?,?,?,?,?,? WHERE ?=0 OR NOT EXISTS(SELECT 1 FROM users WHERE role=\'admin\') RETURNING *',name,email,hash,salt,role,now,firstOnly?1:0).first();
      if(!u) fail(409,'The administrator account has already been set up.');return u;
    }catch(e){if(/unique/i.test(e.message)) fail(409,'This name or email is already in use.');throw e;}
  }
  if(!user) fail(401,'Sign in to access the testing workspace.');
  if (p === '/api/admin/storage' && method === 'GET') {
    admin();
    const usage = await sql(`
      SELECT
        COUNT(CASE WHEN type LIKE 'image/%' THEN 1 END) AS imageCount,
        COALESCE(SUM(CASE WHEN type LIKE 'image/%' THEN size END), 0) AS imageBytes,
        COUNT(CASE WHEN type LIKE 'video/%' THEN 1 END) AS videoCount,
        COALESCE(SUM(CASE WHEN type LIKE 'video/%' THEN size END), 0) AS videoBytes
      FROM files
    `).all();
    const databaseBytes = usage.meta.size_after;
    return json({
      measuredAt: new Date(now).toISOString(),
      databaseBytes: Number.isSafeInteger(databaseBytes) && databaseBytes > 0 ? databaseBytes : null,
      ...usage.results[0]
    });
  }
  if(p==='/api/statistics'&&method==='GET'){
    admin();
    const rows=(await sql('SELECT status,priority,COUNT(*) AS n FROM issues GROUP BY status,priority').all()).results;
    const report={total:0,by_status:Object.fromEntries(statuses.map(s=>[s,0])),by_priority:Object.fromEntries(priorities.map(s=>[s,0]))};
    for(const row of rows){report.total+=row.n;report.by_status[row.status]+=row.n;report.by_priority[row.priority]+=row.n;}
    return json(report);
  }
  if(p==='/api/users'){admin();if(method==='GET') return json((await sql('SELECT id,name,email,role,blocked,created FROM users ORDER BY created DESC').all()).results);
    if(method==='POST') return json(publicUser(await createUser(await readJSON(req),'reporter')),201);}
  const member=p.match(/^\/api\/users\/(\d+)$/);
  if(member&&method==='PATCH'){admin();const b=await readJSON(req);if(typeof b.blocked!=='boolean') fail(400,'Select an account state.');
    if(Number(member[1])===user.id) fail(400,'You must keep your current administrator account active.');
    const r=await db.batch([sql('UPDATE users SET blocked=? WHERE id=?',Number(b.blocked),member[1]),sql('DELETE FROM sessions WHERE user_id=?',member[1])]);if(!r[0].meta.changes) fail(404,'User not found.');return json({ok:true});}
  if(p==='/api/issues'&&method==='GET'){
    const status=url.searchParams.get('status');if(status&&!statuses.includes(status)) fail(400,'Unknown status.');
    return json((await sql(projection+' WHERE (? IS NULL OR i.status=?) ORDER BY i.created DESC,i.id DESC',status,status).all()).results);
  }
  if(p==='/api/activity'&&method==='GET')return json((await sql('SELECT e.*,u.name AS actor FROM events e JOIN users u ON e.actor_id=u.id ORDER BY e.id DESC').all()).results);
  if(p==='/api/issues'&&method==='POST'){
    let b,files=[];
    if(req.headers.get('content-type')?.startsWith('multipart/form-data')){
      const body=await payload(req,25*1024*1024), data=await new Response(body,{headers:{'Content-Type':req.headers.get('content-type')}}).formData();
      b=Object.fromEntries(data);files=data.getAll('files').filter(f=>typeof f!=='string'&&f.size>0);
    }else b=await readJSON(req);
    const title=field(b.title,'title',160),description=field(b.description,'description',12000),priority=b.priority||'Medium',area=field(b.area||'General','module',60);
    if(!priorities.includes(priority)||files.length>10) fail(400,'Choose a listed priority and up to 10 attachments.');
    if(files.reduce((sum,f)=>sum+f.size,0)>24*1024*1024) fail(413,'Attachments exceed 24 MB combined.');
    for(const f of files){const buf=new Uint8Array(await f.slice(0,16).arrayBuffer()), sig=hex(buf), ascii=new TextDecoder().decode(buf);
      const ok=({'image/png':sig.startsWith('89504e470d0a1a0a'),'image/jpeg':sig.startsWith('ffd8ff'),'image/webp':ascii.startsWith('RIFF')&&ascii.slice(8,12)==='WEBP','video/mp4':ascii.slice(4,8)==='ftyp','video/webm':sig.startsWith('1a45dfa3')})[f.type];
      if(!ok||f.size>(f.type.startsWith('video')?20:5)*1024*1024) fail(400,'Use PNG, JPEG or WebP up to 5 MB, or MP4/WebM up to 20 MB.');}
    const requestId=crypto.randomUUID(), uploaded=[];
    try{
      const commands=[sql('INSERT INTO issues(ref,title,description,priority,area,status,reporter_id,created,updated,version) VALUES(?,?,?,?,?,\'New\',?,?,?,1)',requestId,title,description,priority,area,user.id,now,now),
        sql('INSERT INTO events(issue_id,actor_id,status,created,version) SELECT id,?,\'New\',?,1 FROM issues WHERE ref=?',user.id,now,requestId)];
      for(const f of files){const id=crypto.randomUUID();await env.BUCKET.put(id,await f.arrayBuffer());uploaded.push(id);
        commands.push(sql('INSERT INTO files(id,issue_id,name,type,size) SELECT ?,id,?,?,? FROM issues WHERE ref=?',id,f.name.slice(0,180),f.type,f.size,requestId));}
      await db.batch(commands);
    }catch(e){await Promise.allSettled(uploaded.map(id=>env.BUCKET.delete(id)));throw e;}
    return json(await sql(projection+' WHERE ref=?',requestId).first(),201);
  }
  const ticket=p.match(/^\/api\/issues\/(\d+)$/);
  if(ticket){
    const id=Number(ticket[1]), i=await sql(projection+' WHERE i.id=?',id).first();if(!i) fail(404,'Issue not found.');
    if(method==='GET')return json({...i,files:(await sql('SELECT * FROM files WHERE issue_id=?',id).all()).results,history:(await sql('SELECT e.*,u.name AS actor FROM events e JOIN users u ON u.id=e.actor_id WHERE issue_id=? ORDER BY e.id DESC',id).all()).results});
    if(method==='PATCH'){
      const b=await readJSON(req);if(!statuses.includes(b.status)||!Number.isInteger(b.version)) fail(400,'Provide a valid status and current version.');
      if(b.version!==i.version) fail(409,'This issue changed. Reopen it to get the latest version.');
      if(b.status===i.status)return json(i);
      const comment = b.status === 'Fixed'
        ? field(b.comment, 'fix comment explaining the change or cause', 4000)
        : null;
      const result=await db.batch([sql('UPDATE issues SET status=?,updated=?,version=version+1 WHERE id=? AND version=?',b.status,now,id,b.version),
        sql('INSERT INTO events(issue_id,actor_id,status,created,version,comment) SELECT ?,?,?,?,?,? WHERE changes()=1',id,user.id,b.status,now,b.version+1,comment)]);
      if(!result[0].meta.changes)fail(409,'This issue changed. Reopen it to get the latest version.');
      return json(await sql(projection+' WHERE i.id=?',id).first());
    }
  }
  const file=p.match(/^\/api\/files\/([0-9a-f-]{36})$/);
  if(file&&method==='GET'){const f=await sql('SELECT * FROM files WHERE id=?',file[1]).first();if(!f) fail(404,'Attachment not found.');
    const obj=await env.BUCKET.get(f.id);if(!obj)fail(404,'File unavailable.');return new Response(obj.body,{headers:{'Content-Type':f.type,'Content-Length':String(f.size),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});}
  fail(404,'Endpoint not found.');
}
export async function api(req,env) {try{return await handle(req,env);}catch(e){if(!e.status)console.error('API failure',e.message);return json({error:e.status?e.message:'The request could not be completed. Please try again.'},e.status||500);}}
