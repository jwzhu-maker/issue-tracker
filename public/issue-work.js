// A fix is a status change to the stored Fixed stage, even in projects that call it Completed.
export const workActionFilters=['fixed','comment','status','report','triage','evidence','build','comment-edit','comment-delete','deletion'];

function calendarDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000'))return false;
  const date=new Date(value+'T00:00:00Z');
  return Number.isFinite(+date)&&date.toISOString().slice(0,10)===value;
}

// Construct both local midnights independently. A calendar day can be 23 or 25 hours.
export function workPeriod({period,from,to},now=new Date()){
  if(period==='all')return {};
  if(period==='custom'){
    if(!calendarDate(from)||!calendarDate(to)||from>to)return null;
    const start=new Date(from+'T00:00:00'), end=new Date(to+'T00:00:00');
    end.setDate(end.getDate()+1);
    end.setHours(0,0,0,0);
    return start<end?{start:+start,end:+end}:null;
  }
  if(!['1','yesterday','3','7'].includes(period))return null;
  const midnight=offset=>+new Date(now.getFullYear(),now.getMonth(),now.getDate()+offset);
  return period==='yesterday'?{start:midnight(-1),end:midnight(0)}:{start:midnight(1-Number(period)),end:midnight(1)};
}

// The first saved revision is the original post. Later revisions and edited_at
// are the times the author edited it. A deleted demo post retains only edit times.
export function commentEditTimes(event){
  if(event.deleted)return event.editTimes??[];
  if(event.edited_at==null)return [];
  return [...(event.revisions??[]).slice(1).map(r=>r.created),event.edited_at];
}

export function demoWork(issues,actorId,{start=-Infinity,end=Infinity},filters=[]){
  const rows=[];
  for(const issue of issues){
    const actions=new Map();
    function include(time,kind,status=null){
      if(time<start||time>=end)return;
      const fixed=kind==='status'&&status==='Fixed';
      if(filters.length&&!filters.includes(kind)&&!(fixed&&filters.includes('fixed')))return;
      const key=kind==='status'?'status:'+status:kind;
      const action=actions.get(key)??{kind,status,count:0,lastAt:time};
      action.count++;
      action.lastAt=Math.max(action.lastAt,time);
      actions.set(key,action);
    }
    for(const event of issue.history){
      if(event.actor_id===actorId){
        // Seeded reports and status changes predate the kind field.
        const kind=event.kind??'status';
        if(kind==='status'&&event.version===1)include(event.created,'report');
        else include(event.created,kind,kind==='status'?event.status:null);
        for(const time of commentEditTimes(event))include(time,'comment-edit');
      }
      if(event.deleted?.actor_id===actorId)include(event.deleted.created,'comment-delete');
    }
    const workActions=[...actions.values()];
    if(workActions.length)rows.push({...issue,workActions,workedAt:Math.max(...workActions.map(a=>a.lastAt))});
  }
  return rows.sort((a,b)=>b.workedAt-a.workedAt||b.id-a.id);
}
