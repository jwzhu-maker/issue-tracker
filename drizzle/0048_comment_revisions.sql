ALTER TABLE `events` ADD `comment_version` integer;--> statement-breakpoint
CREATE INDEX `events_comment` ON `events` (`issue_id`,`comment_version`,`version`) WHERE comment_version IS NOT NULL;