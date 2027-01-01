-- What an item hands to its game, apart from the item itself (docs/specs/011-games/games.md, The stock and the bell). A game
-- asks every few minutes what stands: the index answers that, without one parcel or one item being read.
CREATE TABLE gameParcel (
  gameId TEXT NOT NULL REFERENCES houseGame(id),
  line TEXT NOT NULL,
  item TEXT NOT NULL,
  mark TEXT NOT NULL,
  parcel TEXT NOT NULL,
  PRIMARY KEY (gameId, line, item)
);
--> statement-breakpoint
CREATE INDEX gameParcel_stock_idx ON gameParcel (gameId, line, item, mark);
--> statement-breakpoint
-- Since when what can be played at an item is as it is: a verdict of before it was said of something else.
ALTER TABLE gameItem ADD COLUMN standsSince INTEGER;
--> statement-breakpoint
UPDATE gameItem SET standsSince = (
  SELECT max(unixepoch(json_extract(one.value, '$.play.at')) * 1000)
  FROM json_each(CASE WHEN json_valid(gameItem.told) THEN gameItem.told ELSE '{}' END, '$.results') AS one
);
--> statement-breakpoint
CREATE INDEX gameItem_since_idx ON gameItem (gameId, line, item, standsSince);
--> statement-breakpoint
ALTER TABLE gameHouse ADD COLUMN bell TEXT;
