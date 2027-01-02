export const projectAdminLimit = 5;

export function canonicalRole(role) {
  return role === 'sub-admin' ? 'project-admin' : role;
}

export function isWorkspaceAdmin(user) {
  return user?.role === 'admin' || canonicalRole(user?.role) === 'project-admin';
}

export function isSiteOwner(user) {
  return user?.role === 'admin' && (user.workspace === 'issue-tracker' || user.workspace === 'uat' || user.isDefaultWorkspace === true);
}

// The server marks the first administrator, whose role moves only by an accepted handover.
// Without the mark, it is the administrator created with the workspace, who has the lowest ID.
export function firstAdminId(admins) {
  return admins.find(account => account.firstAdmin)?.id ?? admins.reduce((first, account) => Math.min(first, account.id), Infinity);
}

export function adminSeatSummary(count) {
  return `${count} of ${projectAdminLimit} project administrator slots used.`;
}
