import {workActionFilters} from '../public/issue-work.js';
import {canApproximateName,nameRank} from '../public/issue-people.js';
import {isWorkspaceAdmin} from '../public/project-admins.js';
import {priorities} from '../public/issue-options.js';
import {readWorkflow} from './status-rules.mjs';
import {canonicalStatus, issueJoins, issueStatus, projection, publicNumber, checkStatusFilters, summaryColumns, summaryProjection, workflowPayload} from './issue-reads.mjs';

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
  const values=cursor(after,v=>v.length===3&&typeof v[0]==='string'&&typeof v[1]==='string'&&/^\d{4}-\d\d-\d\d$/.test(v[0])&&/^(?:\d\d:\d\d)?$/.test(v[1])&&positiveId(v[2]),fail);
  return issuePage((await dueQuery(sql,user,today,values).all()).results,dueOrder);
}

export async function workedIssuePage(sql,user,params,fail){
  const after=cursor(params.get('after'),v=>v.length===2&&Number.isSafeInteger(v[0])&&positiveId(v[1]),fail);
  const args=[user.id];
  let period='';
  if(params.has('start')||params.has('end')){
    const bounds=['start','end'].map(key=>params.get(key));
    const [start,end]=bounds.map(Number);
    if(!bounds.every(n=>/^-?\d+$/.test(n)&&Number.isSafeInteger(Number(n)))||start>=end)
      fail(400,'Invalid activity period.');
    period=' AND created>=? AND created<?';
    args.push(start,end);
  }
  // Match the user's action before computing the last activity, order and page cursor.
  const actions=[...new Set(params.getAll('action').filter(Boolean))];
  if(actions.some(action=>!workActionFilters.includes(action)))fail(400,'Invalid work action.');
  const matches=actions.map(action=>{
    if(action==='fixed')return "(actionKind='status' AND target='Fixed')";
    args.push(action);
    return 'actionKind=?';
  });
  const actionFilter=matches.length?'WHERE '+matches.join(' OR '):'';
  // Filter before grouping so a later edit (by anyone) cannot hide work in an earlier period.
  const order='work.workedAt DESC,'+publicNumber+' DESC';
  // A comment also stores the issue's status. Only status events actually changed it.
  // Group repeated actions before returning the page, without reading comment bodies.
  // Count grouped issues in the first page's snapshot, before LIMIT and without a cursor.
  const count=after?'':',count(*) OVER () AS workTotal';
  const rows=await sql(`WITH actions AS (
      SELECT issue_id,
        CASE WHEN kind='status' AND version=1 THEN 'report' ELSE kind END AS actionKind,
        CASE WHEN kind='status' AND version>1 THEN CASE status WHEN 'New' THEN 'Open' ELSE status END END AS target,
        count(*) AS n,max(created) AS lastAt
      FROM events WHERE actor_id=?${period} GROUP BY issue_id,actionKind,target
    ), work AS (
      SELECT issue_id,max(lastAt) AS workedAt,
        json_group_array(json_object('kind',actionKind,'status',target,'count',n,'lastAt',lastAt)) AS workActions
      FROM actions ${actionFilter} GROUP BY issue_id
    )
    SELECT ${summaryColumns},work.workedAt,work.workActions${count} ${issueJoins} JOIN work ON work.issue_id=i.id
    WHERE i.workspace=? ${after?'AND (work.workedAt,'+publicNumber+')<(?,?)':''}
    ORDER BY ${order} LIMIT ?`,...args,user.workspace,...(after??[]),pageSize+1).all();
  const page=issuePage(rows.results,i=>[i.workedAt,i.id]);
  if(!after)page.total=page.items[0]?.workTotal??0;
  for(const issue of page.items){
    delete issue.workTotal;
    issue.workActions=JSON.parse(issue.workActions);
  }
  return page;
}

const missingDueDate="(i.due_date IS NULL OR i.due_date='')";

export async function dashboardIssues(db,sql,user,today,now){
  const firstDay=Math.floor(now/day)*day-29*day;
  const [counts,recent,reported,due,settings]=await db.batch([
    sql(`SELECT ${issueStatus} AS status,count(*) AS n,
      count(CASE WHEN ${missingDueDate} THEN 1 END) AS undated,
      ${priorities.map(p=>`count(CASE WHEN i.priority=? THEN 1 END) AS "${p}"`).join(',')}
      FROM issues i WHERE i.workspace=? GROUP BY 1`,...priorities,user.workspace),
    sql(summaryProjection+' WHERE i.workspace=? ORDER BY i.created DESC,'+publicNumber+' DESC LIMIT 5',user.workspace),
    sql('SELECT (created/86400000)*86400000 AS created,count(*) AS n FROM issues WHERE workspace=? AND created>=? AND created<? GROUP BY 1',user.workspace,firstDay,firstDay+30*day),
    dueQuery(sql,user,today,null),
    sql(`SELECT ${workflowPayload} AS workflow FROM workspace_work_areas WHERE workspace=?`,user.workspace),
  ]);
  const priorityCounts=Object.fromEntries(priorities.map(p=>[p,counts.results.reduce((sum,row)=>sum+row[p],0)]));
  const unresolvedWithoutDueDate=counts.results.filter(row=>!['Fixed','Closed'].includes(row.status))
    .reduce((sum,row)=>sum+row.undated,0);
  const workflow=settings.results[0]?.workflow;
  return {...(workflow?{workflow:readWorkflow(JSON.parse(workflow))}:{}),priorityCounts,unresolvedWithoutDueDate,counts:Object.fromEntries(counts.results.map(r=>[r.status,r.n])),recent:recent.results,
    reported:reported.results,due:issuePage(due.results,dueOrder)};
}

// SQLite lower() handles ASCII. Each non-ASCII uppercase letter that matters to this
// search is folded with one replace() pass over the row text. Their code points are
// integers written through char(), so the statement needs no extra bound values; the
// search itself stays bound, and instr() treats pattern characters literally. Capping
// the distinct folded letters bounds the work one search asks of the shared database.
// (D1 limits GLOB and LIKE patterns to 50 bytes, too short for a search phrase.)
const maxFoldedLetters=24;
const codePoints=text=>'char('+Array.from(text,ch=>ch.codePointAt(0)).join(',')+')';
export function substringMatch(fields,query,bind,fail){
  let separator=0xe000;
  while(query.includes(String.fromCharCode(separator)))separator++;
  const delimiter=bind(String.fromCharCode(separator));
  let text='lower('+fields.map(f=>"COALESCE("+f+",'')").join('||'+delimiter+'||')+')';
  const letters=[...new Set([...query].flatMap(ch=>[ch,ch.toUpperCase()]))]
    .filter(ch=>[...ch].length===1&&ch.codePointAt(0)>127&&ch!==ch.toLowerCase());
  if(letters.length>maxFoldedLetters)fail(400,'Search for a shorter phrase.');
  for(const upper of letters)text='replace('+text+','+codePoints(upper)+','+codePoints(upper.toLowerCase())+')';
  // Lowercasing a whole phrase writes Σ at the end of a word as ς, while folding the stored
  // text letter by letter writes σ. Treat the two forms of sigma as one on both sides.
  const needle=query.toLowerCase().replaceAll('ς','σ');
  if(needle.includes('σ'))text='replace('+text+','+codePoints('ς')+','+codePoints('σ')+')';
  return 'instr('+text+','+bind(needle)+')>0';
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
// Read the indexed report number and committed edit counter in the same snapshot.
export function latestIssueQuery(sql,user){
  return sql(`SELECT
    (SELECT COALESCE(MAX(number),0) FROM issues WHERE workspace=?1) AS latestNumber,
    issue_revision AS issueRevision,
    COALESCE((SELECT revision FROM workspace_work_areas WHERE workspace=?1),0) AS workflowRevision
    FROM workspaces WHERE code=?1`,user.workspace);
}

// Include past participants, even if they can no longer be assigned new work.
// Use the issue joins so the list only exposes names visible in this workspace.
async function issuePeople(sql,user){
  // Look up at most one issue per member and role using the reporter/assignee indexes.
  const {results}=await sql(`SELECT p.id,p.name,'reporter' AS role FROM users p
    WHERE p.workspace IN (?1,CASE WHEN ?1='issue-tracker' THEN ':feedback' END)
    AND EXISTS (SELECT 1 ${issueJoins} WHERE i.reporter_id=p.id AND i.workspace=?1)
    UNION ALL SELECT p.id,p.name,'assignment' AS role FROM users p
    WHERE p.workspace=?1 AND EXISTS (SELECT 1 ${issueJoins} WHERE i.assignee_id=p.id AND i.workspace=?1)`,
    user.workspace).all();
  return results;
}

function peopleAndDateFilters(params,where,bind,user,fail){
  const inList=ids=>' IN (SELECT value FROM json_each('+bind(JSON.stringify(ids))+'))';
  for(const key of ['reporter','excludeReporter','assignment']){
    const values=new Set(params.getAll(key).filter(Boolean));
    if(!values.size)continue;
    const assignment=key==='assignment';
    const unassigned=assignment&&values.delete('none');
    if(assignment&&values.delete('mine'))values.add(String(user.id));
    const ids=[...values].map(value=>/^\d+$/.test(value)?Number(value):NaN);
    if(!ids.every(positiveId))fail(400,assignment?'Unknown assignment filter.':'Invalid reporter filter.');
    if(!assignment)where.push('i.reporter_id'+(key==='excludeReporter'?' NOT':'')+inList(ids));
    else{
      const clauses=unassigned?['i.assignee_id IS NULL']:[];
      if(ids.length)clauses.push('i.assignee_id'+inList(ids));
      where.push('('+clauses.join(' OR ')+')');
    }
  }
  // Each pair covers one or more whole local days, allowing for DST changes.
  const dates=params.getAll('created').map(value=>{
    const [start,end]=value.split(',').map(Number);
    const days=Math.round((end-start)/day);
    if(!/^-?\d+,-?\d+$/.test(value)||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||
      days<1||Math.abs(end-start-days*day)>2*3600000)fail(400,'Invalid creation date.');
    return [start,end];
  });
  // A single interval can use the workspace creation index directly.
  if(dates.length===1)where.push('i.created>='+bind(dates[0][0])+' AND i.created<'+bind(dates[0][1]));
  else if(dates.length)where.push(`EXISTS (SELECT 1 FROM json_each(${bind(JSON.stringify(dates))}) d
    WHERE i.created>=json_extract(d.value,'$[0]') AND i.created<json_extract(d.value,'$[1]'))`);
}

export async function searchIssuePage(db,sql,user,params,fail){
  const args=[];
  const bind=value=>{args.push(value);return '?'+args.length;};
  const scope=bind(user.workspace);
  const where=['i.workspace='+scope];
  const mine=params.get('mine')==='1';
  if(mine)where.push('i.reporter_id='+bind(user.id));
  const selectedPriorities=[...new Set(params.getAll('priority').filter(Boolean))];
  const selectedAreas=[...new Set(params.getAll('area').filter(Boolean))];
  const selected=new Set();
  for(const value of params.getAll('status')){
    const status=canonicalStatus(value);
    if(!status)continue;
    if(status==='Resolved'){
      selected.add('Fixed');
      selected.add('Closed');
    }else{
      selected.add(status);
    }
  }
  // The tracker keeps a selected status after it is retired. It then matches nothing, like an unused work area.
  if(params.get('retired')!=='1')await checkStatusFilters(db,user.workspace,[...selected],fail);
  if(selected.size)where.push(issueStatus+' IN (SELECT value FROM json_each('+bind(JSON.stringify([...selected]))+'))');
  if(selectedPriorities.length){
    if(selectedPriorities.some(value=>!priorities.includes(value)))fail(400,'Unknown priority.');
    where.push('i.priority IN ('+selectedPriorities.map(bind).join(',')+')');
  }
  // Work areas can span many pages. Use a single bound parameter for the whole selection.
  if(selectedAreas.length)where.push('i.area IN (SELECT value FROM json_each('+bind(JSON.stringify(selectedAreas))+'))');
  const due=params.get('due');
  if(due==='none')where.push(missingDueDate);
  else if(due)fail(400,'Unknown due date filter.');
  peopleAndDateFilters(params,where,bind,user,fail);
  const query=params.get('q')?.trim();
  if(query?.length>512)fail(400,'Search text is too long.');
  const includePeople=params.get('people')==='1';
  const approximate=query&&canApproximateName(query.toLowerCase());
  const people=includePeople||approximate?await issuePeople(sql,user):[];
  if(query){
    const issueCode="printf('%s-%03d',(SELECT UPPER(COALESCE(current_code,code)) FROM workspaces WHERE code="+scope+"),"+publicNumber+")";
    const matches=[substringMatch(['i.title','i.description',issueCode,'i.area','u.name','a.name'],query,bind,fail)];
    const aliases=params.getAll('areaAlias');
    if(aliases.length>100)fail(400,'Too many work areas.');
    if(aliases.length)matches.push('i.area IN (SELECT value FROM json_each('+bind(JSON.stringify(aliases))+'))');
    let match='('+matches.join(' OR ')+')';
    const needle=query.toLowerCase();
    const ids=approximate?[...new Set(people.filter(person=>nameRank(person.name,needle)===3).map(person=>person.id))]:[];
    // Text that any issue in the workspace contains is not a misspelled name. Leave the filters and the
    // cursor out of this check, so the total and every page follow the same rule.
    if(ids.length&&!await sql('SELECT 1 AS found '+issueJoins+' WHERE i.workspace='+scope+' AND '+match+' LIMIT 1',...args).first()){
      const list='(SELECT value FROM json_each('+bind(JSON.stringify(ids))+'))';
      match='(u.id IN '+list+' OR a.id IN '+list+')';
    }
    where.push(match);
  }
  const order=params.get('order')||'newest';
  if(!['newest','updated','priority'].includes(order))fail(400,'Unknown issue order.');
  const fields=order==='updated'?['i.updated',publicNumber]:['i.created',publicNumber];
  if(order==='priority')fields.unshift(priorityRank);
  const after=cursor(params.get('after'),v=>v.length===fields.length&&v.every(Number.isSafeInteger)&&positiveId(v.at(-1)),fail);
  // The first page also counts every match, so issue navigation can show a position in the whole result.
  const count=after?null:sql('SELECT count(*) AS n '+issueJoins+' WHERE '+where.join(' AND '),...args);
  if(after)where.push('('+fields.join(',')+')<('+after.map(bind).join(',')+')');
  // Search rows include the description (up to 12,000 characters each); see issue-reads.mjs.
  const statements=[sql(projection+' WHERE '+where.join(' AND ')+' ORDER BY '+fields.map(f=>f+' DESC').join(',')+
    ' LIMIT '+(pageSize+1),...args)];
  if(count)statements.push(count);
  if(!after&&!mine)statements.push(latestIssueQuery(sql,user));
  if(params.get('areas')==='1')statements.push(areaQuery(sql,user,mine));
  const [rows,...rest]=await db.batch(statements);
  const total=count?rest.shift().results[0].n:undefined;
  const latest=!after&&!mine?rest.shift().results[0]:{}, areas=rest[0];
  const orderValues=i=>order==='priority'?[({High:3,Medium:2})[i.priority]??1,i.created,i.id]:[order==='updated'?i.updated:i.created,i.id];
  return {...issuePage(rows.results,orderValues),...latest,...(includePeople?{people}:{}),...(total===undefined?{}:{total}),...(areas?areaPage(areas.results):{})};
}
