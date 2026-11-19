CREATE TABLE `workspace_verifications` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `workspace_verifications_expiry` ON `workspace_verifications` (`expires`);--> statement-breakpoint
ALTER TABLE `workspace_limits` ADD `issue_limit` integer;
--> statement-breakpoint
CREATE TRIGGER enforce_workspace_issue_limit BEFORE INSERT ON issues
WHEN EXISTS (
  SELECT 1 FROM workspace_limits
  WHERE workspace = NEW.workspace AND issue_limit IS NOT NULL
    AND (SELECT COUNT(*) FROM issues WHERE workspace = NEW.workspace) >= issue_limit
)
BEGIN
  SELECT RAISE(ABORT, 'workspace issue limit reached');
END;
