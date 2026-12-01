ALTER TABLE `issues` ADD `request_hash` text;
--> statement-breakpoint
CREATE TABLE `pending_uploads` (
  `id` text PRIMARY KEY NOT NULL,
  `workspace` text NOT NULL REFERENCES `workspaces`(`code`) ON DELETE restrict,
  `expires` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `pending_uploads_expiry` ON `pending_uploads` (`expires`);
--> statement-breakpoint
CREATE INDEX `pending_uploads_workspace` ON `pending_uploads` (`workspace`);
--> statement-breakpoint
CREATE TABLE `attachment_scan` (
  `id` integer PRIMARY KEY NOT NULL,
  `cursor` text NOT NULL DEFAULT '',
  `next_at` integer NOT NULL DEFAULT 0
);
--> statement-breakpoint
INSERT INTO attachment_scan(id) VALUES(1);
--> statement-breakpoint
CREATE TRIGGER finish_attachment_upload AFTER INSERT ON files
BEGIN
  DELETE FROM pending_uploads WHERE id=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER queue_attachment_deletion AFTER DELETE ON files
BEGIN
  INSERT INTO pending_uploads(id,workspace,expires)
    SELECT OLD.id,workspace,0 FROM issues WHERE id=OLD.issue_id;
END;
