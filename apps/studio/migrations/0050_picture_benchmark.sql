-- The benchmark of picture models (docs/specs/009-generation/picture-benchmark.md). Each row is as its runner brought it
-- in; the owner's word stands beside it, so that a runner never writes it.
CREATE TABLE pictureBenchCase (
  id TEXT PRIMARY KEY NOT NULL,
  version TEXT NOT NULL,
  mode TEXT NOT NULL,
  sortOrder REAL NOT NULL,
  told TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX pictureBenchCase_mode_idx ON pictureBenchCase (mode, version, sortOrder);
--> statement-breakpoint
CREATE TABLE pictureBenchModel (
  id TEXT PRIMARY KEY NOT NULL,
  sortOrder REAL NOT NULL,
  told TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE pictureBenchResult (
  caseId TEXT NOT NULL REFERENCES pictureBenchCase(id),
  modelId TEXT NOT NULL REFERENCES pictureBenchModel(id),
  runAt TEXT NOT NULL,
  told TEXT NOT NULL,
  ownerVerdict TEXT,
  ownerNote TEXT,
  PRIMARY KEY (caseId, modelId)
);
--> statement-breakpoint
CREATE TABLE pictureBenchDecision (
  mode TEXT PRIMARY KEY NOT NULL,
  modelId TEXT NOT NULL REFERENCES pictureBenchModel(id),
  reasoning TEXT NOT NULL,
  decidedAt TEXT NOT NULL
);
