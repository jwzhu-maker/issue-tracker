CREATE TABLE `knowledge_comments` (
	`page_id` text NOT NULL,
	`visibility` text NOT NULL,
	`id` text NOT NULL,
	`author_id` integer NOT NULL,
	`created` integer NOT NULL,
	`version` integer NOT NULL,
	`comment` text NOT NULL,
	`anchor` text,
	PRIMARY KEY(`page_id`, `visibility`, `id`),
	FOREIGN KEY (`page_id`) REFERENCES `knowledge_pages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `knowledge_discussion` ON `knowledge_comments` (`page_id`,`visibility`,`created`,`id`);--> statement-breakpoint
CREATE INDEX `knowledge_comment_author` ON `knowledge_comments` (`author_id`);--> statement-breakpoint
CREATE TABLE `knowledge_labels` (
	`page_id` text NOT NULL,
	`visibility` text NOT NULL,
	`key` text NOT NULL,
	`label` text NOT NULL,
	PRIMARY KEY(`page_id`, `visibility`, `key`),
	FOREIGN KEY (`page_id`) REFERENCES `knowledge_pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `knowledge_reactions` (
	`page_id` text NOT NULL,
	`visibility` text NOT NULL,
	`reaction` text NOT NULL,
	`user_id` integer NOT NULL,
	PRIMARY KEY(`page_id`, `visibility`, `reaction`, `user_id`),
	FOREIGN KEY (`page_id`) REFERENCES `knowledge_pages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `knowledge_reactor` ON `knowledge_reactions` (`user_id`);--> statement-breakpoint
CREATE TABLE `knowledge_readers` (
	`page_id` text NOT NULL,
	`visibility` text NOT NULL,
	`user_id` integer NOT NULL,
	`read_version` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`page_id`, `visibility`, `user_id`),
	FOREIGN KEY (`page_id`) REFERENCES `knowledge_pages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `knowledge_reader` ON `knowledge_readers` (`user_id`);