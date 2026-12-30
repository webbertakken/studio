-- The judge that counts (audio-judges.md, "The judges"): it hears sounds and songs, on the worker's torch engine, which
-- fetches its weights itself (studio-worker `docs/engines/judges.md`). Its memory is what a card must have free, as
-- measured. It judges nothing before the owner gives it a role.
-- `INSERT OR IGNORE` keeps a row a studio already holds.
INSERT OR IGNORE INTO studioModels (id, displayName, kind, engine, vramGbEstimate, description, filesJson, cliDefaultsJson, supportedFieldsJson, exposedFieldsJson, defaultSettingsJson, parameterSchemaJson, staticCheckJson, liveCheckJson, enabled, createdAt, updatedAt, addedBy)
VALUES (
  'counting-judge',
  'Counting judge',
  'audio_judge',
  'torch',
  4.2,
  'Says how well takes of a sound or a song fit what they are for, never whether somebody will like them. CLAP2 by LAION (Apache-2.0); Audiobox Aesthetics by Meta (CC BY 4.0).',
  '[]',
  '{"cfgScale":1,"steps":1,"width":0,"height":0,"pipeline":"counting_judge","maxVramGib":3.1,"keepWarmSeconds":300}',
  '["brief","questions","captions","takes"]',
  '["brief","questions","captions","takes"]',
  '{}',
  '[]',
  NULL,
  NULL,
  1,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
  'migration 0040'
);
