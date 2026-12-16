ALTER TABLE `issues` ADD `feedback_retry_at` integer;--> statement-breakpoint
ALTER TABLE `issues` ADD `feedback_started` integer;--> statement-breakpoint
ALTER TABLE `issues` ADD `feedback_uncertain` integer;--> statement-breakpoint
CREATE INDEX `feedback_delivery` ON `issues` (`feedback_retry_at`) WHERE feedback_retry_at > 0;
--> statement-breakpoint
-- NULL waits for a fix, a positive timestamp queues delivery, and zero is final.
-- Closing after verification preserves pending mail. Deletion and reopening cancel it.
CREATE TRIGGER queue_feedback_email AFTER INSERT ON events
WHEN NEW.kind IN ('status','deletion') AND NEW.version>1
BEGIN
  UPDATE issues SET feedback_started=CASE
    WHEN NEW.status='Fixed' AND feedback_retry_at IS NULL AND feedback_uncertain IS NULL THEN NULL
    ELSE feedback_started END,
    feedback_retry_at=CASE
    WHEN NEW.kind='deletion' OR NEW.status NOT IN ('Fixed','Closed') THEN NULL
    WHEN NEW.status='Fixed' THEN coalesce(feedback_retry_at,NEW.created)
    ELSE feedback_retry_at END
  WHERE id=NEW.issue_id AND workspace='uat' AND feedback_contact IS NOT NULL
    AND feedback_retry_at IS NOT 0;
END;
