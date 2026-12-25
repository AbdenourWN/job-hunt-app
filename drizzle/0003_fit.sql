ALTER TABLE `jobs` ADD `dropped_by` text;--> statement-breakpoint
ALTER TABLE `jobs` ADD `fit` text;--> statement-breakpoint
UPDATE `jobs` SET `dropped_by` = 'check' WHERE `stage` = 'dropped';
