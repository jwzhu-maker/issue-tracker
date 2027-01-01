CREATE TABLE `knowledge_notifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`recipient_id` integer NOT NULL,
	`page_id` text NOT NULL,
	`visibility` text NOT NULL,
	`comment_id` text NOT NULL,
	`read_at` integer,
	FOREIGN KEY (`recipient_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`page_id`,`visibility`,`comment_id`) REFERENCES `knowledge_comments`(`page_id`,`visibility`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `knowledge_notice_message` ON `knowledge_notifications` (`page_id`,`visibility`,`comment_id`);--> statement-breakpoint
CREATE INDEX `knowledge_notice_inbox` ON `knowledge_notifications` (`recipient_id`,`id`);--> statement-breakpoint
CREATE INDEX `knowledge_notice_unread` ON `knowledge_notifications` (`recipient_id`,`id`) WHERE read_at IS NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `knowledge_mail` integer;