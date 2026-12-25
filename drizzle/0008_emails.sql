CREATE TABLE `emails` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`gmail_id` text NOT NULL,
	`thread_id` text,
	`job_id` integer,
	`from` text NOT NULL,
	`subject` text NOT NULL,
	`received_at` text NOT NULL,
	`kind` text NOT NULL,
	`day` text,
	`summary` text,
	`status` text NOT NULL,
	`run_id` integer,
	`created_at` text NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `emails_gmail_id_unique` ON `emails` (`gmail_id`);--> statement-breakpoint
CREATE INDEX `emails_job` ON `emails` (`job_id`);--> statement-breakpoint
ALTER TABLE `application_steps` ADD `email_id` integer REFERENCES emails(id);