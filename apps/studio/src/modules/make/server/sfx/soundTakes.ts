import { and, asc, eq } from 'drizzle-orm'
import { createGraphicsDatabase } from '../../../../server/db/graphicsClient'
import { graphicsJobs, studioModels } from '../../../../server/db/graphicsSchema'
import type { SfxDatabase } from '../../../../server/db/sfxClient'
import { studioSfxJobs, type StudioSfxJob } from '../../../../server/db/sfxSchema'
import { getAssetMeta } from '../../../../server/storage/assetMeta'
import { buildVersionedKey } from '../../../../server/storage/assetPath'
/**
 * The SFX tool's worker path (docs/specs/015-studio/music-and-sfx.md, "Sound effects"): a job whose
 * `model` is a registry `sound` model queues a `sound` job of its own id on the generation queue,
 * and its row follows that queue job whenever it is read. The take lands at the queue's default
 * asset name, `<game>/sound/<jobId>`, so a reroll of the same job is the asset's next version.
 */
import { storedRecord } from '../../../../shared/storedJson'
import { telemetry } from '../../../../shared/telemetry'
import {
  decodeSoundTask,
  SOUND_EXTENSION,
  type WorkerSoundTaskPayload,
} from '../../../../shared/types/sound'
import { enqueueGraphicsJob } from '../../../generation/server/enqueue'
import type { OwnHolder } from '../../../generation/server/modelParameterStore'
import { StartSound } from '../../../generation/server/startSound'

/** The queue's folder for a sound job's takes: its kind (generation-queue.md, "Completion"). */
const SOUND_ASSET_TYPE = 'sound'

export type SoundTakeEnv = {
  readonly STUDIO_DB: D1Database
  readonly STUDIO_ASSETS: R2Bucket
  readonly WORKER_CONNECTIONS: DurableObjectNamespace
}

/** A registry model a sound job may name: enabled, of kind `sound`, with its longest sound. */
export type SoundModel = { readonly id: string; readonly maxSeconds: number }

/** The enabled `sound` model of this id, or null when there is none. */
export async function findSoundModel(env: SoundTakeEnv, id: string): Promise<SoundModel | null> {
  const row = await createGraphicsDatabase(env.STUDIO_DB)
    .select({ kind: studioModels.kind, cliDefaultsJson: studioModels.cliDefaultsJson })
    .from(studioModels)
    .where(and(eq(studioModels.id, id), eq(studioModels.enabled, 1)))
    .get()
  if (row?.kind !== 'sound') return null
  const { maxSeconds } = storedRecord(row.cliDefaultsJson)
  if (typeof maxSeconds !== 'number' || !(maxSeconds > 0)) return null
  return { id, maxSeconds }
}

/** The id of the first enabled `sound` model, for a job that names none on a studio without ElevenLabs. */
export async function firstSoundModelId(env: SoundTakeEnv): Promise<string | null> {
  const row = await createGraphicsDatabase(env.STUDIO_DB)
    .select({ id: studioModels.id })
    .from(studioModels)
    .where(and(eq(studioModels.kind, 'sound'), eq(studioModels.enabled, 1)))
    .orderBy(asc(studioModels.id))
    .get()
  return row?.id ?? null
}

/** One take of a job: its words, length, seed and loop. */
export type SoundTake = {
  readonly prompt: string
  readonly seconds: number
  readonly seed: number
  readonly loop: boolean
  /** The sound it varies, or null for one made from the words alone. */
  readonly start: SoundStart | null
}

/** A sound to vary: its absolute address or the sound itself (`StartSound`), and how far to go from it. */
export type SoundStart = { readonly initAudioUrl: string; readonly denoise?: number | undefined }

/** The sound a job's latest take varied: its queue job holds the task as it was sent. */
export async function startOf(
  env: SoundTakeEnv,
  job: { readonly id: string; readonly game: string },
): Promise<SoundStart | null> {
  const row = await createGraphicsDatabase(env.STUDIO_DB)
    .select({ task: graphicsJobs.task })
    .from(graphicsJobs)
    .where(and(eq(graphicsJobs.gameId, job.game), eq(graphicsJobs.id, job.id)))
    .get()
  const task = decodeSoundTask(storedRecord(row?.task ?? null))
  if (!task.ok || task.value.initAudioUrl === undefined) return null
  return { initAudioUrl: task.value.initAudioUrl, denoise: task.value.denoise }
}

/** Queue (or requeue) the job's `sound` job with this take's task. */
export async function queueSoundTake(
  env: SoundTakeEnv,
  job: {
    readonly id: string
    readonly game: string
    readonly model: string
    /** Whose parameter overrides the take is made with, over the team's. */
    readonly own: OwnHolder
    /** The studio's own origin, from which a worker fetches the sound to vary. */
    readonly origin: string
  },
  take: SoundTake,
): Promise<void> {
  const { start } = take
  const task: WorkerSoundTaskPayload = {
    kind: 'sound',
    prompt: take.prompt,
    seconds: take.seconds,
    seed: take.seed,
    loop: take.loop,
    ext: SOUND_EXTENSION,
    ...(start === null
      ? {}
      : { initAudioUrl: await StartSound.addressFor(env.STUDIO_ASSETS, job, start.initAudioUrl) }),
    ...(start?.denoise === undefined ? {} : { denoise: start.denoise }),
  }
  await enqueueGraphicsJob(
    env,
    {
      jobId: job.id,
      gameId: job.game,
      model: job.model,
      prompt: take.prompt,
      task,
    },
    job.own,
  )
  telemetry.trace('sfx', 'sound take queued', {
    jobId: job.id,
    game: job.game,
    model: job.model,
    seconds: take.seconds,
    seed: take.seed,
    loop: take.loop,
    varied: start !== null,
    denoise: start?.denoise ?? null,
  })
}

/** The versioned key of a sound job's take. */
const takeKey = (job: StudioSfxJob, version: number): string =>
  buildVersionedKey(job.game, SOUND_ASSET_TYPE, job.id, version, SOUND_EXTENSION)

type Settled = Pick<StudioSfxJob, 'status' | 'assetKey' | 'error'>

/** What a pending worker job becomes, read from its queue job and the asset's versions. */
async function settlementOf(env: SoundTakeEnv, job: StudioSfxJob): Promise<Settled | null> {
  const queued = await createGraphicsDatabase(env.STUDIO_DB)
    .select({ status: graphicsJobs.status, lastError: graphicsJobs.lastError })
    .from(graphicsJobs)
    .where(and(eq(graphicsJobs.gameId, job.game), eq(graphicsJobs.id, job.id)))
    .get()
  if (!queued) {
    telemetry.incident('sfx', 'a sound job lost its queue job', { jobId: job.id })
    return { status: 'failed', assetKey: job.assetKey, error: 'its queue job is gone' }
  }
  if (queued.status === 'failed') {
    return { status: 'failed', assetKey: job.assetKey, error: queued.lastError ?? 'failed' }
  }
  if (queued.status !== 'done') return null
  const meta = await getAssetMeta(env.STUDIO_ASSETS, job.game, SOUND_ASSET_TYPE, job.id)
  const latest = Math.max(0, ...(meta?.versions ?? []).map((entry) => entry.version))
  if (latest === 0) {
    telemetry.incident('sfx', 'a done sound job has no stored take', { jobId: job.id })
    return { status: 'failed', assetKey: job.assetKey, error: 'its take was not stored' }
  }
  return { status: 'done', assetKey: takeKey(job, latest), error: null }
}

/**
 * A worker job as it stands now: a pending one takes its queue job's outcome (done with its latest
 * take, or failed with the queue's error) and is written back; any other row is answered as it is.
 */
export async function settleSoundJob(
  env: SoundTakeEnv,
  database: SfxDatabase,
  job: StudioSfxJob,
): Promise<StudioSfxJob> {
  if (job.model === null || job.status !== 'pending') return job
  const settled = await settlementOf(env, job)
  if (settled === null) return job
  const updatedAt = new Date().toISOString()
  await database
    .update(studioSfxJobs)
    .set({ ...settled, updatedAt })
    .where(and(eq(studioSfxJobs.id, job.id), eq(studioSfxJobs.status, 'pending')))
  telemetry.trace('sfx', 'sound job settled', {
    jobId: job.id,
    status: settled.status,
    assetKey: settled.assetKey,
  })
  return { ...job, ...settled, updatedAt }
}

/** The version a stored asset key names (`.../v3.wav`), or null without one. */
export const versionOf = (assetKey: string | null): number | null => {
  const match = assetKey === null ? null : /\/v(\d+)\.\w+$/.exec(assetKey)
  return match?.[1] === undefined ? null : Number(match[1])
}
