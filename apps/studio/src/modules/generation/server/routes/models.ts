/**
 * CRUD + verification routes for the operator-managed model
 * registry.  Each row in `studioModels` declares one model the
 * studio can generate with: engine, files, CLI defaults, supported
 * capabilities, exposed capabilities, per-model defaults, and the
 * results of the most recent static + live verification.
 *
 * See `plans/0081-studio-model-profile-settings.md` Phase D.1 + D.2 + D.3
 * for the design.  All routes are gated by the studio admin
 * allowlist (the parent module's `studioAuthMiddleware`).
 *
 * Static check (D.2): on every save, HEAD every file URL, validate
 * `cliDefaults` shape, warn when an sd-cpp model offloads to the CPU without `mmap`, validate
 * `exposedFields ⊆ supportedFields`. A failed check is a warning: the model still saves.
 *
 * Live check (D.3): operator-triggered.  Enqueues a tiny
 * verification job against the model; the worker runs it as a normal
 * job and the studio writes the result back to `liveCheckJson` when
 * the job completes.
 */

import { and, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { requireStudioAdmin } from '../../../../server/auth/adminAccess'
import type { GraphicsDatabase } from '../../../../server/db/graphicsClient'
import {
  graphicsJobs,
  studioModels,
  studioTaskProfiles,
} from '../../../../server/db/graphicsSchema'
import {
  isJudgePipeline,
  isTorchPipeline,
  TORCH_PIPELINE_KINDS,
  TORCH_PIPELINES,
  WORKER_TASK_KINDS,
  type WorkerTaskKind,
} from '../../../../shared'
import {
  Codec,
  decodedBody,
  isPlainObject,
  isUnknownArray,
  isOneOf,
  memberOf,
  parseWholeNumber,
} from '../../../../shared/kernel'
import {
  isModelEngine,
  MODEL_ENGINES,
  type HuggingFaceModelAnswer,
  type ModelInUse,
  type ModelsAnswer,
  type ModelStaticCheck,
  type VerificationAnswer,
} from '../../../../shared/registry/views'
import { CAPABILITY_REGISTRY, isSubset, missingFrom } from '../../../../shared/types/capabilities'
import { isTextOnlyLlmModel } from '../../../../shared/types/languageModels'
import { MusicLimits } from '../../../../shared/types/music'
import { SoundLimits } from '../../../../shared/types/sound'
import { resolveHuggingFaceModel } from '../huggingFace'
import { resolveModelSourceFromDatabase } from '../resolveModelSource'
import type { GraphicsApp } from '../types'
import { buildVerificationTask } from '../verification/buildVerificationTask'
import { VERIFICATION_GAME_ID } from '../verification/liveCheck'
import { notifyJobCreated } from '../WorkerConnections/doClient'
import {
  decodeModelInput,
  storedModelColumns,
  storedModelInput,
  storedModelView,
  type ModelInput,
} from './storedModel'

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

function isKnownKind(value: unknown): value is WorkerTaskKind {
  return isOneOf(WORKER_TASK_KINDS, value)
}

function capabilitySlugsForKind(kind: WorkerTaskKind): readonly string[] {
  return CAPABILITY_REGISTRY[kind]
}

// ---------------------------------------------------------------------------
// Body validation
// ---------------------------------------------------------------------------

type ValidationError = { readonly field: string; readonly reason: string }

/** A body that does not parse as JSON (empty included): answered 400, never thrown out as a 500. */
const NOT_JSON = { error: 'the request body must be JSON' } as const

function validateModelInput(body: unknown):
  | {
      ok: true
      value: ModelInput
    }
  | { ok: false; errors: readonly ValidationError[] } {
  const errors: ValidationError[] = []
  if (!isPlainObject(body)) {
    return { ok: false, errors: [{ field: '', reason: 'body must be an object' }] }
  }
  const b = body

  if (typeof b.id !== 'string' || b.id.length === 0) {
    errors.push({ field: 'id', reason: 'id must be a non-empty string' })
  }
  if (typeof b.displayName !== 'string' || b.displayName.length === 0) {
    errors.push({ field: 'displayName', reason: 'displayName must be a non-empty string' })
  }
  if (!isKnownKind(b.kind)) {
    errors.push({
      field: 'kind',
      reason: `kind must be one of ${WORKER_TASK_KINDS.join(', ')}`,
    })
  }
  if (!isModelEngine(b.engine)) {
    errors.push({
      field: 'engine',
      reason: `engine must be one of ${MODEL_ENGINES.join(', ')}`,
    })
  }

  const supportedFields = isUnknownArray(b.supportedFields) ? b.supportedFields : []
  const exposedFields = isUnknownArray(b.exposedFields) ? b.exposedFields : []

  if (isKnownKind(b.kind)) {
    const known = capabilitySlugsForKind(b.kind)
    const supportedStrings = supportedFields.filter((s): s is string => typeof s === 'string')
    const unknownSupported = missingFrom(supportedStrings, known)
    if (unknownSupported.length > 0) {
      errors.push({
        field: 'supportedFields',
        reason: `unknown capability slug(s) for kind ${b.kind}: ${unknownSupported.join(', ')}`,
      })
    }
    // Text-only language models are forbidden in the studio for now (models-and-profiles.md).
    if (isTextOnlyLlmModel({ kind: b.kind, supportedFields: supportedStrings })) {
      errors.push({
        field: 'supportedFields',
        reason:
          'text_llm_forbidden: a language model must read images (capability images); text-only language models are forbidden in the studio for now',
      })
    }
    const exposedStrings = exposedFields.filter((s): s is string => typeof s === 'string')
    if (!isSubset(exposedStrings, supportedStrings)) {
      errors.push({
        field: 'exposedFields',
        reason: `exposedFields must be a subset of supportedFields (missing: ${missingFrom(
          exposedStrings,
          supportedStrings,
        ).join(', ')})`,
      })
    }
  }

  if (errors.length > 0) return { ok: false, errors }
  const decoded = decodeModelInput(body)
  if (decoded.ok) return { ok: true, value: decoded.value }
  const { path = '', message } = decoded.violation
  return { ok: false, errors: [{ field: path, reason: message }] }
}

// ---------------------------------------------------------------------------
// Static check
// ---------------------------------------------------------------------------

type FileHeadProbe = (url: string) => Promise<{ ok: boolean; bytes: number | null }>

const defaultProbe: FileHeadProbe = async (url) => {
  try {
    const response = await fetch(url, { method: 'HEAD' })
    if (!response.ok) return { ok: false, bytes: null }
    return { ok: true, bytes: parseWholeNumber(response.headers.get('content-length')) }
  } catch {
    return { ok: false, bytes: null }
  }
}

/**
 * An sd-cpp model that offloads to the CPU without memory-mapping pins a copy of every weight in host
 * RAM for the whole job (14 to 23 GB measured; model-registry.md, "Memory"). A warning, never a
 * refusal: the model still saves (models-and-profiles.md, "Verification").
 */
const OFFLOAD_WITHOUT_MMAP_WARNING =
  'cliDefaults.offloadToCpu without mmap: sd-cli pins a copy of every weight in RAM for the whole job; add "mmap": true to cliDefaults'

/**
 * A torch (mesh, svg, image or judge) model's CLI defaults (models-and-profiles.md, "Verification"): a known pipeline that
 * makes the model's kind, a positive budget the VRAM estimate covers, and no files (its pipeline fetches its
 * own weights).
 */
function torchDefaultsErrors(model: ModelInput): string[] {
  const cli: Record<string, unknown> = model.cliDefaults ?? {}
  const errors: string[] = []
  if (model.kind === 'audio_judge') {
    if (!isJudgePipeline(cli.pipeline))
      errors.push(
        'cliDefaults.pipeline must be a judge, as in qwen25_omni_judge, for kind audio_judge',
      )
  } else if (!isTorchPipeline(cli.pipeline)) {
    errors.push(
      `cliDefaults.pipeline must be one of ${TORCH_PIPELINES.join(', ')} for engine torch`,
    )
  } else if (TORCH_PIPELINE_KINDS[cli.pipeline] !== model.kind) {
    errors.push(
      `cliDefaults.pipeline ${cli.pipeline} makes ${TORCH_PIPELINE_KINDS[cli.pipeline]} models, not ${model.kind}`,
    )
  }
  const budget = cli.maxVramGib
  if (typeof budget !== 'number' || budget <= 0) {
    errors.push('cliDefaults.maxVramGib (the device-memory budget) is required for engine torch')
  } else if ((model.vramGbEstimate ?? 0) < budget) {
    errors.push(`vramGbEstimate must cover cliDefaults.maxVramGib (${budget}) for engine torch`)
  }
  if ((model.files ?? []).length > 0) errors.push('a torch model downloads no files')
  return errors
}

/** A conversion model (model-conversion.md): a `model_convert` tool on the worker's CPU, no files. */
function convertDefaultsErrors(model: ModelInput): string[] {
  const errors: string[] = []
  if (model.kind !== 'model_convert') errors.push('engine convert runs model_convert models only')
  if ((model.files ?? []).length > 0) errors.push('a convert model downloads no files')
  if ((model.vramGbEstimate ?? 0) !== 0) {
    errors.push('a convert model runs on the CPU: vramGbEstimate must be 0')
  }
  return errors
}

/** The files every sa3-cpp model downloads, one of each (models-and-profiles.md, "Sound model"). */
const SA3_FILE_ROLES = [
  'tokenizer',
  'text-encoder',
  'conditioner',
  'diffusion-model',
  'vae',
] as const

/** A sound model: kind `sound`, one file of each of its roles, and the longest sound it makes. */
function sa3DefaultsErrors(model: ModelInput): string[] {
  const errors: string[] = []
  if (model.kind !== 'sound') errors.push('engine sa3-cpp runs sound models only')
  const roles = (model.files ?? []).map((file) => file.role)
  const countOf = (role: string) => roles.filter((held) => held === role).length
  const missing = SA3_FILE_ROLES.filter((role) => countOf(role) === 0)
  const doubled = SA3_FILE_ROLES.filter((role) => countOf(role) > 1)
  if (missing.length > 0) {
    errors.push(`an sa3-cpp model needs one file of each role: ${missing.join(', ')} missing`)
  }
  if (doubled.length > 0) {
    errors.push(`an sa3-cpp model needs one file of each role: ${doubled.join(', ')} doubled`)
  }
  const maxSeconds = model.cliDefaults?.maxSeconds
  if (typeof maxSeconds !== 'number' || !(maxSeconds > 0) || maxSeconds > SoundLimits.maxSeconds) {
    errors.push(
      `cliDefaults.maxSeconds (the longest sound, at most ${SoundLimits.maxSeconds}) is required for engine sa3-cpp`,
    )
  }
  return errors
}

/** A music model (models-and-profiles.md, "Music model"): kind `music`, no files (the program downloads its own
 * weights), and the longest song it makes. */
function aceMusicDefaultsErrors(model: ModelInput): string[] {
  const errors: string[] = []
  if (model.kind !== 'music') errors.push('engine ace-music runs music models only')
  if ((model.files ?? []).length > 0) {
    errors.push('an ace-music model downloads no files: acemusic fetches its own weights')
  }
  const maxSeconds = model.cliDefaults?.maxSeconds
  if (typeof maxSeconds !== 'number' || !(maxSeconds > 0) || maxSeconds > MusicLimits.maxSeconds) {
    errors.push(
      `cliDefaults.maxSeconds (the longest song, at most ${MusicLimits.maxSeconds}) is required for engine ace-music`,
    )
  }
  return errors
}

/** A known kind's capability fields: every supported one known, every exposed one supported. */
function capabilityFieldErrors(model: ModelInput): string[] {
  if (!isKnownKind(model.kind)) return []
  const errors: string[] = []
  const known = capabilitySlugsForKind(model.kind)
  const supported = model.supportedFields ?? []
  const exposed = model.exposedFields ?? []
  const unknownSupported = missingFrom(supported, known)
  if (unknownSupported.length > 0) {
    errors.push(`unknown supportedFields for kind ${model.kind}: ${unknownSupported.join(', ')}`)
  }
  if (!isSubset(exposed, supported)) {
    errors.push(
      `exposedFields not a subset of supportedFields: ${missingFrom(exposed, supported).join(', ')}`,
    )
  }
  return errors
}

/** A local engine's required CLI defaults, and offload without mmap on sd-cpp. A judge draws nothing: it has none. */
function cliDefaultsErrors(model: ModelInput): string[] {
  if (model.kind === 'audio_judge') return []
  if (model.engine !== 'sd-cpp' && model.engine !== 'llama-cpp' && model.engine !== 'torch') {
    return []
  }
  const errors: string[] = []
  const cli = model.cliDefaults ?? {}
  for (const k of ['cfgScale', 'steps', 'width', 'height'] as const) {
    if (typeof cli[k] !== 'number') {
      errors.push(`cliDefaults.${k} is required for engine ${model.engine}`)
    }
  }
  if (model.engine === 'sd-cpp' && cli.offloadToCpu === true && cli.mmap !== true) {
    errors.push(OFFLOAD_WITHOUT_MMAP_WARNING)
  }
  return errors
}

/** Pure helper: run the static check for one model row. */
async function runStaticCheck(
  model: ModelInput,
  probe: FileHeadProbe = defaultProbe,
): Promise<ModelStaticCheck> {
  const checkedAt = new Date().toISOString()
  const errors: string[] = []
  const fileSizes: Record<string, number | null> = {}

  errors.push(...capabilityFieldErrors(model))

  errors.push(...cliDefaultsErrors(model))

  if (model.engine === 'torch') errors.push(...torchDefaultsErrors(model))
  if (model.engine === 'convert') errors.push(...convertDefaultsErrors(model))
  if (model.engine === 'sa3-cpp') errors.push(...sa3DefaultsErrors(model))
  if (model.engine === 'ace-music') errors.push(...aceMusicDefaultsErrors(model))

  for (const file of model.files ?? []) {
    const result = await probe(file.url)
    fileSizes[file.filename] = result.bytes
    if (!result.ok) errors.push(`HEAD ${file.url} (role=${file.role}) failed`)
  }

  if (errors.length > 0) {
    return { ok: false, checkedAt, fileSizes, error: errors.join('; ') }
  }
  return { ok: true, checkedAt, fileSizes }
}

// ---------------------------------------------------------------------------
// Persistence helpers
// ---------------------------------------------------------------------------

/** A stored model's answer; one whose row no longer reads (logged) is a server error. */
const unreadable = (id: string) => ({ error: `stored model ${id} no longer reads` })

/** Whether the registry already holds a model under this id. */
const modelExists = async (database: GraphicsDatabase, id: string): Promise<boolean> => {
  const existing = await database
    .select({ id: studioModels.id })
    .from(studioModels)
    .where(eq(studioModels.id, id))
    .get()
  return existing !== undefined
}

/** Saves a new model with the static check it ran and who added it; the row as stored. */
const insertModel = (
  database: GraphicsDatabase,
  input: ModelInput,
  staticCheck: ModelStaticCheck,
  addedBy: string,
) =>
  database
    .insert(studioModels)
    .values({ id: input.id, ...storedModelColumns(input, staticCheck), addedBy })
    .returning()
    .get()

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export const modelsRoutes = new Hono<GraphicsApp>()

  .get('/models', async (c) => {
    const database = c.get('database')
    const kindFilter = c.req.query('kind')
    const rows = await database.select().from(studioModels).all()
    const filtered = kindFilter ? rows.filter((row) => row.kind === kindFilter) : rows
    const models = filtered.flatMap((row) => storedModelView(row) ?? [])
    return c.json({ models } satisfies ModelsAnswer)
  })

  .get('/models/:id', async (c) => {
    const database = c.get('database')
    const row = await database
      .select()
      .from(studioModels)
      .where(eq(studioModels.id, c.req.param('id')))
      .get()
    if (!row) return c.json({ error: 'model not found' }, 404)
    const view = storedModelView(row)
    return view ? c.json(view) : c.json(unreadable(row.id), 500)
  })

  .post('/models', requireStudioAdmin, async (c) => {
    const body = await decodedBody(c.req, Codec.unknown)
    if (!body.ok) return c.json(NOT_JSON, 400)
    const result = validateModelInput(body.value)
    if (!result.ok) return c.json({ errors: result.errors }, 400)
    const input = result.value
    const database = c.get('database')
    if (await modelExists(database, input.id)) {
      return c.json({ error: `model ${input.id} already exists; use PATCH to update` }, 409)
    }

    const staticCheck = await runStaticCheck(input)
    const row = await insertModel(database, input, staticCheck, c.get('actor').label)
    const view = storedModelView(row)
    return view ? c.json(view, 201) : c.json(unreadable(row.id), 500)
  })

  // Add a model by pasting a HuggingFace link. Resolves the link into a single-file sd-cpp image
  // model (direct file link, or a repo with exactly one weight file), HEAD-verifies it, and
  // persists it through the same pipeline as a manual add.
  .post('/models/from-huggingface', requireStudioAdmin, async (c) => {
    const body = await decodedBody(c.req, Codec.unknown)
    if (!body.ok) return c.json(NOT_JSON, 400)
    const { url, displayName, vramGbEstimate } = isPlainObject(body.value) ? body.value : {}
    if (typeof url !== 'string' || url === '') return c.json({ error: 'url is required' }, 400)
    const resolved = await resolveHuggingFaceModel(url, {
      displayName: typeof displayName === 'string' ? displayName : undefined,
      vramGbEstimate: typeof vramGbEstimate === 'number' ? vramGbEstimate : undefined,
    })
    if (!resolved.ok) return c.json({ error: resolved.error }, resolved.status)

    const validation = validateModelInput(resolved.draft)
    if (!validation.ok) return c.json({ errors: validation.errors }, 400)
    const input = validation.value
    const database = c.get('database')

    if (await modelExists(database, input.id)) {
      return c.json({ error: `model ${input.id} already exists; edit it from the registry` }, 409)
    }

    // HEAD-verify the download URL so a bad link is caught at add time, not at generation time.
    const staticCheck = await runStaticCheck(input)
    const row = await insertModel(database, input, staticCheck, c.get('actor').label)
    const model = storedModelView(row)
    if (!model) return c.json(unreadable(row.id), 500)
    return c.json({ model, staticCheck } satisfies HuggingFaceModelAnswer, 201)
  })

  .patch('/models/:id', requireStudioAdmin, async (c) => {
    const sent = await decodedBody(c.req, Codec.unknown)
    if (!sent.ok) return c.json(NOT_JSON, 400)
    const body = sent.value
    const id = c.req.param('id')
    const row = await c
      .get('database')
      .select()
      .from(studioModels)
      .where(eq(studioModels.id, id))
      .get()
    if (!row) return c.json({ error: 'model not found' }, 404)

    // Merge: incoming body replaces individual columns; everything
    // unspecified preserves the existing value.
    if (!isPlainObject(body)) return c.json({ error: 'the request body must be an object' }, 400)
    const current = storedModelInput(row)
    if (!current) return c.json(unreadable(id), 500)
    const validation = validateModelInput({ ...current, ...body, id })
    if (!validation.ok) return c.json({ errors: validation.errors }, 400)
    const staticCheck = await runStaticCheck(validation.value)

    const database = c.get('database')
    const [updated] = await database
      .update(studioModels)
      .set(storedModelColumns(validation.value, staticCheck))
      .where(eq(studioModels.id, id))
      .returning()
      .all()
    if (!updated) return c.json({ error: 'model not found' }, 404)
    const view = storedModelView(updated)
    return view ? c.json(view) : c.json(unreadable(id), 500)
  })

  .delete('/models/:id', requireStudioAdmin, async (c) => {
    const id = c.req.param('id')
    const database = c.get('database')
    const profiles = await database
      .select({ id: studioTaskProfiles.id })
      .from(studioTaskProfiles)
      .where(eq(studioTaskProfiles.defaultModelId, id))
      .all()
    const referencedBy = profiles.map((profile) => `profile:${profile.id}`)
    if (referencedBy.length > 0) {
      return c.json(
        { error: 'model is bound by one or more profiles', referencedBy } satisfies ModelInUse,
        409,
      )
    }
    const result = await database.delete(studioModels).where(eq(studioModels.id, id)).run()
    if (result.meta.changes === 0) return c.json({ error: 'model not found' }, 404)
    return c.json({ deleted: id })
  })

  // Re-run the static check on demand without persisting model edits.
  .post('/models/:id/verify-static', requireStudioAdmin, async (c) => {
    const database = c.get('database')
    const row = await database
      .select()
      .from(studioModels)
      .where(eq(studioModels.id, c.req.param('id')))
      .get()
    if (!row) return c.json({ error: 'model not found' }, 404)
    const input = storedModelInput(row)
    if (!input) return c.json(unreadable(row.id), 500)
    const staticCheck = await runStaticCheck(input)
    await database
      .update(studioModels)
      .set({ staticCheckJson: JSON.stringify(staticCheck) })
      .where(and(eq(studioModels.id, row.id)))
      .run()
    return c.json(staticCheck)
  })

  // Live check (D.3): enqueue a tiny kind-specific verification job
  // against this model.  The job flows through the normal queue → WS
  // offer → worker pipeline; when it completes, the `/complete` route
  // writes the result back to `liveCheckJson` (see queue.ts).  The
  // operator needs at least one compatible worker online for the job
  // to actually run.  Returns immediately with the enqueued job id.
  .post('/models/:id/verify-run', requireStudioAdmin, async (c) => {
    const database = c.get('database')
    const id = c.req.param('id')
    const row = await database.select().from(studioModels).where(eq(studioModels.id, id)).get()
    if (!row) return c.json({ error: 'model not found' }, 404)

    const modelSource = await resolveModelSourceFromDatabase(database, id)
    if (!modelSource) {
      return c.json({ error: `model "${id}" is disabled or has an unknown engine` }, 400)
    }

    const kind = memberOf(WORKER_TASK_KINDS, row.kind)
    if (kind === null) return c.json({ error: `model "${id}" has an unknown kind` }, 400)
    const verification = buildVerificationTask(kind, id, new URL(c.req.url).origin)
    const jobId = `verify-${id.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 100)}-${Date.now()}`
    // A verification job needs at least what the model itself needs (a mesh model's whole budget).
    const vramGbEstimate = Math.max(verification.vramGbEstimate, row.vramGbEstimate)
    await database
      .insert(graphicsJobs)
      .values({
        id: jobId,
        gameId: VERIFICATION_GAME_ID,
        status: 'queued',
        model: id,
        modelSource: JSON.stringify(modelSource),
        vramGbEstimate,
        attempts: 0,
        kind: row.kind,
        task: verification.taskJson,
      })
      .run()

    const namespace = (c.env as { WORKER_CONNECTIONS?: DurableObjectNamespace } | undefined)
      ?.WORKER_CONNECTIONS
    if (namespace) {
      try {
        c.executionCtx.waitUntil(
          notifyJobCreated(namespace, {
            jobId,
            gameId: VERIFICATION_GAME_ID,
            model: id,
            vramGbEstimate,
            kind,
            modelSource: JSON.stringify(modelSource),
            taskInput: null,
          }),
        )
      } catch {
        void notifyJobCreated(namespace, {
          jobId,
          gameId: VERIFICATION_GAME_ID,
          model: id,
          vramGbEstimate,
          kind,
          modelSource: JSON.stringify(modelSource),
          taskInput: null,
        })
      }
    }

    return c.json({ verificationJobId: jobId } satisfies VerificationAnswer, 201)
  })
