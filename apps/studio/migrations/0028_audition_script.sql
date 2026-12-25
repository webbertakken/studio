-- What a person did with the narrator's lines of a moment (docs/specs/010-audition/audition.md, Narration): one row a
-- moment, as with its sounds. `lines` holds only what differs from the game's own sheet, as JSON.
CREATE TABLE auditionScript (
  gameId TEXT NOT NULL REFERENCES auditionGame(id),
  momentId TEXT NOT NULL,
  lines TEXT NOT NULL,
  settled INTEGER NOT NULL,
  -- Counts every change, so that a choice made on an older one is refused.
  revision INTEGER NOT NULL,
  changedBy TEXT NOT NULL REFERENCES user(id),
  changedAt INTEGER NOT NULL,
  PRIMARY KEY (gameId, momentId)
);
