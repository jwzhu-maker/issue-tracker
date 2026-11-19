ALTER TABLE `workspace_limits` ADD `password_min_length` integer DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE `workspace_limits` ADD `password_require_upper` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `workspace_limits` ADD `password_require_lower` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `workspace_limits` ADD `password_require_number` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `workspace_limits` ADD `password_require_symbol` integer DEFAULT 0 NOT NULL;