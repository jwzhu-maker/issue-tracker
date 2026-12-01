UPDATE workspace_limits SET password_min_length=10 WHERE password_min_length<10;
--> statement-breakpoint
-- Before API activity was recorded, a project with an active integration could
-- already have reached its warning or archive date. Give its users a fresh window.
UPDATE workspace_lifecycle
SET activity_at=round(unixepoch('subsec')*1000),
    check_at=round(unixepoch('now','+3 months','floor','-14 days','subsec')*1000),
    warned_at=NULL
WHERE delete_at IS NULL AND (check_at<=unixepoch('subsec')*1000 OR warned_at IS NOT NULL)
  AND EXISTS (
    SELECT 1 FROM users u JOIN api_tokens t ON t.user_id=u.id
    WHERE u.workspace=workspace_lifecycle.workspace AND u.pending=0 AND u.blocked=0
      AND t.expires>unixepoch('subsec')*1000
  );
