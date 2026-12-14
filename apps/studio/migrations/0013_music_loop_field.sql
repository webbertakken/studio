-- ACE Music V1 Flash makes loops: the worker asks a loop longer, crossfades its tail into its head and cuts it to
-- whole bars (studio-worker `docs/engines/acemusic.md`, Loop), so `loop` joins the model's fields.
UPDATE studioModels
SET supportedFieldsJson = '["caption","lyrics","duration","seed","abc","score","bpm","keyscale","timesignature","sampling","sampler","steps","cfgScale","loop","ext"]',
    exposedFieldsJson = '["caption","lyrics","duration","seed","abc","score","bpm","keyscale","timesignature","sampling","sampler","steps","cfgScale","loop","ext"]',
    updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = 'ace-music-v1-flash';
