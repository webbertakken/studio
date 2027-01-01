-- Make says how long a model's runs usually take (playground.md, "Pace") and asks it of the model's newest finished
-- runs. This index holds all it asks, so an answer reads those few rows, not every run the model ever made.
CREATE INDEX graphicsJobsFinished ON graphicsJobs (model, completedAt, startedAt) WHERE status = 'done';
