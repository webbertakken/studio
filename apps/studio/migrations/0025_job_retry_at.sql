-- When a job that ran out of attempts is tried again (generation-queue.md, "Trying again"): no machine is offered it
-- before then.
ALTER TABLE graphicsJobs ADD COLUMN retryAt TEXT;
--> statement-breakpoint
-- The failures still open that ran out of attempts are due now.
UPDATE graphicsJobs SET status = 'queued', retryAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE status = 'failed' AND resolvedAt IS NULL AND attempts = 3
  AND gameId NOT IN ('_warmup', '_verification', '_bench');
--> statement-breakpoint
UPDATE graphicsJobs SET resolvedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), resolvedBy = 'the studio',
  resolution = 'No fault: offered by a build older than its task during a rollout; such a job is tried again since #52'
WHERE id = 'eb904667-1682-4985-98b6-4d08ffd2eacf' AND status = 'failed' AND resolvedAt IS NULL;
