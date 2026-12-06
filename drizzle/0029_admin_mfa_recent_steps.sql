ALTER TABLE `admin_mfa` ADD `recent_steps` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE `admin_mfa` SET `recent_steps` = 3;
