CREATE TABLE `workspace_codes` (
	`code` text PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`code`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `workspaces` ADD `current_code` text;
--> statement-breakpoint
-- UAT predates the workspace directory and owns the site administrator account.
INSERT INTO workspaces(code,name,created) VALUES ('uat','UAT workspace',0);
--> statement-breakpoint
INSERT INTO workspace_codes(code,workspace) SELECT code,code FROM workspaces;
--> statement-breakpoint
CREATE TRIGGER register_workspace_code AFTER INSERT ON workspaces
BEGIN
  INSERT INTO workspace_codes(code,workspace) VALUES (NEW.code,NEW.code);
END;
--> statement-breakpoint
-- Keep old links on their original project. The primary key arbitrates simultaneous claims.
CREATE TRIGGER register_workspace_rename AFTER UPDATE OF current_code ON workspaces
WHEN NEW.current_code IS NOT NULL
BEGIN
  INSERT INTO workspace_codes(code,workspace)
    SELECT NEW.current_code,NEW.code WHERE NOT EXISTS (
      SELECT 1 FROM workspace_codes WHERE code=NEW.current_code AND workspace=NEW.code
    );
END;
