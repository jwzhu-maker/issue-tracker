CREATE INDEX `events_actor` ON `events` (`actor_id`);--> statement-breakpoint
CREATE INDEX `issues_reporter` ON `issues` (`reporter_id`);--> statement-breakpoint
CREATE INDEX `issues_assignee` ON `issues` (`assignee_id`) WHERE assignee_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX `workspace_users_email_nocase` ON `users` (`workspace`,"email" COLLATE NOCASE);--> statement-breakpoint
CREATE INDEX `pending_request_expiry` ON `users` (`pending`,`created`) WHERE pending=1 OR pending=3;