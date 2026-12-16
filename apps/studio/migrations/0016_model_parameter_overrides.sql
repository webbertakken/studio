-- A model's parameter overrides in layers (models-and-profiles.md, "Parameters"): the team's, each member's own (their
-- agents set it too) and each connected app's own, one row per parameter. A job takes its caller's own override, else
-- the team's, else the model's original; a value its request asks for wins over all three. The team's overrides move
-- here from `studioModels.parameterOverridesJson`, which goes.
CREATE TABLE modelParameterOverride (
  modelId TEXT NOT NULL REFERENCES studioModels(id) ON DELETE CASCADE,
  -- `team`, `member` (holderId: the member's id) or `app` (holderId: the app's id); a team override's holderId is ''.
  holderKind TEXT NOT NULL CHECK (holderKind IN ('team', 'member', 'app')),
  holderId TEXT NOT NULL,
  -- The parameter's key, as the model spells it (`sampling.music.top_k`).
  key TEXT NOT NULL,
  -- The value as JSON: a number, a string or a boolean.
  valueJson TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (modelId, holderKind, holderId, key),
  CHECK ((holderKind = 'team') = (holderId = ''))
);

INSERT INTO modelParameterOverride (modelId, holderKind, holderId, key, valueJson, updatedAt)
SELECT studioModels.id, 'team', '', override.key,
  CASE override.type WHEN 'true' THEN 'true' WHEN 'false' THEN 'false' ELSE json_quote(override.value) END,
  studioModels.updatedAt
FROM studioModels, json_each(studioModels.parameterOverridesJson) AS override
WHERE override.type IN ('true', 'false', 'integer', 'real', 'text');

ALTER TABLE studioModels DROP COLUMN parameterOverridesJson;
