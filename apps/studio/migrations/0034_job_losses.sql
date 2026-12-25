-- How often a machine went away without a word while it made the job (worker-pool.md, "A job that takes its machine
-- down"): the second time ends it, so that it takes no third one down.
ALTER TABLE graphicsJobs ADD COLUMN losses INTEGER NOT NULL DEFAULT 0;
