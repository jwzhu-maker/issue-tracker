ALTER TABLE `knowledge_history` ADD `visibility` text DEFAULT 'members' NOT NULL;--> statement-breakpoint
ALTER TABLE `knowledge_pages` ADD `visibility` text DEFAULT 'members' NOT NULL;--> statement-breakpoint
-- Each previous version keeps the visibility it was written under. Opening an
-- internal page to members must not open the drafts that came before it.
DROP TRIGGER knowledge_revision;
--> statement-breakpoint
CREATE TRIGGER knowledge_revision BEFORE UPDATE ON knowledge_pages
BEGIN
  INSERT INTO knowledge_history(page_id,version,title,folder,kind,body,archived,editor_id,updated,visibility)
    VALUES(OLD.id,OLD.version,OLD.title,OLD.folder,OLD.kind,OLD.body,OLD.archived,OLD.editor_id,OLD.updated,OLD.visibility);
  DELETE FROM knowledge_history WHERE page_id=OLD.id AND version<NEW.version-20;
  DELETE FROM knowledge_links WHERE page_id=OLD.id AND source=-1;
END;
--> statement-breakpoint
-- A page limited to admins cannot stay readable through a distributed URL, and
-- opening it to the team again must not reactivate that URL.
CREATE TRIGGER knowledge_share_visibility AFTER UPDATE OF visibility ON knowledge_pages
WHEN NEW.visibility!='members' BEGIN
  DELETE FROM knowledge_shares WHERE page_id=NEW.id;
END;
