CREATE TABLE `admin_handovers` (
	`workspace` text PRIMARY KEY NOT NULL,
	`from_user` integer NOT NULL,
	`to_user` integer NOT NULL,
	`created` integer NOT NULL,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`code`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`from_user`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`to_user`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `admin_handovers_from` ON `admin_handovers` (`from_user`);--> statement-breakpoint
CREATE INDEX `admin_handovers_to` ON `admin_handovers` (`to_user`);--> statement-breakpoint
ALTER TABLE `users` ADD `first_admin` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `workspace_first_admin` ON `users` (`workspace`) WHERE first_admin=1;--> statement-breakpoint
-- Until now the first administrator was the lowest-numbered administrator account.
UPDATE users SET first_admin=1 WHERE id IN (SELECT MIN(id) FROM users WHERE role='admin' GROUP BY workspace);
