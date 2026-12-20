CREATE TABLE `search_items` (
	`id` integer PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`resource` text NOT NULL,
	`slug` text NOT NULL,
	`label` text NOT NULL,
	`tags` text NOT NULL,
	`description` text,
	`details` text,
	`dated` integer NOT NULL,
	`expires_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `search_resource` ON `search_items` (`kind`,`resource`);--> statement-breakpoint
CREATE INDEX `search_recent` ON `search_items` (`dated`,`id`);--> statement-breakpoint
CREATE INDEX `search_kind_recent` ON `search_items` (`kind`,`dated`,`id`);
--> statement-breakpoint
-- The same projection drives initial indexing and subsequent edits. Only metadata
-- belongs here. Keep plan documents, snippet source, credentials and Inbox out.
CREATE VIEW search_metadata AS
SELECT kind,resource,slug,label,
  coalesce((SELECT group_concat(tag,char(10)) FROM resource_tags t
    WHERE t.kind=s.kind AND t.resource=s.resource AND t.source!='dismissed'), '') AS tags,
  description,details,dated,expires_at
FROM (
  SELECT 'links' kind,id resource,slug,coalesce(title,page_title,target) label,description,
    target || char(10) || coalesce(page_title,'') details,created_at dated,expires_at FROM shortlinks
  UNION ALL SELECT 'files',id,slug,filename,description,mime,created_at,expires_at FROM files
  UNION ALL SELECT 'sites',id,slug,filename,NULL,NULL,created_at,expires_at FROM sites
  UNION ALL SELECT 'albums',id,slug,title,description,NULL,created_at,expires_at FROM albums
  UNION ALL SELECT 'polls',id,slug,title,description,NULL,created_at,NULL FROM polls
  UNION ALL SELECT 'plans',id,slug,title,NULL,NULL,updated_at,NULL FROM plans
  UNION ALL SELECT 'snippets',id,slug,coalesce(title,'Snippet'),description,
    (SELECT group_concat(filename || char(10) || coalesce(language,''),char(10))
      FROM snippet_files WHERE snippet_id=snippets.id),created_at,expires_at FROM snippets
) s;
--> statement-breakpoint
INSERT INTO search_items SELECT NULL,* FROM search_metadata;
--> statement-breakpoint
CREATE VIRTUAL TABLE share_fts USING fts5(
  label,slug,tags,description,details,content='search_items',tokenize='trigram'
);
--> statement-breakpoint
INSERT INTO share_fts(share_fts) VALUES('rebuild');
--> statement-breakpoint
CREATE TRIGGER search_items_insert AFTER INSERT ON search_items BEGIN
  INSERT INTO share_fts(rowid,label,slug,tags,description,details)
    VALUES(NEW.id,NEW.label,NEW.slug,NEW.tags,NEW.description,NEW.details);
END;
--> statement-breakpoint
CREATE TRIGGER search_items_update AFTER UPDATE ON search_items BEGIN
  INSERT INTO share_fts(share_fts,rowid,label,slug,tags,description,details)
    VALUES('delete',OLD.id,OLD.label,OLD.slug,OLD.tags,OLD.description,OLD.details);
  INSERT INTO share_fts(rowid,label,slug,tags,description,details)
    VALUES(NEW.id,NEW.label,NEW.slug,NEW.tags,NEW.description,NEW.details);
END;
--> statement-breakpoint
CREATE TRIGGER search_items_delete AFTER DELETE ON search_items BEGIN
  INSERT INTO share_fts(share_fts,rowid,label,slug,tags,description,details)
    VALUES('delete',OLD.id,OLD.label,OLD.slug,OLD.tags,OLD.description,OLD.details);
END;
--> statement-breakpoint
CREATE TRIGGER search_links_insert AFTER INSERT ON shortlinks BEGIN
  INSERT INTO search_items SELECT NULL,* FROM search_metadata WHERE kind='links' AND resource=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_links_update AFTER UPDATE ON shortlinks BEGIN
  UPDATE search_items SET (slug,label,description,details,dated,expires_at) =
    (SELECT slug,label,description,details,dated,expires_at FROM search_metadata WHERE kind='links' AND resource=NEW.id)
    WHERE kind='links' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_links_delete AFTER DELETE ON shortlinks BEGIN
  DELETE FROM search_items WHERE kind='links' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_files_insert AFTER INSERT ON files BEGIN
  INSERT INTO search_items SELECT NULL,* FROM search_metadata WHERE kind='files' AND resource=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_files_update AFTER UPDATE ON files BEGIN
  UPDATE search_items SET (slug,label,description,details,dated,expires_at) =
    (SELECT slug,label,description,details,dated,expires_at FROM search_metadata WHERE kind='files' AND resource=NEW.id)
    WHERE kind='files' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_files_delete AFTER DELETE ON files BEGIN
  DELETE FROM search_items WHERE kind='files' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_sites_insert AFTER INSERT ON sites BEGIN
  INSERT INTO search_items SELECT NULL,* FROM search_metadata WHERE kind='sites' AND resource=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_sites_update AFTER UPDATE ON sites BEGIN
  UPDATE search_items SET (slug,label,description,details,dated,expires_at) =
    (SELECT slug,label,description,details,dated,expires_at FROM search_metadata WHERE kind='sites' AND resource=NEW.id)
    WHERE kind='sites' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_sites_delete AFTER DELETE ON sites BEGIN
  DELETE FROM search_items WHERE kind='sites' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_plans_insert AFTER INSERT ON plans BEGIN
  INSERT INTO search_items SELECT NULL,* FROM search_metadata WHERE kind='plans' AND resource=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_plans_update AFTER UPDATE ON plans BEGIN
  UPDATE search_items SET (slug,label,description,details,dated,expires_at) =
    (SELECT slug,label,description,details,dated,expires_at FROM search_metadata WHERE kind='plans' AND resource=NEW.id)
    WHERE kind='plans' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_plans_delete AFTER DELETE ON plans BEGIN
  DELETE FROM search_items WHERE kind='plans' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_albums_insert AFTER INSERT ON albums BEGIN
  INSERT INTO search_items SELECT NULL,* FROM search_metadata WHERE kind='albums' AND resource=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_albums_update AFTER UPDATE ON albums BEGIN
  UPDATE search_items SET (slug,label,description,details,dated,expires_at) =
    (SELECT slug,label,description,details,dated,expires_at FROM search_metadata WHERE kind='albums' AND resource=NEW.id)
    WHERE kind='albums' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_albums_delete AFTER DELETE ON albums BEGIN
  DELETE FROM search_items WHERE kind='albums' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_polls_insert AFTER INSERT ON polls BEGIN
  INSERT INTO search_items SELECT NULL,* FROM search_metadata WHERE kind='polls' AND resource=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_polls_update AFTER UPDATE ON polls BEGIN
  UPDATE search_items SET (slug,label,description,details,dated,expires_at) =
    (SELECT slug,label,description,details,dated,expires_at FROM search_metadata WHERE kind='polls' AND resource=NEW.id)
    WHERE kind='polls' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_polls_delete AFTER DELETE ON polls BEGIN
  DELETE FROM search_items WHERE kind='polls' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_snippets_insert AFTER INSERT ON snippets BEGIN
  INSERT INTO search_items SELECT NULL,* FROM search_metadata WHERE kind='snippets' AND resource=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_snippets_update AFTER UPDATE ON snippets BEGIN
  UPDATE search_items SET (slug,label,description,details,dated,expires_at) =
    (SELECT slug,label,description,details,dated,expires_at FROM search_metadata WHERE kind='snippets' AND resource=NEW.id)
    WHERE kind='snippets' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_snippets_delete AFTER DELETE ON snippets BEGIN
  DELETE FROM search_items WHERE kind='snippets' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_resource_tags_insert AFTER INSERT ON resource_tags BEGIN
  UPDATE search_items SET tags = coalesce((SELECT group_concat(tag,char(10)) FROM resource_tags t
    WHERE t.kind=search_items.kind AND t.resource=search_items.resource AND t.source!='dismissed'), '')
    WHERE kind=NEW.kind AND resource=NEW.resource;
END;
--> statement-breakpoint
CREATE TRIGGER search_resource_tags_update AFTER UPDATE ON resource_tags BEGIN
  UPDATE search_items SET tags = coalesce((SELECT group_concat(tag,char(10)) FROM resource_tags t
    WHERE t.kind=search_items.kind AND t.resource=search_items.resource AND t.source!='dismissed'), '')
    WHERE (kind=OLD.kind AND resource=OLD.resource) OR (kind=NEW.kind AND resource=NEW.resource);
END;
--> statement-breakpoint
CREATE TRIGGER search_resource_tags_delete AFTER DELETE ON resource_tags BEGIN
  UPDATE search_items SET tags = coalesce((SELECT group_concat(tag,char(10)) FROM resource_tags t
    WHERE t.kind=search_items.kind AND t.resource=search_items.resource AND t.source!='dismissed'), '')
    WHERE kind=OLD.kind AND resource=OLD.resource;
END;
--> statement-breakpoint
CREATE TRIGGER search_snippet_files_insert AFTER INSERT ON snippet_files BEGIN
  UPDATE search_items SET details = (SELECT group_concat(filename || char(10) || coalesce(language,''),char(10))
    FROM snippet_files WHERE snippet_id=search_items.resource)
    WHERE kind='snippets' AND resource=NEW.snippet_id;
END;
--> statement-breakpoint
CREATE TRIGGER search_snippet_files_update AFTER UPDATE ON snippet_files BEGIN
  UPDATE search_items SET details = (SELECT group_concat(filename || char(10) || coalesce(language,''),char(10))
    FROM snippet_files WHERE snippet_id=search_items.resource)
    WHERE (kind='snippets' AND resource=OLD.snippet_id) OR (kind='snippets' AND resource=NEW.snippet_id);
END;
--> statement-breakpoint
CREATE TRIGGER search_snippet_files_delete AFTER DELETE ON snippet_files BEGIN
  UPDATE search_items SET details = (SELECT group_concat(filename || char(10) || coalesce(language,''),char(10))
    FROM snippet_files WHERE snippet_id=search_items.resource)
    WHERE kind='snippets' AND resource=OLD.snippet_id;
END;
