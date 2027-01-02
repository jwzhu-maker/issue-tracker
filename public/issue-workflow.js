import {defaultProjectType} from './issue-options.js';

// Keep one resolution key in issues, history, workflow settings and API responses.
// Changing project type only changes what people see.
export const resolutionLabels=['Fixed','Completed'];
export const resolutionLabel=workflow=>workflow?.resolutionLabel??
  (workflow?.projectType==null||workflow.projectType===defaultProjectType?'Fixed':'Completed');
export const statusName=(status,workflow)=>status==='Fixed'?resolutionLabel(workflow):status;
export const statusKey=name=>name==='Completed'?'Fixed':name;

export function workflowText(text,workflow){
  if(resolutionLabel(workflow)==='Fixed')return text;
  return text.replaceAll('Fixed','Completed');
}

// Cached sessions and local demos from before the split have only the combined switch.
export function statusRules(workflow){
  const both=workflow?.handoffRule===true;
  return {assigneeRule:workflow?.assigneeRule??both,reporterRule:workflow?.reporterRule??both};
}

export const handoffMessages = {
  closeWithoutFix:'An issue must be Fixed before it can be closed.',
  reopenFirst:'Reopen this closed issue before changing its status.',
  unassigned:'Assign this issue first or ask an administrator to change its status.',
  assigneeOnly:'Only the assignee or an administrator can change the work status.',
  reporterOnly:'Only the reporter or an administrator can close or reopen an issue.',
};

export const coreStatuses=['Open','In progress','Fixed','Closed'];
export const clarificationStatus='Needs clarification';
export const defaultStatuses=['Open','In progress',clarificationStatus,'Fixed','Closed'];

// A report may request clarification from someone else without starting work on their behalf.
// Subsequent changes to this stage use the normal custom-status handoff rules.
export function initialStatuses(choices, assigneeRule=false, canStart=false){
  return choices.filter(status=>status!=='Fixed' && status!=='Closed' &&
    (!assigneeRule || canStart || status==='Open' || status===clarificationStatus));
}

export function statusListError(list,{assigneeRule,reporterRule}){
  if(!Array.isArray(list)||!list.length||list.length>50)return 'Enter 1 to 50 statuses.';
  const names=new Set(['new','resolved','completed']);
  for(const name of list){
    if(typeof name!=='string'||!name||name!==name.trim()||name.length>60||/[\x00-\x1f]/.test(name)||Object.hasOwn(Object.prototype,name))
      return 'Enter a valid status name (up to 60 characters).';
    const key=name.normalize().toLowerCase();
    if(names.has(key)||coreStatuses.some(s=>s.toLowerCase()===key&&s!==name))
      return 'Use unique statuses and keep the original capitalization of built-in names. New and Resolved are reserved.';
    names.add(key);
  }
  if(['Fixed','Closed'].includes(list[0]))return 'Start the list with an active status for new issues.';
  if(reporterRule&&(list[0]!=='Open'||!list.includes('Fixed')||!list.includes('Closed')))
    return 'The close and reopen rule requires Open first, plus Fixed and Closed.';
  if(assigneeRule&&list[0]!=='Open')return 'The assignee rule requires Open first.';
}

// Custom and retired active stages follow the same permissions as In progress.
const canonical = status => status==='New' ? 'Open' : coreStatuses.includes(status)?status:'In progress';

// A current assignee can finish work before handing it off. A new assignee can take
// ownership before starting work. Check permissions at the point of the status change.
export function handoffSubject(issue,assigneeId,actorId){
  return issue.assignee_id===actorId ? issue : {...issue,assignee_id:assigneeId};
}

export function assignmentEvent(issue,actorId,assignee,status){
  const outgoing=issue.assignee_id===actorId;
  return {kind:'triage',status:outgoing?status:issue.status,version:issue.version+(outgoing?2:1),
    comment:'Assignee: '+(issue.assignee||'Unassigned')+' → '+(assignee||'Unassigned')};
}

// Compute both potential refusals independently so writes can also guard against
// either rule being enabled while evidence is uploading. Returning a fix to Open
// is a reporter decision, while taking it back to an active stage is work.
export function statusRestrictions(issue,target,actor){
  if(issue.status===target)return {};
  const from=canonical(issue.status),to=canonical(target);
  const reviewer=actor.admin||issue.reporter_id===actor.id;
  if(to==='Closed'){
    if(from!=='Fixed')return {reporterRule:handoffMessages.closeWithoutFix};
    return reviewer?{}:{reporterRule:handoffMessages.reporterOnly};
  }
  if(to==='Open'&&(from==='Fixed'||from==='Closed'))
    return reviewer?{}:{reporterRule:handoffMessages.reporterOnly};
  const restrictions={};
  if(from==='Closed')restrictions.reporterRule=handoffMessages.reopenFirst;
  if(!actor.admin&&issue.assignee_id!==actor.id)
    restrictions.assigneeRule=issue.assignee_id==null?handoffMessages.unassigned:handoffMessages.assigneeOnly;
  return restrictions;
}

export function handoffRefusal(restrictions,rules){
  return (rules.reporterRule&&restrictions.reporterRule)||(rules.assigneeRule&&restrictions.assigneeRule)||null;
}
