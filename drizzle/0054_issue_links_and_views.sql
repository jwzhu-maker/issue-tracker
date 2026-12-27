CREATE TABLE `issue_links` (
	`source` integer NOT NULL,
	`target` integer NOT NULL,
	`kind` text NOT NULL,
	PRIMARY KEY(`source`, `target`),
	FOREIGN KEY (`source`) REFERENCES `issues`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target`) REFERENCES `issues`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `issue_links_target` ON `issue_links` (`target`);--> statement-breakpoint
CREATE TABLE `issue_views` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`view` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `issue_views_name` ON `issue_views` (`user_id`,"name" COLLATE NOCASE);