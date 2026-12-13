-- Ideogram 4.6 dev's VRAM estimate matches its 12.5 GiB budget (`maxVramGib`), not 13: a worker takes a job only
-- when its free memory, less a 1 GiB reserve, covers the estimate, so 13 kept a 24 GiB card with a desktop on it
-- waiting while the model fitted. Measured on an RTX 4090: a 12.04 GiB peak on a 1184x880 edit, 11.5 GiB at 1024x768.
-- Only the seed's 13 changes; an estimate an owner set on Models stays.

UPDATE studioModels
SET vramGbEstimate = 12.5,
    updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = 'ideogram-4.6-dev' AND vramGbEstimate = 13;
