ALTER TABLE `users` ADD `verification_hash` text;--> statement-breakpoint
ALTER TABLE `workspace_limits` ADD `require_reporter_verification` integer DEFAULT 1 NOT NULL;