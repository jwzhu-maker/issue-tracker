-- The built-in project has lifecycle 0. Abort before making changes if
-- issue-tracker is occupied by a different project or the owner is missing.
CREATE TABLE owner_key_guard (ok INTEGER NOT NULL CHECK (ok=1));
--> statement-breakpoint
INSERT INTO owner_key_guard SELECT
  EXISTS (SELECT 1 FROM workspaces WHERE code='uat' AND created=0)
  AND EXISTS (SELECT 1 FROM workspace_codes WHERE code='uat' AND workspace='uat')
  AND NOT EXISTS (SELECT 1 FROM workspaces WHERE code='issue-tracker')
  AND NOT EXISTS (SELECT 1 FROM workspace_codes WHERE code='issue-tracker' AND workspace<>'uat')
  AND NOT EXISTS (SELECT 1 FROM workspace_lifecycle WHERE workspace='uat')
  AND NOT EXISTS (SELECT 1 FROM users WHERE workspace='issue-tracker')
  AND NOT EXISTS (SELECT 1 FROM issues WHERE workspace='issue-tracker');
--> statement-breakpoint
DROP TABLE owner_key_guard;
--> statement-breakpoint
-- Copy the parent before moving children so foreign keys remain valid.
DROP TRIGGER initialize_project_lifecycle;
--> statement-breakpoint
CREATE TRIGGER initialize_project_lifecycle AFTER INSERT ON workspaces WHEN NEW.code<>'issue-tracker'
BEGIN
  INSERT INTO workspace_lifecycle(workspace,activity_at,check_at)
  VALUES(NEW.code,NEW.created,round(unixepoch(NEW.created/1000.0,'unixepoch','+3 months','floor','-14 days','subsec')*1000));
END;
--> statement-breakpoint
DELETE FROM workspace_codes WHERE code='issue-tracker' AND workspace='uat';
--> statement-breakpoint
INSERT INTO workspaces(code,name,created,current_code,issue_revision)
  SELECT 'issue-tracker',name,created,coalesce(current_code,'issue-tracker'),issue_revision
  FROM workspaces WHERE code='uat';
--> statement-breakpoint
-- This is a key change, not an edit to a knowledge page.
DROP TRIGGER knowledge_revision;
--> statement-breakpoint
DROP TRIGGER prune_knowledge_files;
--> statement-breakpoint
UPDATE knowledge_pages SET workspace='issue-tracker' WHERE workspace='uat';
--> statement-breakpoint
UPDATE knowledge_shares SET workspace='issue-tracker' WHERE workspace='uat';
--> statement-breakpoint
UPDATE workspace_codes SET workspace='issue-tracker' WHERE workspace='uat';
--> statement-breakpoint
UPDATE workspace_limits SET workspace='issue-tracker' WHERE workspace='uat';
--> statement-breakpoint
UPDATE workspace_work_areas SET workspace='issue-tracker' WHERE workspace='uat';
--> statement-breakpoint
UPDATE workspace_verifications SET workspace='issue-tracker' WHERE workspace='uat';
--> statement-breakpoint
UPDATE project_reviews SET workspace='issue-tracker' WHERE workspace='uat';
--> statement-breakpoint
UPDATE project_export_runs SET workspace='issue-tracker' WHERE workspace='uat';
--> statement-breakpoint
UPDATE pending_uploads SET workspace='issue-tracker' WHERE workspace='uat';
--> statement-breakpoint
UPDATE admin_handovers SET workspace='issue-tracker' WHERE workspace='uat';
--> statement-breakpoint
-- Move grants and rules before accounts. The user transfer trigger must find no old grants.
UPDATE scm_connections SET workspace='issue-tracker' WHERE workspace='uat';
--> statement-breakpoint
UPDATE scm_pulls SET workspace='issue-tracker' WHERE workspace='uat';
--> statement-breakpoint
UPDATE scm_projects SET workspace='issue-tracker' WHERE workspace='uat';
--> statement-breakpoint
UPDATE scm_rules SET workspace='issue-tracker' WHERE workspace='uat';
--> statement-breakpoint
UPDATE scm_queue SET workspace='issue-tracker' WHERE workspace='uat';
--> statement-breakpoint
UPDATE scm_actions SET workspace='issue-tracker' WHERE workspace='uat';
--> statement-breakpoint
UPDATE scm_audit SET workspace='issue-tracker' WHERE workspace='uat';
--> statement-breakpoint
UPDATE issues SET workspace='issue-tracker' WHERE workspace='uat';
--> statement-breakpoint
UPDATE users SET workspace='issue-tracker' WHERE workspace='uat';
--> statement-breakpoint
DELETE FROM workspaces WHERE code='uat';
--> statement-breakpoint
CREATE TRIGGER knowledge_revision BEFORE UPDATE ON knowledge_pages
BEGIN
  INSERT INTO knowledge_history(page_id,version,title,folder,kind,body,archived,editor_id,updated,visibility)
    VALUES(OLD.id,OLD.version,OLD.title,OLD.folder,OLD.kind,OLD.body,OLD.archived,OLD.editor_id,OLD.updated,OLD.visibility);
  DELETE FROM knowledge_history WHERE page_id=OLD.id AND version<NEW.version-20;
  DELETE FROM knowledge_links WHERE page_id=OLD.id AND source=-1;
END;
--> statement-breakpoint
CREATE TRIGGER prune_knowledge_files AFTER UPDATE ON knowledge_pages
WHEN NEW.version>21
BEGIN
  DELETE FROM knowledge_files WHERE page_id=NEW.id
    AND instr(NEW.body,'](?attachment='||ref||')')=0
    AND NOT EXISTS (SELECT 1 FROM knowledge_history h WHERE h.page_id=NEW.id
      AND h.version>=knowledge_files.version AND instr(h.body,'](?attachment='||knowledge_files.ref||')')>0);
END;
--> statement-breakpoint
DROP TRIGGER queue_feedback_email;
--> statement-breakpoint
CREATE TRIGGER queue_feedback_email AFTER INSERT ON events
WHEN NEW.kind IN ('status','deletion') AND NEW.version>1
BEGIN
  UPDATE issues SET feedback_started=CASE
    WHEN NEW.status='Fixed' AND feedback_retry_at IS NULL AND feedback_uncertain IS NULL THEN NULL
    ELSE feedback_started END,
    feedback_retry_at=CASE
    WHEN NEW.kind='deletion' OR NEW.status NOT IN ('Fixed','Closed') THEN NULL
    WHEN NEW.status='Fixed' THEN coalesce(feedback_retry_at,NEW.created)
    ELSE feedback_retry_at END
  WHERE id=NEW.issue_id AND workspace='issue-tracker' AND feedback_contact IS NOT NULL
    AND feedback_retry_at IS NOT 0;
END;
--> statement-breakpoint
-- The original SQLite column defaults predate the directory. Keep old
-- insert clients compatible without rebuilding the two referenced tables.
CREATE TRIGGER normalize_owner_member AFTER INSERT ON users WHEN NEW.workspace='uat'
BEGIN
  UPDATE users SET workspace='issue-tracker' WHERE id=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER normalize_owner_issue AFTER INSERT ON issues WHEN NEW.workspace='uat'
BEGIN
  UPDATE issues SET workspace='issue-tracker' WHERE id=NEW.id;
END;
--> statement-breakpoint
-- One-time owner authorization for the existing suggestion. Pin the reviewed
-- revisions and timestamps. New installs and other projects get no automation.
-- Re-read disclosure because the administrator approved it after the preview.
CREATE TABLE owner_merge_activation (
  rule INTEGER PRIMARY KEY, actor INTEGER NOT NULL, connection TEXT NOT NULL,
  consent TEXT NOT NULL, stamp INTEGER NOT NULL
);
--> statement-breakpoint
INSERT INTO owner_merge_activation
SELECT r.id,r.actor,c.id,b.consent,cast(unixepoch('subsec')*1000 AS integer)
FROM scm_rules r
JOIN scm_projects s ON s.workspace=r.workspace
JOIN users u ON u.id=r.actor AND u.workspace=r.workspace
JOIN scm_connections c ON c.workspace=r.workspace AND c.id=json_extract(r.config,'$.repositories[0]')
JOIN scm_policies b ON b.connection=c.id AND b.actor=u.id
JOIN workspace_work_areas w ON w.workspace=r.workspace
WHERE r.workspace='issue-tracker' AND r.id=1 AND r.mode='suggest' AND r.revision=1 AND r.changed=1798824386304
  AND s.revision=2 AND s.writes=0 AND s.changed=1798824108447
  AND u.role='admin' AND u.pending=0 AND u.blocked=0 AND c.creator=u.id
  AND c.state='active' AND c.provider='github' AND c.path='jwzhu-maker/issue-tracker' AND c.lifecycle=0
  AND c.created=1798793302483 AND c.revision=12 AND c.epoch=4
  AND c.verified>unixepoch('subsec')*1000-86400000 AND u.id IN (SELECT value FROM json_each(c.readers))
  AND b.disclose=1 AND b.created=1798824421248 AND w.statuses IS NULL AND w.handoff_rule=1
  AND json_extract(r.config,'$.name')='auto-update-issue-status'
  AND json_array_length(r.config,'$.repositories')=1
  AND json_extract(r.config,'$.branches')='["main"]' AND json_extract(r.config,'$.trigger')='merged'
  AND json_extract(r.config,'$.target')='Fixed' AND json_extract(r.config,'$.approvals')=0
  AND json_extract(r.config,'$.checks')=1 AND json_extract(r.config,'$.from')='[]'
  AND json_extract(r.config,'$.areas')='[]' AND json_extract(r.config,'$.exclude')='[]'
  AND NOT EXISTS (SELECT 1 FROM scm_rules other WHERE other.workspace=r.workspace AND other.mode='automatic');
--> statement-breakpoint
UPDATE scm_projects SET revision=revision+1,writes=1,changed=(SELECT stamp FROM owner_merge_activation)
WHERE workspace='issue-tracker' AND EXISTS (SELECT 1 FROM owner_merge_activation);
--> statement-breakpoint
DELETE FROM scm_queue WHERE workspace='issue-tracker' AND EXISTS (SELECT 1 FROM owner_merge_activation);
--> statement-breakpoint
UPDATE scm_rules SET mode='automatic',revision=revision+1,changed=(SELECT stamp FROM owner_merge_activation),
  config=json_set(config,'$.checks',json('false'),'$.anyAssignee',json('true'),
    '$.note','The fix was merged into main.',
    '$.consents',json_object((SELECT connection FROM owner_merge_activation),(SELECT consent FROM owner_merge_activation)))
WHERE id IN (SELECT rule FROM owner_merge_activation);
--> statement-breakpoint
INSERT INTO scm_actions(workspace,actor,scope,action,revision,rule,created)
  SELECT 'issue-tracker',actor,'[]','enable',3,NULL,stamp FROM owner_merge_activation
  UNION ALL SELECT 'issue-tracker',actor,json_array(connection),'automatic',2,rule,stamp FROM owner_merge_activation;
--> statement-breakpoint
DROP TABLE owner_merge_activation;
