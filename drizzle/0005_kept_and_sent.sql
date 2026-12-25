ALTER TABLE `jobs` ADD `kept_by_you` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `jobs` ADD `sent_at` text;