-- Audition (docs/specs/010-audition/audition.md): a game's sheet as its own key pushed it, who may open it, the sounds
-- made for its moments and what was chosen. Everything hangs on the game's random id; its name stands in one row.
CREATE TABLE auditionGame (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  -- What the game calls itself in its sheet: null until the first push.
  sheetId TEXT,
  sheet TEXT,
  -- The sheet's files, `{ path: '<sha256>.<ext>' }`; their bytes lie under `audition/<id>/`.
  files TEXT NOT NULL DEFAULT '{}',
  keyHash TEXT NOT NULL,
  createdBy TEXT NOT NULL REFERENCES user(id),
  createdAt INTEGER NOT NULL,
  pushedAt INTEGER
);
--> statement-breakpoint
CREATE UNIQUE INDEX auditionGame_key_idx ON auditionGame (keyHash);
--> statement-breakpoint
CREATE TABLE auditionAccess (
  gameId TEXT NOT NULL REFERENCES auditionGame(id),
  userId TEXT NOT NULL REFERENCES user(id),
  may TEXT NOT NULL,
  givenBy TEXT NOT NULL REFERENCES user(id),
  givenAt INTEGER NOT NULL,
  PRIMARY KEY (gameId, userId)
);
--> statement-breakpoint
-- A sound is known by its bytes, so what was chosen still finds it after its moment was renamed, split or joined.
CREATE TABLE auditionTake (
  gameId TEXT NOT NULL REFERENCES auditionGame(id),
  momentId TEXT NOT NULL,
  file TEXT NOT NULL,
  place INTEGER NOT NULL,
  name TEXT NOT NULL,
  prompt TEXT NOT NULL,
  model TEXT NOT NULL,
  seed INTEGER,
  madeBy TEXT NOT NULL REFERENCES user(id),
  madeAt INTEGER NOT NULL,
  PRIMARY KEY (gameId, momentId, file)
);
--> statement-breakpoint
CREATE TABLE auditionSound (
  gameId TEXT NOT NULL REFERENCES auditionGame(id),
  momentId TEXT NOT NULL,
  pool TEXT NOT NULL,
  more TEXT NOT NULL,
  settled INTEGER NOT NULL,
  -- Counts every change, so that a choice made on an older one is refused.
  revision INTEGER NOT NULL,
  changedBy TEXT NOT NULL REFERENCES user(id),
  changedAt INTEGER NOT NULL,
  PRIMARY KEY (gameId, momentId)
);
