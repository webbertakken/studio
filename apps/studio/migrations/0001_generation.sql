-- The generation core, ported from minis' studio with its production table shapes (plan 0293), so its rows copy
-- across unchanged. Hand-written: drizzle-kit owns only the team and auth tables (src/server/db/schema.ts).
CREATE TABLE graphicsJobs (
  id TEXT NOT NULL,
  gameId TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  generatedAt TEXT,
  model TEXT,
  retries INTEGER NOT NULL DEFAULT 0,
  lastError TEXT,
  updatedAt TEXT NOT NULL DEFAULT (datetime('now')), prompt TEXT, generationMeta TEXT, queuedAt TEXT, assignedProxy TEXT, batchId TEXT, vramGbEstimate REAL NOT NULL DEFAULT 0, claimedBy TEXT, claimedAt TEXT, startedAt TEXT, completedAt TEXT, attempts INTEGER NOT NULL DEFAULT 0, lastWorkerId TEXT, kind TEXT NOT NULL DEFAULT 'image', task TEXT, resultJson TEXT, modelSource TEXT, profileKey TEXT NOT NULL DEFAULT 'default',
  PRIMARY KEY (gameId, id)
);
--> statement-breakpoint
CREATE INDEX idx_graphicsJobs_status_gameId ON graphicsJobs (status, gameId);
--> statement-breakpoint
CREATE INDEX idx_graphicsJobs_claimedBy ON graphicsJobs (claimedBy);
--> statement-breakpoint
CREATE INDEX idx_graphicsJobs_kind ON graphicsJobs (kind);
--> statement-breakpoint
CREATE INDEX graphicsJobsById ON graphicsJobs (id);
--> statement-breakpoint
CREATE INDEX graphicsJobsByUpdatedAt ON graphicsJobs (updatedAt);

CREATE TABLE studioAgentLogins (
  id TEXT PRIMARY KEY,
  deviceCodeHash TEXT NOT NULL,
  userCode TEXT NOT NULL,
  label TEXT NOT NULL,
  status TEXT NOT NULL,
  uid TEXT,
  tokenId TEXT,
  createdAt TEXT NOT NULL,
  expiresAt TEXT NOT NULL,
  decidedAt TEXT
);
--> statement-breakpoint
CREATE INDEX idx_studioAgentLogins_userCode ON studioAgentLogins (userCode);

CREATE TABLE studioAgentTokens (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  label TEXT NOT NULL,
  accessHash TEXT NOT NULL UNIQUE,
  accessExpiresAt TEXT NOT NULL,
  refreshHash TEXT NOT NULL UNIQUE,
  previousRefreshHash TEXT,
  refreshExpiresAt TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  lastUsedAt TEXT,
  revokedAt TEXT,
  revokedBy TEXT
);
--> statement-breakpoint
CREATE INDEX idx_studioAgentTokens_uid ON studioAgentTokens (uid);
--> statement-breakpoint
CREATE INDEX idx_studioAgentTokens_previousRefreshHash ON studioAgentTokens (previousRefreshHash);

CREATE TABLE studioAuditLog (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actorKind TEXT NOT NULL,
  actorUid TEXT NOT NULL,
  actorLabel TEXT NOT NULL,
  tokenId TEXT,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  detail TEXT
);
--> statement-breakpoint
CREATE INDEX idx_studioAuditLog_target_at ON studioAuditLog (target, at);
--> statement-breakpoint
CREATE INDEX idx_studioAuditLog_actorKind_at ON studioAuditLog (actorKind, at);

CREATE TABLE studioFavourites (
  uid TEXT NOT NULL,
  assetPath TEXT NOT NULL,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (uid, assetPath)
);

CREATE TABLE studioHostedCalls (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  modelId TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  mode TEXT NOT NULL,
  gameId TEXT NOT NULL,
  requestedBy TEXT NOT NULL,
  assetName TEXT NOT NULL,
  status TEXT NOT NULL,
  reason TEXT,
  error TEXT,
  estimateMicroUsd INTEGER NOT NULL,
  costMicroUsd INTEGER,
  month TEXT NOT NULL,
  taskId TEXT,
  pollingUrl TEXT,
  uploadsJson TEXT,
  resultKey TEXT,
  createdAt TEXT NOT NULL,
  polledAt TEXT,
  settledAt TEXT
);
--> statement-breakpoint
CREATE INDEX studioHostedCallsByMonth ON studioHostedCalls (provider, month);
--> statement-breakpoint
CREATE INDEX studioHostedCallsByStatus ON studioHostedCalls (status);

CREATE TABLE studioHostedProviders (
  provider TEXT PRIMARY KEY,
  capCents INTEGER NOT NULL,
  updatedBy TEXT,
  updatedAt TEXT NOT NULL
);

CREATE TABLE studioModelRoleDefaults (
  role TEXT PRIMARY KEY,
  modelId TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  updatedBy TEXT NOT NULL
);

CREATE TABLE studioModelRoleOverrides (
  gameId TEXT NOT NULL,
  role TEXT NOT NULL,
  modelId TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  updatedBy TEXT NOT NULL,
  PRIMARY KEY (gameId, role)
);

CREATE TABLE studioModels (
  id                  TEXT PRIMARY KEY,
  displayName         TEXT NOT NULL,
  kind                TEXT NOT NULL,
  engine              TEXT NOT NULL,
  vramGbEstimate      REAL NOT NULL DEFAULT 0,
  description         TEXT,
  filesJson           TEXT NOT NULL DEFAULT '[]',
  cliDefaultsJson     TEXT NOT NULL DEFAULT '{}',
  supportedFieldsJson TEXT NOT NULL DEFAULT '[]',
  exposedFieldsJson   TEXT NOT NULL DEFAULT '[]',
  defaultSettingsJson TEXT NOT NULL DEFAULT '{}',
  staticCheckJson     TEXT,
  liveCheckJson       TEXT,
  enabled             INTEGER NOT NULL DEFAULT 1,
  createdAt           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updatedAt           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
, addedBy TEXT);
--> statement-breakpoint
CREATE INDEX idx_studioModels_kind ON studioModels (kind);
--> statement-breakpoint
CREATE INDEX idx_studioModels_enabled ON studioModels (enabled);

CREATE TABLE studioMusicJobs (
  id TEXT PRIMARY KEY,
  game TEXT NOT NULL,
  prompt TEXT NOT NULL,
  tags TEXT,
  mood TEXT,
  duration INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',
  taskId TEXT,
  audioUrl TEXT,
  assetKey TEXT,
  error TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now')),
  createdBy TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX idx_music_jobs_game ON studioMusicJobs (game);
--> statement-breakpoint
CREATE INDEX idx_music_jobs_status ON studioMusicJobs (status);

CREATE TABLE studioMusicPromptRevisions (
  promptId TEXT NOT NULL REFERENCES studioMusicPrompts (id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  title TEXT NOT NULL,
  use TEXT NOT NULL,
  style TEXT NOT NULL,
  lyrics TEXT NOT NULL,
  exclude TEXT NOT NULL,
  notes TEXT NOT NULL,
  actorLabel TEXT NOT NULL,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (promptId, revision)
);

CREATE TABLE studioMusicPrompts (
  id TEXT PRIMARY KEY,
  game TEXT NOT NULL,
  trackName TEXT NOT NULL,
  title TEXT NOT NULL,
  use TEXT NOT NULL,
  style TEXT NOT NULL,
  lyrics TEXT NOT NULL DEFAULT '',
  exclude TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  revision INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'new',
  statusRevision INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedBy TEXT NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_music_prompts_track ON studioMusicPrompts (game, trackName);

CREATE TABLE studioPlaygroundImages (
  id TEXT PRIMARY KEY NOT NULL,
  uid TEXT NOT NULL,
  parentId TEXT,
  origin TEXT NOT NULL,
  prompt TEXT,
  role TEXT,
  modelId TEXT,
  route TEXT,
  runId TEXT,
  status TEXT NOT NULL,
  error TEXT,
  assetKey TEXT,
  width INTEGER,
  height INTEGER,
  estimateMicroUsd INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL
, shape TEXT);
--> statement-breakpoint
CREATE INDEX studioPlaygroundImagesUid ON studioPlaygroundImages (uid, createdAt);

CREATE TABLE studioPlaygroundMeshes (
  id TEXT PRIMARY KEY NOT NULL,
  uid TEXT NOT NULL,
  modelId TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  pictureKey TEXT NOT NULL,
  assetKey TEXT,
  seed INTEGER NOT NULL,
  createdAt TEXT NOT NULL,
  settledAt TEXT
);
--> statement-breakpoint
CREATE INDEX studioPlaygroundMeshesUid ON studioPlaygroundMeshes (uid, createdAt);

CREATE TABLE studioPlaygroundMessages (
  id TEXT PRIMARY KEY NOT NULL,
  uid TEXT NOT NULL,
  conversationId TEXT NOT NULL,
  author TEXT NOT NULL,
  content TEXT NOT NULL,
  modelId TEXT NOT NULL,
  jobId TEXT,
  status TEXT NOT NULL,
  error TEXT,
  createdAt TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX studioPlaygroundMessagesConversation ON studioPlaygroundMessages (uid, conversationId, createdAt);

CREATE TABLE studioPlaygroundSvgs (
  id TEXT PRIMARY KEY NOT NULL,
  uid TEXT NOT NULL,
  modelId TEXT NOT NULL,
  temperature REAL NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  pictureKey TEXT NOT NULL,
  assetKey TEXT,
  createdAt TEXT NOT NULL,
  settledAt TEXT
);
--> statement-breakpoint
CREATE INDEX studioPlaygroundSvgsUid ON studioPlaygroundSvgs (uid, createdAt);

CREATE TABLE studioSfxJobs (
  id TEXT PRIMARY KEY,
  game TEXT NOT NULL,
  prompt TEXT NOT NULL,
  duration REAL,
  status TEXT NOT NULL DEFAULT 'pending',
  assetKey TEXT,
  audioUrl TEXT,
  error TEXT,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now')),
  createdBy TEXT NOT NULL
, model TEXT, seed INTEGER, loop INTEGER);
--> statement-breakpoint
CREATE INDEX idx_sfx_jobs_game ON studioSfxJobs (game);
--> statement-breakpoint
CREATE INDEX idx_sfx_jobs_status ON studioSfxJobs (status);

CREATE TABLE studioTaskProfiles (
  id                 TEXT PRIMARY KEY,
  displayName        TEXT NOT NULL,
  kind               TEXT NOT NULL,
  requiredFieldsJson TEXT NOT NULL DEFAULT '[]',
  inputsJson         TEXT NOT NULL DEFAULT '{}',
  outputsJson        TEXT NOT NULL DEFAULT '{}',
  settingsJson       TEXT NOT NULL DEFAULT '{}',
  defaultModelId     TEXT,
  enabled            INTEGER NOT NULL DEFAULT 1,
  createdAt          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updatedAt          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
--> statement-breakpoint
CREATE INDEX idx_studioTaskProfiles_kind ON studioTaskProfiles (kind);

CREATE TABLE studioWorkerContributions (
  workerId TEXT NOT NULL,
  machineId TEXT,
  kind TEXT NOT NULL,
  day TEXT NOT NULL,
  jobs INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (workerId, kind, day)
);
--> statement-breakpoint
CREATE INDEX studioWorkerContributionsByMachine
  ON studioWorkerContributions (machineId);

CREATE TABLE studioWorkers (
  id TEXT PRIMARY KEY,
  machineName TEXT NOT NULL,
  username TEXT NOT NULL,
  agentVersion TEXT NOT NULL,
  engine TEXT NOT NULL DEFAULT 'synthetic',
  vramTotalGb REAL NOT NULL DEFAULT 0,
  vramThresholdGb REAL NOT NULL DEFAULT 0,
  autoStart INTEGER NOT NULL DEFAULT 1,
  autoEnabled INTEGER NOT NULL DEFAULT 1,
  supportedModels TEXT NOT NULL DEFAULT '[]',
  authTokenHash TEXT NOT NULL,
  lastHeartbeatAt TEXT,
  currentJobId TEXT,
  registeredAt TEXT NOT NULL DEFAULT (datetime('now'))
, autoUpdate INTEGER, startMinimised INTEGER, userPresence TEXT, onlyWhenIdle INTEGER, paused INTEGER NOT NULL DEFAULT 0, pausedAt TEXT, pauseReason TEXT, pausedBy TEXT, machineId TEXT);
--> statement-breakpoint
CREATE INDEX idx_studioWorkers_machineName ON studioWorkers (machineName);
--> statement-breakpoint
CREATE INDEX studioWorkersByMachine ON studioWorkers (machineId);

CREATE TABLE workerLogs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workerId TEXT NOT NULL,
  jobId TEXT,
  ts TEXT NOT NULL,
  level TEXT NOT NULL,
  category TEXT NOT NULL,
  message TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX idx_workerLogs_workerId_ts ON workerLogs (workerId, ts DESC);
--> statement-breakpoint
CREATE INDEX idx_workerLogs_jobId_ts ON workerLogs (jobId, ts DESC);

CREATE TABLE workerRegistrationRequests (
  id TEXT PRIMARY KEY,
  installId TEXT NOT NULL,
  registrationSecretHash TEXT NOT NULL,
  machineName TEXT NOT NULL,
  username TEXT NOT NULL,
  label TEXT,
  agentVersion TEXT NOT NULL,
  engine TEXT NOT NULL,
  vramTotalGb REAL NOT NULL DEFAULT 0,
  vramThresholdGb REAL NOT NULL DEFAULT 0,
  supportedModels TEXT NOT NULL DEFAULT '[]',
  sourceIp TEXT NOT NULL DEFAULT '',
  userAgent TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',  
  requestedAt TEXT NOT NULL DEFAULT (datetime('now')),
  decidedAt TEXT,
  decidedBy TEXT,
  rejectionReason TEXT,
  issuedWorkerId TEXT,
  issuedAuthTokenHash TEXT
, machineId TEXT);
--> statement-breakpoint
CREATE INDEX idx_workerRegistrationRequests_installId
  ON workerRegistrationRequests (installId);
--> statement-breakpoint
CREATE INDEX idx_workerRegistrationRequests_status_requestedAt
  ON workerRegistrationRequests (status, requestedAt);

