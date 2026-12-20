CREATE TABLE `digest_schedule` (
	`job` text PRIMARY KEY NOT NULL,
	`slot` integer NOT NULL,
	`source` text NOT NULL,
	`finished_at` integer
);
