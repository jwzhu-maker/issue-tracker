import {isWorkspaceAdmin} from '../public/project-admins.js';

// The number selects a cookie. Only the server-side session proves who owns it.
// Keep accepting the original per-workspace cookies until they expire.
export const accountCookie=id=>'it_account_'+id;
export const sessionPath=name=>name.startsWith('it_account_')?'/api':'/';
export function browserCookies(headers) {
  const cookies=new Map();
  for(const match of (headers.get('cookie')||'').matchAll(/(?:^|;\s*)(it_session(?:_[a-z][a-z0-9-]{0,31})?|it_account_[1-9]\d{0,15})=([a-f0-9]{64})(?=;|$)/g)){
    if(!cookies.has(match[1]))cookies.set(match[1],match[2]);
  }
  return cookies;
}

export async function cookieHashes(cookies,digest) {
  return Object.fromEntries(await Promise.all(Array.from(cookies,async ([name,value])=>[name,await digest(value)])));
}

// Discovery is only for a new tab. Verify every candidate in one query and
// expose only members of the requested workspace with a live browser login.
export async function browserAccounts({cookies,legacy,workspace,sql,digest,now}) {
  const candidates=Array.from(cookies).filter(([name])=>name===legacy || name.startsWith('it_account_'));
  if(!candidates.length)return [];
  const hashes=await cookieHashes(candidates,digest);
  // Keep the small cookie list first in SQLite's join order. Otherwise the
  // name index can make discovery walk every member and session in a project.
  const {results}=await sql(`SELECT c.key AS cookieName,u.id,u.workspace,u.name,u.email,u.role,u.assignment_roles,u.locale,u.issue_mail,u.knowledge_mail,u.digest_hour,u.digest_zone,
    u.blocked,u.pending,l.id AS lifecycleId,l.activity_at AS activityAt,l.delete_at,s.expires AS sessionExpires
    FROM json_each(?) c CROSS JOIN sessions s ON s.token=c.value CROSS JOIN users u ON u.id=s.user_id
    LEFT JOIN workspace_lifecycle l ON l.workspace=u.workspace
    WHERE s.kind='browser' AND s.expires>? AND u.workspace=? AND u.blocked=0 AND u.pending=0
      AND (c.key=? OR c.key='it_account_'||u.id)
    ORDER BY u.name COLLATE NOCASE`,JSON.stringify(hashes),now,workspace,legacy).all();
  return results.filter(u=>(u.cookieName!==legacy || !cookies.has(accountCookie(u.id))) &&
    (!u.delete_at || (u.delete_at>now && isWorkspaceAdmin(u))));
}
