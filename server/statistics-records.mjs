import {issueStatus, publicNumber} from './issue-reads.mjs';

// Capture detail rows in the same D1 batch as the summary. A private run key
// keeps these short-lived snapshots independent of the project's TAR lease.
// Records are packed into JSON arrays of about 900 KB, below D1's 2 MB value
// limit, so a large project writes a few rows per export instead of one per issue.
const chunkBytes=900_000;
function packed(sql,id,section,records,order,...args){
  // Each record starts a new chunk once the bytes before it fill the current one.
  return sql(`INSERT INTO project_export_rows(run_id,section,sequence,payload)
    SELECT ?,'${section}',chunk+1,json_group_array(json(record)) FROM (
      SELECT record,(SUM(length(CAST(record AS BLOB))) OVER (ORDER BY ${order} ROWS UNBOUNDED PRECEDING)
        -length(CAST(record AS BLOB)))/${chunkBytes} AS chunk FROM (${records})
    ) GROUP BY chunk`,id,...args);
}
export function statisticsRecords(sql,workspace,now) {
  const id=crypto.randomUUID(), lease=15*60_000;
  const statements=[
    sql('INSERT INTO project_export_runs(id,workspace,expires) VALUES(?,?,?)',id,':statistics:'+id,now+lease),
    packed(sql,id,'issues',`SELECT i.id AS position,json_object('position',i.id,
      'number',${publicNumber},'title',i.title,'status',${issueStatus},'priority',i.priority,'area',i.area,'description',i.description) AS record
      FROM issues i WHERE i.workspace=?`,'position',workspace),
    packed(sql,id,'reviews',`SELECT -id AS position,json_object('position',-id,
      'created',created,'author',author,'context',context,'snapshot',json(snapshot),'report',json(report)) AS record
      FROM project_reviews WHERE workspace=? AND report IS NOT NULL`,'position',workspace),
  ];
  let renewed=now;
  async function* rows(section){
    let after=0;
    for(;;){
      const time=Date.now();
      if(time-renewed>=lease/3){
        const result=await sql('UPDATE project_export_runs SET expires=? WHERE id=? AND expires>?',time+lease,id,time).run();
        if(!result.meta.changes)throw Error('Statistics export expired during download');
        renewed=time;
      }
      const row=await sql(`SELECT sequence,payload FROM project_export_rows
        WHERE run_id=? AND section=? AND sequence>? ORDER BY sequence LIMIT 1`,id,section,after).first();
      if(!row)return;
      // json_group_array does not promise an order within a chunk.
      for(const record of JSON.parse(row.payload).sort((a,b)=>a.position-b.position)){
        delete record.position;
        yield record;
      }
      after=row.sequence;
    }
  }
  async function release(){
    try{await sql('DELETE FROM project_export_runs WHERE id=?',id).run();}
    catch{console.error('Statistics export snapshot will expire');}
  }
  return {statements,issues:rows('issues'),reviews:rows('reviews'),release};
}
