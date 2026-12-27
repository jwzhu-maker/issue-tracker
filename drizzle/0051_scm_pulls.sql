CREATE TABLE `scm_links` (
	`issue` integer NOT NULL,
	`pull` integer NOT NULL,
	`code` text NOT NULL,
	PRIMARY KEY(`issue`, `pull`, `code`),
	FOREIGN KEY (`issue`) REFERENCES `issues`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`pull`) REFERENCES `scm_pulls`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `scm_reverse` ON `scm_links` (`pull`);--> statement-breakpoint
CREATE TABLE `scm_pulls` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`workspace` text NOT NULL,
	`lifecycle` integer NOT NULL,
	`binding` text NOT NULL,
	`external` text NOT NULL,
	`snapshot` text,
	`verified` integer,
	`due` integer NOT NULL,
	`lease` text,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`code`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `scm_identity` ON `scm_pulls` (`lifecycle`,`binding`,`external`);--> statement-breakpoint
CREATE INDEX `scm_due` ON `scm_pulls` (`due`);