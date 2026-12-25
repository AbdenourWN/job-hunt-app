CREATE TABLE `companies` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`country` text NOT NULL,
	`name` text NOT NULL,
	`key` text NOT NULL,
	`source` text NOT NULL,
	`stage` text DEFAULT 'found' NOT NULL,
	`sponsor` text DEFAULT 'unknown' NOT NULL,
	`register_name` text,
	`register_number` text,
	`town` text,
	`why` text,
	`run_id` integer,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `companies_country_key` ON `companies` (`country`,`key`);--> statement-breakpoint
CREATE INDEX `companies_stage` ON `companies` (`stage`);--> statement-breakpoint
CREATE TABLE `company_steps` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` integer NOT NULL,
	`stage` text,
	`note` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `company_steps_company` ON `company_steps` (`company_id`);--> statement-breakpoint
CREATE TABLE `register_seen` (
	`country` text NOT NULL,
	`key` text NOT NULL,
	`seen_at` text NOT NULL,
	PRIMARY KEY(`country`, `key`)
);
--> statement-breakpoint
CREATE TABLE `sponsors` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`country` text NOT NULL,
	`name` text NOT NULL,
	`key` text NOT NULL,
	`number` text,
	`town` text
);
--> statement-breakpoint
CREATE INDEX `sponsors_country_key` ON `sponsors` (`country`,`key`);