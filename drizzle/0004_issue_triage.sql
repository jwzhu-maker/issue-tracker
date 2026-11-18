ALTER TABLE `issues` ADD `assignee_id` integer REFERENCES users(id);--> statement-breakpoint
UPDATE `issues` SET `number`=`id` WHERE `number` IS NULL;--> statement-breakpoint
CREATE INDEX `attempts_expiry` ON `attempts` (`expires`);--> statement-breakpoint
CREATE INDEX `events_issue` ON `events` (`issue_id`,`version`);--> statement-breakpoint
CREATE INDEX `files_issue` ON `files` (`issue_id`);--> statement-breakpoint
CREATE INDEX `sessions_expiry` ON `sessions` (`expires`);--> statement-breakpoint
CREATE INDEX `sessions_user` ON `sessions` (`user_id`);