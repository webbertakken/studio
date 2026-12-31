-- A verdict on what a person played (docs/specs/011-games/games.md, What a person can play): the rating, and how it went.
ALTER TABLE gameWord ADD COLUMN rating TEXT;
--> statement-breakpoint
ALTER TABLE gameWord ADD COLUMN played TEXT;
