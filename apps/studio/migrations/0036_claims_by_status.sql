-- The claims a machine left (worker-pool.md, "Stale claims") are found by status: a handful of jobs is claimed at any
-- time. By machine they were found among every job it has made, 10,000 for the busiest, on each reconnect. Nothing else
-- looked jobs up by machine, and each claim, refusal and failure wrote to this index.
DROP INDEX IF EXISTS idx_graphicsJobs_claimedBy;
