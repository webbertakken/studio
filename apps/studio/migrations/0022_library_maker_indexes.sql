-- One maker's works, newest first (libraryIndex.ts, `newestByMaker`): the Library's own page, and Explore by maker.
-- A member who made little is found without walking everybody else's work.
CREATE INDEX studioPlaygroundImagesByMaker
  ON studioPlaygroundImages (uid, strftime('%Y-%m-%dT%H:%M:%fZ', createdAt), id);
--> statement-breakpoint
CREATE INDEX studioPlaygroundSvgsByMaker
  ON studioPlaygroundSvgs (uid, strftime('%Y-%m-%dT%H:%M:%fZ', createdAt), id);
--> statement-breakpoint
CREATE INDEX studioPlaygroundMeshesByMaker
  ON studioPlaygroundMeshes (uid, strftime('%Y-%m-%dT%H:%M:%fZ', createdAt), id);
--> statement-breakpoint
CREATE INDEX studioMusicJobsByMaker
  ON studioMusicJobs (createdBy, strftime('%Y-%m-%dT%H:%M:%fZ', createdAt), id);
--> statement-breakpoint
CREATE INDEX studioSfxJobsByMaker
  ON studioSfxJobs (createdBy, strftime('%Y-%m-%dT%H:%M:%fZ', createdAt), id);
