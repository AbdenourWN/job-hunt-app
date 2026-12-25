-- freehire's free API stopped giving a posting's own link wherever it gives its redirect (apply_url), and the app
-- saved those links empty: they take the redirect now (src/sources/freehire.ts, postingLink). The freshness check
-- puts freehire's page instead for a vacancy that takes applications on freehire.
UPDATE `jobs` SET `url` = 'https://freehire.me/api/v1/go/' || `source_id` || '?src=api' WHERE `source` = 'freehire' AND `url` = '';
