CREATE TABLE project_export_runs (
  id TEXT PRIMARY KEY NOT NULL,
  workspace TEXT NOT NULL,
  expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX project_export_runs_workspace_unique ON project_export_runs(workspace);
--> statement-breakpoint
CREATE INDEX project_export_runs_expiry ON project_export_runs(expires);
--> statement-breakpoint
CREATE TABLE project_export_rows (
  run_id TEXT NOT NULL REFERENCES project_export_runs(id) ON DELETE CASCADE,
  section TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  payload TEXT NOT NULL,
  object_key TEXT,
  PRIMARY KEY (run_id, section, sequence)
);
--> statement-breakpoint
CREATE INDEX project_export_object ON project_export_rows(object_key) WHERE object_key IS NOT NULL;
