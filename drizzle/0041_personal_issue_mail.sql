ALTER TABLE `issues` ADD `assigned_at` integer;--> statement-breakpoint
ALTER TABLE `users` ADD `issue_mail` text;--> statement-breakpoint
ALTER TABLE `users` ADD `digest_zone` text DEFAULT 'UTC' NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `digest_hour` integer DEFAULT 9 NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `digest_day` text;--> statement-breakpoint
ALTER TABLE `users` ADD `digest_retry` integer DEFAULT 0 NOT NULL;