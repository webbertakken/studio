-- A failed job marked resolved (generation-queue.md, "Resolved failures"): when, by whom and why. The job
-- stays failed; the queue's lists leave it out unless asked.
ALTER TABLE graphicsJobs ADD COLUMN resolvedAt text;
--> statement-breakpoint
ALTER TABLE graphicsJobs ADD COLUMN resolvedBy text;
--> statement-breakpoint
ALTER TABLE graphicsJobs ADD COLUMN resolution text;
