-- Seed `ideogram-4.6-dev`, Ideogram 4.6 dev, as production holds it since the data move: pictures from words, and
-- instruction edits of a reference picture, on a studio worker's torch engine (pipeline `ideogram46`), fetching its
-- own FP8 weights at a pinned revision. Measured on an RTX 4090: an 11.5 GiB peak on a 1024x768 picture and an edit,
-- so a 12.5 GiB budget and an estimate of 13. It runs 12 steps without guidance; `cfgScale` is required by the
-- worker's parser and unused.
--
-- LICENCE: Ideogram 4.6 Non-Commercial: commercial use is free while annual revenue is under US$1M, never as a hosted
-- model service. The weights are gated: each worker's operator accepts the licence on Hugging Face and keeps a read
-- token at `<models_root>/hf-cache/token`; a worker without it fails the job, retried elsewhere.
-- `INSERT OR IGNORE` keeps production's row and re-runs as they are.

INSERT OR IGNORE INTO studioModels (
  id,
  displayName,
  kind,
  engine,
  vramGbEstimate,
  description,
  filesJson,
  cliDefaultsJson,
  supportedFieldsJson,
  exposedFieldsJson,
  defaultSettingsJson,
  staticCheckJson,
  liveCheckJson,
  enabled
) VALUES (
  'ideogram-4.6-dev',
  'Ideogram 4.6 dev',
  'image',
  'torch',
  13,
  'Pictures from words, and precise edits of a reference picture by words, on the worker''s GPU with Ideogram 4.6 dev (FP8, its own magic prompt). Ideogram 4.6 Non-Commercial; free commercial use under US$1M revenue.',
  '[]',
  '{"cfgScale":1,"steps":12,"width":1024,"height":1024,"pipeline":"ideogram46","maxVramGib":12.5}',
  '["prompt","refImage","seed","widthHeight","ext"]',
  '["prompt","refImage","seed","widthHeight","ext"]',
  '{}',
  NULL,
  NULL,
  1
);
