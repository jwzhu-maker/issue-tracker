DROP INDEX `pending_thumbnails`;--> statement-breakpoint
ALTER TABLE `file_thumbnails` ADD `size_bytes` integer;--> statement-breakpoint
CREATE INDEX `pending_thumbnails` ON `file_thumbnails` (`retry_at`) WHERE size_bytes IS NULL OR preview IS NOT NULL;