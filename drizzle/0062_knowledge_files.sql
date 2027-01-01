CREATE TABLE `knowledge_files` (
	`id` text PRIMARY KEY NOT NULL,
	`page_id` text NOT NULL,
	`ref` text NOT NULL,
	`version` integer NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`size` integer NOT NULL,
	FOREIGN KEY (`page_id`) REFERENCES `knowledge_pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `knowledge_file_ref` ON `knowledge_files` (`page_id`,`ref`);
--> statement-breakpoint
CREATE VIEW workspace_attachments AS
  SELECT i.workspace,f.id,f.name,f.type,f.size FROM files f JOIN issues i ON i.id=f.issue_id
  UNION ALL
  SELECT p.workspace,f.id,f.name,f.type,f.size FROM knowledge_files f JOIN knowledge_pages p ON p.id=f.page_id;
--> statement-breakpoint
DROP TRIGGER enforce_attachment_limits;
--> statement-breakpoint
CREATE TRIGGER enforce_attachment_limits BEFORE INSERT ON files
BEGIN
  SELECT RAISE(ABORT, 'workspace storage quota exceeded')
  FROM workspace_limits l JOIN issues target ON target.workspace=l.workspace
  WHERE target.id=NEW.issue_id AND l.storage_mib IS NOT NULL
    AND NEW.size + (SELECT COALESCE(SUM(size),0) FROM workspace_attachments WHERE workspace=l.workspace) > l.storage_mib * 1048576;
  SELECT RAISE(ABORT, 'workspace video limit exceeded')
  FROM workspace_limits l JOIN issues target ON target.workspace=l.workspace
  WHERE target.id=NEW.issue_id AND NEW.type IN ('video/mp4','video/webm')
    AND NEW.size > l.video_mib * 1048576;
END;
--> statement-breakpoint
CREATE TRIGGER enforce_knowledge_limits BEFORE INSERT ON knowledge_files
BEGIN
  SELECT RAISE(ABORT, 'workspace storage quota exceeded')
  FROM workspace_limits l JOIN knowledge_pages p ON p.workspace=l.workspace
  WHERE p.id=NEW.page_id AND l.storage_mib IS NOT NULL
    AND NEW.size + (SELECT COALESCE(SUM(size),0) FROM workspace_attachments WHERE workspace=l.workspace) > l.storage_mib * 1048576;
  SELECT RAISE(ABORT, 'workspace video limit exceeded')
  FROM workspace_limits l JOIN knowledge_pages p ON p.workspace=l.workspace
  WHERE p.id=NEW.page_id AND NEW.type LIKE 'video/%' AND NEW.size > l.video_mib * 1048576;
END;
--> statement-breakpoint
CREATE TRIGGER finish_knowledge_upload AFTER INSERT ON knowledge_files
BEGIN
  DELETE FROM pending_uploads WHERE id=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER queue_knowledge_deletion AFTER DELETE ON knowledge_files
BEGIN
  INSERT INTO pending_uploads(id,workspace,expires)
    SELECT OLD.id,workspace,0 FROM knowledge_pages WHERE id=OLD.page_id;
END;
--> statement-breakpoint
-- The revision trigger has already rotated history. Retain a removed file
-- until the last version that referenced it expires.
CREATE TRIGGER prune_knowledge_files AFTER UPDATE ON knowledge_pages
WHEN NEW.version>21
BEGIN
  DELETE FROM knowledge_files WHERE page_id=NEW.id
    AND instr(NEW.body,'](?attachment='||ref||')')=0
    AND NOT EXISTS (SELECT 1 FROM knowledge_history h WHERE h.page_id=NEW.id
      AND h.version>=knowledge_files.version AND instr(h.body,'](?attachment='||knowledge_files.ref||')')>0);
END;
