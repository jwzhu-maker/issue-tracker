-- Retry only the approved suggestion skipped by 0063 because the owner
-- project already permits manual fixes by non-assignees. Keep its current
-- handoff setting intact. A changed rule or grant makes this a no-op.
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
  AND b.disclose=1 AND b.created=1798824421248 AND w.statuses IS NULL AND w.handoff_rule=0
  AND w.revision=6 AND w.project_type='Software engineering' AND w.resolution_label IS NULL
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
