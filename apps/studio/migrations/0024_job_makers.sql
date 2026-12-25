-- Who queued a job (public-api.md, Private projects): `member:<id>`, or `app:<id>` when an app's token did. A private
-- project's jobs and files are their maker's alone; one without a maker is nobody's to read.
ALTER TABLE graphicsJobs ADD COLUMN maker TEXT;
--> statement-breakpoint
UPDATE graphicsJobs
SET maker = (SELECT 'member:' || p.uid FROM brainstormPictures p WHERE p.id = graphicsJobs.id)
WHERE gameId = 'brainstorm';
--> statement-breakpoint
-- The benchmark is the minis app's: no other caller queues there.
UPDATE graphicsJobs SET maker = 'app:minis' WHERE gameId = '_bench';
