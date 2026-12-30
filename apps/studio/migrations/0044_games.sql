-- Games as their agents make them (docs/specs/011-games/games.md): a house has one key and holds games, a game tells its
-- lines and items, a person puts in a word, and the owner gives access to one game or to a whole house.
CREATE TABLE gameHouse (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  keyHash TEXT NOT NULL,
  createdBy TEXT NOT NULL REFERENCES user(id),
  createdAt INTEGER NOT NULL,
  heardAt INTEGER
);
--> statement-breakpoint
CREATE UNIQUE INDEX gameHouse_key_idx ON gameHouse (keyHash);
--> statement-breakpoint
CREATE TABLE houseGame (
  id TEXT PRIMARY KEY NOT NULL,
  houseId TEXT NOT NULL REFERENCES gameHouse(id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  lines TEXT NOT NULL,
  agents INTEGER NOT NULL,
  sheet TEXT,
  toldAt INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX houseGame_slug_idx ON houseGame (houseId, slug);
--> statement-breakpoint
CREATE TABLE gameItem (
  gameId TEXT NOT NULL REFERENCES houseGame(id),
  line TEXT NOT NULL,
  item TEXT NOT NULL,
  told TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (gameId, line, item)
);
--> statement-breakpoint
CREATE INDEX gameItem_newest_idx ON gameItem (gameId, line, at DESC);
--> statement-breakpoint
CREATE TABLE gameWord (
  id TEXT PRIMARY KEY NOT NULL,
  gameId TEXT NOT NULL REFERENCES houseGame(id),
  line TEXT NOT NULL,
  item TEXT NOT NULL,
  kind TEXT NOT NULL,
  stop TEXT,
  place TEXT,
  take TEXT,
  words TEXT NOT NULL,
  reach TEXT NOT NULL,
  saidBy TEXT NOT NULL REFERENCES user(id),
  byAgent INTEGER NOT NULL,
  saidAt INTEGER NOT NULL,
  state TEXT NOT NULL,
  heldBy TEXT,
  heldUntil INTEGER,
  says TEXT,
  endedAt INTEGER
);
--> statement-breakpoint
CREATE INDEX gameWord_item_idx ON gameWord (gameId, line, item, saidAt);
--> statement-breakpoint
-- What a keeper asks for every few seconds: only words that are still open stand in it.
CREATE INDEX gameWord_open_idx ON gameWord (gameId, saidAt) WHERE state IN ('said', 'taken');
--> statement-breakpoint
-- An empty gameId is the whole house, the games that come later too.
CREATE TABLE gameGrant (
  houseId TEXT NOT NULL REFERENCES gameHouse(id),
  gameId TEXT NOT NULL,
  userId TEXT NOT NULL REFERENCES user(id),
  may TEXT NOT NULL,
  givenBy TEXT NOT NULL REFERENCES user(id),
  givenAt INTEGER NOT NULL,
  PRIMARY KEY (houseId, gameId, userId)
);
