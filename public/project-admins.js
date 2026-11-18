export const projectAdminLimit = 3;

export function isWorkspaceAdmin(user) {
  return user?.role === 'admin' || user?.role === 'sub-admin';
}

export function isSiteOwner(user) {
  return user?.role === 'admin' && user.workspace === 'uat';
}

// The workspace and its first administrator are created in the same transaction.
// Every later member has a higher ID, regardless of when their role changes.
export function firstAdminId(admins) {
  return admins.reduce((first, account) => Math.min(first, account.id), Infinity);
}

export function adminSeatSummary(count) {
  return `${count} of ${projectAdminLimit} project administrator slots used.`;
}
