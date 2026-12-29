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
  return text.replaceAll('Fixed','Completed').replaceAll('fixes','completes').replaceAll('or fix ','or complete ');
}

// The optional per-project rule "the assignee fixes, the reporter closes". It is off by default and
// turned on in Project settings. The API enforces it on status changes, and the tracker reads the same
// table to offer only the statuses the signed-in member may set.
//
//   From         To                 Who
//   Open         In progress, Fixed the assignee
//   In progress  Open, Fixed        the assignee (Open pauses the work)
//   Fixed        In progress        the assignee (takes the fix back before the reporter checks it)
//   Fixed        Open, Closed       the reporter (rejects or accepts the fix)
//   Closed       Open               the reporter (reopens)
//
// Every other change is refused, so an issue reaches Closed only through Fixed. Workspace
// administrators may also make the reporter's changes, so an issue whose reporter has left can still
// be closed or reopened. They make the assignee's changes only when the issue is assigned to them.
const assigneeMoves = {Open:['In progress','Fixed'], 'In progress':['Open','Fixed'], Fixed:['In progress']};
const reporterMoves = {Fixed:['Open','Closed'], Closed:['Open']};

export const handoffMessages = {
  closeWithoutFix:'Once the assignee marks this issue as Fixed, the reporter or an administrator can close it.',
  reopenFirst:'Reopen this closed issue before changing its status.',
  unassigned:'Assign this issue first. In this project only the assignee can start, pause or fix it.',
  assigneeOnly:'In this project only the assignee can start, pause or fix this issue.',
  reporterOnly:'In this project only the reporter or an administrator can close or reopen this issue.',
};

export const coreStatuses=['Open','In progress','Fixed','Closed'];
export const clarificationStatus='Needs clarification';
export const defaultStatuses=['Open','In progress',clarificationStatus,'Fixed','Closed'];

// A report may request clarification from someone else without starting work on their behalf.
// Subsequent changes to this stage use the normal custom-status handoff rules.
export function initialStatuses(choices, handoffRule=false, selfAssigned=false){
  return choices.filter(status=>status!=='Fixed' && status!=='Closed' &&
    (!handoffRule || selfAssigned || status==='Open' || status===clarificationStatus));
}

export function statusListError(list,handoff){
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
  if(handoff&&(list[0]!=='Open'||!list.includes('Fixed')||!list.includes('Closed')))
    return 'The handoff rule requires Open first, plus Fixed and Closed. Turn it off to remove them.';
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

// Returns null when the rule allows `actor` to move `issue` to `target`, otherwise the reason.
// `issue` needs status, assignee_id and reporter_id; `actor` is {id, admin}.
export function handoffRefusal(issue, target, actor) {
  const from=canonical(issue.status), to=canonical(target);
  if(issue.status===target) return null;
  if((from==='In progress'&&to===from)||assigneeMoves[from]?.includes(to)) {
    if(issue.assignee_id==null) return handoffMessages.unassigned;
    return issue.assignee_id===actor.id ? null : handoffMessages.assigneeOnly;
  }
  if(reporterMoves[from]?.includes(to)) return issue.reporter_id===actor.id || actor.admin ? null : handoffMessages.reporterOnly;
  return to==='Closed' ? handoffMessages.closeWithoutFix : handoffMessages.reopenFirst;
}
