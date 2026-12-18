ALTER TABLE `workspaces` ADD `issue_revision` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
-- Issue numbers cover new reports. Count committed edits independently of request start times.
CREATE TRIGGER record_issue_revision AFTER UPDATE OF version ON issues
WHEN NEW.version <> OLD.version
BEGIN
  UPDATE workspaces SET issue_revision=issue_revision+1 WHERE code=NEW.workspace;
END;
