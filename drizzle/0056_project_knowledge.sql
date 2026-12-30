CREATE TABLE `knowledge_history` (
	`page_id` text NOT NULL,
	`version` integer NOT NULL,
	`title` text NOT NULL,
	`folder` text NOT NULL,
	`kind` text NOT NULL,
	`body` text NOT NULL,
	`archived` integer NOT NULL,
	`editor_id` integer NOT NULL,
	`updated` integer NOT NULL,
	PRIMARY KEY(`page_id`, `version`),
	FOREIGN KEY (`page_id`) REFERENCES `knowledge_pages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`editor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `knowledge_history_editor` ON `knowledge_history` (`editor_id`);--> statement-breakpoint
CREATE TABLE `knowledge_links` (
	`page_id` text NOT NULL,
	`issue_id` integer NOT NULL,
	`source` integer NOT NULL,
	PRIMARY KEY(`page_id`, `issue_id`, `source`),
	FOREIGN KEY (`page_id`) REFERENCES `knowledge_pages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`issue_id`) REFERENCES `issues`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `knowledge_issue` ON `knowledge_links` (`issue_id`,`source`);--> statement-breakpoint
CREATE TABLE `knowledge_pages` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	`author_id` integer NOT NULL,
	`created` integer NOT NULL,
	`version` integer NOT NULL,
	`title` text NOT NULL,
	`folder` text NOT NULL,
	`kind` text NOT NULL,
	`body` text NOT NULL,
	`archived` integer NOT NULL,
	`editor_id` integer NOT NULL,
	`updated` integer NOT NULL,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`code`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`editor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `knowledge_recent` ON `knowledge_pages` (`workspace`,`archived`,`updated`,`id`);--> statement-breakpoint
CREATE INDEX `knowledge_folders` ON `knowledge_pages` (`workspace`,`archived`,`folder`);--> statement-breakpoint
CREATE INDEX `knowledge_author` ON `knowledge_pages` (`author_id`);--> statement-breakpoint
CREATE INDEX `knowledge_editor` ON `knowledge_pages` (`editor_id`);
--> statement-breakpoint
-- A page update, its history and the new outgoing links commit as one unit.
CREATE TRIGGER knowledge_revision BEFORE UPDATE ON knowledge_pages
BEGIN
  INSERT INTO knowledge_history(page_id,version,title,folder,kind,body,archived,editor_id,updated)
    VALUES(OLD.id,OLD.version,OLD.title,OLD.folder,OLD.kind,OLD.body,OLD.archived,OLD.editor_id,OLD.updated);
  DELETE FROM knowledge_history WHERE page_id=OLD.id AND version<NEW.version-20;
  DELETE FROM knowledge_links WHERE page_id=OLD.id AND source=-1;
END;
--> statement-breakpoint
-- Only the current text contributes backlinks. Revisions remain readable without
-- resurrecting old mentions or revealing a deleted comment through the library.
CREATE TRIGGER knowledge_description AFTER UPDATE OF description ON issues
WHEN OLD.description IS NOT NEW.description
BEGIN
  DELETE FROM knowledge_links WHERE issue_id=NEW.id AND source=0;
END;
--> statement-breakpoint
CREATE TRIGGER knowledge_comment AFTER INSERT ON events
WHEN NEW.kind IN ('comment-edit','comment-delete')
BEGIN
  DELETE FROM knowledge_links WHERE issue_id=NEW.issue_id AND source=NEW.comment_version;
END;
