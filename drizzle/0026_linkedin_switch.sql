-- LinkedIn is off for a new install. One that already collected from it keeps doing so.
INSERT OR IGNORE INTO `settings` (`key`, `value`, `updated_at`)
SELECT 'linkedInOn', 'true', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE EXISTS (SELECT 1 FROM `jobs` WHERE `source` = 'linkedin');
