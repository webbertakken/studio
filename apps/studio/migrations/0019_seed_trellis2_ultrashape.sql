-- The chained mesh model (models-and-profiles.md, "Chained mesh model"): TRELLIS.2 makes the shape, UltraShape refines
-- it and TRELLIS.2 textures it, as one job of three stages on one worker (studio-worker `docs/engines/torch.md`,
-- Chains). Its parameters are the worker's model options, one group per stage; `refine` switches the Refine stage.
-- `INSERT OR IGNORE` keeps a row a studio already holds.
INSERT OR IGNORE INTO studioModels (id, displayName, kind, engine, vramGbEstimate, description, filesJson, cliDefaultsJson, supportedFieldsJson, exposedFieldsJson, defaultSettingsJson, parameterSchemaJson, staticCheckJson, liveCheckJson, enabled, createdAt, updatedAt, addedBy)
VALUES (
  'trellis2-ultrashape',
  'TRELLIS.2 + UltraShape',
  'mesh',
  'torch',
  11.5,
  'A picture to a refined, textured GLB in three stages: TRELLIS.2 makes the shape, UltraShape 1.0 sharpens it (a switch), TRELLIS.2 textures it. Playground only, never published.',
  '[]',
  '{"cfgScale":7.5,"steps":12,"width":1024,"height":1024,"pipeline":"trellis2_ultrashape","maxVramGib":11,"lowVram":true,"resolution":512,"decimationTarget":40000,"textureSize":1024}',
  '["image","seed","options"]',
  '["image","seed","options"]',
  '{}',
  '[{"key":"shape_resolution","label":"Resolution","help":"The grid the shape is made on. Finer keeps thin parts; it takes longer and more memory.","level":"basic","group":"Shape","type":"choice","default":512,"choices":[512,1024,1536]},{"key":"shape_steps","label":"Steps","help":"Sampling steps of the shape. More can add detail and takes longer.","level":"advanced","group":"Shape","type":"number","default":12,"min":1,"max":50,"step":1,"whole":true},{"key":"shape_guidance","label":"Guidance","help":"How closely the shape follows the picture.","level":"advanced","group":"Shape","type":"number","default":7.5,"min":0,"max":20,"step":0.1,"whole":false},{"key":"refine","label":"Refine","help":"Sharpen the shape with UltraShape before it is textured.","level":"basic","group":"Refine","type":"toggle","default":true},{"key":"refine_steps","label":"Steps","help":"Sampling steps of the refinement. Fewer is faster and keeps less fine detail.","level":"basic","group":"Refine","type":"number","default":50,"min":1,"max":100,"step":1,"whole":true},{"key":"refine_guidance","label":"Guidance","help":"How closely the refinement follows the picture.","level":"advanced","group":"Refine","type":"number","default":5,"min":0,"max":20,"step":0.1,"whole":false},{"key":"refine_resolution","label":"Surface grid","help":"The grid the refined surface is read from. Finer shows more detail and takes more memory.","level":"advanced","group":"Refine","type":"number","default":1024,"min":256,"max":1024,"step":128,"whole":true},{"key":"refine_latents","label":"Detail tokens","help":"How many points of the shape the refinement works on. More keeps more detail and takes more memory.","level":"advanced","group":"Refine","type":"number","default":16384,"min":4096,"max":16384,"step":4096,"whole":true},{"key":"triangles","label":"Triangles","help":"How many triangles the finished model keeps. More holds a finer shape and makes a larger file.","level":"basic","group":"Texture","type":"number","default":40000,"min":10000,"max":400000,"step":10000,"whole":true},{"key":"texture_size","label":"Texture size","help":"Pixels per side of the textures.","level":"basic","group":"Texture","type":"choice","default":1024,"choices":[512,1024,2048,4096]},{"key":"texture_steps","label":"Steps","help":"Sampling steps of the texture. More can add detail and takes longer.","level":"advanced","group":"Texture","type":"number","default":12,"min":1,"max":50,"step":1,"whole":true},{"key":"texture_resolution","label":"Texture grid","help":"The grid the texture is sampled on. 1024 is finer and takes more memory.","level":"advanced","group":"Texture","type":"choice","default":512,"choices":[512,1024]}]',
  NULL,
  NULL,
  1,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
  'migration 0019'
);
