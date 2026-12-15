ALTER TABLE `plans` ADD `data_secret` text;
--> statement-breakpoint
UPDATE plans SET data_secret = lower(hex(randomblob(32))) WHERE dynamic = 1;
