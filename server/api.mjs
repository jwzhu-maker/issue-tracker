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
const defaultWorkspace = 'uat';
const publicUser = u => ({id:u.id,name:u.name,email:u.email,role:u.role,workspace:u.workspace,blocked:Boolean(u.blocked),pending:Boolean(u.pending)});
const publicNumber = 'COALESCE(i.number,i.id)';
const previewTypes = new Set(['image/png','image/jpeg','image/webp','video/mp4','video/webm']);
export async function issueBody(req) {
  const contentType=req.headers.get('content-type')||'';
  if(!contentType.startsWith('multipart/form-data')) return {b:await readJSON(req),files:[]};
  const body=await payload(req,25*1024*1024);
  let data;
  try { data=await new Response(body,{headers:{'Content-Type':contentType}}).formData(); }
  catch { fail(400,'Use a valid multipart form.'); }
  const b=Object.fromEntries(data);
  if(typeof b.version==='string' && /^\d+$/.test(b.version)) b.version=Number(b.version);
  const files=data.getAll('files').filter(f=>typeof f!=='string' && (f.size||f.name));
  if(files.length>10 || files.reduce((n,f)=>n+f.size,0)>24*1024*1024) fail(400,'Choose up to 10 attachments within 24 MB per update.');
  for(const file of files){
    const video=['video/mp4','video/webm'].includes(file.type);
    if(!file.size || file.size>(video?20:5)*1024*1024) fail(400,'Choose nonempty files up to 5 MB each, or MP4/WebM videos up to 20 MB each.');
    if(!previewTypes.has(file.type)) continue;
    const head=new Uint8Array(await file.slice(0,16).arrayBuffer()), signature=hex(head), ascii=new TextDecoder().decode(head);
    const valid={'image/png':signature.startsWith('89504e470d0a1a0a'),'image/jpeg':signature.startsWith('ffd8ff'),'image/webp':ascii.startsWith('RIFF')&&ascii.slice(8,12)==='WEBP','video/mp4':ascii.slice(4,8)==='ftyp','video/webm':signature.startsWith('1a45dfa3')};
    if(!valid[file.type]) fail(400,'The attachment does not match its image or video format.');
  }
  return {b,files};
}
const projection = `SELECT ${publicNumber} AS id,i.title,i.description,i.priority,i.area,i.status,i.reporter_id,i.created,i.updated,i.version,u.name AS reporter
  FROM issues i JOIN users u ON u.id=i.reporter_id AND u.workspace=i.workspace`;
export function workspaceCode(value) {
  const code = field(value,'workspace code',32).toLowerCase();
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(code)) fail(400,'Use a workspace code starting with a letter, with letters, digits or hyphens.');
  return code;
}
async function handle(req,env) {
  const url=new URL(req.url), p=url.pathname.replace(/^\/api\/v2\//,'/api/').replace(/\/$/,''), method=req.method;
  const origin = req.headers.get('origin');
  if (!['GET', 'HEAD'].includes(method) && origin &&
      origin !== url.origin && origin !== env.TRUSTED_FRONTEND_ORIGIN) {
    fail(403, 'Cross-origin changes are restricted.');
  }
  const db=env.DB, sql=(q,...args)=>db.prepare(q).bind(...args), now=Date.now();
  const requested=url.searchParams.has('workspace')?workspaceCode(url.searchParams.get('workspace')):null;
  const selected=requested||defaultWorkspace;
  const cookieName=selected===defaultWorkspace?'it_session':'it_session_'+selected;
  const token=(req.headers.get('authorization')||'').replace(/^Bearer /i,'') || (req.headers.get('cookie')||'').match(new RegExp('(?:^|;\\s*)'+cookieName+'=([a-f0-9]{64})(?:;|$)'))?.[1];
  const key=token?.length===64?await digest(token):'';
  const user=key?await sql('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>? AND u.blocked=0 AND u.pending=0',key,now).first():null;
  if (requested && user && user.workspace!==requested) fail(403,'This session belongs to a different workspace.');
  const scope=user?.workspace||selected;
  const admin=()=>{if(user?.role!=='admin') fail(403,'Administrator access required.');};
  const cookie='; Path=/; HttpOnly; SameSite=Lax'+(url.protocol==='https:'?'; Secure':'');
  async function session(u,api=false) {
    const raw=random(), ttl=api?1:7;
    const created=await sql('INSERT INTO sessions(token,user_id,expires) SELECT ?,id,? FROM users WHERE id=? AND password=? AND blocked=0 AND pending=0',await digest(raw),now+ttl*DAY,u.id,u.password).run();
    if(!created.meta.changes) fail(401,'Check your credentials and workspace access.');
    return json({user:publicUser(u),...(api?{access_token:raw,expires_in:86400}:{})},200,api?{}:{'Set-Cookie':cookieName+'='+raw+cookie+'; Max-Age='+ttl*86400});
  }
  if(p==='/api/session'&&method==='GET') {
    const workspace=user && (scope===defaultWorkspace?{code:scope,name:'UAT workspace'}:await sql('SELECT code,name FROM workspaces WHERE code=?',scope).first());
    return json({user:user?publicUser(user):null,workspace});
  }
  if(p==='/api/logout'&&method==='POST') {if(key) await sql('DELETE FROM sessions WHERE token=?',key).run();return json({ok:true},200,{'Set-Cookie':cookieName+'='+cookie+'; Max-Age=0'});}
  if(['/api/login','/api/register','/api/admin/setup'].includes(p)&&method==='POST') {
    const b=await readJSON(req), bucket=await digest(selected+':'+(req.headers.get('cf-connecting-ip')||'local')+':'+Math.floor(now/600000));
    const hit=await sql('INSERT INTO attempts(bucket,total,expires) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET total=total+1 RETURNING total',bucket,now+600000).first();
    if(hit.total>60) fail(429,'Too many attempts. Try again in ten minutes.');
    await db.batch([sql('DELETE FROM attempts WHERE expires<?',now),sql('DELETE FROM sessions WHERE expires<?',now)]);
    if(p==='/api/login') {
      const identity=field(b.identity,'name or email',254), pw=field(b.password,'password',256);
      const u=await sql('SELECT * FROM users WHERE workspace=? AND (name=? COLLATE NOCASE OR email=? COLLATE NOCASE)',selected,identity,identity).first();
      const hash=await passwordHash(pw,u?.salt||'invalid-account');
      if(!u||hash!==u.password||u.blocked||(b.admin&&u.role!=='admin')) fail(401,'Check your credentials and workspace access.');
      if(u.pending) fail(403,'Your request is awaiting approval from this workspace’s administrator.');
      return session(u,b.api===true);
    }
    const setup=p==='/api/admin/setup';
    if(setup && selected!==defaultWorkspace) fail(403,'Only the site owner can set up project workspaces.');
    if(!setup && selected!==defaultWorkspace && !await sql('SELECT 1 FROM workspaces WHERE code=?',selected).first()) fail(404,'Workspace unavailable. Check your project link.');
    if(setup&&(!env.ADMIN_SETUP_HASH||await digest(String(b.setupKey||''))!==env.ADMIN_SETUP_HASH)) fail(403,'The administrator setup key is incorrect.');
    const u=await createUser(b,setup?'admin':'reporter',selected,!setup,setup);
    return setup?session(u):json({pending:true},202);
  }
  async function userInsert(b,role,workspace,pending=false,firstOnly=false) {
    const name=field(b.name,'name',60), email=field(b.email,'email',254).toLowerCase(), pw=field(b.password,'password',256);
    if(name.includes('@')||!/^\S+@\S+\.\S+$/.test(email)||pw.length<10) fail(400,'Use a name without @, a valid email, and a password of at least 10 characters.');
    const salt=random(), hash=await passwordHash(pw,salt);
    return sql(`INSERT INTO users(name,email,password,salt,role,created,workspace,pending)
      SELECT ?,?,?,?,?,?,?,? WHERE ?=0 OR NOT EXISTS(SELECT 1 FROM users WHERE role='admin' AND workspace=?) RETURNING *`,
      name,email,hash,salt,role,now,workspace,Number(pending),Number(firstOnly),workspace);
  }
  async function createUser(b,role,workspace,pending=false,firstOnly=false) {
    try {
      const u=await (await userInsert(b,role,workspace,pending,firstOnly)).first();
      if(!u) fail(409,'The administrator account has already been set up.');return u;
    }catch(e){if(/unique/i.test(e.message)) fail(409,'This name or email is already in use.');throw e;}
  }
  if(!user) fail(401,'Sign in to access the testing workspace.');
  const projectAdmins=p.match(/^\/api\/workspaces\/([a-z0-9-]+)\/admins(?:\/(\d+))?$/);
  if(projectAdmins){
    admin();
    if(scope!==defaultWorkspace) fail(403,'Site owner access required.');
    const [,project,id]=projectAdmins;
    if(!await sql('SELECT 1 FROM workspaces WHERE code=?',project).first()) fail(404,'Project not found.');
    if(!id && method==='GET') return json((await sql("SELECT id,name,email,blocked FROM users WHERE workspace=? AND role='admin' ORDER BY name",project).all()).results);
    if(!id && method==='POST') return json(publicUser(await createUser(await readJSON(req),'admin',project)),201);
    if(id && method==='PATCH'){
      const b=await readJSON(req);
      const target="id=? AND workspace=? AND role='admin'";
      let update;
      if(typeof b.blocked==='boolean'){
        update=sql('UPDATE users SET blocked=? WHERE '+target,Number(b.blocked),id,project);
      }else{
        const password=field(b.password,'new password',256);
        if(password.length<10) fail(400,'Use a password of at least 10 characters.');
        const salt=random();
        update=sql('UPDATE users SET password=?,salt=? WHERE '+target,await passwordHash(password,salt),salt,id,project);
      }
      const result=await db.batch([update,sql('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE '+target+')',id,project)]);
      if(!result[0].meta.changes) fail(404,'Project administrator not found.');
      return json({ok:true});
    }
  }
  if(p==='/api/workspaces'){
    admin();
    if(scope!==defaultWorkspace) fail(403,'Site owner access required.');
    if(method==='GET') return json((await sql('SELECT code,name FROM workspaces ORDER BY name').all()).results);
    if(method==='POST'){
      const b=await readJSON(req), code=workspaceCode(b.code), name=field(b.name,'workspace name',80);
      if(code===defaultWorkspace) fail(409,'This workspace code is already in use.');
      const firstAdmin=await userInsert(b.admin||{},'admin',code);
      try {await db.batch([sql('INSERT INTO workspaces(code,name,created) VALUES(?,?,?)',code,name,now),firstAdmin]);}
      catch(e){if(/unique/i.test(e.message)) fail(409,'This workspace code is already in use.');throw e;}
      return json({code,name},201);
    }
  }
  if (p === '/api/admin/storage' && method === 'GET') {
    admin();
    const usage = await sql(`
      SELECT
        COUNT(CASE WHEN type LIKE 'image/%' THEN 1 END) AS imageCount,
        COALESCE(SUM(CASE WHEN type LIKE 'image/%' THEN size END), 0) AS imageBytes,
        COUNT(CASE WHEN type LIKE 'video/%' THEN 1 END) AS videoCount,
        COALESCE(SUM(CASE WHEN type LIKE 'video/%' THEN size END), 0) AS videoBytes,
        COUNT(CASE WHEN type='application/octet-stream' THEN 1 END) AS otherCount,
        COALESCE(SUM(CASE WHEN type='application/octet-stream' THEN size END),0) AS otherBytes
      FROM files f JOIN issues i ON i.id=f.issue_id WHERE i.workspace=?
    `,scope).all();
    // Physical D1 pages are shared. Estimate only this project's stored row payloads.
    const {databaseBytes} = await sql(`SELECT
      (SELECT COALESCE(SUM(length(CAST(name||email||password||salt||role AS BLOB))+32),0) FROM users WHERE workspace=?1) +
      (SELECT COALESCE(SUM(length(CAST(ref||title||description||priority||area||status AS BLOB))+48),0) FROM issues WHERE workspace=?1) +
      (SELECT COALESCE(SUM(length(CAST(e.status||coalesce(e.comment,'') AS BLOB))+40),0) FROM events e JOIN issues i ON i.id=e.issue_id WHERE i.workspace=?1) +
      (SELECT COALESCE(SUM(length(CAST(f.id||f.name||f.type AS BLOB))+16),0) FROM files f JOIN issues i ON i.id=f.issue_id WHERE i.workspace=?1) +
      (SELECT COALESCE(SUM(length(s.token)+16),0) FROM sessions s JOIN users u ON u.id=s.user_id WHERE u.workspace=?1) AS databaseBytes`,scope).first();
    return json({
      measuredAt: new Date(now).toISOString(),
      databaseBytes: Number.isSafeInteger(databaseBytes) && databaseBytes > 0 ? databaseBytes : null,
      ...usage.results[0]
    });
  }
  if(p==='/api/statistics'&&method==='GET'){
    admin();
    const rows=(await sql('SELECT status,priority,COUNT(*) AS n FROM issues WHERE workspace=? GROUP BY status,priority',scope).all()).results;
    const report={total:0,by_status:Object.fromEntries(statuses.map(s=>[s,0])),by_priority:Object.fromEntries(priorities.map(s=>[s,0]))};
    for(const row of rows){report.total+=row.n;report.by_status[row.status]+=row.n;report.by_priority[row.priority]+=row.n;}
    return json(report);
  }
  if(p==='/api/users'){admin();if(method==='GET') return json((await sql('SELECT id,name,email,role,blocked,pending,created FROM users WHERE workspace=? ORDER BY pending DESC,created DESC',scope).all()).results);
    if(method==='POST') return json(publicUser(await createUser(await readJSON(req),'reporter',scope)),201);}
  const member=p.match(/^\/api\/users\/(\d+)$/);
  if(member&&method==='PATCH'){admin();const b=await readJSON(req);
    if(b.approve===true){
      const r=await sql('UPDATE users SET pending=0 WHERE id=? AND workspace=? AND pending=1 AND blocked=0',member[1],scope).run();
      if(!r.meta.changes) fail(404,'Pending request not found.');return json({ok:true});
    }
    if(typeof b.blocked!=='boolean') fail(400,'Select an account state.');
    if(Number(member[1])===user.id) fail(400,'You must keep your current administrator account active.');
    const target="id=? AND workspace=? AND role='reporter'";
    const r=await db.batch([sql('UPDATE users SET blocked=? WHERE '+target,Number(b.blocked),member[1],scope),sql('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE '+target+')',member[1],scope)]);if(!r[0].meta.changes) fail(404,'Reporter not found.');return json({ok:true});}
  if(p==='/api/issues'&&method==='GET'){
    const status=url.searchParams.get('status');if(status&&!statuses.includes(status)) fail(400,'Unknown status.');
    return json((await sql(projection+' WHERE i.workspace=? AND (? IS NULL OR i.status=?) ORDER BY i.created DESC,i.id DESC',scope,status,status).all()).results);
  }
  const history=`SELECT ${publicNumber} AS issue_id,e.actor_id,e.status,e.kind,e.comment,e.created,e.version,u.name AS actor
    FROM events e JOIN issues i ON i.id=e.issue_id JOIN users u ON u.id=e.actor_id WHERE i.workspace=?`;
  if(p==='/api/activity'&&method==='GET')return json((await sql(history+' ORDER BY e.id DESC',scope).all()).results);
  async function saveEvidence(commands,files,ref,version) {
    const uploaded=[];
    try {
      for(const file of files){
        const id=crypto.randomUUID();
        await env.BUCKET.put(id,await file.arrayBuffer());
        uploaded.push(id);
        const type=previewTypes.has(file.type)?file.type:'application/octet-stream';
        commands.push(sql(`INSERT INTO files(id,issue_id,name,type,size,event_version)
          SELECT ?,id,?,?,?,? FROM issues WHERE workspace=? AND ref=? AND changes()=1`,
          id,file.name.slice(0,180),type,file.size,version,scope,ref));
      }
      const result=await db.batch(commands);
      if(!result[0].meta.changes) fail(409,'This issue changed. Reopen it to get the latest version.');
    }catch(e){await Promise.allSettled(uploaded.map(id=>env.BUCKET.delete(id)));throw e;}
  }
  if(p==='/api/issues'&&method==='POST'){
    const {b,files}=await issueBody(req);
    const title=field(b.title,'title',160),description=field(b.description,'description',12000),priority=b.priority||'Medium',area=field(b.area||'General','module',60);
    if(!priorities.includes(priority)) fail(400,'Choose a listed priority.');
    const requestId=crypto.randomUUID();
      const commands=[sql(`INSERT INTO issues(workspace,number,ref,title,description,priority,area,status,reporter_id,created,updated,version)
        SELECT ?,COALESCE(MAX(COALESCE(number,id)),0)+1,?,?,?,?,?,'New',?,?,?,1 FROM issues WHERE workspace=?`,scope,requestId,title,description,priority,area,user.id,now,now,scope),
        sql('INSERT INTO events(issue_id,actor_id,status,created,version) SELECT id,?,\'New\',?,1 FROM issues WHERE ref=?',user.id,now,requestId)];
    await saveEvidence(commands,files,requestId,1);
    return json(await sql(projection+' WHERE i.workspace=? AND ref=?',scope,requestId).first(),201);
  }
  const ticket=p.match(/^\/api\/issues\/(\d+)$/);
  if(ticket){
    const number=Number(ticket[1]);
    const row=await sql(`SELECT i.id,i.ref FROM issues i WHERE workspace=? AND ${publicNumber}=?`,scope,number).first();
    if(!row) fail(404,'Issue not found.');
    const id=row.id, i=await sql(projection+' WHERE i.workspace=? AND i.id=?',scope,id).first();
    if(method==='GET')return json({...i,files:(await sql('SELECT id,? AS issue_id,name,type,size,event_version FROM files WHERE issue_id=? ORDER BY event_version,rowid',number,id).all()).results,history:(await sql(history+' AND i.id=? ORDER BY e.id DESC',scope,id).all()).results});
    if(method==='PATCH'){
      const {b,files}=await issueBody(req);if(!statuses.includes(b.status)||!Number.isInteger(b.version)) fail(400,'Provide a valid status and current version.');
      if(b.version!==i.version) fail(409,'This issue changed. Reopen it to get the latest version.');
      if(files.length && !['Fixed','Closed'].includes(b.status)) fail(400,'Add resolution attachments with a Fixed or Closed status.');
      const sameStatus=b.status===i.status;
      if(sameStatus && !files.length)return json(i);
      const comment = b.status === 'Fixed' && !sameStatus
        ? field(b.comment, 'fix comment explaining the change or cause', 4000)
        : null;
      const commands=[sql('UPDATE issues SET status=?,updated=?,version=version+1 WHERE id=? AND workspace=? AND version=?',b.status,now,id,scope,b.version),
        sql('INSERT INTO events(issue_id,actor_id,status,created,version,comment,kind) SELECT ?,?,?,?,?,?,? WHERE changes()=1',id,user.id,b.status,now,b.version+1,comment,sameStatus?'evidence':'status')];
      await saveEvidence(commands,files,row.ref,b.version+1);
      return json(await sql(projection+' WHERE i.workspace=? AND i.id=?',scope,id).first());
    }
  }
  const file=p.match(/^\/api\/files\/([0-9a-f-]{36})$/);
  if(file&&method==='GET'){const f=await sql('SELECT f.* FROM files f JOIN issues i ON i.id=f.issue_id WHERE f.id=? AND i.workspace=?',file[1],scope).first();if(!f) fail(404,'Attachment not found.');
    const obj=await env.BUCKET.get(f.id);if(!obj)fail(404,'File unavailable.');
    const download=previewTypes.has(f.type)?{}:{'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(f.name.toWellFormed()).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16))};
    return new Response(obj.body,{headers:{...download,'Content-Type':f.type,'Content-Length':String(f.size),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});}
  fail(404,'Endpoint not found.');
}
export async function api(req,env) {try{return await handle(req,env);}catch(e){if(!e.status)console.error('API failure',e.message);return json({error:e.status?e.message:'The request could not be completed. Please try again.'},e.status||500);}}
