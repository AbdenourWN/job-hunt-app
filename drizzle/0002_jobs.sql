CREATE TABLE `jobs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`key` text NOT NULL,
	`source` text NOT NULL,
	`source_id` text NOT NULL,
	`url` text NOT NULL,
	`title` text NOT NULL,
	`company` text NOT NULL,
	`location` text,
	`countries` text NOT NULL,
	`cities` text NOT NULL,
	`work_mode` text,
	`seniority` text,
	`posted_at` text,
	`description` text,
	`details` text NOT NULL,
	`stage` text DEFAULT 'new' NOT NULL,
	`checks` text NOT NULL,
	`drop_reason` text,
	`also_at` text NOT NULL,
	`found_by_run` integer,
	`first_seen_at` text NOT NULL,
	`last_seen_at` text NOT NULL,
	`checked_at` text,
	FOREIGN KEY (`found_by_run`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_key_unique` ON `jobs` (`key`);--> statement-breakpoint
CREATE INDEX `jobs_stage` ON `jobs` (`stage`);