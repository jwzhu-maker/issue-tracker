CREATE TABLE `workspace_limits` (
	`workspace` text PRIMARY KEY NOT NULL,
	`storage_mib` integer,
	`video_mib` integer DEFAULT 20 NOT NULL
);

--> statement-breakpoint
-- D1 serializes writes. Check each insert inside the issue/event transaction so
-- simultaneous uploads or a settings change cannot overrun a workspace limit.
CREATE TRIGGER enforce_attachment_limits BEFORE INSERT ON files
BEGIN
  SELECT RAISE(ABORT, 'workspace storage quota exceeded')
  FROM workspace_limits l JOIN issues target ON target.workspace = l.workspace
  WHERE target.id = NEW.issue_id AND l.storage_mib IS NOT NULL
    AND NEW.size + (SELECT COALESCE(SUM(f.size),0) FROM files f
      JOIN issues i ON i.id = f.issue_id WHERE i.workspace = l.workspace) > l.storage_mib * 1048576;
  SELECT RAISE(ABORT, 'workspace video limit exceeded')
  FROM workspace_limits l JOIN issues target ON target.workspace = l.workspace
  WHERE target.id = NEW.issue_id AND NEW.type IN ('video/mp4','video/webm')
    AND NEW.size > l.video_mib * 1048576;
END;
