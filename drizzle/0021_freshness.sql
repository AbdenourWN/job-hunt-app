ALTER TABLE `jobs` ADD `freshness` text;--> statement-breakpoint
-- Fit scores are now never more than 30 above their weakest part (src/fit/prompt.ts, MOST_ABOVE_WEAKEST): the scores
-- already given follow the same rule.
UPDATE `jobs` SET `fit` = json_set(`fit`, '$.score', min(json_extract(`fit`, '$.score'), min(json_extract(`fit`, '$.skills'), json_extract(`fit`, '$.level'), json_extract(`fit`, '$.direction')) + 30)) WHERE `fit` IS NOT NULL;
