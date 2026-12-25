-- Contacts and their searches can belong to a company as well as an application. Run with foreign keys off
-- (src/db/client.ts): dropping the old contact_searches would otherwise delete every contact through its cascade.
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_contact_searches` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`job_id` integer,
	`company_id` integer,
	`run_id` integer,
	`website` text,
	`website_checked` integer DEFAULT false NOT NULL,
	`emails` text NOT NULL,
	`thrown` text NOT NULL,
	`notes` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_contact_searches`("id", "job_id", "company_id", "run_id", "website", "website_checked", "emails", "thrown", "notes", "created_at") SELECT "id", "job_id", NULL, "run_id", "website", "website_checked", "emails", "thrown", "notes", "created_at" FROM `contact_searches`;--> statement-breakpoint
DROP TABLE `contact_searches`;--> statement-breakpoint
ALTER TABLE `__new_contact_searches` RENAME TO `contact_searches`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `contact_searches_job` ON `contact_searches` (`job_id`);--> statement-breakpoint
CREATE INDEX `contact_searches_company` ON `contact_searches` (`company_id`);--> statement-breakpoint
CREATE TABLE `__new_contacts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`job_id` integer,
	`company_id` integer,
	`search_id` integer NOT NULL,
	`name` text NOT NULL,
	`role` text NOT NULL,
	`kind` text NOT NULL,
	`source_url` text NOT NULL,
	`check` text NOT NULL,
	`linkedin_url` text,
	`may_have_left` integer DEFAULT false NOT NULL,
	`why` text,
	`about` text,
	`github_url` text,
	`email` text,
	`email_status` text,
	`email_from` text,
	`email_at` text,
	`finder_tab` text,
	`messages` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`search_id`) REFERENCES `contact_searches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_contacts`("id", "job_id", "company_id", "search_id", "name", "role", "kind", "source_url", "check", "linkedin_url", "may_have_left", "why", "about", "github_url", "email", "email_status", "email_from", "email_at", "finder_tab", "messages", "created_at") SELECT "id", "job_id", NULL, "search_id", "name", "role", "kind", "source_url", "check", "linkedin_url", "may_have_left", "why", NULL, NULL, "email", "email_status", "email_from", "email_at", "finder_tab", "messages", "created_at" FROM `contacts`;--> statement-breakpoint
DROP TABLE `contacts`;--> statement-breakpoint
ALTER TABLE `__new_contacts` RENAME TO `contacts`;--> statement-breakpoint
CREATE INDEX `contacts_job` ON `contacts` (`job_id`);--> statement-breakpoint
CREATE INDEX `contacts_company` ON `contacts` (`company_id`);