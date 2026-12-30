-- Whose hold on a word it is (games.md, What follows from a word): a keeper whose time ran out holds nothing any more.
ALTER TABLE gameWord ADD COLUMN lease TEXT;
--> statement-breakpoint
-- The house that the owner tied a sheet to (games.md, Who may see and steer): only that house's games open it.
ALTER TABLE auditionGame ADD COLUMN houseId TEXT REFERENCES gameHouse(id);
--> statement-breakpoint
-- What was cast last in a game, without reading all that was ever cast there.
CREATE INDEX auditionCasting_newest_idx ON auditionCasting (gameId, startedAt DESC);
