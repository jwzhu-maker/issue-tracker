-- Preserve existing messages as top-level comments. Keep foreign keys enabled
-- throughout the rebuild so replies cannot cross page or visibility boundaries.
CREATE TABLE `__new_knowledge_comments` (
	`page_id` text NOT NULL,
	`visibility` text NOT NULL,
	`id` text NOT NULL,
	`parent_id` text,
	`author_id` integer NOT NULL,
	`created` integer NOT NULL,
	`version` integer NOT NULL,
	`comment` text,
	`anchor` text,
	PRIMARY KEY(`page_id`, `visibility`, `id`),
	FOREIGN KEY (`page_id`) REFERENCES `knowledge_pages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`page_id`,`visibility`,`parent_id`) REFERENCES `__new_knowledge_comments`(`page_id`,`visibility`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_knowledge_comments`(rowid, page_id, visibility, id, author_id, created, version, comment, anchor)
SELECT rowid, page_id, visibility, id, author_id, created, version, comment, anchor FROM `knowledge_comments`;--> statement-breakpoint
DROP TABLE `knowledge_comments`;--> statement-breakpoint
ALTER TABLE `__new_knowledge_comments` RENAME TO `knowledge_comments`;--> statement-breakpoint
CREATE INDEX `knowledge_discussion` ON `knowledge_comments` (`page_id`,`visibility`,`parent_id`,`created`,`id`);--> statement-breakpoint
CREATE INDEX `knowledge_comment_count` ON `knowledge_comments` (`page_id`,`visibility`) WHERE comment IS NOT NULL;--> statement-breakpoint
CREATE INDEX `knowledge_comment_author` ON `knowledge_comments` (`author_id`);
