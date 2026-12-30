-- Which other machine a machine may lend its processor to (worker-pool.md, Lending): the studio's owner says it on the
-- machine's card. No machine may to begin with.
ALTER TABLE studioWorkers ADD COLUMN mayLendTo TEXT;
