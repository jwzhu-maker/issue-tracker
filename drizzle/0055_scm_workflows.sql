CREATE TABLE `scm_actions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`workspace` text NOT NULL,
	`rule` integer,
	`revision` integer NOT NULL,
	`actor` integer NOT NULL,
	`scope` text NOT NULL,
	`issue` integer,
	`evidence` text,
	`action` text NOT NULL,
	`reason` text,
	`created` integer NOT NULL,
	`version` integer,
	`previous` text,
	`target` text,
	`build` text,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`code`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`issue`) REFERENCES `issues`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `scm_activity` ON `scm_actions` (`workspace`,`id`);--> statement-breakpoint
CREATE INDEX `scm_action_issue` ON `scm_actions` (`issue`,`rule`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `scm_decision` ON `scm_actions` (`issue`,`rule`,`evidence`) WHERE action IN ('apply','automatic','dismiss');--> statement-breakpoint
CREATE TABLE `scm_policies` (
	`connection` text PRIMARY KEY NOT NULL,
	`consent` text NOT NULL,
	`created` integer NOT NULL,
	`actor` integer NOT NULL,
	`disclose` integer NOT NULL,
	`staging` text,
	`production` text,
	`secret` text,
	FOREIGN KEY (`connection`) REFERENCES `scm_connections`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `scm_projects` (
	`workspace` text PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`writes` integer NOT NULL,
	`changed` integer NOT NULL,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`code`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `scm_queue` (
	`issue` integer PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	`version` integer NOT NULL,
	`stamp` text NOT NULL,
	`due` integer NOT NULL,
	FOREIGN KEY (`issue`) REFERENCES `issues`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`code`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `scm_queue_due` ON `scm_queue` (`workspace`,`due`);--> statement-breakpoint
CREATE TABLE `scm_releases` (
	`pull` integer NOT NULL,
	`stage` text NOT NULL,
	`source` text NOT NULL,
	`outcome` text NOT NULL,
	`occurred` integer NOT NULL,
	`verified` integer NOT NULL,
	PRIMARY KEY(`pull`, `stage`),
	FOREIGN KEY (`pull`) REFERENCES `scm_pulls`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `scm_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`workspace` text NOT NULL,
	`mode` text NOT NULL,
	`revision` integer NOT NULL,
	`actor` integer NOT NULL,
	`config` text NOT NULL,
	`changed` integer NOT NULL,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`code`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `scm_rules_project` ON `scm_rules` (`workspace`,`mode`);--> statement-breakpoint
CREATE TABLE `scm_seen` (
	`user` integer NOT NULL,
	`pull` integer NOT NULL,
	`topic` text NOT NULL,
	`stamp` text NOT NULL,
	PRIMARY KEY(`user`, `pull`, `topic`),
	FOREIGN KEY (`user`) REFERENCES `scm_subscriptions`(`user`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`pull`) REFERENCES `scm_pulls`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `scm_seen_pull` ON `scm_seen` (`pull`);--> statement-breakpoint
CREATE TABLE `scm_subscriptions` (
	`user` integer PRIMARY KEY NOT NULL,
	`settings` text NOT NULL,
	FOREIGN KEY (`user`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `scm_pulls` ADD `head` text;--> statement-breakpoint
ALTER TABLE `scm_pulls` ADD `destination` text;--> statement-breakpoint
ALTER TABLE `scm_pulls` ADD `merged_commit` text;--> statement-breakpoint
ALTER TABLE `scm_pulls` ADD `merged_at` integer;--> statement-breakpoint
ALTER TABLE `scm_pulls` ADD `requested` integer;--> statement-breakpoint
CREATE INDEX `scm_commit` ON `scm_pulls` (`binding`,`head`);--> statement-breakpoint
CREATE INDEX `scm_merged_commit` ON `scm_pulls` (`binding`,`merged_commit`);
--> statement-breakpoint
-- A replacement credential, pause or archive requires a fresh owner decision.
CREATE TRIGGER stop_scm_policy AFTER UPDATE OF epoch ON scm_connections
WHEN OLD.epoch<>NEW.epoch BEGIN
  DELETE FROM scm_policies WHERE connection=OLD.id;
END;
--> statement-breakpoint
-- A disconnected binding can never be granted again. Delete the whole
-- rule, never silently narrow its required set to the remaining bindings.
CREATE TRIGGER disconnect_scm_rules AFTER DELETE ON scm_connections BEGIN
  DELETE FROM scm_rules WHERE workspace=OLD.workspace
    AND OLD.id IN (SELECT value FROM json_each(scm_rules.config,'$.repositories'));
END;
--> statement-breakpoint
CREATE TRIGGER remove_scm_policy AFTER DELETE ON scm_policies BEGIN
  DELETE FROM scm_releases WHERE pull IN (SELECT id FROM scm_pulls WHERE binding=OLD.connection);
  DELETE FROM scm_seen WHERE pull IN (SELECT id FROM scm_pulls WHERE binding=OLD.connection);
  UPDATE scm_pulls SET head=NULL,destination=NULL,merged_commit=NULL,merged_at=NULL,requested=NULL
    WHERE binding=OLD.connection;
END;
--> statement-breakpoint
CREATE TRIGGER start_scm_policy AFTER INSERT ON scm_policies BEGIN
  -- INSERT OR REPLACE does not always run DELETE triggers on SQLite.
  DELETE FROM scm_releases WHERE pull IN (SELECT id FROM scm_pulls WHERE binding=NEW.connection);
  DELETE FROM scm_seen WHERE pull IN (SELECT id FROM scm_pulls WHERE binding=NEW.connection);
  UPDATE scm_pulls SET head=NULL,destination=NULL,merged_commit=NULL,merged_at=NULL,requested=NULL
    WHERE binding=NEW.connection;
  UPDATE scm_pulls SET lease=NULL,due=0 WHERE binding=NEW.connection AND (lease IS NOT NULL OR attempts=0);
END;
--> statement-breakpoint
CREATE TRIGGER move_scm_source AFTER UPDATE OF head,merged_commit ON scm_pulls
WHEN NEW.head IS NOT OLD.head OR NEW.merged_commit IS NOT OLD.merged_commit BEGIN
  DELETE FROM scm_releases WHERE pull=NEW.id AND source IS NOT NEW.head AND source IS NOT NEW.merged_commit;
END;
--> statement-breakpoint
CREATE TRIGGER stop_scm_project AFTER UPDATE OF delete_at ON workspace_lifecycle
WHEN NEW.delete_at IS NOT NULL AND OLD.delete_at IS NULL BEGIN
  UPDATE scm_projects SET writes=0,revision=revision+1 WHERE workspace=NEW.workspace;
  UPDATE scm_rules SET mode='paused',revision=revision+1 WHERE workspace=NEW.workspace;
  DELETE FROM scm_queue WHERE workspace=NEW.workspace;
END;
--> statement-breakpoint
-- Returning to an administrator role must not silently reinstate old
-- disclosure approvals or permission to act automatically as that user.
CREATE TRIGGER revoke_scm_authority AFTER UPDATE OF role,blocked,pending,workspace ON users
WHEN OLD.role IN ('admin','project-admin','sub-admin') AND OLD.blocked=0 AND OLD.pending=0 AND
  (NEW.role NOT IN ('admin','project-admin','sub-admin') OR NEW.blocked<>0 OR NEW.pending<>0 OR NEW.workspace<>OLD.workspace)
BEGIN
  INSERT INTO scm_actions(workspace,actor,scope,action,reason,revision,created)
    SELECT c.workspace,OLD.id,json_array(c.id),'revoke','authority',c.revision+1,unixepoch('subsec')*1000
    FROM scm_connections c JOIN scm_policies b ON b.connection=c.id
    WHERE b.actor=OLD.id AND c.workspace=OLD.workspace;
  UPDATE scm_connections SET revision=revision+1 WHERE workspace=OLD.workspace
    AND id IN (SELECT connection FROM scm_policies WHERE actor=OLD.id);
  DELETE FROM scm_policies WHERE actor=OLD.id
    AND connection IN (SELECT id FROM scm_connections WHERE workspace=OLD.workspace);
  INSERT INTO scm_actions(workspace,actor,scope,action,reason,revision,rule,created)
    SELECT workspace,OLD.id,json_extract(config,'$.repositories'),'pause','authority',revision+1,id,unixepoch('subsec')*1000
    FROM scm_rules WHERE workspace=OLD.workspace AND actor=OLD.id AND mode='automatic';
  UPDATE scm_rules SET mode='paused',revision=revision+1,changed=unixepoch('subsec')*1000
    WHERE workspace=OLD.workspace AND actor=OLD.id AND mode='automatic';
END;
--> statement-breakpoint
-- Only opted-in automatic projects enqueue work. Coalesce related events without
-- replacing the issue revision captured before a member made an intervening edit.
CREATE TRIGGER scm_on_pull AFTER UPDATE OF snapshot ON scm_pulls
WHEN EXISTS (SELECT 1 FROM scm_pulls p JOIN scm_policies b ON b.connection=p.binding
  JOIN scm_projects s ON s.workspace=p.workspace AND s.writes=1
  JOIN scm_rules r ON r.workspace=s.workspace AND r.mode='automatic'
  JOIN json_each(r.config,'$.repositories') repo ON repo.value=p.binding WHERE p.id=NEW.id) BEGIN
  INSERT INTO scm_queue(issue,workspace,version,stamp,due)
    SELECT DISTINCT i.id,i.workspace,i.version,hex(randomblob(12)),unixepoch('subsec')*1000
    FROM scm_links l JOIN issues i ON i.id=l.issue WHERE l.pull=NEW.id
    ON CONFLICT(issue) DO UPDATE SET stamp=excluded.stamp,due=min(scm_queue.due,excluded.due);
END;
--> statement-breakpoint
CREATE TRIGGER scm_on_signal AFTER UPDATE OF summary ON scm_signals
WHEN EXISTS (SELECT 1 FROM scm_pulls p JOIN scm_policies b ON b.connection=p.binding
  JOIN scm_projects s ON s.workspace=p.workspace AND s.writes=1
  JOIN scm_rules r ON r.workspace=s.workspace AND r.mode='automatic'
  JOIN json_each(r.config,'$.repositories') repo ON repo.value=p.binding WHERE p.id=NEW.pull) BEGIN
  INSERT INTO scm_queue(issue,workspace,version,stamp,due)
    SELECT DISTINCT i.id,i.workspace,i.version,hex(randomblob(12)),unixepoch('subsec')*1000
    FROM scm_links l JOIN issues i ON i.id=l.issue WHERE l.pull=NEW.pull
    ON CONFLICT(issue) DO UPDATE SET stamp=excluded.stamp,due=min(scm_queue.due,excluded.due);
END;
--> statement-breakpoint
CREATE TRIGGER scm_on_release AFTER INSERT ON scm_releases
WHEN EXISTS (SELECT 1 FROM scm_pulls p JOIN scm_policies b ON b.connection=p.binding
  JOIN scm_projects s ON s.workspace=p.workspace AND s.writes=1
  JOIN scm_rules r ON r.workspace=s.workspace AND r.mode='automatic'
  JOIN json_each(r.config,'$.repositories') repo ON repo.value=p.binding WHERE p.id=NEW.pull) BEGIN
  INSERT INTO scm_queue(issue,workspace,version,stamp,due)
    SELECT DISTINCT i.id,i.workspace,i.version,hex(randomblob(12)),unixepoch('subsec')*1000
    FROM scm_links l JOIN issues i ON i.id=l.issue WHERE l.pull=NEW.pull
    ON CONFLICT(issue) DO UPDATE SET stamp=excluded.stamp,due=min(scm_queue.due,excluded.due);
END;
--> statement-breakpoint
CREATE TRIGGER scm_on_release_change AFTER UPDATE ON scm_releases
WHEN EXISTS (SELECT 1 FROM scm_pulls p JOIN scm_policies b ON b.connection=p.binding
  JOIN scm_projects s ON s.workspace=p.workspace AND s.writes=1
  JOIN scm_rules r ON r.workspace=s.workspace AND r.mode='automatic'
  JOIN json_each(r.config,'$.repositories') repo ON repo.value=p.binding WHERE p.id=NEW.pull) BEGIN
  INSERT INTO scm_queue(issue,workspace,version,stamp,due)
    SELECT DISTINCT i.id,i.workspace,i.version,hex(randomblob(12)),unixepoch('subsec')*1000
    FROM scm_links l JOIN issues i ON i.id=l.issue WHERE l.pull=NEW.pull
    ON CONFLICT(issue) DO UPDATE SET stamp=excluded.stamp,due=min(scm_queue.due,excluded.due);
END;
