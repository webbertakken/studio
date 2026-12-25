-- The songs that were made for a place with music (docs/specs/010-audition/audition.md, Music): a row a song. How loud it
-- is and how it runs are measured before it is filed, as no page reads a whole song to draw it.
CREATE TABLE auditionSong (
  gameId TEXT NOT NULL REFERENCES auditionGame(id),
  momentId TEXT NOT NULL,
  file TEXT NOT NULL,
  title TEXT NOT NULL,
  -- What a musician would say of it: "112 beats a minute, E minor".
  about TEXT,
  prompt TEXT NOT NULL,
  model TEXT NOT NULL,
  seed INTEGER,
  seconds REAL NOT NULL,
  -- The whole song, in K-weighted dB.
  level REAL NOT NULL,
  -- How loud it is from its beginning to its end, 0 to 100, as JSON.
  shape TEXT NOT NULL,
  madeBy TEXT NOT NULL REFERENCES user(id),
  madeAt INTEGER NOT NULL,
  PRIMARY KEY (gameId, momentId, file)
);
-- Which songs the game plays at a place, in turn: one row a place, as with a moment's sounds. `pool` holds their files.
CREATE TABLE auditionMusic (
  gameId TEXT NOT NULL REFERENCES auditionGame(id),
  momentId TEXT NOT NULL,
  pool TEXT NOT NULL,
  settled INTEGER NOT NULL,
  -- Counts every change, so that a choice made on an older one is refused.
  revision INTEGER NOT NULL,
  changedBy TEXT NOT NULL REFERENCES user(id),
  changedAt INTEGER NOT NULL,
  PRIMARY KEY (gameId, momentId)
);
