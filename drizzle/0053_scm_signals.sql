CREATE TABLE `scm_signals` (
	`pull` integer NOT NULL,
	`kind` text NOT NULL,
	`source` text,
	`summary` text,
	`verified` integer,
	`error` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`due` integer,
	`lease` text,
	PRIMARY KEY(`pull`, `kind`),
	FOREIGN KEY (`pull`) REFERENCES `scm_pulls`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `scm_signal_source` ON `scm_signals` (`source`,`kind`,`pull`);--> statement-breakpoint
CREATE INDEX `scm_signal_due` ON `scm_signals` (`due`,`pull`);--> statement-breakpoint
ALTER TABLE `scm_audit` ADD `signals` text;--> statement-breakpoint
ALTER TABLE `scm_connections` ADD `reviews` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `scm_connections` ADD `checks` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
-- A paused, archived, rotated or denied credential also invalidates every
-- outstanding optional read. A late lease completion will find no target.
CREATE TRIGGER fence_scm_signals AFTER UPDATE OF epoch ON scm_connections
WHEN NEW.epoch<>OLD.epoch BEGIN
  DELETE FROM scm_signals WHERE pull IN
    (SELECT id FROM scm_pulls WHERE lifecycle=OLD.lifecycle AND binding=OLD.id);
END;
--> statement-breakpoint
-- Revoke access immediately. Enabling a capability must fetch a fresh head
-- before reading its signals. Keep existing provider backoff windows intact.
CREATE TRIGGER configure_scm_signals AFTER UPDATE OF reviews,checks ON scm_connections
WHEN NEW.reviews<>OLD.reviews OR NEW.checks<>OLD.checks BEGIN
  DELETE FROM scm_signals WHERE pull IN
    (SELECT id FROM scm_pulls WHERE lifecycle=OLD.lifecycle AND binding=OLD.id)
    AND ((kind='reviews' AND NEW.reviews<>OLD.reviews) OR (kind='checks' AND NEW.checks<>OLD.checks));
  UPDATE scm_pulls SET due=0,lease=NULL
    WHERE lifecycle=NEW.lifecycle AND binding=NEW.id AND (attempts=0 OR lease IS NOT NULL)
      AND (NEW.reviews>OLD.reviews OR NEW.checks>OLD.checks);
END;
