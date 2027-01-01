import { sql } from 'drizzle-orm'
import { sqliteTable, text, integer, real, primaryKey } from 'drizzle-orm/sqlite-core'

// Re-export shared studio tables
export { studioFavourites } from './studioSchema'

/** Generation jobs: the queue workers pull from. */
export const graphicsJobs = sqliteTable(
  'graphicsJobs',
  {
    id: text('id').notNull(),
    gameId: text('gameId').notNull(),
    status: text('status').notNull().default('pending'),
    generatedAt: text('generatedAt'),
    model: text('model'),
    vramGbEstimate: real('vramGbEstimate').notNull().default(0),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('lastError'),
    updatedAt: text('updatedAt')
      .notNull()
      .default(sql`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`),
    /** Since when it waits for its turn, which is its place in line (worker-pool.md, "A job's place in line"). */
    queuedAt: text('queuedAt').default(sql`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`),
    prompt: text('prompt'),
    generationMeta: text('generationMeta'),
    claimedBy: text('claimedBy'),
    claimedAt: text('claimedAt'),
    startedAt: text('startedAt'),
    completedAt: text('completedAt'),
    lastWorkerId: text('lastWorkerId'),
    /** Multi-modal task kind: image | llm | audio_stt | audio_tts | video. */
    kind: text('kind').notNull().default('image'),
    /** Structured task payload (Task enum serialised as JSON). */
    task: text('task'),
    /** JSON result for non-binary task kinds (llm + audio_stt). */
    resultJson: text('resultJson'),
    /** JSON `JobProgress`: the stage its worker last named; read only while the job is claimed (migration 0018). */
    progressJson: text('progressJson'),
    /** The extension of a finished job's file (webp, png, wav, svg), so a listing can name it. */
    resultExt: text('resultExt'),
    /**
     * JSON-encoded `ModelSource` (download URLs + engine + CLI args).
     * Resolved at promote time from `studioModels` so the worker
     * never has to know a model name in advance — it just downloads
     * what it's told and dispatches via the matching engine.
     */
    modelSource: text('modelSource'),
    /**
     * Job category key the studio's resolver uses to look up the
     * matching `studioGameSettings(gameId, profileKey)` row.  The
     * studio game sets this per job (e.g. "creature-t2").
     */
    profileKey: text('profileKey').notNull().default('default'),
    /** When a failed job was marked resolved; the queue's lists leave it out unless asked. */
    resolvedAt: text('resolvedAt'),
    /** Who marked it resolved: the actor's label. */
    resolvedBy: text('resolvedBy'),
    /** Why: fixed, superseded, or no fault. */
    resolution: text('resolution'),
    /** Who queued it (`JobMaker.stored`): a private project's job is its maker's alone (migration 0024). */
    maker: text('maker'),
    /** A queued job that ran out of attempts is offered to no machine before this time (migration 0025). */
    retryAt: text('retryAt'),
    /** JSON `FailedOn`: the machines it failed on, each with when (migration 0026). */
    failedOn: text('failedOn'),
    /** How often a machine went away without a word while it made the job (migration 0034). */
    losses: integer('losses').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.gameId, table.id] })],
)

/**
 * Operator-managed model catalogue.  Each row declares one model the
 * studio can generate with: which engine runs it, which files the
 * worker has to download, which capabilities (negative prompt, init
 * image, denoise, ...) the model accepts (`supportedFields`), which
 * of those are surfaced in the UI (`exposedFields`), per-model
 * default settings, and verification state from the static + live
 * checks.  See `plans/0081-studio-model-profile-settings.md`.
 */
export const studioModels = sqliteTable('studioModels', {
  id: text('id').primaryKey(),
  displayName: text('displayName').notNull(),
  /** image | llm | audio_stt | audio_tts | video */
  kind: text('kind').notNull(),
  /** sd-cpp | llama-cpp | synthetic | <future engines> */
  engine: text('engine').notNull(),
  vramGbEstimate: real('vramGbEstimate').notNull().default(0),
  description: text('description'),
  /** JSON-encoded `ModelFile[]` — download list for sd-cpp / llama-cpp. */
  filesJson: text('filesJson').notNull().default('[]'),
  /** JSON-encoded `ModelCliDefaults` — cfg/steps/dims/sampler. */
  cliDefaultsJson: text('cliDefaultsJson').notNull().default('{}'),
  /** JSON array of capability slugs the model accepts. */
  supportedFieldsJson: text('supportedFieldsJson').notNull().default('[]'),
  /** JSON array of capability slugs surfaced in the UI (subset). */
  exposedFieldsJson: text('exposedFieldsJson').notNull().default('[]'),
  /** JSON object: per-model default values keyed by capability slug. */
  defaultSettingsJson: text('defaultSettingsJson').notNull().default('{}'),
  /** JSON `ParameterSchema`: the model's parameters with their original defaults (migration 0014). */
  parameterSchemaJson: text('parameterSchemaJson').notNull().default('[]'),
  /** Result of the most recent static check (HEAD + capability sanity). */
  staticCheckJson: text('staticCheckJson'),
  /** Result of the most recent live check (real verification job). */
  liveCheckJson: text('liveCheckJson'),
  enabled: integer('enabled').notNull().default(1),
  /** Who added it: the actor label (migration 0051); null when not recorded. */
  addedBy: text('addedBy'),
  createdAt: text('createdAt')
    .notNull()
    .default(sql`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`),
  updatedAt: text('updatedAt')
    .notNull()
    .default(sql`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`),
})

/**
 * Reusable task-shape profile.  Declares the capability set a model
 * MUST support to be compatible, plus the profile-level default
 * settings the orchestrator layers under per-game overrides.
 */
/** Whose override a row is (migration 0016): the team's, a member's own, or a connected app's own. */
export const overrideHolderKinds = ['team', 'member', 'app'] as const

/**
 * One override of one model parameter's default, in one layer (models-and-profiles.md, "Parameters"; migration 0016),
 * kept apart from the model's schema so its original stays visible.
 */
export const modelParameterOverrides = sqliteTable(
  'modelParameterOverride',
  {
    modelId: text('modelId')
      .notNull()
      .references(() => studioModels.id, { onDelete: 'cascade' }),
    holderKind: text('holderKind').$type<(typeof overrideHolderKinds)[number]>().notNull(),
    /** The member's or the app's id; '' for the team. */
    holderId: text('holderId').notNull(),
    key: text('key').notNull(),
    /** The value as JSON: a number, a string or a boolean. */
    valueJson: text('valueJson').notNull(),
    updatedAt: text('updatedAt').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.modelId, table.holderKind, table.holderId, table.key] }),
  ],
)

export const studioTaskProfiles = sqliteTable('studioTaskProfiles', {
  id: text('id').primaryKey(),
  displayName: text('displayName').notNull(),
  kind: text('kind').notNull(),
  /** JSON array of capability slugs every compatible model must support. */
  requiredFieldsJson: text('requiredFieldsJson').notNull().default('[]'),
  /** JSON describing where inputs come from (prompt source, init-image source, ...). */
  inputsJson: text('inputsJson').notNull().default('{}'),
  /** JSON describing the expected output (ext, dimensions, ...). */
  outputsJson: text('outputsJson').notNull().default('{}'),
  /** JSON: profile-level default values keyed by capability slug. */
  settingsJson: text('settingsJson').notNull().default('{}'),
  /** Optional default model id — used when a per-game binding omits its model. */
  defaultModelId: text('defaultModelId'),
  enabled: integer('enabled').notNull().default(1),
  createdAt: text('createdAt')
    .notNull()
    .default(sql`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`),
  updatedAt: text('updatedAt')
    .notNull()
    .default(sql`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`),
})

/**
 * Per-game binding of `(gameId, profileKey)` to a chosen profile +
 * model + per-game capability overrides.  StudioGame declares the
 * code-level defaults; this row overlays the operator's edits.
 */

/** Registered local workers. */
export const studioWorkers = sqliteTable('studioWorkers', {
  id: text('id').primaryKey(),
  machineName: text('machineName').notNull(),
  username: text('username').notNull(),
  agentVersion: text('agentVersion').notNull(),
  engine: text('engine').notNull().default('synthetic'),
  vramTotalGb: real('vramTotalGb').notNull().default(0),
  vramThresholdGb: real('vramThresholdGb').notNull().default(0),
  autoStart: integer('autoStart').notNull().default(1),
  /** 1, 0, or null while the worker has not reported it (migration 0050). */
  autoUpdate: integer('autoUpdate'),
  /** 1, 0, or null while the worker has not reported it (migration 0050). */
  startMinimised: integer('startMinimised'),
  /** 'idle', 'active', or null while the worker has not reported it (migration 0050). */
  userPresence: text('userPresence'),
  /** Experimental: 1, 0, or null while the worker has not reported it (migration 0050). */
  onlyWhenIdle: integer('onlyWhenIdle'),
  autoEnabled: integer('autoEnabled').notNull().default(1),
  /** Server-side hold (migration 0062): 1 stops new offers, the worker's own `autoEnabled` stays as it reports it. */
  paused: integer('paused').notNull().default(0),
  /** When the studio paused it, for the worker list. */
  pausedAt: text('pausedAt'),
  /** Why the studio holds it (migration 0073): required of every actor but Webber in person. */
  pauseReason: text('pauseReason'),
  /** The label of the actor that held it (migration 0073). */
  pausedBy: text('pausedBy'),
  supportedModels: text('supportedModels').notNull().default('[]'),
  authTokenHash: text('authTokenHash').notNull(),
  /** Whose machine it is, as the studio's owner says (migration 0027, worker-pool.md, Shared machines); null while unsaid. */
  ownerUid: text('ownerUid'),
  /** Which other worker it may lend its processor to (migration 0041, worker-pool.md, Lending); null for none. */
  mayLendTo: text('mayLendTo'),
  lastHeartbeatAt: text('lastHeartbeatAt'),
  currentJobId: text('currentJobId'),
  /** Stable across reinstalls (migration 0084, worker-pool.md#machine-id); null while unreported. */
  machineId: text('machineId'),
  registeredAt: text('registeredAt')
    .notNull()
    .default(sql`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`),
})

/**
 * Computers that asked to join. Anyone may ask, so every field, and how many wait, has a ceiling
 * (worker-pool.md, Joining the pool); the owner lets each in or turns it away.
 */
export const workerRegistrationRequests = sqliteTable('workerRegistrationRequests', {
  id: text('id').primaryKey(),
  installId: text('installId').notNull(),
  registrationSecretHash: text('registrationSecretHash').notNull(),
  machineName: text('machineName').notNull(),
  username: text('username').notNull(),
  label: text('label'),
  agentVersion: text('agentVersion').notNull(),
  engine: text('engine').notNull(),
  vramTotalGb: real('vramTotalGb').notNull().default(0),
  vramThresholdGb: real('vramThresholdGb').notNull().default(0),
  supportedModels: text('supportedModels').notNull().default('[]'),
  sourceIp: text('sourceIp').notNull().default(''),
  /** The network of `sourceIp` (migration 0032): one network may have only so many waiting. */
  sourceNetwork: text('sourceNetwork'),
  /** The town and country Cloudflare placed it in (migration 0033); null where that is not known. */
  askedFrom: text('askedFrom'),
  userAgent: text('userAgent').notNull().default(''),
  /** pending / approved / rejected */
  status: text('status').notNull().default('pending'),
  requestedAt: text('requestedAt')
    .notNull()
    .default(sql`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`),
  decidedAt: text('decidedAt'),
  decidedBy: text('decidedBy'),
  rejectionReason: text('rejectionReason'),
  /** Populated on approve; mirrors the row created in studioWorkers. */
  issuedWorkerId: text('issuedWorkerId'),
  /** The requesting machine (migration 0084); labels a reinstall, never approves it. */
  machineId: text('machineId'),
  issuedAuthTokenHash: text('issuedAuthTokenHash'),
})

/**
 * Done studio jobs per worker, kind and UTC day (migration 0084, worker-pool.md#contribution).
 * Never pruned: deleting a job or a worker leaves its contribution.
 */
export const studioWorkerContributions = sqliteTable(
  'studioWorkerContributions',
  {
    workerId: text('workerId').notNull(),
    machineId: text('machineId'),
    kind: text('kind').notNull(),
    day: text('day').notNull(),
    jobs: integer('jobs').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.workerId, table.kind, table.day] })],
)

/** What a machine runs for another one, as it tells it (migration 0055, worker-pool.md, Lent runs): no job of the queue. */
export const lentRuns = sqliteTable(
  'lentRun',
  {
    workerId: text('workerId').notNull(),
    id: text('id').notNull(),
    lentTo: text('lentTo').notNull(),
    name: text('name').notNull(),
    repository: text('repository').notNull(),
    /** claimed, done or failed, as a job says it. */
    status: text('status').notNull(),
    startedAt: text('startedAt').notNull(),
    endedAt: text('endedAt'),
    exitCode: integer('exitCode'),
    why: text('why'),
    /** When it began or ended, which is its place among the jobs. */
    updatedAt: text('updatedAt').notNull(),
    /** When its machine last said that it runs. */
    heardAt: text('heardAt').notNull(),
  },
  (table) => [primaryKey({ columns: [table.workerId, table.id] })],
)

/** Worker-streamed log entries. */
export const workerLogs = sqliteTable('workerLogs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  workerId: text('workerId').notNull(),
  jobId: text('jobId'),
  ts: text('ts').notNull(),
  level: text('level').notNull(),
  category: text('category').notNull(),
  message: text('message').notNull(),
})

export type GraphicsJob = typeof graphicsJobs.$inferSelect
export type NewGraphicsJob = typeof graphicsJobs.$inferInsert
export type StudioWorker = typeof studioWorkers.$inferSelect
export type NewStudioWorker = typeof studioWorkers.$inferInsert
export type WorkerRegistrationRequest = typeof workerRegistrationRequests.$inferSelect
export type NewWorkerRegistrationRequest = typeof workerRegistrationRequests.$inferInsert
export type WorkerLog = typeof workerLogs.$inferSelect
export type NewWorkerLog = typeof workerLogs.$inferInsert
