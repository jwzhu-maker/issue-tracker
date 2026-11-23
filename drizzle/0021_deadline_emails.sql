CREATE TABLE `deadline_emails` (
	`user_id` integer NOT NULL,
	`deadline` text NOT NULL,
	`days` integer NOT NULL,
	`retry_at` integer,
	PRIMARY KEY(`user_id`, `deadline`, `days`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `deadline_emails_retry` ON `deadline_emails` (`retry_at`);--> statement-breakpoint
CREATE INDEX `workspace_limits_deadline` ON `workspace_limits` (`deadline`);