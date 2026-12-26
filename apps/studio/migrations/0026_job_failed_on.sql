-- The machines a job failed on, each with when (worker-pool.md, "Another try, another worker"): `{ workerId: ms }`.
-- `lastWorkerId` cannot say it: a machine that declines the job is its last one too.
ALTER TABLE graphicsJobs ADD COLUMN failedOn TEXT;
--> statement-breakpoint
UPDATE graphicsJobs SET failedOn = json_object(lastWorkerId, CAST(strftime('%s', 'now') AS INTEGER) * 1000)
WHERE status = 'queued' AND attempts > 0 AND lastWorkerId IS NOT NULL;
