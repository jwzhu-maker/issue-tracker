CREATE INDEX workspace_issue_created ON issues(workspace,created);
--> statement-breakpoint
CREATE INDEX workspace_issue_updated ON issues(workspace,updated);
--> statement-breakpoint
CREATE INDEX workspace_issue_due ON issues(workspace,due_date);
--> statement-breakpoint
CREATE INDEX workspace_issue_status ON issues(workspace,status);
--> statement-breakpoint
CREATE INDEX workspace_issue_area ON issues(workspace,area);
