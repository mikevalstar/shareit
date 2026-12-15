CREATE TABLE `plan_docs` (
	`plan_id` text NOT NULL,
	`path` text NOT NULL,
	`collection` text NOT NULL,
	`data` text NOT NULL,
	`size` integer NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	PRIMARY KEY(`plan_id`, `path`),
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `plan_docs_collection_idx` ON `plan_docs` (`plan_id`,`collection`);--> statement-breakpoint
ALTER TABLE `plans` ADD `dynamic` integer DEFAULT false NOT NULL;