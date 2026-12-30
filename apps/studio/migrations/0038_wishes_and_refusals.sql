-- What a person asked in his own words since the sheet was written, and what he turned down (castings.md, Steering).
CREATE TABLE auditionWish (
  id TEXT PRIMARY KEY,
  gameId TEXT NOT NULL REFERENCES auditionGame(id),
  -- Null for a wish that holds for the whole game.
  momentId TEXT,
  words TEXT NOT NULL,
  madeBy TEXT NOT NULL REFERENCES user(id),
  madeAt INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX auditionWish_game_idx ON auditionWish (gameId, madeAt);
--> statement-breakpoint
CREATE TABLE auditionRefusal (
  id TEXT PRIMARY KEY,
  gameId TEXT NOT NULL REFERENCES auditionGame(id),
  momentId TEXT NOT NULL,
  file TEXT NOT NULL,
  name TEXT NOT NULL,
  -- wrong | ugly | tiring | alike; null when he did not say.
  why TEXT,
  refusedBy TEXT NOT NULL REFERENCES user(id),
  refusedAt INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX auditionRefusal_moment_idx ON auditionRefusal (gameId, momentId, file);
