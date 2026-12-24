CREATE TABLE `scm_audit` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`workspace` text NOT NULL,
	`connection` text NOT NULL,
	`actor` integer NOT NULL,
	`action` text NOT NULL,
	`created` integer NOT NULL,
	`readers` text,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`code`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `scm_workspace_audit` ON `scm_audit` (`workspace`,`id`);--> statement-breakpoint
CREATE TABLE `scm_connections` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	`lifecycle` integer NOT NULL,
	`provider` text NOT NULL,
	`path` text NOT NULL,
	`repository` text,
	`installation` integer,
	`credentials` text,
	`readers` text DEFAULT '[]' NOT NULL,
	`state` text NOT NULL,
	`creator` integer NOT NULL,
	`created` integer NOT NULL,
	`expires` integer,
	`revision` integer DEFAULT 1 NOT NULL,
	`epoch` integer DEFAULT 1 NOT NULL,
	`hook_at` integer,
	`verified` integer,
	`synced` integer,
	`cursor` text,
	`due` integer,
	`lease` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`error` text,
	`sequence` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`code`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `scm_repository` ON `scm_connections` (`workspace`,`provider`,`repository`);--> statement-breakpoint
CREATE INDEX `scm_destination` ON `scm_connections` (`provider`,`installation`,`repository`);--> statement-breakpoint
CREATE INDEX `scm_scan` ON `scm_connections` (`due`);--> statement-breakpoint
CREATE INDEX `scm_pending` ON `scm_connections` (`expires`);--> statement-breakpoint
CREATE TABLE `scm_receipts` (
	`connection` text NOT NULL,
	`delivery` text NOT NULL,
	`expires` integer NOT NULL,
	PRIMARY KEY(`connection`, `delivery`),
	FOREIGN KEY (`connection`) REFERENCES `scm_connections`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `scm_receipt_expiry` ON `scm_receipts` (`expires`);--> statement-breakpoint
ALTER TABLE `scm_pulls` ADD `attempts` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `scm_pulls` ADD `sequence` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
-- Managed binding IDs are UUIDs. The original operator bindings have provider-prefixed keys.
CREATE TRIGGER remove_scm_cache AFTER DELETE ON scm_connections BEGIN
  DELETE FROM scm_pulls WHERE lifecycle=OLD.lifecycle AND binding=OLD.id;
END;
--> statement-breakpoint
-- Cancel every old lease before a pause, credential replacement or loss of access commits.
CREATE TRIGGER fence_scm_refresh AFTER UPDATE OF epoch ON scm_connections
WHEN NEW.epoch<>OLD.epoch BEGIN
  UPDATE scm_pulls SET lease=NULL,verified=NULL,due=0,attempts=0
    WHERE lifecycle=NEW.lifecycle AND binding=NEW.id;
END;
--> statement-breakpoint
-- A reactivated project must explicitly resume its managed repositories.
CREATE TRIGGER archive_scm_connections AFTER UPDATE OF delete_at ON workspace_lifecycle
WHEN OLD.delete_at IS NULL AND NEW.delete_at IS NOT NULL BEGIN
  DELETE FROM scm_connections WHERE lifecycle=NEW.id AND state='pending' AND epoch=1;
  UPDATE scm_connections SET state='expired',credentials=NULL,expires=NULL,epoch=epoch+1,revision=revision+1
    WHERE lifecycle=NEW.id AND state='pending';
  UPDATE scm_connections SET state='paused',epoch=epoch+1,revision=revision+1,
    verified=NULL,lease=NULL,due=NULL,cursor=NULL WHERE lifecycle=NEW.id AND state='active';
  UPDATE scm_pulls SET lease=NULL,verified=NULL,due=0 WHERE lifecycle=NEW.id;
END;
