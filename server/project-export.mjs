const encoder=new TextEncoder();
const padding=new Uint8Array(1024);

// ustar stores the project metadata in JSON pages and attachment bytes under their IDs.
function header(path,size,time){
  const bytes=new Uint8Array(512);
  const write=(offset,text)=>bytes.set(encoder.encode(text),offset);
  const octal=(offset,width,value)=>write(offset,value.toString(8).padStart(width-1,'0')+'\0');
  write(0,path);octal(100,8,0o644);octal(108,8,0);octal(116,8,0);
  octal(124,12,size);octal(136,12,Math.floor(time/1000));
  write(148,'        ');write(156,'0');write(257,'ustar\0');write(263,'00');
  write(148,bytes.reduce((sum,b)=>sum+b,0).toString(8).padStart(6,'0')+'\0 ');
  return bytes;
}

function* jsonEntry(path,value,now){
  const data=encoder.encode(JSON.stringify(value,null,2)+'\n');
  yield header(path,data.length,now);yield data;
  if(data.length%512)yield padding.subarray(0,512-data.length%512);
}

async function* archive(env,project,now){
  yield* jsonEntry('project.json',{name:project.name,code:project.code,created:project.created,
    exportedAt:now,deleteAt:project.delete_at??null,formatVersion:1},now);
  const scope='(SELECT code FROM workspaces WHERE code=?1 AND created=?2)';
  // Default-workspace external feedback uses a blocked, synthetic author.
  // Export that identity only when a ticket in this archive references it.
  const memberScope=`(r.workspace=${scope} OR (?1='uat' AND r.workspace=':feedback' AND r.email=''
    AND EXISTS (SELECT 1 FROM issues i WHERE i.workspace=${scope} AND i.reporter_id=r.id)))`;
  const sources={
    members:['users r','r.id,r.name,r.email,r.role,r.blocked,r.pending,r.assignment_roles,r.created',memberScope],
    settings:['workspace_limits r','r.*','r.workspace='+scope],
    workAreas:['workspace_work_areas r','r.*','r.workspace='+scope],
    reviews:['project_reviews r','r.*','r.workspace='+scope],
    issues:['issues r','r.*','r.workspace='+scope],
    events:['events r JOIN issues i ON i.id=r.issue_id','r.*','i.workspace='+scope],
    files:['files r JOIN issues i ON i.id=r.issue_id','r.*','i.workspace='+scope],
  };
  for(const [name,[from,columns,filter]] of Object.entries(sources)){
    let cursor=0,page=0;
    while(true){
      const {results}=await env.DB.prepare(`SELECT r.rowid AS export_cursor,${columns} FROM ${from}
        WHERE ${filter} AND r.rowid>?3 ORDER BY r.rowid LIMIT 50`).bind(project.workspace,project.created,cursor).all();
      if(!results.length)break;
      cursor=results.at(-1).export_cursor;
      for(const row of results)delete row.export_cursor;
      yield* jsonEntry(name+'/'+ ++page+'.json',results,now);
      if(name==='files'){
        for(const file of results){
          const object=await env.BUCKET.get(file.id);
          if(!object || object.size!==file.size)throw Error('Attachment unavailable during export');
          yield header('attachments/'+encodeURIComponent(file.id),file.size,now);
          yield* object.body;
          if(file.size%512)yield padding.subarray(0,512-file.size%512);
        }
      }
      if(results.length<50)break;
    }
  }
  yield padding;
}

export function projectExport(env,project,now){
  const entries=archive(env,project,now);
  const stream=new ReadableStream({
    async pull(controller){
      const {done,value}=await entries.next();
      if(done)controller.close();else controller.enqueue(value);
    },
    async cancel(){await entries.return();}
  });
  return new Response(stream,{headers:{'Content-Type':'application/x-tar','Cache-Control':'private, no-store',
    'Content-Disposition':'attachment; filename="'+project.code+'-project.tar"','X-Content-Type-Options':'nosniff'}});
}
