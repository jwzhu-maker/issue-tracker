CREATE TABLE `workspace_work_areas` (
	`workspace` text PRIMARY KEY NOT NULL,
	`project_type` text NOT NULL,
	`work_areas` text,
	`revision` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE `workspace_verifications` ADD `project_type` text DEFAULT 'Software engineering' NOT NULL;