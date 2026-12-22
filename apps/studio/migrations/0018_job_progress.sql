-- A job's stage and a 3D run's settings (generation-queue.md, "A job's stage"; playground.md, "3D").
-- `progressJson`: the stage a job's worker last named (`{ stage, step, steps, at }`), read only while it is claimed.
ALTER TABLE graphicsJobs ADD COLUMN progressJson TEXT;

-- `parametersJson`: the model parameters a 3D run was made with, by key: its caller's defaults under what it asked.
ALTER TABLE studioPlaygroundMeshes ADD COLUMN parametersJson TEXT NOT NULL DEFAULT '{}';
