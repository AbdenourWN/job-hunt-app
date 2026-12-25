CREATE TABLE `runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`params` text NOT NULL,
	`progress` text,
	`stop_requested` integer DEFAULT false NOT NULL,
	`summary` text,
	`error` text,
	`queued_at` text NOT NULL,
	`started_at` text,
	`finished_at` text
);
--> statement-breakpoint
CREATE INDEX `runs_status_id` ON `runs` (`status`,`id`);