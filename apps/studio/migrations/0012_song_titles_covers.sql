-- A song's title and its cover (information-architecture.md, Make: Music): the maker's title, or three words the studio
-- names it with; which take of a request it is; and the cover the default picture model draws for it from a prompt a
-- language model writes (its run, the route it took, where it landed, or why it did not).
ALTER TABLE studioMusicJobs ADD COLUMN title text;
--> statement-breakpoint
ALTER TABLE studioMusicJobs ADD COLUMN take integer;
--> statement-breakpoint
ALTER TABLE studioMusicJobs ADD COLUMN coverPrompt text;
--> statement-breakpoint
ALTER TABLE studioMusicJobs ADD COLUMN coverRunId text;
--> statement-breakpoint
ALTER TABLE studioMusicJobs ADD COLUMN coverRoute text;
--> statement-breakpoint
ALTER TABLE studioMusicJobs ADD COLUMN coverKey text;
--> statement-breakpoint
ALTER TABLE studioMusicJobs ADD COLUMN coverError text;
