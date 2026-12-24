import {isWorkspaceAdmin} from '../public/project-admins.js';
import {isMailbox, sendTrackerEmail} from './email.mjs';

const DAY=86400000;
const lifetime=7*DAY;
const deletedAccess=3;
const unavailable='This handover request is no longer available.';

// Every project with an administrator has exactly one first administrator. The flag decides. The
// lowest-numbered administrator covers a project created by a Worker that predates the flag.
export const firstProjectAdmin="(SELECT id FROM users WHERE workspace=? AND role='admin' ORDER BY first_admin DESC,id LIMIT 1)";
// Restored archives that predate the flag have none set.
export const flagFirstAdmin=`UPDATE users SET first_admin=1
  WHERE id=(SELECT MIN(id) FROM users WHERE workspace=?1 AND role='admin')
  AND NOT EXISTS (SELECT 1 FROM users WHERE workspace=?1 AND first_admin=1)`;
const notArchived='NOT EXISTS (SELECT 1 FROM workspace_lifecycle WHERE workspace=? AND delete_at IS NOT NULL)';

// Shown beside the invited member in User management: when their unanswered request expires.
export const handoverExpiry=`(SELECT h.created+${lifetime} FROM admin_handovers h
  WHERE h.workspace=users.workspace AND h.to_user=users.id AND h.created>unixepoch('subsec')*1000-${lifetime})`;

// What a signed-in member needs to know: whether they are the first administrator, and whether
// they have been asked to take over.
export function handoverStatement(sql,workspace,userId){
  return sql(`SELECT ${firstProjectAdmin} AS firstAdmin,
      (SELECT json_object('name',f.name,'expires',h.created+${lifetime}) FROM admin_handovers h JOIN users f ON f.id=h.from_user
        WHERE h.workspace=? AND h.to_user=? AND h.from_user=${firstProjectAdmin}
        AND h.created>unixepoch('subsec')*1000-${lifetime}) AS request`,
    workspace,workspace,userId,workspace);
}
export function handoverStatus(row,userId){
  return {...(row?.firstAdmin===userId?{firstAdmin:true}:{}),...(row?.request?{adminHandover:JSON.parse(row.request)}:{})};
}

// The current first administrator, or the site owner on their behalf, asks a member to take over.
// Asking changes no role: until the member accepts, the project keeps its first administrator.
export async function requestHandover({sql,fail,limit,user,siteOwner,workspace,memberId,currentCredential,actorArgs}){
  const first=await sql(`SELECT ${firstProjectAdmin} AS id`,workspace).first('id');
  if(!siteOwner && first!==user.id)fail(403,'Only the first project administrator or the site owner can hand over this role.');
  // Counted per sender, so a first administrator cannot use up the site owner's allowance.
  await limit('admin-handover:'+workspace+':'+user.id,10,DAY,1,'This project has sent several handover requests today. Try again tomorrow.');
  const now=Date.now();
  const saved=await sql(`INSERT INTO admin_handovers(workspace,from_user,to_user,created)
    SELECT u.workspace,?,u.id,? FROM users u WHERE u.id=? AND u.workspace=? AND u.id<>?
      AND u.role IN ('reporter','admin') AND u.blocked=0 AND u.pending=0
      AND ${firstProjectAdmin}=? AND ${currentCredential} AND ${notArchived}
    ON CONFLICT(workspace) DO UPDATE SET from_user=excluded.from_user,to_user=excluded.to_user,created=excluded.created
      WHERE admin_handovers.created<=excluded.created-${lifetime} OR admin_handovers.from_user<>excluded.from_user`,
    first,now,memberId,workspace,first,workspace,first,...actorArgs,workspace).run();
  if(!saved.meta.changes){
    if(await sql(`SELECT 1 FROM admin_handovers WHERE workspace=? AND created>?`,workspace,now-lifetime).first())
      fail(409,'A handover request is already waiting for an answer. Cancel it first.');
    fail(409,'Choose an active member of this project.');
  }
  return {expires:now+lifetime};
}

export async function cancelHandover({sql,fail,user,siteOwner,workspace,memberId,currentCredential,actorArgs}){
  const removed=await sql(`DELETE FROM admin_handovers WHERE workspace=? AND to_user=?
    AND (?=1 OR ${firstProjectAdmin}=?) AND ${currentCredential}`,
    workspace,memberId,Number(siteOwner),workspace,user.id,...actorArgs).run();
  if(!removed.meta.changes)fail(409,unavailable);
}

// The batch is one transaction, so no reader or failure can observe a project without a first
// administrator. The first write checks everything: the request is unexpired and addressed to this
// member, its sender is still the first administrator, and the member can still sign in. The
// others apply only if it did. The outgoing flag is cleared first because the index allows one.
export async function acceptHandover({sql,db,fail,user,workspace,currentCredential,actorArgs}){
  const [outgoing]=await db.batch([
    sql(`UPDATE users SET role='reporter',first_admin=0 WHERE workspace=? AND id<>? AND id=${firstProjectAdmin}
      AND id=(SELECT from_user FROM admin_handovers WHERE workspace=? AND to_user=? AND created>unixepoch('subsec')*1000-${lifetime})
      AND ${currentCredential} AND ${notArchived} RETURNING email`,
      workspace,user.id,workspace,workspace,user.id,...actorArgs,workspace),
    sql(`UPDATE users SET role='admin',first_admin=1 WHERE id=? AND workspace=? AND changes()=1`,user.id,workspace),
    sql('DELETE FROM admin_handovers WHERE workspace=? AND to_user=? AND changes()=1',workspace,user.id),
  ]);
  if(!outgoing.results.length)fail(409,unavailable);
  // A role change revokes the member's credentials. An administrator who takes over stays signed in.
  return {email:outgoing.results[0].email,signInRequired:!isWorkspaceAdmin(user)};
}

export async function declineHandover({sql,fail,user,workspace,currentCredential,actorArgs}){
  const removed=await sql(`DELETE FROM admin_handovers WHERE workspace=? AND to_user=? AND ${currentCredential}
    RETURNING (SELECT email FROM users WHERE id=from_user) AS email`,workspace,user.id,...actorArgs).first();
  if(!removed)fail(409,unavailable);
  return removed;
}

// Leaving is the member's own version of Deleted access: it ends every credential and keeps their
// name on past issues. The write refuses the first administrator, including one who accepted the
// role a moment ago.
export async function leaveProject({sql,db,fail,user,workspace,currentCredential,actorArgs}){
  const left='EXISTS (SELECT 1 FROM users WHERE id=? AND blocked='+deletedAccess+')';
  const [changed]=await db.batch([
    sql(`UPDATE users SET blocked=${deletedAccess} WHERE id=? AND workspace=? AND password=? AND blocked=0 AND pending=0
      AND id<>${firstProjectAdmin} AND ${currentCredential} AND ${notArchived}`,
      user.id,workspace,user.password,workspace,...actorArgs,workspace),
    sql(`DELETE FROM sessions WHERE user_id=? AND ${left}`,user.id,user.id),
    sql(`DELETE FROM api_tokens WHERE user_id=? AND ${left}`,user.id,user.id),
    sql(`DELETE FROM admin_handovers WHERE to_user=? AND ${left}`,user.id,user.id),
  ]);
  if(changed.meta.changes)return;
  const first=await sql(`SELECT ${firstProjectAdmin} AS id`,workspace).first('id');
  if(first===user.id)fail(409,'To leave, first hand over the first admin role in User management.');
  fail(409,'Your account changed. Sign in again.');
}

export async function mailHandover(env,email,subject,text){
  if(!env.RESEND_API_KEY || !env.WORKSPACE_EMAIL_FROM || !isMailbox(email))return false;
  return sendTrackerEmail(env,{to:[email],subject,text},'admin-handover/'+crypto.randomUUID());
}
