-- A wish and a refusal are of the sounds of a game or of its songs (castings.md, Steering): "less metal" for every sound says nothing of the music.
ALTER TABLE auditionWish ADD COLUMN subject TEXT NOT NULL DEFAULT 'sound';
--> statement-breakpoint
ALTER TABLE auditionRefusal ADD COLUMN subject TEXT NOT NULL DEFAULT 'sound';
