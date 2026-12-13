-- Songs on the studio's workers (models-and-profiles.md, "Music model"; information-architecture.md, Make: Music).
--
-- A Music job either goes to Suno through Apiframe (`model` null) or to a registry `music` model on a worker: then
-- it records the model, the take's seed, every option it was asked with (`settingsJson`, so a song can be made again
-- with its settings or a new seed) and what the model planned for it (`planJson`: seed, length, tempo, key, metre,
-- score; the job's `generationMeta`, kept once the take lands).
ALTER TABLE studioMusicJobs ADD COLUMN model text;
--> statement-breakpoint
ALTER TABLE studioMusicJobs ADD COLUMN seed integer;
--> statement-breakpoint
ALTER TABLE studioMusicJobs ADD COLUMN settingsJson text;
--> statement-breakpoint
ALTER TABLE studioMusicJobs ADD COLUMN planJson text;
--> statement-breakpoint
-- Seed `ace-music-v1-flash`, ACE Music V1 Flash: songs with vocals or instrumentals from a description and lyrics,
-- up to ten minutes, on a studio worker's acemusic engine (studio-worker `docs/engines/acemusic.md`), which downloads
-- its own weights: no files. The worker plans its service for a 12 GiB card at most (`maxVramGib`): 6.4 GiB held
-- warm, 10 GiB at a song's peak on an RTX 4090, so an estimate of 11. It stays warm for ten minutes after a song.
--
-- LICENCE: ACE Music v1 Flash Community License: commercial use is free under US$500k yearly revenue, and a product
-- others use shows "ACE Music", linked to https://acemusic.ai, where its music is made or played (Make: Music does).
-- Each worker's operator accepts it by switching the model on; the worker's seed does so for them.
-- `INSERT OR IGNORE` keeps an existing row and re-runs as they are.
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
  'ace-music-v1-flash',
  'ACE Music V1 Flash',
  'music',
  'ace-music',
  11,
  'Songs with vocals or instrumentals from a description and lyrics, up to ten minutes, as 48 kHz stereo, on the worker''s GPU with ACE Music V1 Flash. ACE Music v1 Flash Community License; free commercial use under US$500k revenue, crediting ACE Music (acemusic.ai) where its music is played.',
  '[]',
  '{"cfgScale":0,"steps":0,"width":0,"height":0,"maxSeconds":600,"keepWarmSeconds":600,"maxVramGib":12}',
  '["caption","lyrics","duration","seed","abc","score","bpm","keyscale","timesignature","sampling","sampler","steps","cfgScale","ext"]',
  '["caption","lyrics","duration","seed","abc","score","bpm","keyscale","timesignature","sampling","sampler","steps","cfgScale","ext"]',
  '{}',
  NULL,
  NULL,
  1
);
