-- The jobs that wait, the next first (docs/specs/009-generation/generation-queue.md, The board): Jobs asks for the first
-- few every five seconds, and reads no others for it.
CREATE INDEX graphicsJobsWaiting ON graphicsJobs (queuedAt) WHERE status = 'queued';
