-- Reports (docs/specs/012-reports/reports.md). A report stays here until Reflex has it, with its picture.
CREATE TABLE sentReport (
  id TEXT PRIMARY KEY NOT NULL,
  reporter TEXT NOT NULL REFERENCES user(id),
  at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  details TEXT,
  whole TEXT NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  tryAt INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX sentReport_tryAt_idx ON sentReport (tryAt);
--> statement-breakpoint
CREATE INDEX sentReport_reporter_idx ON sentReport (reporter);
--> statement-breakpoint
-- Who ever reported, and until when they read what was answered: nobody else is asked about at Reflex.
CREATE TABLE reportReader (
  userId TEXT PRIMARY KEY NOT NULL REFERENCES user(id),
  readAt INTEGER NOT NULL
);
--> statement-breakpoint
-- The releases of the studio that Reflex was told of: an answer waits until its version came out.
CREATE TABLE toldRelease (
  release TEXT PRIMARY KEY NOT NULL,
  toldAt INTEGER NOT NULL
);
