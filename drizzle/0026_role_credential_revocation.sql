-- A role update and credential revocation must share the same write decision.
-- The legacy sub-admin spelling denotes the same project-admin role.
CREATE TRIGGER revoke_credentials_after_role_change AFTER UPDATE OF role ON users
WHEN (CASE OLD.role WHEN 'sub-admin' THEN 'project-admin' ELSE OLD.role END)
  <> (CASE NEW.role WHEN 'sub-admin' THEN 'project-admin' ELSE NEW.role END)
BEGIN
  DELETE FROM sessions WHERE user_id=NEW.id;
  DELETE FROM api_tokens WHERE user_id=NEW.id;
END;
