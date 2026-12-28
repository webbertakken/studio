-- What Home and Make read of a thread (src/modules/make/server/playground/repository.ts, `newestWorks`): the newest
-- pictures by `studioPlaygroundImagesUid`, those not done, and the changes made of a picture. Without these two each
-- read walked the whole thread, about 3,400 pictures, every few seconds while a run was waited for.
CREATE INDEX studioPlaygroundImagesUnfinished
  ON studioPlaygroundImages (uid) WHERE status <> 'done';
--> statement-breakpoint
CREATE INDEX studioPlaygroundImagesChanges
  ON studioPlaygroundImages (parentId) WHERE parentId IS NOT NULL;
