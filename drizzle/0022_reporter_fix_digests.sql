CREATE TABLE `reporter_fix_days` (
	`reporter_id` integer NOT NULL,
	`day` text NOT NULL,
	`fixed_count` integer NOT NULL,
	`seen_count` integer DEFAULT 0 NOT NULL,
	`retry_at` integer,
	PRIMARY KEY(`reporter_id`, `day`),
	FOREIGN KEY (`reporter_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `reporter_fix_days_retry` ON `reporter_fix_days` (`retry_at`);--> statement-breakpoint
ALTER TABLE `workspace_limits` ADD `reporter_digest_hour` integer DEFAULT -1 NOT NULL;
--> statement-breakpoint
-- Preserve yesterday's and today's sign-in counts without queuing any rollout mail.
INSERT INTO reporter_fix_days(reporter_id,day,fixed_count)
SELECT i.reporter_id,date(e.created/1000,'unixepoch') AS fix_day,COUNT(DISTINCT i.id)
FROM events e JOIN issues i ON i.id=e.issue_id
WHERE e.kind='status' AND e.status='Fixed' AND e.created>=unixepoch('now','start of day','-1 day')*1000
GROUP BY i.reporter_id,fix_day;
--> statement-breakpoint
CREATE TRIGGER record_reporter_fix AFTER INSERT ON events
WHEN NEW.kind='status' AND NEW.status='Fixed' AND NOT EXISTS (
  SELECT 1 FROM events e WHERE e.issue_id=NEW.issue_id AND e.id<>NEW.id
    AND e.status='Fixed' AND e.kind='status' AND date(e.created/1000,'unixepoch')=date(NEW.created/1000,'unixepoch')
)
BEGIN
  INSERT INTO reporter_fix_days(reporter_id,day,fixed_count,retry_at)
  SELECT i.reporter_id,date(NEW.created/1000,'unixepoch'),1,
    CASE WHEN coalesce(s.reporter_digest_hour,-1)>=0 THEN unixepoch(NEW.created/1000,'unixepoch','start of day','+1 day')*1000 END
  FROM issues i LEFT JOIN workspace_limits s ON s.workspace=i.workspace WHERE i.id=NEW.issue_id
  -- Once a bucket is created without email or cancelled, never arm it retroactively.
  ON CONFLICT(reporter_id,day) DO UPDATE SET fixed_count=fixed_count+1;
END;
