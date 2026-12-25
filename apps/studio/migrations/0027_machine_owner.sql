-- Whose machine a worker is (worker-pool.md, Own machines): the studio's owner says it, the machine never does. A machine
-- without an owner is given no job that only its maker's own machines may do.
ALTER TABLE studioWorkers ADD COLUMN ownerUid TEXT;
