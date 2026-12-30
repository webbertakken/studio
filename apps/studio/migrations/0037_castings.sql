-- Castings (docs/specs/010-audition/castings.md): the back and forth that finds the sounds of one moment. One row holds
-- all a step needs, so that a page that looks at it each second reads one row.
CREATE TABLE auditionCasting (
  id TEXT PRIMARY KEY,
  gameId TEXT NOT NULL REFERENCES auditionGame(id),
  momentId TEXT NOT NULL,
  subject TEXT NOT NULL,
  -- writing | making | hearing, then done | stopped | failed.
  state TEXT NOT NULL,
  -- What it was cast for, as JSON: kept as it was, whatever is pushed meanwhile.
  brief TEXT NOT NULL,
  -- Its questions, passes, ideas and the jobs that are out, as JSON (shared/casting/castingWork.ts).
  work TEXT NOT NULL,
  -- The shortlist, and why every other take is left out, as JSON (shared/casting/castingVerdict.ts).
  result TEXT NOT NULL,
  -- What it waits for, in words; null while it is at work.
  waits TEXT,
  -- Why it ended as it did, when that needs saying.
  why TEXT,
  -- Counts every step and every stop, so that a step that was overtaken writes nothing.
  revision INTEGER NOT NULL,
  -- Until then one step has it to itself; a step that died lets go by itself.
  busyUntil INTEGER NOT NULL,
  -- Somebody wanted to step it meanwhile, so the step looks once more before it lets go.
  again INTEGER NOT NULL,
  -- Steps in a row that began and never ended.
  stumbles INTEGER NOT NULL,
  -- It is not stepped before then: the writer's budget is spent, or it was asked too fast.
  wakeAt INTEGER NOT NULL,
  steppedAt INTEGER NOT NULL,
  -- Its jobs in the queue, and whether it waits for a free place there.
  inFlight INTEGER NOT NULL,
  wantsRoom INTEGER NOT NULL,
  startedBy TEXT NOT NULL REFERENCES user(id),
  startedAt INTEGER NOT NULL,
  endedAt INTEGER
);
--> statement-breakpoint
CREATE INDEX auditionCasting_moment_idx ON auditionCasting (gameId, momentId, startedAt);
--> statement-breakpoint
CREATE INDEX auditionCasting_running_idx ON auditionCasting (gameId, momentId) WHERE endedAt IS NULL;
--> statement-breakpoint
CREATE INDEX auditionCasting_due_idx ON auditionCasting (steppedAt) WHERE endedAt IS NULL;
--> statement-breakpoint
CREATE INDEX auditionCasting_room_idx ON auditionCasting (subject, inFlight) WHERE inFlight > 0;
--> statement-breakpoint
CREATE INDEX auditionCasting_waiting_idx ON auditionCasting (subject, startedAt, id) WHERE wantsRoom = 1;
--> statement-breakpoint
-- The takes of a casting, up to 88. No page of a game reads them; those on a shortlist are copied into auditionTake.
CREATE TABLE auditionCastingTake (
  castingId TEXT NOT NULL REFERENCES auditionCasting(id),
  -- Its idea and its try: "1a-3".
  id TEXT NOT NULL,
  -- Null for one that was lost; the gate keeps nothing of what it turns away.
  file TEXT,
  seconds REAL,
  -- Why nobody hears it: what the gate found, or why it was lost.
  why TEXT,
  -- What the judge said of it, as JSON; null until it was heard.
  heard TEXT,
  PRIMARY KEY (castingId, id)
);
