CREATE TABLE `knowledge_shares` (
	`token` text PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	`page_id` text,
	`created_by` integer NOT NULL,
	`created` integer NOT NULL,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`code`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`page_id`) REFERENCES `knowledge_pages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `knowledge_shared_page` ON `knowledge_shares` (`page_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `knowledge_shared_library` ON `knowledge_shares` (`workspace`) WHERE page_id IS NULL;--> statement-breakpoint
CREATE INDEX `knowledge_shared_workspace` ON `knowledge_shares` (`workspace`);--> statement-breakpoint
CREATE INDEX `knowledge_shared_creator` ON `knowledge_shares` (`created_by`);
--> statement-breakpoint
-- Restoring a page, project or account must not reactivate a distributed URL.
CREATE TRIGGER knowledge_share_archive AFTER UPDATE OF archived ON knowledge_pages
WHEN NEW.archived=1 BEGIN
  DELETE FROM knowledge_shares WHERE page_id=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER knowledge_share_project AFTER UPDATE OF delete_at ON workspace_lifecycle
WHEN NEW.delete_at IS NOT NULL BEGIN
  DELETE FROM knowledge_shares WHERE workspace=NEW.workspace;
END;
--> statement-breakpoint
CREATE TRIGGER knowledge_share_inactive AFTER UPDATE OF blocked, pending ON users
WHEN NEW.blocked!=0 OR NEW.pending!=0 BEGIN
  DELETE FROM knowledge_shares WHERE created_by=NEW.id;
END;
