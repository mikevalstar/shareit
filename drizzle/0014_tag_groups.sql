CREATE TABLE `tag_groups` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`position` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tag_groups_name_unique` ON `tag_groups` (`name`);--> statement-breakpoint
ALTER TABLE `tags` ADD `group_id` integer REFERENCES tag_groups(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `tags` ADD `favorite` integer DEFAULT false NOT NULL;
--> statement-breakpoint
INSERT INTO tag_groups(id,name,color,position) VALUES (1,'Languages','#2563eb',0);
--> statement-breakpoint
UPDATE tags SET group_id=1 WHERE name IN ('typescript', 'javascript', 'python', 'rust', 'go', 'php', 'sql', 'html', 'css', 'shell');
--> statement-breakpoint
INSERT INTO tag_groups(id,name,color,position) VALUES (2,'Development','#0891b2',1);
--> statement-breakpoint
UPDATE tags SET group_id=2 WHERE name IN ('frontend', 'backend', 'api', 'databases', 'testing', 'debugging', 'performance', 'refactoring', 'open-source', 'git');
--> statement-breakpoint
INSERT INTO tag_groups(id,name,color,position) VALUES (3,'Infrastructure','#475569',2);
--> statement-breakpoint
UPDATE tags SET group_id=3 WHERE name IN ('linux', 'omarchy', 'docker', 'networking', 'security', 'privacy', 'backups', 'deployment', 'monitoring', 'self-hosting');
--> statement-breakpoint
INSERT INTO tag_groups(id,name,color,position) VALUES (4,'AI & tools','#7c3aed',3);
--> statement-breakpoint
UPDATE tags SET group_id=4 WHERE name IN ('ai', 'language-models', 'ollama', 'agents', 'automation', 'developer-tools', 'command-line', 'editors', 'hardware', 'compression');
--> statement-breakpoint
INSERT INTO tag_groups(id,name,color,position) VALUES (5,'Product & design','#db2777',4);
--> statement-breakpoint
UPDATE tags SET group_id=5 WHERE name IN ('design', 'user-experience', 'accessibility', 'typography', 'branding', 'prototypes', 'animation', 'graphics', 'game-development', 'web-design');
--> statement-breakpoint
INSERT INTO tag_groups(id,name,color,position) VALUES (6,'Work & planning','#c2410c',5);
--> statement-breakpoint
UPDATE tags SET group_id=6 WHERE name IN ('research', 'documentation', 'tutorials', 'reference', 'architecture', 'roadmap', 'requirements', 'feedback', 'meetings', 'project-planning');
--> statement-breakpoint
INSERT INTO tag_groups(id,name,color,position) VALUES (7,'Photography','#9333ea',6);
--> statement-breakpoint
UPDATE tags SET group_id=7 WHERE name IN ('photography', 'portraits', 'landscape', 'wildlife', 'street-photography', 'night-photography', 'lighting', 'photo-editing', 'cameras', 'video');
--> statement-breakpoint
INSERT INTO tag_groups(id,name,color,position) VALUES (8,'Outdoors & travel','#15803d',7);
--> statement-breakpoint
UPDATE tags SET group_id=8 WHERE name IN ('travel', 'itinerary', 'hiking', 'camping', 'nature', 'mountains', 'lakes', 'coast', 'sunsets', 'cities');
--> statement-breakpoint
INSERT INTO tag_groups(id,name,color,position) VALUES (9,'Everyday life','#be123c',8);
--> statement-breakpoint
UPDATE tags SET group_id=9 WHERE name IN ('coffee', 'espresso', 'recipes', 'restaurants', 'food', 'family', 'pets', 'events', 'home', 'fitness');
--> statement-breakpoint
INSERT INTO tag_groups(id,name,color,position) VALUES (10,'Culture & interests','#0f766e',9);
--> statement-breakpoint
UPDATE tags SET group_id=10 WHERE name IN ('youtube', 'music', 'movies', 'books', 'gaming', 'science', 'space', 'technology', 'news', 'education');
