ALTER TABLE `companies` ADD `website` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `website_checked` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `companies` ADD `summary` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `dev_team` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `dev_evidence` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `board` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `roles` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `role_count` integer;--> statement-breakpoint
ALTER TABLE `companies` ADD `sponsor_evidence` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `fit` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `researched_at` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `research_note` text;