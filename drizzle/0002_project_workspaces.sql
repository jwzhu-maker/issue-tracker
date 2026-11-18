CREATE TABLE `workspaces` (
	`code` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created` integer NOT NULL
);
--> statement-breakpoint
DROP INDEX `users_name`;--> statement-breakpoint
DROP INDEX `users_email`;--> statement-breakpoint
ALTER TABLE `users` ADD `workspace` text DEFAULT 'uat' NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `pending` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `workspace_users_name` ON `users` (`workspace`,"name" COLLATE NOCASE);--> statement-breakpoint
CREATE UNIQUE INDEX `workspace_users_email` ON `users` (`workspace`,`email`);--> statement-breakpoint
ALTER TABLE `issues` ADD `workspace` text DEFAULT 'uat' NOT NULL;--> statement-breakpoint
ALTER TABLE `issues` ADD `number` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `workspace_issue_number` ON `issues` (`workspace`,`number`);