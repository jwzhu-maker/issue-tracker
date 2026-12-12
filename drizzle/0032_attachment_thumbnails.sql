CREATE TABLE `file_thumbnails` (
	`file_id` text PRIMARY KEY NOT NULL,
	`preview` blob,
	`retry_at` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `pending_thumbnails` ON `file_thumbnails` (`retry_at`) WHERE preview IS NULL;
--> statement-breakpoint
CREATE TRIGGER enqueue_image_thumbnail AFTER INSERT ON files
WHEN NEW.type IN ('image/png','image/jpeg','image/webp')
BEGIN
  INSERT INTO file_thumbnails(file_id) VALUES (NEW.id);
END;
--> statement-breakpoint
INSERT INTO file_thumbnails(file_id)
SELECT id FROM files WHERE type IN ('image/png','image/jpeg','image/webp');
