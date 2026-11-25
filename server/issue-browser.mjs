import {isWorkspaceAdmin} from '../public/project-admins.js';
import {priorities} from '../public/issue-options.js';
import {canonicalStatus, issueStatus, publicNumber, statuses, summaryProjection} from './issue-reads.mjs';

const pageSize=50, day=86400000;
const positiveId=n=>Number.isSafeInteger(n)&&n>0;

function cursor(after,validate,fail){
  if(after===null)return null;
  let values;
  try{values=JSON.parse(after);}catch{/* Rejected by the same validation below. */}
  if(!Array.isArray(values)||!validate(values))fail(400,'Invalid page cursor.');
  return values;
}

function issuePage(rows,orderValues){
  const items=rows.slice(0,pageSize);
  return {items,next:rows.length>pageSize?JSON.stringify(orderValues(items.at(-1))):null};
}

function dueQuery(sql,user,today,after){
  const args=[user.workspace,today];
  let where="i.workspace=? AND i.due_date<=? AND i.due_date<>'' AND i.status NOT IN ('Fixed','Closed')";
  if(!isWorkspaceAdmin(user)){
    where+=' AND (i.reporter_id=? OR i.assignee_id=?)';
    args.push(user.id,user.id);
  }
  const order="i.due_date,COALESCE(i.due_time,''),"+publicNumber;
  if(after){where+=' AND ('+order+')>(?,?,?)';args.push(...after);}
  return sql(summaryProjection+' WHERE '+where+' ORDER BY '+order+' LIMIT ?',...args,pageSize+1);
}

const dueOrder=i=>[i.due_date,i.due_time||'',i.id];
export async function dueIssuePage(sql,user,today,after,fail){
  const values=cursor(after,v=>v.length===3&&/^\d{4}-\d\d-\d\d$/.test(v[0])&&/^(?:\d\d:\d\d)?$/.test(v[1])&&positiveId(v[2]),fail);
  return issuePage((await dueQuery(sql,user,today,values).all()).results,dueOrder);
}

export async function dashboardIssues(db,sql,user,today,now){
  const firstDay=Math.floor(now/day)*day-29*day;
  const [counts,recent,reported,due]=await db.batch([
    sql('SELECT '+issueStatus+' AS status,count(*) AS n FROM issues i WHERE i.workspace=? GROUP BY 1',user.workspace),
    sql(summaryProjection+' WHERE i.workspace=? ORDER BY i.created DESC,'+publicNumber+' DESC LIMIT 5',user.workspace),
    sql('SELECT (created/86400000)*86400000 AS created,count(*) AS n FROM issues WHERE workspace=? AND created>=? AND created<? GROUP BY 1',user.workspace,firstDay,firstDay+30*day),
    dueQuery(sql,user,today,null),
  ]);
  return {counts:Object.fromEntries(counts.results.map(r=>[r.status,r.n])),recent:recent.results,
    reported:reported.results,due:issuePage(due.results,dueOrder)};
}

// SQLite lower() handles ASCII. Fold the non-ASCII uppercase characters needed by
// this search too, keeping all user-supplied text in bound values. instr() treats
// brackets, percent signs and other pattern characters literally.
function substringMatch(fields,query,bind){
  let separator=0xe000;
  while(query.includes(String.fromCharCode(separator)))separator++;
  const delimiter=bind(String.fromCharCode(separator));
  let text='lower('+fields.map(f=>"COALESCE("+f+",'')").join('||'+delimiter+'||')+')';
  const variants=new Set([...query].flatMap(ch=>[ch,ch.toUpperCase()]));
  const pairs=[...variants].filter(ch=>[...ch].length===1&&ch.codePointAt(0)>127&&ch!==ch.toLowerCase()).map(ch=>[ch,ch.toLowerCase()]);
  if(pairs.length<=6){
    for(const [upper,lower] of pairs)text='replace('+text+','+bind(upper)+','+bind(lower)+')';
  }else{
    const source=bind(JSON.stringify(pairs));
    text='(WITH RECURSIVE fold(value,step) AS (SELECT '+text+',0 UNION ALL '+
      "SELECT replace(value,json_extract("+source+",'$['||step||'][0]'),json_extract("+source+",'$['||step||'][1]')),step+1 "+
      'FROM fold WHERE step<json_array_length('+source+')) SELECT value FROM fold WHERE step=json_array_length('+source+'))';
  }
  return 'instr('+text+','+bind(query.toLowerCase())+')>0';
}

function areaQuery(sql,user,mine,after=''){
  return sql('SELECT DISTINCT area FROM issues WHERE workspace=? AND area>?'+(mine?' AND reporter_id=?':'')+
    ' ORDER BY area LIMIT ?',user.workspace,after,...(mine?[user.id]:[]),pageSize+1);
}
function areaPage(rows){
  const areas=rows.slice(0,pageSize).map(r=>r.area);
  return {areas,nextArea:rows.length>pageSize?areas.at(-1):null};
}
export async function issueAreaPage(sql,user,params){
  return areaPage((await areaQuery(sql,user,params.get('mine')==='1',params.get('after')||'').all()).results);
}

const priorityRank="CASE i.priority WHEN 'High' THEN 3 WHEN 'Medium' THEN 2 ELSE 1 END";
export async function searchIssuePage(db,sql,user,params,fail){
  const args=[];
  const bind=value=>{args.push(value);return '?'+args.length;};
  const scope=bind(user.workspace);
  const where=['i.workspace='+scope];
  const mine=params.get('mine')==='1';
  if(mine)where.push('i.reporter_id='+bind(user.id));
  const status=canonicalStatus(params.get('status')), priority=params.get('priority'), area=params.get('area');
  if(status==='Resolved')where.push("i.status IN ('Fixed','Closed')");
  else if(status){
    if(!statuses.includes(status))fail(400,'Unknown status.');
    where.push(issueStatus+'='+bind(status));
  }
  if(priority){
    if(!priorities.includes(priority))fail(400,'Unknown priority.');
    where.push('i.priority='+bind(priority));
  }
  if(area)where.push('i.area='+bind(area));
  const assignment=params.get('assignment');
  if(assignment==='mine')where.push('i.assignee_id='+bind(user.id));
  else if(assignment==='none')where.push('i.assignee_id IS NULL');
  else if(assignment)fail(400,'Unknown assignment filter.');
  const query=params.get('q')?.trim();
  if(query){
    if(query.length>512)fail(400,'Search text is too long.');
    const issueCode="printf('%s-%03d',(SELECT UPPER(COALESCE(current_code,code)) FROM workspaces WHERE code="+scope+"),"+publicNumber+")";
    const matches=[substringMatch(['i.title','i.description',issueCode,'i.area','u.name','a.name'],query,bind)];
    const aliases=params.getAll('areaAlias');
    if(aliases.length>100)fail(400,'Too many work areas.');
    if(aliases.length)matches.push('i.area IN (SELECT value FROM json_each('+bind(JSON.stringify(aliases))+'))');
    where.push('('+matches.join(' OR ')+')');
  }
  const order=params.get('order')||'newest';
  if(!['newest','updated','priority'].includes(order))fail(400,'Unknown issue order.');
  const fields=order==='updated'?['i.updated',publicNumber]:['i.created',publicNumber];
  if(order==='priority')fields.unshift(priorityRank);
  const after=cursor(params.get('after'),v=>v.length===fields.length&&v.every(Number.isSafeInteger)&&positiveId(v.at(-1)),fail);
  if(after)where.push('('+fields.join(',')+')<('+after.map(bind).join(',')+')');
  const statements=[sql(summaryProjection+' WHERE '+where.join(' AND ')+' ORDER BY '+fields.map(f=>f+' DESC').join(',')+
    ' LIMIT '+(pageSize+1),...args)];
  if(params.get('areas')==='1')statements.push(areaQuery(sql,user,mine));
  const [rows,areas]=await db.batch(statements);
  const orderValues=i=>order==='priority'?[({High:3,Medium:2})[i.priority]??1,i.created,i.id]:[order==='updated'?i.updated:i.created,i.id];
  return {...issuePage(rows.results,orderValues),...(areas?areaPage(areas.results):{})};
}
