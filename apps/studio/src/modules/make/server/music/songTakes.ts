/**
 * The Music tool's worker path (models-and-profiles.md, "Music model"; information-architecture.md, Make: Music): a
 * job whose `model` is a registry `music` model queues a `music` job of its own id on the generation queue, and its
 * row follows that queue job whenever it is read. The take lands at the queue's default asset name,
 * `<project>/music/<jobId>`, and what the model planned (its `generationMeta`) is kept on the row.
 */
import { and, asc, eq } from 'drizzle-orm'
import { createGraphicsDatabase } from '../../../../server/db/graphicsClient'
import { graphicsJobs, studioModels } from '../../../../server/db/graphicsSchema'
import type { MusicDatabase } from '../../../../server/db/musicClient'
import { studioMusicJobs, type StudioMusicJob } from '../../../../server/db/musicSchema'
import { getAssetMeta } from '../../../../server/storage/assetMeta'
import { buildVersionedKey } from '../../../../server/storage/assetPath'
import { Json } from '../../../../shared/kernel'
import type { SongRecord } from '../../../../shared/music/songs'
import { SongWords } from '../../../../shared/music/songWords'
import { storedRecord } from '../../../../shared/storedJson'
import { telemetry } from '../../../../shared/telemetry'
import {
  type ParameterDefault,
  ModelParameters,
  OverrideLayers,
} from '../../../../shared/types/modelParameters'
import {
  decodeSongMeta,
  decodeSongSettings,
  songExtensionOf,
  MusicLimits,
  type SongSettings,
  type WorkerMusicTaskPayload,
} from '../../../../shared/types/music'
import { enqueueGraphicsJobs } from '../../../generation/server/enqueue'
import {
  type OwnHolder,
  parameterSchemaOf,
  readOverrideLayers,
} from '../../../generation/server/modelParameterStore'
import { readRun, type RunRoleDependencies } from '../../../generation/server/roles/runRole'
import type { SongArt, SongCover, SongWording } from './songArt'

/** The queue's folder for a music job's takes: its kind (generation-queue.md, "Completion"). */
const MUSIC_ASSET_TYPE = 'music'

export type SongTakeEnv = {
  readonly STUDIO_DB: D1Database
  readonly STUDIO_ASSETS: R2Bucket
  readonly WORKER_CONNECTIONS: DurableObjectNamespace
}

/** A registry model a music job may name: enabled, of kind `music`, with its longest song and its parameters. */
export type MusicModelRow = {
  readonly id: string
  readonly displayName: string
  readonly maxSeconds: number
  readonly parameters: ReadonlyArray<ParameterDefault>
}

const maxSecondsOf = (cliDefaultsJson: string): number | null => {
  const { maxSeconds } = storedRecord(cliDefaultsJson)
  return typeof maxSeconds === 'number' && maxSeconds > 0
    ? Math.min(maxSeconds, MusicLimits.maxSeconds)
    : null
}

/** Every enabled `music` model with its longest song and its parameters (`own`'s overrides over the team's), by id. */
export async function listMusicModels(env: SongTakeEnv, own: OwnHolder): Promise<MusicModelRow[]> {
  const database = createGraphicsDatabase(env.STUDIO_DB)
  const rows = await database
    .select({
      id: studioModels.id,
      displayName: studioModels.displayName,
      cliDefaultsJson: studioModels.cliDefaultsJson,
      parameterSchemaJson: studioModels.parameterSchemaJson,
    })
    .from(studioModels)
    .where(and(eq(studioModels.kind, 'music'), eq(studioModels.enabled, 1)))
    .orderBy(asc(studioModels.id))
    .all()
  const layers = await readOverrideLayers(
    database,
    rows.map((row) => row.id),
    own,
  )
  return rows.flatMap((row) => {
    const maxSeconds = maxSecondsOf(row.cliDefaultsJson)
    if (maxSeconds === null) return []
    return [
      {
        id: row.id,
        displayName: row.displayName,
        maxSeconds,
        parameters: ModelParameters.defaults(
          parameterSchemaOf(row.id, row.parameterSchemaJson),
          layers.get(row.id) ?? OverrideLayers.none,
        ),
      },
    ]
  })
}

/** The enabled `music` model of this id, or null when there is none. */
export async function findMusicModel(
  env: SongTakeEnv,
  id: string,
  own: OwnHolder,
): Promise<MusicModelRow | null> {
  return (await listMusicModels(env, own)).find((model) => model.id === id) ?? null
}

/** One take: its description, seed and settings. */
export type SongTake = {
  readonly caption: string
  readonly seed: number
  readonly settings: SongSettings
}

/**
 * The worker task of a take: only what is set, so the model's evaluated defaults apply to the rest; its parameters
 * as the model's options.
 */
export const songTask = (take: SongTake): WorkerMusicTaskPayload => {
  const { parameters, ...settings } = take.settings
  const options = ModelParameters.options(parameters ?? {})
  return {
    kind: 'music',
    caption: take.caption,
    seed: take.seed,
    ext: songExtensionOf(take.settings),
    ...settings,
    ...(Object.keys(options).length > 0 ? { options } : {}),
  }
}

/** A pending row for each take, and its `music` job queued; all in one batch. Its cover is started after it. */
export async function queueSongTakes(
  env: SongTakeEnv,
  database: MusicDatabase,
  job: {
    readonly game: string
    readonly model: string
    readonly createdBy: string
    /** Whose parameter overrides the takes are made with, over the team's. */
    readonly own: OwnHolder
  },
  takes: ReadonlyArray<SongTake>,
  wording: SongWording,
): Promise<string[]> {
  const now = new Date().toISOString()
  const queued = takes.map((take) => ({ id: crypto.randomUUID(), take }))
  await database.insert(studioMusicJobs).values(
    queued.map(({ id, take }, index) => ({
      id,
      game: job.game,
      prompt: take.caption,
      duration: take.settings.duration === undefined ? null : Math.round(take.settings.duration),
      status: 'pending',
      model: job.model,
      seed: take.seed,
      settingsJson: JSON.stringify(take.settings),
      title: wording.title,
      coverPrompt: wording.coverPrompts[index] ?? null,
      take: takes.length > 1 ? index + 1 : null,
      createdAt: now,
      updatedAt: now,
      createdBy: job.createdBy,
    })),
  )
  await enqueueGraphicsJobs(
    env,
    queued.map(({ id, take }) => ({
      jobId: id,
      gameId: job.game,
      model: job.model,
      prompt: take.caption,
      task: songTask(take),
    })),
    job.own,
  )
  telemetry.trace('music', 'song takes queued', {
    ids: queued.map(({ id }) => id),
    game: job.game,
    model: job.model,
    seeds: takes.map((take) => take.seed),
    duration: takes[0]?.settings.duration ?? null,
    lyrics: (takes[0]?.settings.lyrics ?? '').length > 0,
  })
  return queued.map(({ id }) => id)
}

/** The versioned key of a music job's take. */
const takeKey = (job: StudioMusicJob, version: number): string =>
  buildVersionedKey(
    job.game,
    MUSIC_ASSET_TYPE,
    job.id,
    version,
    songExtensionOf(settingsOfRow(job) ?? {}),
  )

type Settled = Pick<StudioMusicJob, 'status' | 'assetKey' | 'error' | 'planJson'>

/** What a waiting worker job becomes, read from its queue job and the asset's versions. */
async function settlementOf(env: SongTakeEnv, job: StudioMusicJob): Promise<Settled | null> {
  const queued = await createGraphicsDatabase(env.STUDIO_DB)
    .select({
      status: graphicsJobs.status,
      lastError: graphicsJobs.lastError,
      generationMeta: graphicsJobs.generationMeta,
    })
    .from(graphicsJobs)
    .where(and(eq(graphicsJobs.gameId, job.game), eq(graphicsJobs.id, job.id)))
    .get()
  const unchanged = { assetKey: job.assetKey, planJson: job.planJson }
  if (!queued) {
    telemetry.incident('music', 'a song lost its queue job', { jobId: job.id })
    return { status: 'failed', ...unchanged, error: 'its queue job is gone' }
  }
  if (queued.status === 'failed') {
    return { status: 'failed', ...unchanged, error: queued.lastError ?? 'failed' }
  }
  if (queued.status !== 'done') {
    // Claimed by a worker: the song is being made; queued: it waits for one.
    const making = queued.status === 'claimed' || queued.status === 'running'
    const status = making ? 'processing' : 'pending'
    return status === job.status ? null : { status, ...unchanged, error: null }
  }
  const meta = await getAssetMeta(env.STUDIO_ASSETS, job.game, MUSIC_ASSET_TYPE, job.id)
  const latest = Math.max(0, ...(meta?.versions ?? []).map((entry) => entry.version))
  if (latest === 0) {
    telemetry.incident('music', 'a done song has no stored take', { jobId: job.id })
    return { status: 'failed', ...unchanged, error: 'its take was not stored' }
  }
  return {
    status: 'done',
    assetKey: takeKey(job, latest),
    error: null,
    planJson: planJsonOf(job.id, queued.generationMeta),
  }
}

/** The plan a worker reported, as stored JSON, or null when it reported none it could read. */
function planJsonOf(jobId: string, generationMeta: string | null): string | null {
  if (generationMeta === null) return null
  const parsed = Json.parse(generationMeta)
  const plan = parsed.ok ? decodeSongMeta(parsed.value) : null
  if (plan?.ok !== true) {
    telemetry.degraded('music', 'a song landed with a plan it cannot read', { jobId })
    return null
  }
  return JSON.stringify(plan.value)
}

const isWaiting = (job: StudioMusicJob) => job.status === 'pending' || job.status === 'processing'

/** How a song's cover run is read: the role service's local job and hosted call. */
export type CoverReader = Pick<RunRoleDependencies, 'readLocalJob' | 'gateway'>

const coverWaiting = (job: StudioMusicJob) =>
  job.coverRunId !== null && job.coverKey === null && job.coverError === null

/** A song's cover as it stands now: a landed or failed run is written back; a running one changes nothing. */
async function settleCover(
  covers: CoverReader,
  database: MusicDatabase,
  job: StudioMusicJob,
): Promise<StudioMusicJob> {
  if (!coverWaiting(job) || job.coverRunId === null) return job
  const route = job.coverRoute === 'hosted' ? 'hosted' : 'local'
  const state = await readRun(covers, { runId: job.coverRunId, route })
  if (state.status !== 'done' && state.status !== 'failed') return job
  const cover =
    state.status === 'done'
      ? {
          coverKey: state.assetName,
          coverError: state.assetName === null ? 'its picture is missing' : null,
        }
      : { coverKey: null, coverError: state.error ?? 'the picture model failed' }
  await database.update(studioMusicJobs).set(cover).where(eq(studioMusicJobs.id, job.id))
  telemetry.trace('music', 'song cover settled', {
    jobId: job.id,
    runId: job.coverRunId,
    status: state.status,
  })
  return { ...job, ...cover }
}

/**
 * A song as it stands now: a waiting worker song takes its queue job's outcome (waiting or being made, done with its
 * take and plan, or failed with the queue's error), and a waiting cover its run's; both are written back.
 */
export async function settleSongJob(
  env: SongTakeEnv,
  database: MusicDatabase,
  stored: StudioMusicJob,
  covers?: CoverReader,
): Promise<StudioMusicJob> {
  const job = covers === undefined ? stored : await settleCover(covers, database, stored)
  if (job.model === null || !isWaiting(job)) return job
  const settled = await settlementOf(env, job)
  if (settled === null) return job
  const updatedAt = new Date().toISOString()
  await database
    .update(studioMusicJobs)
    .set({ ...settled, updatedAt })
    .where(and(eq(studioMusicJobs.id, job.id), eq(studioMusicJobs.status, job.status)))
  if (settled.status === 'done' || settled.status === 'failed') {
    telemetry.trace('music', 'song settled', {
      jobId: job.id,
      status: settled.status,
      assetKey: settled.assetKey,
    })
  }
  return { ...job, ...settled, updatedAt }
}

/** The version a stored asset key names (`.../v3.mp3`), or null without one. */
const versionOf = (assetKey: string | null): number | null => {
  const match = assetKey === null ? null : /\/v(\d+)\.\w+$/.exec(assetKey)
  return match?.[1] === undefined ? null : Number(match[1])
}

/** A row as the routes answer it: what it was asked with and what was planned, read back. */
/** The settings a row was asked with, or null when it kept none or they no longer read. */
const settingsOfRow = (job: StudioMusicJob): SongSettings | null => {
  if (job.settingsJson === null) return null
  const settings = decodeSongSettings(storedRecord(job.settingsJson))
  return settings.ok ? settings.value : null
}

export function songViewOf(job: StudioMusicJob): SongRecord {
  const parsedPlan = job.planJson === null ? null : Json.parse(job.planJson)
  const plan = parsedPlan?.ok === true ? decodeSongMeta(parsedPlan.value) : null
  return {
    id: job.id,
    prompt: job.prompt,
    status:
      job.status === 'done' || job.status === 'failed' || job.status === 'processing'
        ? job.status
        : 'pending',
    audioUrl: job.audioUrl,
    assetKey: job.assetKey,
    error: job.error,
    createdAt: job.createdAt,
    model: job.model,
    seed: job.seed,
    settings: settingsOfRow(job),
    plan: plan?.ok === true ? plan.value : null,
    version: versionOf(job.assetKey),
    title: job.title ?? SongWords.fallbackTitle(job.prompt),
    take: job.take,
    coverPath: job.coverKey === null ? null : `/api/v1/music/jobs/${job.id}/cover`,
    coverWaiting: coverWaiting(job),
  }
}

/** Whether a song has no picture and none on its way: one may be drawn for it. */
export const wantsCover = (job: StudioMusicJob): boolean =>
  job.coverKey === null && !coverWaiting(job)

/** Writes the cover started for a song to its row. */
export async function rememberCover(
  database: MusicDatabase,
  songId: string,
  cover: SongCover,
): Promise<void> {
  await database
    .update(studioMusicJobs)
    .set(coverColumnsOf(cover))
    .where(eq(studioMusicJobs.id, songId))
}

/** Writes a song’s new title and cover run to its row; answers the song. */
export async function rewriteArt(
  database: MusicDatabase,
  job: StudioMusicJob,
  art: SongArt,
): Promise<StudioMusicJob> {
  const drawn = { ...artColumnsOf(art), updatedAt: new Date().toISOString() }
  await database.update(studioMusicJobs).set(drawn).where(eq(studioMusicJobs.id, job.id))
  return { ...job, ...drawn }
}

const coverColumnsOf = (cover: SongCover) => ({
  coverRunId: 'runId' in cover ? cover.runId : null,
  coverRoute: 'runId' in cover ? cover.route : null,
  coverError: 'error' in cover ? cover.error : null,
})

/** The row's columns of a song's title and cover. */
export const artColumnsOf = (art: SongArt) => ({
  title: art.title,
  coverPrompt: art.coverPrompt,
  ...coverColumnsOf(art.cover),
})
