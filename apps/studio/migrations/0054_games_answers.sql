-- What a game asks of a person, answered yes or no (docs/specs/011-games/games.md, Questions). At which stop an item asks:
-- a line counts what waits without one item being read.
ALTER TABLE gameItem ADD COLUMN asks TEXT;
--> statement-breakpoint
CREATE INDEX gameItem_asks_idx ON gameItem (gameId, line, at DESC, item) WHERE asks IS NOT NULL;
--> statement-breakpoint
ALTER TABLE gameWord ADD COLUMN yes INTEGER;
--> statement-breakpoint
-- The lines that were told by themselves, by their ids.
ALTER TABLE houseGame ADD COLUMN apart TEXT NOT NULL DEFAULT '{}';
