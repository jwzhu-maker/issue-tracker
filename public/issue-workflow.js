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
  closeWithoutFix:'Only a Fixed issue can be closed. In this project the assignee marks it Fixed, then the reporter closes it.',
  reopenFirst:'Reopen this closed issue before changing its status.',
  unassigned:'Assign this issue first. In this project only the assignee can start, pause or fix it.',
  assigneeOnly:'In this project only the assignee can start, pause or fix this issue.',
  reporterOnly:'In this project only the reporter or an administrator can close or reopen this issue.',
};

const canonical = status => status==='New' ? 'Open' : status;

// Returns null when the rule allows `actor` to move `issue` to `target`, otherwise the reason.
// `issue` needs status, assignee_id and reporter_id; `actor` is {id, admin}.
export function handoffRefusal(issue, target, actor) {
  const from=canonical(issue.status), to=canonical(target);
  if(from===to) return null;
  if(assigneeMoves[from]?.includes(to)) {
    if(issue.assignee_id==null) return handoffMessages.unassigned;
    return issue.assignee_id===actor.id ? null : handoffMessages.assigneeOnly;
  }
  if(reporterMoves[from]?.includes(to)) return issue.reporter_id===actor.id || actor.admin ? null : handoffMessages.reporterOnly;
  return to==='Closed' ? handoffMessages.closeWithoutFix : handoffMessages.reopenFirst;
}
