ALTER TABLE `tag_groups` ADD `icon` text;--> statement-breakpoint
ALTER TABLE `tags` ADD `icon` text;
--> statement-breakpoint
UPDATE tag_groups SET icon = CASE id
  WHEN 1 THEN 'code'
  WHEN 2 THEN 'blocks'
  WHEN 3 THEN 'server'
  WHEN 4 THEN 'bot'
  WHEN 5 THEN 'palette'
  WHEN 6 THEN 'clipboard-list'
  WHEN 7 THEN 'camera'
  WHEN 8 THEN 'mountain'
  WHEN 9 THEN 'coffee'
  WHEN 10 THEN 'eighth-notes'
END WHERE id BETWEEN 1 AND 10;
