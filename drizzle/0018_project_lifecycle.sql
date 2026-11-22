CREATE TABLE `workspace_lifecycle` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`workspace` text NOT NULL,
	`activity_at` integer NOT NULL,
	`check_at` integer NOT NULL,
	`warned_at` integer,
	`delete_at` integer,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`code`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `workspace_lifecycle_workspace` ON `workspace_lifecycle` (`workspace`);--> statement-breakpoint
CREATE INDEX `workspace_lifecycle_due` ON `workspace_lifecycle` (`check_at`);
--> statement-breakpoint
-- Existing projects have no trustworthy last-login history. Give them a full window.
INSERT INTO workspace_lifecycle(workspace,activity_at,check_at)
SELECT code,round(unixepoch('subsec')*1000),round(unixepoch('now','+3 months','floor','-14 days','subsec')*1000)
FROM workspaces WHERE code<>'uat';
--> statement-breakpoint
CREATE TRIGGER initialize_project_lifecycle AFTER INSERT ON workspaces WHEN NEW.code<>'uat'
BEGIN
  INSERT INTO workspace_lifecycle(workspace,activity_at,check_at)
  VALUES(NEW.code,NEW.created,round(unixepoch(NEW.created/1000.0,'unixepoch','+3 months','floor','-14 days','subsec')*1000));
END;
--> statement-breakpoint
-- Issuing a browser or API sign-in session and resetting inactivity are one transaction.
CREATE TRIGGER record_project_login AFTER INSERT ON sessions
BEGIN
  SELECT RAISE(ABORT,'project is archived') FROM workspace_lifecycle l JOIN users u ON u.workspace=l.workspace
    WHERE u.id=NEW.user_id AND l.delete_at IS NOT NULL
      AND (u.role NOT IN ('admin','project-admin','sub-admin') OR l.delete_at<=unixepoch('subsec')*1000);
  UPDATE workspace_lifecycle SET activity_at=round(unixepoch('subsec')*1000),warned_at=NULL,
    check_at=round(unixepoch('now','+3 months','floor','-14 days','subsec')*1000)
    WHERE workspace=(SELECT workspace FROM users WHERE id=NEW.user_id) AND delete_at IS NULL;
END;
--> statement-breakpoint
CREATE TRIGGER revoke_archived_member_access AFTER UPDATE OF delete_at ON workspace_lifecycle
WHEN OLD.delete_at IS NULL AND NEW.delete_at IS NOT NULL
BEGIN
  DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE workspace=NEW.workspace AND role NOT IN ('admin','project-admin','sub-admin'));
  DELETE FROM api_tokens WHERE user_id IN (SELECT id FROM users WHERE workspace=NEW.workspace AND role NOT IN ('admin','project-admin','sub-admin'));
END;
