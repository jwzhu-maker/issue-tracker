-- Members who chose personal issue emails get fix counts in their own digest, never the project
-- fix-count email. Release rows that were armed for them so the delivery job stops rescanning them.
UPDATE reporter_fix_days SET retry_at=NULL WHERE retry_at IS NOT NULL
  AND reporter_id IN (SELECT id FROM users WHERE issue_mail IS NOT NULL);
--> statement-breakpoint
DROP TRIGGER record_reporter_fix;
--> statement-breakpoint
CREATE TRIGGER record_reporter_fix AFTER INSERT ON events
WHEN NEW.kind='status' AND NEW.status='Fixed' AND NOT EXISTS (
  SELECT 1 FROM events e WHERE e.issue_id=NEW.issue_id AND e.id<>NEW.id
    AND e.status='Fixed' AND e.kind='status' AND date(e.created/1000,'unixepoch')=date(NEW.created/1000,'unixepoch')
)
BEGIN
  INSERT INTO reporter_fix_days(reporter_id,day,fixed_count,retry_at)
  SELECT i.reporter_id,date(NEW.created/1000,'unixepoch'),1,
    CASE WHEN coalesce(s.reporter_digest_hour,-1)>=0 AND u.issue_mail IS NULL
      THEN unixepoch(NEW.created/1000,'unixepoch','start of day','+1 day')*1000 END
  FROM issues i LEFT JOIN users u ON u.id=i.reporter_id LEFT JOIN workspace_limits s ON s.workspace=i.workspace
  WHERE i.id=NEW.issue_id
  -- Once a bucket is created without email or cancelled, never arm it retroactively.
  ON CONFLICT(reporter_id,day) DO UPDATE SET fixed_count=fixed_count+1;
END;
