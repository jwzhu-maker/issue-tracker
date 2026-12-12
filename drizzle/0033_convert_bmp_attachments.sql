ALTER TABLE `files` ADD `bmp_scan_at` integer DEFAULT 0;--> statement-breakpoint
ALTER TABLE `files` ADD `bmp_source_id` text;--> statement-breakpoint
CREATE INDEX `files_bmp_scan` ON `files` (`bmp_scan_at`) WHERE bmp_scan_at IS NOT NULL AND type NOT IN ('image/jpeg','image/png','image/webp','video/mp4','video/webm');--> statement-breakpoint
CREATE UNIQUE INDEX `files_bmp_source` ON `files` (`bmp_source_id`) WHERE bmp_source_id IS NOT NULL;