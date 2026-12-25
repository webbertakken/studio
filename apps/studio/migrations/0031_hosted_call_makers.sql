-- Who asked for a hosted call (public-api.md, Private projects), as `graphicsJobs.maker` keeps it: `member:<id>`, or
-- `app:<id>` when an app's token did. A private project's call without a maker is nobody's to read.
ALTER TABLE studioHostedCalls ADD COLUMN maker TEXT;
--> statement-breakpoint
-- The benchmark is the minis app's: no other caller runs there.
UPDATE studioHostedCalls SET maker = 'app:minis' WHERE gameId = '_bench';
