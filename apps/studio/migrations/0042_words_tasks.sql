-- Words that Claude is asked to write, one row a task (brainstorming.md, Words): the studio tells Runa of each, and she
-- brings its answer back.
CREATE TABLE wordsTask (
  id TEXT PRIMARY KEY NOT NULL,
  uid TEXT NOT NULL REFERENCES user(id),
  call TEXT NOT NULL,
  about TEXT NOT NULL,
  messages TEXT NOT NULL,
  maxCharacters INTEGER NOT NULL,
  state TEXT NOT NULL,
  answer TEXT,
  askedAt INTEGER NOT NULL,
  until INTEGER,
  toldAt INTEGER,
  endedAt INTEGER
);
--> statement-breakpoint
-- How many one member asked for since a moment, and what has had its time.
CREATE INDEX wordsTaskAsked ON wordsTask (uid, askedAt);
--> statement-breakpoint
-- What waits, for the clock that tells Runa again.
CREATE INDEX wordsTaskWaiting ON wordsTask (askedAt) WHERE state = 'waiting';
