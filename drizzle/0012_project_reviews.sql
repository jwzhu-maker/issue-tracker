CREATE TABLE `project_reviews` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`workspace` text NOT NULL,
	`fingerprint` text NOT NULL,
	`created` integer NOT NULL,
	`author` text NOT NULL,
	`context` text NOT NULL,
	`snapshot` text NOT NULL,
	`report` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `project_reviews_snapshot` ON `project_reviews` (`workspace`,`fingerprint`);--> statement-breakpoint
CREATE INDEX `project_reviews_history` ON `project_reviews` (`workspace`,`id`);