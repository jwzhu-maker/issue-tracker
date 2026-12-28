import {isWorkspaceAdmin} from '../public/project-admins.js';
import {issueStatus,publicNumber} from './issue-reads.mjs';

export const homeIssueLimit=100;

// Email addresses can be unverified, and a project administrator can type any address into a new
// account. A matching address alone therefore never reveals another project: every account listed
// here also has to prove itself with its own live browser session, as the workspace switcher requires.
export async function personalHome({db,sql,user,hashes,today,now,defaultWorkspace}) {
  const {results:accounts}=await sql(`SELECT u.id,u.role,COALESCE(w.current_code,w.code) AS code,w.name,
      a.project_type AS projectType,a.resolution_label AS resolutionLabel
    FROM json_each(?1) c CROSS JOIN sessions s ON s.token=c.value
    CROSS JOIN users u ON u.id=s.user_id
    JOIN workspaces w ON w.code=u.workspace
    LEFT JOIN workspace_lifecycle l ON l.workspace=w.code
    LEFT JOIN workspace_work_areas a ON a.workspace=w.code
    WHERE s.kind='browser' AND s.expires>?2 AND u.blocked=0 AND u.pending=0
      AND l.delete_at IS NULL AND u.email=?3 COLLATE NOCASE
      AND (c.key='it_account_'||u.id OR (
        c.key=CASE WHEN u.workspace=?4 THEN 'it_session' ELSE 'it_session_'||u.workspace END
        AND json_extract(?1,'$.it_account_'||u.id) IS NULL))
    ORDER BY w.name COLLATE NOCASE,w.code`,JSON.stringify(hashes),now,user.email,defaultWorkspace).all();
  // Each account belongs to one project, so its ID also limits the issues to that project.
  const ids=JSON.stringify(accounts.map(account=>account.id));
  const mine=`FROM json_each(?1) mine CROSS JOIN users u ON u.id=mine.value
    CROSS JOIN issues i ON i.workspace=u.workspace AND i.id IN (
      SELECT id FROM issues WHERE assignee_id=u.id UNION SELECT id FROM issues WHERE reporter_id=u.id)
    WHERE i.status NOT IN ('Fixed','Closed')`;
  const [{results:counts},{results:issues}]=await db.batch([
    sql(`SELECT u.id,count(*) AS open,count(CASE WHEN i.due_date<>'' AND i.due_date<?2 THEN 1 END) AS overdue
      ${mine} GROUP BY u.id`,ids,today),
    sql(`SELECT ${publicNumber} AS number,i.title,i.priority,${issueStatus} AS status,i.due_date,i.due_time,
      u.id AS account,i.assignee_id IS u.id AS assigned,i.reporter_id=u.id AS reported
      ${mine} ORDER BY COALESCE(i.due_date,'')='',i.due_date,COALESCE(i.due_time,''),i.updated DESC,i.id DESC LIMIT ?2`,ids,homeIssueLimit),
  ]);
  const totals=new Map(counts.map(row=>[row.id,row]));
  return {
    projects:accounts.map(({role,...account})=>({...account,admin:isWorkspaceAdmin({role}),
      open:totals.get(account.id)?.open??0,overdue:totals.get(account.id)?.overdue??0})),
    issues:issues.map(issue=>({...issue,assigned:issue.assigned===1,reported:issue.reported===1})),
    total:counts.reduce((sum,row)=>sum+row.open,0),
  };
}

// The list goes only to the mailbox itself, so it may name projects this browser has not signed in to.
export async function projectLinks({sql,email,origin}) {
  const {results}=await sql(`SELECT COALESCE(w.current_code,w.code) AS code,w.name
    FROM workspaces w CROSS JOIN users u ON u.workspace=w.code AND u.email=? COLLATE NOCASE
    LEFT JOIN workspace_lifecycle l ON l.workspace=w.code
    WHERE u.blocked=0 AND u.pending=0 AND l.delete_at IS NULL
    ORDER BY w.name COLLATE NOCASE,w.code`,email).all();
  return {to:[email],subject:'Your issue tracker projects',
    text:['You asked for the projects that use this email address. Sign in to each one with its own password, and it appears on your home page in that browser.',
      ...results.map(({code,name})=>`${name} (${code})\n${new URL('/projects/'+code+'/login',origin).href}`),
      'If you did not ask for this list, you can ignore this email.'].join('\n\n')};
}
