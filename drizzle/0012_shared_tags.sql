CREATE TABLE `resource_tags` (
	`kind` text NOT NULL,
	`resource` text NOT NULL,
	`tag` text NOT NULL,
	`source` text NOT NULL,
	PRIMARY KEY(`kind`, `resource`, `tag`),
	FOREIGN KEY (`tag`) REFERENCES `tags`(`name`) ON UPDATE cascade ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `tag_lookup` ON `resource_tags` (`tag`);--> statement-breakpoint
CREATE TABLE `tag_jobs` (
	`kind` text NOT NULL,
	`resource` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	PRIMARY KEY(`kind`, `resource`)
);
--> statement-breakpoint
CREATE TABLE `tags` (
	`name` text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
INSERT OR IGNORE INTO tags(name) SELECT j.value FROM plans p, json_each(p.tags) j;
--> statement-breakpoint
INSERT OR IGNORE INTO resource_tags(kind,resource,tag,source)
SELECT 'plans',p.id,j.value,'agent' FROM plans p, json_each(p.tags) j;
--> statement-breakpoint
ALTER TABLE `plans` DROP COLUMN `tags`;
--> statement-breakpoint
CREATE TRIGGER queue_plans_tags AFTER INSERT ON plans WHEN NEW.password_hash IS NULL BEGIN
  INSERT INTO tag_jobs(kind,resource) VALUES ('plans',NEW.id);
END;
--> statement-breakpoint
CREATE TRIGGER cleanup_plans_tags AFTER DELETE ON plans BEGIN
  DELETE FROM resource_tags WHERE kind='plans' AND resource=OLD.id;
  DELETE FROM tag_jobs WHERE kind='plans' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER queue_files_tags AFTER INSERT ON files BEGIN
  INSERT INTO tag_jobs(kind,resource) VALUES ('files',NEW.id);
END;
--> statement-breakpoint
CREATE TRIGGER cleanup_files_tags AFTER DELETE ON files BEGIN
  DELETE FROM resource_tags WHERE kind='files' AND resource=OLD.id;
  DELETE FROM tag_jobs WHERE kind='files' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER queue_links_tags AFTER INSERT ON shortlinks BEGIN
  INSERT INTO tag_jobs(kind,resource) VALUES ('links',NEW.id);
END;
--> statement-breakpoint
CREATE TRIGGER cleanup_links_tags AFTER DELETE ON shortlinks BEGIN
  DELETE FROM resource_tags WHERE kind='links' AND resource=OLD.id;
  DELETE FROM tag_jobs WHERE kind='links' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER queue_snippets_tags AFTER INSERT ON snippets BEGIN
  INSERT INTO tag_jobs(kind,resource) VALUES ('snippets',NEW.id);
END;
--> statement-breakpoint
CREATE TRIGGER cleanup_snippets_tags AFTER DELETE ON snippets BEGIN
  DELETE FROM resource_tags WHERE kind='snippets' AND resource=OLD.id;
  DELETE FROM tag_jobs WHERE kind='snippets' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER queue_sites_tags AFTER INSERT ON sites BEGIN
  INSERT INTO tag_jobs(kind,resource) VALUES ('sites',NEW.id);
END;
--> statement-breakpoint
CREATE TRIGGER cleanup_sites_tags AFTER DELETE ON sites BEGIN
  DELETE FROM resource_tags WHERE kind='sites' AND resource=OLD.id;
  DELETE FROM tag_jobs WHERE kind='sites' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER queue_albums_tags AFTER INSERT ON albums BEGIN
  INSERT INTO tag_jobs(kind,resource) VALUES ('albums',NEW.id);
END;
--> statement-breakpoint
CREATE TRIGGER cleanup_albums_tags AFTER DELETE ON albums BEGIN
  DELETE FROM resource_tags WHERE kind='albums' AND resource=OLD.id;
  DELETE FROM tag_jobs WHERE kind='albums' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER queue_photos_tags AFTER INSERT ON photos BEGIN
  INSERT INTO tag_jobs(kind,resource) VALUES ('photos',NEW.id);
END;
--> statement-breakpoint
CREATE TRIGGER cleanup_photos_tags AFTER DELETE ON photos BEGIN
  DELETE FROM resource_tags WHERE kind='photos' AND resource=OLD.id;
  DELETE FROM tag_jobs WHERE kind='photos' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER queue_polls_tags AFTER INSERT ON polls BEGIN
  INSERT INTO tag_jobs(kind,resource) VALUES ('polls',NEW.id);
END;
--> statement-breakpoint
CREATE TRIGGER cleanup_polls_tags AFTER DELETE ON polls BEGIN
  DELETE FROM resource_tags WHERE kind='polls' AND resource=OLD.id;
  DELETE FROM tag_jobs WHERE kind='polls' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER cleanup_inbox_tags AFTER DELETE ON inbox BEGIN
  DELETE FROM resource_tags WHERE kind='inbox' AND resource=OLD.id;
  DELETE FROM tag_jobs WHERE kind='inbox' AND resource=OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER refresh_files_tags AFTER UPDATE OF description ON files BEGIN
  INSERT OR REPLACE INTO tag_jobs(kind,resource) VALUES ('files',NEW.id);
END;
--> statement-breakpoint
CREATE TRIGGER refresh_links_tags AFTER UPDATE OF title,description ON shortlinks BEGIN
  INSERT OR REPLACE INTO tag_jobs(kind,resource) VALUES ('links',NEW.id);
END;
