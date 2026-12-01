CREATE TABLE admin_mfa (
  user_id INTEGER PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  secret TEXT NOT NULL,
  last_step INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE admin_mfa_recovery (
  user_id INTEGER NOT NULL REFERENCES admin_mfa(user_id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  PRIMARY KEY (user_id, code_hash)
);
--> statement-breakpoint
CREATE TRIGGER revoke_on_mfa_enable AFTER INSERT ON admin_mfa
BEGIN
  DELETE FROM sessions WHERE user_id=NEW.user_id;
  DELETE FROM api_tokens WHERE user_id=NEW.user_id;
END;
--> statement-breakpoint
CREATE TRIGGER revoke_on_mfa_remove AFTER DELETE ON admin_mfa
BEGIN
  DELETE FROM sessions WHERE user_id=OLD.user_id;
  DELETE FROM api_tokens WHERE user_id=OLD.user_id;
END;
