// Construct both local midnights independently. A calendar day can be 23 or 25 hours.
export function workPeriod({period,from,to},now=new Date()){
  if(period==='all')return {};
  if(period==='custom'){
    if(!from||!to||from>to)return null;
    const start=new Date(from+'T00:00:00'), end=new Date(to+'T00:00:00');
    end.setDate(end.getDate()+1);
    end.setHours(0,0,0,0);
    return start<end?{start:+start,end:+end}:null;
  }
  const midnight=offset=>+new Date(now.getFullYear(),now.getMonth(),now.getDate()+offset);
  return period==='yesterday'?{start:midnight(-1),end:midnight(0)}:{start:midnight(1-Number(period)),end:midnight(1)};
}

// The demo keeps comment revisions inside the original post instead of separate events.
export function demoWork(issues,actorId,{start=-Infinity,end=Infinity}){
  const rows=[];
  for(const issue of issues){
    let workedAt=null;
    const include=time=>{
      if(time>=start&&time<end&&(workedAt===null||time>workedAt))workedAt=time;
    };
    for(const event of issue.history){
      if(event.actor_id===actorId){
        include(event.created);
        if(event.edited_at)include(event.edited_at);
        for(const revision of event.revisions??[])include(revision.created);
      }
      if(event.deleted?.actor_id===actorId)include(event.deleted.created);
    }
    if(workedAt!==null)rows.push({...issue,workedAt});
  }
  return rows.sort((a,b)=>b.workedAt-a.workedAt||b.id-a.id);
}
