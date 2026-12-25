/**
 * SFX generation routes (docs/specs/015-studio/music-and-sfx.md, "Sound effects").
 * POST /generate: ElevenLabs makes it at once, or a registry `sound` model queues it for a worker
 * GET /jobs: a game's jobs, worker jobs settled from their queue jobs
 * GET /jobs/:id: one job, settled the same way
 * POST /jobs/:id/regenerate: the job's next take with its model, as the asset's next version
 */

import { eq, desc } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import type { StudioAuthContext } from '../../../../../server/auth'
import type { StudioAuthEnv } from '../../../../../server/auth'
import type { SfxDatabase } from '../../../../../server/db/sfxClient'
import { studioSfxJobs, type StudioSfxJob } from '../../../../../server/db/sfxSchema'
import { foundRow } from '../../../../../server/shared/foundRow'
import { logProviderFailure } from '../../../../../server/shared/ProviderApiError'
import { uploadAsset } from '../../../../../server/storage'
import { AssetFolder } from '../../../../../server/storage/assetFolder'
import { OwnersProjects } from '../../../../../server/storage/ownersProjects'
import { Codec, decodedBody, messageOf, type Decoded } from '../../../../../shared/kernel'
import { Text } from '../../../../../shared/kernel'
import {
  isSoundDenoise,
  randomSoundSeed,
  SoundLimits,
  soundSecondsRefusal,
  SOUND_MODEL_ID,
} from '../../../../../shared/types/sound'
import { OverrideHolder } from '../../../../generation/server/modelParameterStore'
import { StartSound } from '../../../../generation/server/startSound'
import { refuseWithoutKey } from '../../../../hosted/server/providerKeys'
import { generateSoundEffect } from '../providers/elevenlabs'
import {
  findSoundModel,
  firstSoundModelId,
  queueSoundTake,
  settleSoundJob,
  startOf,
  versionOf,
  type SoundModel,
  type SoundStart,
  type SoundTake,
} from '../soundTakes'

export type SfxEnv = StudioAuthEnv & {
  ASSETS: Fetcher
  STUDIO_DB: D1Database
  STUDIO_ASSETS: R2Bucket
  WORKER_CONNECTIONS: DurableObjectNamespace
  ELEVENLABS_API_KEY?: string
}

type SfxApp = { Bindings: SfxEnv; Variables: { database: SfxDatabase } } & StudioAuthContext
type SfxContext = Context<SfxApp>

/** The job `:id` names, or the answer to send. */
const jobOf = async (c: SfxContext) => {
  const row = await c
    .get('database')
    .select()
    .from(studioSfxJobs)
    .where(eq(studioSfxJobs.id, c.req.param('id') ?? ''))
    .get()
  const isOpen = row !== undefined && OwnersProjects.areOpenTo(c.get('role'), row.game)
  return foundRow(c, isOpen ? row : null, 'Job not found')
}

/** ElevenLabs' accepted durations, in seconds. */
const ELEVENLABS_DURATION = { min: 0.5, max: 30 } as const

const decodeRegenerate = Codec.object({
  prompt: Codec.optional(Codec.string),
  duration: Codec.optional(Codec.number),
  seed: Codec.optional(Codec.number),
  loop: Codec.optional(Codec.boolean),
  initAudioUrl: Codec.optional(Codec.string),
  denoise: Codec.optional(Codec.number),
})

/** What a take may ask: a new prompt, length, seed or loop. */
type TakeRequest = Decoded<typeof decodeRegenerate>

const decodeGenerate = Codec.object({
  project: Codec.optional(Codec.string),
  prompt: Codec.optional(Codec.string),
  duration: Codec.optional(Codec.number),
  model: Codec.optional(Codec.string),
  seed: Codec.optional(Codec.number),
  loop: Codec.optional(Codec.boolean),
  initAudioUrl: Codec.optional(Codec.string),
  denoise: Codec.optional(Codec.number),
})

const NO_SEED_OR_LOOP = 'seed and loop need a sound model: ElevenLabs takes neither'
const NO_START = 'initAudioUrl and denoise need a sound model: ElevenLabs varies no sound'

/** A job as the routes answer it: its row and the version its asset key names. */
const viewOf = (job: StudioSfxJob) => ({ ...job, version: versionOf(job.assetKey) })

/** Why this seed is refused, or null for a whole number in range. */
const seedRefusal = (seed: number): string | null =>
  Number.isInteger(seed) && seed >= 0 && seed <= SoundLimits.maxSeed
    ? null
    : `seed must be a whole number from 0 to ${SoundLimits.maxSeed}, not ${seed}`

/**
 * The sound a request varies, or why it is refused.
 * What the request leaves out comes from `stored`, so a reroll varies the same sound as far.
 */
function soundStartOf(
  request: TakeRequest,
  stored: SoundStart | null,
  here: string,
): SoundStart | null | string {
  const asked = request.initAudioUrl
  const start = asked === undefined ? null : StartSound.read(asked, here)
  if (start !== null && 'refusal' in start) return start.refusal
  const initAudioUrl = start?.address ?? stored?.initAudioUrl
  const { denoise } = request
  if (denoise !== undefined && !isSoundDenoise(denoise)) {
    return `denoise must be above 0 and at most 1, not ${denoise}`
  }
  if (initAudioUrl === undefined) {
    return denoise === undefined ? null : 'denoise needs the sound to vary: give initAudioUrl'
  }
  return { initAudioUrl, denoise: denoise ?? (asked === undefined ? stored?.denoise : undefined) }
}

/**
 * The take a sound model makes for this request, or why it is refused. What the request leaves out
 * comes from `stored` (a reroll keeps its length and loop), else the defaults; a seed left out is
 * drawn afresh, so every take is new and reproducible.
 */
function soundTakeOf(
  model: SoundModel,
  prompt: string,
  request: TakeRequest,
  stored: { readonly duration: number | null; readonly loop: boolean | null } | null,
  start: SoundStart | null,
): SoundTake | string {
  const seconds = request.duration ?? stored?.duration ?? SoundLimits.defaultSeconds
  const refusal =
    soundSecondsRefusal(seconds, model.maxSeconds) ??
    (request.seed === undefined ? null : seedRefusal(request.seed))
  if (refusal !== null) return refusal
  return {
    prompt,
    seconds,
    seed: request.seed ?? randomSoundSeed(),
    loop: request.loop ?? stored?.loop ?? false,
    start,
  }
}

/** The enabled sound model a job names, or a 400 that names it. */
async function soundModelOr400(c: SfxContext, id: string): Promise<SoundModel | Response> {
  const model = await findSoundModel(c.env, id)
  return (
    model ??
    c.json(
      { error: `${id} is no enabled sound model (try ${SOUND_MODEL_ID}, or leave model out)` },
      400,
    )
  )
}

/** ElevenLabs makes the take at once: a new job, or the next version of an existing one. */
async function elevenLabsTake(
  c: SfxContext,
  job: { readonly id: string; readonly game: string },
  request: { readonly prompt: string; readonly duration: number | null },
): Promise<{ assetKey: string; version: number } | { error: string }> {
  try {
    const result = await generateSoundEffect(c.env.ELEVENLABS_API_KEY ?? '', {
      prompt: request.prompt,
      durationSeconds: request.duration ?? undefined,
    })
    const upload = await uploadAsset(c.env.STUDIO_ASSETS, {
      game: job.game,
      type: 'sfx',
      name: job.id,
      data: result.audioBuffer,
      ext: 'mp3',
      createdBy: c.get('uid'),
    })
    return { assetKey: upload.versionedKey, version: upload.version }
  } catch (error) {
    logProviderFailure(`[SFX] Generation failed for ${job.id}`, error)
    return { error: messageOf(error, 'Generation failed') }
  }
}

type NewJob = { readonly id: string; readonly game: string; readonly prompt: string }

/** A new job a sound model makes: a pending row, and its sound job queued. */
async function generateWithModel(
  c: SfxContext,
  job: NewJob,
  modelId: string,
  request: TakeRequest,
) {
  const model = await soundModelOr400(c, modelId)
  if (model instanceof Response) return model
  const start = soundStartOf(request, null, c.req.url)
  if (typeof start === 'string') return c.json({ error: start }, 400)
  const take = soundTakeOf(model, job.prompt, request, null, start)
  if (typeof take === 'string') return c.json({ error: take }, 400)
  const now = new Date().toISOString()
  await c
    .get('database')
    .insert(studioSfxJobs)
    .values({
      ...job,
      duration: take.seconds,
      status: 'pending',
      model: model.id,
      seed: take.seed,
      loop: take.loop,
      createdAt: now,
      updatedAt: now,
      createdBy: c.get('uid'),
    })
  await queueSoundTake(
    c.env,
    {
      id: job.id,
      game: job.game,
      model: model.id,
      own: OverrideHolder.ownOf(c.get('uid'), c.get('app')),
      origin: c.env.STUDIO_ORIGIN ?? new URL(c.req.url).origin,
    },
    take,
  )
  return c.json({ id: job.id, status: 'pending' }, 202)
}

/** A new job ElevenLabs makes at once: a done row with its take, or a failed one. */
async function generateWithElevenLabs(c: SfxContext, job: NewJob, request: TakeRequest) {
  if (request.seed !== undefined || request.loop !== undefined) {
    return c.json({ error: NO_SEED_OR_LOOP }, 400)
  }
  if (request.initAudioUrl !== undefined || request.denoise !== undefined) {
    return c.json({ error: NO_START }, 400)
  }
  const { duration } = request
  if (
    duration !== undefined &&
    (duration < ELEVENLABS_DURATION.min || duration > ELEVENLABS_DURATION.max)
  ) {
    return c.json({ error: 'Duration must be between 0.5 and 30 seconds' }, 400)
  }
  const unconfigured = refuseWithoutKey(c, 'ELEVENLABS_API_KEY')
  if (unconfigured) return unconfigured

  const made = await elevenLabsTake(c, job, { prompt: job.prompt, duration: duration ?? null })
  const now = new Date().toISOString()
  const row = {
    ...job,
    duration: duration ?? null,
    createdAt: now,
    updatedAt: now,
    createdBy: c.get('uid'),
  }
  const database = c.get('database')
  if ('error' in made) {
    await database.insert(studioSfxJobs).values({ ...row, status: 'failed', error: made.error })
    return c.json({ id: job.id, error: made.error, status: 'failed' }, 502)
  }
  await database.insert(studioSfxJobs).values({ ...row, status: 'done', assetKey: made.assetKey })
  return c.json({ id: job.id, status: 'done', ...made }, 201)
}

/** A sound model's next take of a job: refused while one is pending, else requeued. */
async function regenerateWithModel(
  c: SfxContext,
  stored: StudioSfxJob,
  modelId: string,
  request: TakeRequest,
) {
  const database = c.get('database')
  const existing = await settleSoundJob(c.env, database, stored)
  if (existing.status === 'pending') {
    return c.json({ error: 'Its previous take is still being made' }, 409)
  }
  const model = await soundModelOr400(c, modelId)
  if (model instanceof Response) return model
  const prompt = Text.nonEmpty(request.prompt?.trim()) ?? stored.prompt
  const start = soundStartOf(request, await startOf(c.env, stored), c.req.url)
  if (typeof start === 'string') return c.json({ error: start }, 400)
  const take = soundTakeOf(model, prompt, request, existing, start)
  if (typeof take === 'string') return c.json({ error: take }, 400)
  await database
    .update(studioSfxJobs)
    .set({
      prompt,
      duration: take.seconds,
      seed: take.seed,
      loop: take.loop,
      status: 'pending',
      error: null,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(studioSfxJobs.id, stored.id))
  await queueSoundTake(
    c.env,
    {
      id: stored.id,
      game: stored.game,
      model: model.id,
      own: OverrideHolder.ownOf(c.get('uid'), c.get('app')),
      origin: c.env.STUDIO_ORIGIN ?? new URL(c.req.url).origin,
    },
    take,
  )
  return c.json({ id: stored.id, status: 'pending' }, 202)
}

/** ElevenLabs' next take of a job, made at once as the asset's next version. */
async function regenerateWithElevenLabs(c: SfxContext, stored: StudioSfxJob, request: TakeRequest) {
  if (request.seed !== undefined || request.loop !== undefined) {
    return c.json({ error: NO_SEED_OR_LOOP }, 400)
  }
  if (request.initAudioUrl !== undefined || request.denoise !== undefined) {
    return c.json({ error: NO_START }, 400)
  }
  const prompt = Text.nonEmpty(request.prompt?.trim()) ?? stored.prompt
  const duration = request.duration ?? stored.duration
  const unconfigured = refuseWithoutKey(c, 'ELEVENLABS_API_KEY')
  if (unconfigured) return unconfigured

  const made = await elevenLabsTake(c, stored, { prompt, duration })
  if ('error' in made) return c.json({ error: made.error }, 502)

  await c
    .get('database')
    .update(studioSfxJobs)
    .set({
      prompt,
      duration: duration ?? null,
      status: 'done',
      assetKey: made.assetKey,
      error: null,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(studioSfxJobs.id, stored.id))
  return c.json({ id: stored.id, status: 'done', ...made })
}

export const generateRoutes = new Hono<SfxApp>()

  .post('/generate', async (c) => {
    const decoded = await decodedBody(c.req, decodeGenerate)
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const { project: game, prompt, model, ...request } = decoded.value

    if (!prompt?.trim()) {
      return c.json({ error: 'Prompt is required' }, 400)
    }
    if (!game?.trim()) {
      return c.json({ error: 'Project is required' }, 400)
    }
    const refusal = AssetFolder.projectRefusal(game)
    if (refusal !== null) return c.json({ error: refusal }, 400)
    const closed = OwnersProjects.refusal(c.get('role'), game)
    if (closed !== null) return c.json(closed, 403)

    const job = { id: crypto.randomUUID(), game, prompt }
    // No model named: ElevenLabs when its key is set, else the first enabled sound model (IA, Make: Sound).
    const chosen =
      model ?? (c.env.ELEVENLABS_API_KEY?.trim() ? undefined : await firstSoundModelId(c.env))
    return chosen === undefined || chosen === null
      ? generateWithElevenLabs(c, job, request)
      : generateWithModel(c, job, chosen, request)
  })

  .get('/jobs', async (c) => {
    const game = c.req.query('project')

    if (!game) {
      return c.json({ error: 'project query parameter is required' }, 400)
    }
    if (!OwnersProjects.areOpenTo(c.get('role'), game)) return c.json({ jobs: [] })

    const database = c.get('database')
    const rows = await database
      .select()
      .from(studioSfxJobs)
      .where(eq(studioSfxJobs.game, game))
      .orderBy(desc(studioSfxJobs.createdAt))
    const jobs = await Promise.all(rows.map((row) => settleSoundJob(c.env, database, row)))

    return c.json({ jobs: jobs.map(viewOf) })
  })

  .get('/jobs/:id', async (c) => {
    const found = await jobOf(c)
    if (found.refusal) return found.refusal

    return c.json({ job: viewOf(await settleSoundJob(c.env, c.get('database'), found.row)) })
  })

  .post('/jobs/:id/regenerate', async (c) => {
    // No body keeps everything as stored; a body that does not read is refused, never ignored.
    const text = await c.req.text()
    const decoded = await decodedBody(
      { json: async (): Promise<unknown> => (text.trim() === '' ? {} : JSON.parse(text)) },
      decodeRegenerate,
    )
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)

    const found = await jobOf(c)
    if (found.refusal) return found.refusal
    const stored = found.row

    return stored.model === null
      ? regenerateWithElevenLabs(c, stored, decoded.value)
      : regenerateWithModel(c, stored, stored.model, decoded.value)
  })
