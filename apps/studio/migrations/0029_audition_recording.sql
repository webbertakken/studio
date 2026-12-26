-- The narrator's lines as they were said again (docs/specs/010-audition/audition.md, Money): one row a call to the hosted
-- voice, written before the call, so that its characters are counted whatever becomes of it.
CREATE TABLE auditionRecording (
  id TEXT PRIMARY KEY,
  gameId TEXT NOT NULL REFERENCES auditionGame(id),
  lineId TEXT NOT NULL,
  language TEXT NOT NULL,
  words TEXT NOT NULL,
  -- What was sent: the direction for the voice, then the words.
  said TEXT NOT NULL,
  voice TEXT NOT NULL,
  model TEXT NOT NULL,
  -- Reserved before the call, then what the voice's maker counted.
  characters INTEGER NOT NULL,
  -- 'saying', 'said' or 'failed'.
  state TEXT NOT NULL,
  -- Its file once it is said.
  file TEXT,
  madeBy TEXT NOT NULL REFERENCES user(id),
  madeAt INTEGER NOT NULL
);
CREATE INDEX auditionRecording_game_idx ON auditionRecording (gameId, lineId);
