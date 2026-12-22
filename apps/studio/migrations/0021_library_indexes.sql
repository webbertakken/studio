-- The Library reads each way of making newest first, from its own index, and stops when the page is full
-- (src/modules/library/server/libraryIndex.ts names the same expressions). Without them a page read every record and
-- run, about 63,000 rows, and a few readers at once overloaded the database.
CREATE INDEX studioPlaygroundImagesNewest
  ON studioPlaygroundImages (strftime('%Y-%m-%dT%H:%M:%fZ', createdAt), id);
--> statement-breakpoint
CREATE INDEX studioPlaygroundSvgsNewest
  ON studioPlaygroundSvgs (strftime('%Y-%m-%dT%H:%M:%fZ', createdAt), id);
--> statement-breakpoint
CREATE INDEX studioPlaygroundMeshesNewest
  ON studioPlaygroundMeshes (strftime('%Y-%m-%dT%H:%M:%fZ', createdAt), id);
--> statement-breakpoint
CREATE INDEX studioMusicJobsNewest
  ON studioMusicJobs (strftime('%Y-%m-%dT%H:%M:%fZ', createdAt), id);
--> statement-breakpoint
CREATE INDEX studioMusicJobsCoverRun ON studioMusicJobs (coverRunId);
--> statement-breakpoint
CREATE INDEX studioSfxJobsNewest
  ON studioSfxJobs (strftime('%Y-%m-%dT%H:%M:%fZ', createdAt), id);
--> statement-breakpoint
-- Only the runs the Library may list as runs: finished, with a file, of an app's or an agent's project.
CREATE INDEX graphicsJobsLibraryRuns
  ON graphicsJobs (strftime('%Y-%m-%dT%H:%M:%fZ', coalesce(completedAt, updatedAt)), id)
  WHERE status = 'done' AND resultExt IS NOT NULL
    AND gameId NOT IN ('__prototype__', 'brainstorm', '_bench', '_warmup', '_verification');
