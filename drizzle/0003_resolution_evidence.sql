ALTER TABLE `events` ADD `kind` text DEFAULT 'status' NOT NULL;--> statement-breakpoint
ALTER TABLE `files` ADD `event_version` integer DEFAULT 1 NOT NULL;