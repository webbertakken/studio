-- Finished runs from before `resultExt` (0006) kept their files at `latest.webp` (pictures) and `latest.svg`
-- (drawings) but named no extension, so neither the Library nor Jobs could serve them.
-- Checked against studio-assets on 2026-12-22: every run these mark holds that file.
UPDATE graphicsJobs SET resultExt = 'webp'
WHERE status = 'done' AND resultExt IS NULL AND kind = 'image' AND gameId IN ('__prototype__', 'adhoc');
--> statement-breakpoint
UPDATE graphicsJobs SET resultExt = 'svg'
WHERE status = 'done' AND resultExt IS NULL AND kind = 'svg' AND gameId = '__prototype__';
