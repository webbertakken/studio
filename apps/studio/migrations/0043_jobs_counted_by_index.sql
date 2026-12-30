-- Jobs counts the whole queue by state, project and last machine on every look (generation-queue.md, "Reading the
-- queue"). By state and project alone, each count looked every job up, words and all: 66,000 rows and 97 ms at 22,500
-- jobs, the most any page read. This index holds all that a count asks, and answers for the one it replaces.
CREATE INDEX graphicsJobsCounted ON graphicsJobs (status, gameId, lastWorkerId, resolvedAt, maker);
--> statement-breakpoint
DROP INDEX idx_graphicsJobs_status_gameId;
