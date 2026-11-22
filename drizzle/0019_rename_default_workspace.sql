-- The permanent key owns the issues, accounts and sessions. Updating current_code
-- also registers the public code through register_workspace_rename.
UPDATE workspaces
SET name = 'Issue tracker', current_code = 'issue-tracker'
WHERE code = 'uat' AND name = 'UAT workspace' AND COALESCE(current_code, code) = 'uat'
  AND NOT EXISTS (SELECT 1 FROM workspace_codes WHERE code = 'issue-tracker' AND workspace <> 'uat');
