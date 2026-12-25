-- Where a computer asked to join from (worker-pool.md, Joining the pool): the town and country as Cloudflare places the
-- request, so the owner who lets it in reads more than the names the computer gave itself.
ALTER TABLE workerRegistrationRequests ADD COLUMN askedFrom TEXT;
