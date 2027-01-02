import {enabledProviders,projects} from './providers.mjs';
import {managedEnabled} from './security.mjs';
import {siteSignals} from './signal-policy.mjs';

export const workflowRoles="('admin','project-admin','sub-admin')";
export const databaseTime="cast(unixepoch('subsec')*1000 AS integer)";
export const activeAdmin=actor=>`EXISTS (SELECT 1 FROM users principal
  WHERE principal.workspace=c.workspace AND principal.id=${actor} AND principal.blocked=0
  AND principal.pending=0 AND principal.role IN ${workflowRoles})`;

export const workflowWritesEnabled=(env,workspace)=>env.SCM_WORKFLOWS!=='false'&&
  env.SCM_WORKFLOW_WRITES!=='false'&&managedEnabled(env,workspace);

// Extra refreshes outside cron are for projects that opted into automation.
export const automaticProjects=`SELECT s.workspace FROM scm_projects s WHERE s.writes=1
  AND EXISTS (SELECT 1 FROM scm_rules r WHERE r.workspace=s.workspace AND r.mode='automatic')`;

export function workflowContext(env,user,key,fail){
  const workspace=user.workspace,lifecycle=workspace==='issue-tracker'?0:user.lifecycleId;
  const active=env.SCM_WORKFLOWS!=='false'&&managedEnabled(env,workspace);
  const writesAllowed=workflowWritesEnabled(env,workspace);
  const providers=enabledProviders(env,workspace);
  const sql=(query,...args)=>env.DB.prepare(query).bind(...args);
  // Only the scheduled Worker constructs a context without a session. Its
  // authorizing administrator must still be an active project administrator.
  const access=`EXISTS (SELECT 1 FROM users u JOIN ${projects} l ON l.workspace=u.workspace
    WHERE l.workspace=? AND l.id=? AND l.delete_at IS NULL AND u.id=? AND u.blocked=0 AND u.pending=0 AND u.role=?
    ${key===null?'AND u.role IN '+workflowRoles:`AND EXISTS (SELECT 1 FROM sessions
      WHERE user_id=u.id AND kind='browser' AND token=? AND expires>${databaseTime})`})`;
  const args=[workspace,lifecycle,user.id,user.role,...(key===null?[]:[key])];
  return {env,db:env.DB,sql,workspace,lifecycle,user,fail,active,writesAllowed,providers,
    signals:siteSignals(env),access,args,scheduled:key===null};
}

// Every reader must have an explicit grant on the whole scope, including the
// administrator who previews the rule. A partial answer can leak a private PR.
export function canRead(ctx,ids){
  const {user,workspace,lifecycle,providers}=ctx;
  return {sql:`(SELECT count(*) FROM scm_connections c JOIN json_each(?) s ON c.id=s.value
    WHERE c.workspace=? AND c.lifecycle=? AND c.state='active' AND c.verified>${databaseTime}-86400000
    AND c.provider IN (SELECT value FROM json_each(?)) AND ? IN (SELECT value FROM json_each(c.readers)))=?`,
  args:[JSON.stringify(ids),workspace,lifecycle,JSON.stringify(providers),user.id,ids.length]};
}
