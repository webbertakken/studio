-- Brainstorming (brainstorming.md): production DDL of minis' studio, so its rows copy as they are.
CREATE TABLE brainstormIdeas (
  id TEXT PRIMARY KEY,
  brainstormId TEXT NOT NULL,
  uid TEXT NOT NULL,
  queryId TEXT NOT NULL,
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  pictureId TEXT,
  createdAt TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX brainstormIdeasByQuery ON brainstormIdeas (queryId, position);
--> statement-breakpoint
CREATE TABLE brainstormPictures (
  id TEXT PRIMARY KEY,
  brainstormId TEXT NOT NULL,
  uid TEXT NOT NULL,
  queryId TEXT NOT NULL,
  slot TEXT NOT NULL,
  position INTEGER NOT NULL,
  direction TEXT NOT NULL,
  prompt TEXT NOT NULL,
  fullPrompt TEXT NOT NULL,
  modelId TEXT NOT NULL,
  seed INTEGER NOT NULL,
  createdAt TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX brainstormPicturesByQuery ON brainstormPictures (queryId, slot, position);
--> statement-breakpoint
CREATE INDEX brainstormPicturesByOwner ON brainstormPictures (uid);
--> statement-breakpoint
CREATE TABLE brainstormPins (
  id TEXT PRIMARY KEY,
  brainstormId TEXT NOT NULL,
  uid TEXT NOT NULL,
  queryId TEXT NOT NULL,
  view TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  UNIQUE (brainstormId, queryId)
);
--> statement-breakpoint
CREATE TABLE brainstormQueries (
  id TEXT PRIMARY KEY,
  brainstormId TEXT NOT NULL,
  uid TEXT NOT NULL,
  parentId TEXT,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  setIndex INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  directionsState TEXT NOT NULL DEFAULT 'idle',
  directionsError TEXT,
  directionsClaimedAt TEXT,
  wideState TEXT NOT NULL DEFAULT 'idle',
  wideError TEXT,
  wideClaimedAt TEXT,
  deepState TEXT NOT NULL DEFAULT 'idle',
  deepError TEXT,
  deepClaimedAt TEXT,
  ideasState TEXT NOT NULL DEFAULT 'idle',
  ideasError TEXT,
  ideasClaimedAt TEXT,
  createdAt TEXT NOT NULL
, galleryState TEXT NOT NULL DEFAULT 'idle', galleryError TEXT, galleryClaimedAt TEXT);
--> statement-breakpoint
CREATE INDEX brainstormQueriesByParent ON brainstormQueries (parentId, setIndex, position);
--> statement-breakpoint
CREATE INDEX brainstormQueriesByBrainstorm ON brainstormQueries (brainstormId);
--> statement-breakpoint
CREATE TABLE brainstormSaved (
  id TEXT PRIMARY KEY,
  brainstormId TEXT NOT NULL,
  uid TEXT NOT NULL,
  kind TEXT NOT NULL,
  refId TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  UNIQUE (brainstormId, kind, refId)
);
--> statement-breakpoint
CREATE TABLE brainstormWordCalls (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  day TEXT NOT NULL,
  call TEXT NOT NULL,
  model TEXT NOT NULL,
  ok INTEGER NOT NULL,
  neurons REAL NOT NULL DEFAULT 0,
  promptTokens INTEGER NOT NULL DEFAULT 0,
  completionTokens INTEGER NOT NULL DEFAULT 0,
  ms INTEGER NOT NULL,
  createdAt TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX brainstormWordCallsByDay ON brainstormWordCalls (day);
--> statement-breakpoint
CREATE INDEX brainstormWordCallsByOwner ON brainstormWordCalls (uid, createdAt);
--> statement-breakpoint
CREATE TABLE brainstorms (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  title TEXT NOT NULL,
  rootQueryId TEXT NOT NULL,
  focusQueryId TEXT NOT NULL,
  pictureStyle TEXT NOT NULL DEFAULT 'illustration',
  pictureModelId TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
, galleryAngles INTEGER NOT NULL DEFAULT 16);
--> statement-breakpoint
CREATE INDEX brainstormsByOwner ON brainstorms (uid, updatedAt DESC);
