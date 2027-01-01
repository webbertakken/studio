-- What a machine runs for another one (docs/specs/009-generation/worker-pool.md, Lent runs), as that machine tells it.
-- It is no job of the queue: nobody here asked for it, and nobody here can run it again.
CREATE TABLE lentRun (
  workerId TEXT NOT NULL,
  id TEXT NOT NULL,
  lentTo TEXT NOT NULL,
  name TEXT NOT NULL,
  repository TEXT NOT NULL,
  -- claimed, done or failed, as a job says it.
  status TEXT NOT NULL,
  startedAt TEXT NOT NULL,
  endedAt TEXT,
  exitCode INTEGER,
  why TEXT,
  -- When it began or ended, which is its place among the jobs.
  updatedAt TEXT NOT NULL,
  -- When its machine last said that it runs.
  heardAt TEXT NOT NULL,
  PRIMARY KEY (workerId, id)
);
--> statement-breakpoint
CREATE INDEX lentRun_updatedAt_idx ON lentRun (updatedAt);
