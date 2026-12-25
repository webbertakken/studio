/**
 * Music generation routes (information-architecture.md, Make: Music; models-and-profiles.md, "Music model").
 * POST /generate: a registry `music` model queues one song per variation for a worker, or Suno makes it
 * GET /models: the enabled music models and the longest song each makes
 * GET /jobs: a project's songs, worker songs settled from their queue jobs
 * GET /jobs/:id: one song, settled the same way
 * GET /jobs/:id/cover: the cover drawn for a song
 * POST /jobs/:id/cover: draw one for a song that has none
 * POST /jobs/:id/poll: how a song is doing (Suno is asked; a worker song is settled)
 * POST /jobs/:id/save: keep a landed Suno song in the studio (a worker song is kept as it lands)
 */

import { desc, eq } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import type { StudioAuthContext } from '../../../../../server/auth'
import type { StudioAuthEnv } from '../../../../../server/auth'
import type { MusicDatabase } from '../../../../../server/db/musicClient'
import { studioMusicJobs, type StudioMusicJob } from '../../../../../server/db/musicSchema'
import { foundRow } from '../../../../../server/shared/foundRow'
import { logProviderFailure } from '../../../../../server/shared/ProviderApiError'
import { uploadAsset } from '../../../../../server/storage'
import { AssetFolder } from '../../../../../server/storage/assetFolder'
import { ownerCacheHeaders } from '../../../../../server/storage/cacheHeaders'
import { OwnersProjects } from '../../../../../server/storage/ownersProjects'
import { serveLatest } from '../../../../../server/storage/serveObject'
import { Codec, decodedBody, messageOf, type Decoded } from '../../../../../shared/kernel'
import { SongWords } from '../../../../../shared/music/songWords'
import { ModelParameters } from '../../../../../shared/types/modelParameters'
import {
  MUSIC_MODEL_ID,
  MusicLimits,
  musicSecondsRefusal,
  loopSecondsRefusal,
  musicTextRefusal,
  decodeSongSettings,
  randomMusicSeed,
  songSettingsFields,
  type SongSettings,
} from '../../../../../shared/types/music'
import { wordsDependenciesOf } from '../../../../brainstorm/server/askWords'
import { OverrideHolder } from '../../../../generation/server/modelParameterStore'
import {
  runRoleDependenciesOf,
  type RunRoleEnv,
} from '../../../../generation/server/roles/dependencies'
import { refuseWithoutKey } from '../../../../hosted/server/providerKeys'
import { submitGeneration, pollStatus } from '../providers/suno'
import { songArtFor, songWordsFor, startCover } from '../songArt'
import {
  findMusicModel,
  listMusicModels,
  queueSongTakes,
  artColumnsOf,
  rememberCover,
  rewriteArt,
  settleSongJob,
  songViewOf,
  wantsCover,
  type MusicModelRow,
  type SongTake,
} from '../songTakes'

export type MusicEnv = StudioAuthEnv &
  RunRoleEnv & {
    ASSETS: Fetcher
    APIFRAME_API_KEY?: string
    /** Workers AI: a song's title and its cover's prompt; absent in development and tests. */
    AI?: Ai | undefined
  }

type MusicRouteEnv = {
  Bindings: MusicEnv
  Variables: { database: MusicDatabase }
} & StudioAuthContext

type MusicContext = Context<MusicRouteEnv>

/** The job `:id` names, or the answer to send. */
const jobOf = async (c: MusicContext) => {
  const row = await c
    .get('database')
    .select()
    .from(studioMusicJobs)
    .where(eq(studioMusicJobs.id, c.req.param('id') ?? ''))
    .get()
  const isOpen = row !== undefined && OwnersProjects.areOpenTo(c.get('role'), row.game)
  return foundRow(c, isOpen ? row : null, 'Job not found')
}

const decodeGenerate = Codec.object({
  project: Codec.optional(Codec.string),
  prompt: Codec.optional(Codec.string),
  model: Codec.optional(Codec.string),
  seed: Codec.optional(Codec.number),
  variations: Codec.optional(Codec.number),
  // Suno's own fields.
  tags: Codec.optional(Codec.string),
  mood: Codec.optional(Codec.string),
  makeInstrumental: Codec.optional(Codec.boolean),
  title: Codec.optional(Codec.string),
  ...songSettingsFields,
})

type GenerateRequest = Decoded<typeof decodeGenerate>

/**
 * The settings of a worker take, from the request: lyrics dropped for an instrumental, and the parameters checked
 * against the model's schema, its owner's overrides under the asked values; or why they are refused. The request's
 * fields were decoded by these same decoders, so reading them again keeps exactly the set ones.
 */
const settingsOf = (model: MusicModelRow, request: GenerateRequest): SongSettings | string => {
  const sung =
    request.makeInstrumental === true || !request.lyrics?.trim() ? undefined : request.lyrics
  const asked = ModelParameters.check(
    ModelParameters.schemaOf(model.parameters),
    request.parameters ?? {},
  )
  if (!asked.ok) return asked.violation
  const parameters = ModelParameters.forTask(
    ModelParameters.overridesOf(model.parameters),
    asked.value,
  )
  const settings = decodeSongSettings({
    ...request,
    lyrics: sung,
    parameters: Object.keys(parameters).length > 0 ? parameters : undefined,
  })
  return settings.ok ? settings.value : {}
}

/** The options only a music model takes: Suno is asked with words, tags, a length and Instrumental. */
const WORKER_ONLY = [
  'seed',
  'variations',
  'lyrics',
  'score',
  'bpm',
  'keyscale',
  'timesignature',
  'loop',
  'parameters',
] as const

const seedRefusal = (seed: number): string | null =>
  Number.isInteger(seed) && seed >= 0 && seed <= MusicLimits.maxSeed
    ? null
    : `seed must be a whole number from 0 to ${MusicLimits.maxSeed}, not ${seed}`

const variationsRefusal = (variations: number): string | null =>
  Number.isInteger(variations) && variations >= 1 && variations <= MusicLimits.maxVariations
    ? null
    : `variations must be a whole number from 1 to ${MusicLimits.maxVariations}, not ${variations}`

/**
 * The takes a music model makes for this request, or why it is refused: one per variation, each with the next seed
 * (the asked one, else a random one), all with the same settings.
 */
function songTakesOf(
  model: MusicModelRow,
  caption: string,
  request: GenerateRequest,
): SongTake[] | string {
  const settings = settingsOf(model, request)
  if (typeof settings === 'string') return settings
  const variations = request.variations ?? 1
  const refusal =
    musicTextRefusal(caption, settings.lyrics ?? '') ??
    (settings.duration === undefined
      ? null
      : musicSecondsRefusal(settings.duration, model.maxSeconds)) ??
    (settings.loop === true ? loopSecondsRefusal(settings.duration) : null) ??
    (request.seed === undefined ? null : seedRefusal(request.seed)) ??
    variationsRefusal(variations)
  if (refusal !== null) return refusal
  const first = request.seed ?? randomMusicSeed()
  return Array.from({ length: variations }, (_, index) => ({
    caption,
    seed: (first + index) % (MusicLimits.maxSeed + 1),
    settings,
  }))
}

/** The role service of this request: the cover's run and its reads. */
const rolesOf = (c: MusicContext) =>
  runRoleDependenciesOf(c.env, new URL(c.req.url).origin, () => ownOf(c))

/** Whose parameter overrides this request's songs take over the team's: the caller's, or the app's. */
const ownOf = (c: MusicContext) => OverrideHolder.ownOf(c.get('uid'), c.get('app'))

/** Name one song (the maker's title, else three words) and start its cover; `take` when it is one of several. */
const artOf = (
  c: MusicContext,
  project: string,
  caption: string,
  lyrics: string,
  title: string | undefined,
  take: number | null = null,
) =>
  songArtFor({ words: wordsDependenciesOf(c.env), roles: rolesOf(c) }, c.get('uid'), {
    project,
    caption,
    lyrics,
    title: SongWords.givenTitle(title),
    take,
    coverRunId: crypto.randomUUID(),
    requestedBy: c.get('actor').label,
  })

/** Songs a music model makes: a pending row and a queued `music` job per variation. */
async function generateWithModel(
  c: MusicContext,
  project: string,
  caption: string,
  modelId: string,
  request: GenerateRequest,
) {
  const model = await findMusicModel(c.env, modelId, ownOf(c))
  if (model === null) {
    return c.json(
      { error: `${modelId} is no enabled music model (try ${MUSIC_MODEL_ID}, or leave model out)` },
      400,
    )
  }
  const takes = songTakesOf(model, caption, request)
  if (typeof takes === 'string') return c.json({ error: takes }, 400)
  const wording = await songWordsFor(
    wordsDependenciesOf(c.env),
    c.get('uid'),
    {
      caption,
      lyrics: takes[0]?.settings.lyrics ?? '',
      title: SongWords.givenTitle(request.title),
    },
    takes.length,
  )
  const database = c.get('database')
  const ids = await queueSongTakes(
    c.env,
    database,
    { game: project, model: model.id, createdBy: c.get('uid'), own: ownOf(c) },
    takes,
    wording,
  )
  // The songs are in the queue first: a cover takes over a minute to draw, and the maker is waiting to listen.
  const roles = rolesOf(c)
  for (const [index, id] of ids.entries()) {
    const cover = await startCover(roles, {
      project,
      runId: crypto.randomUUID(),
      requestedBy: c.get('actor').label,
      prompt: wording.coverPrompts[index] ?? '',
    })
    await rememberCover(database, id, cover)
  }
  return c.json({ id: ids[0], ids, status: 'pending' }, 202)
}

/** A song Suno makes: submitted at once, its row pending until it is polled to its end. */
async function generateWithSuno(
  c: MusicContext,
  project: string,
  prompt: string,
  request: GenerateRequest,
) {
  const workerOnly = WORKER_ONLY.filter((field) => request[field] !== undefined)
  if (workerOnly.length > 0) {
    return c.json(
      { error: `${workerOnly.join(', ')} need a music model: Suno takes words, tags and a length` },
      400,
    )
  }
  if (request.duration !== undefined && request.duration < 30) {
    return c.json({ error: 'Duration must be at least 30 seconds' }, 400)
  }
  const tagParts = [request.tags, request.mood].filter(Boolean)
  const combinedTags = tagParts.length > 0 ? tagParts.join(' ') : undefined

  const unconfigured = refuseWithoutKey(c, 'APIFRAME_API_KEY')
  if (unconfigured) return unconfigured

  let taskId: string
  try {
    const result = await submitGeneration(c.env.APIFRAME_API_KEY ?? '', {
      prompt,
      tags: combinedTags,
      duration: request.duration,
      makeInstrumental: request.makeInstrumental,
      title: request.title,
    })
    taskId = result.taskId
  } catch (error) {
    const message = messageOf(error, 'Failed to submit generation')
    logProviderFailure('[MUSIC] Generation submit failed', error)
    return c.json({ error: message }, 502)
  }

  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await c
    .get('database')
    .insert(studioMusicJobs)
    .values({
      id,
      game: project,
      prompt,
      tags: request.tags ?? null,
      mood: request.mood ?? null,
      duration: request.duration ?? null,
      status: 'pending',
      taskId,
      ...artColumnsOf(await artOf(c, project, prompt, '', request.title)),
      createdAt: now,
      updatedAt: now,
      createdBy: c.get('uid'),
    })
  return c.json({ id, ids: [id], taskId, status: 'pending' }, 201)
}

/** A Suno song's news: asked of Suno and written to its row. */
async function pollSuno(c: MusicContext, job: StudioMusicJob) {
  if (!job.taskId) {
    return c.json({ error: 'Job has no task ID for polling' }, 400)
  }
  const unconfigured = refuseWithoutKey(c, 'APIFRAME_API_KEY')
  if (unconfigured) return unconfigured

  let pollResult
  try {
    pollResult = await pollStatus(c.env.APIFRAME_API_KEY ?? '', job.taskId)
  } catch (error) {
    const message = messageOf(error, 'Poll failed')
    logProviderFailure(`[MUSIC] Poll failed for task ${job.taskId}`, error)
    return c.json({ error: message }, 502)
  }

  const database = c.get('database')
  const now = new Date().toISOString()
  if (pollResult.status === 'finished' && pollResult.songs?.length) {
    const audioUrl = pollResult.songs[0]?.audioUrl
    await database
      .update(studioMusicJobs)
      .set({ status: 'done', audioUrl, updatedAt: now })
      .where(eq(studioMusicJobs.id, job.id))
    return c.json({ status: 'done', audioUrl })
  }
  if (pollResult.status === 'failed') {
    await database
      .update(studioMusicJobs)
      .set({ status: 'failed', error: pollResult.error ?? 'Generation failed', updatedAt: now })
      .where(eq(studioMusicJobs.id, job.id))
    return c.json({ status: 'failed', error: pollResult.error })
  }
  await database
    .update(studioMusicJobs)
    .set({ status: 'processing', updatedAt: now })
    .where(eq(studioMusicJobs.id, job.id))
  return c.json({ status: 'processing', percentage: pollResult.percentage })
}

/** Keep a landed Suno song in the studio's storage (Suno's link expires). */
async function saveSuno(c: MusicContext, job: StudioMusicJob) {
  if (job.status !== 'done' || !job.audioUrl) {
    return c.json({ error: 'Job is not ready for saving (must be done with audio URL)' }, 400)
  }
  const audioResponse = await fetch(job.audioUrl)
  if (!audioResponse.ok) {
    return c.json({ error: 'Failed to fetch audio from source' }, 502)
  }
  const uploadResult = await uploadAsset(c.env.STUDIO_ASSETS, {
    game: job.game,
    type: 'music',
    name: job.id,
    data: await audioResponse.arrayBuffer(),
    ext: 'mp3',
    createdBy: c.get('uid'),
  })
  await c
    .get('database')
    .update(studioMusicJobs)
    .set({ assetKey: uploadResult.versionedKey, updatedAt: new Date().toISOString() })
    .where(eq(studioMusicJobs.id, job.id))
  return c.json({ assetKey: uploadResult.versionedKey, version: uploadResult.version })
}

export const generateRoutes = new Hono<MusicRouteEnv>()

  .post('/generate', async (c) => {
    const decoded = await decodedBody(c.req, decodeGenerate)
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const request = decoded.value
    const prompt = request.prompt?.trim()
    const project = request.project?.trim()
    if (!prompt) return c.json({ error: 'Prompt is required' }, 400)
    if (!project) return c.json({ error: 'Project is required' }, 400)
    const refusal = AssetFolder.projectRefusal(project)
    if (refusal !== null) return c.json({ error: refusal }, 400)
    const closed = OwnersProjects.refusal(c.get('role'), project)
    if (closed !== null) return c.json(closed, 403)

    // No model named: Suno when its key is set, else the first enabled music model (IA, Make: Music).
    const chosen =
      request.model ??
      (c.env.APIFRAME_API_KEY?.trim() ? undefined : (await listMusicModels(c.env, ownOf(c)))[0]?.id)
    return chosen === undefined
      ? generateWithSuno(c, project, prompt, request)
      : generateWithModel(c, project, prompt, chosen, request)
  })

  .get('/models', async (c) => c.json({ models: await listMusicModels(c.env, ownOf(c)) }))

  .get('/jobs', async (c) => {
    const game = c.req.query('project')
    if (!game) {
      return c.json({ error: 'project query parameter is required' }, 400)
    }
    if (!OwnersProjects.areOpenTo(c.get('role'), game)) return c.json({ jobs: [] })
    const database = c.get('database')
    const rows = await database
      .select()
      .from(studioMusicJobs)
      .where(eq(studioMusicJobs.game, game))
      .orderBy(desc(studioMusicJobs.createdAt))
    const jobs = await Promise.all(
      rows.map((row) => settleSongJob(c.env, database, row, rolesOf(c))),
    )
    return c.json({ jobs: jobs.map(songViewOf) })
  })

  .get('/jobs/:id', async (c) => {
    const found = await jobOf(c)
    if (found.refusal) return found.refusal
    return c.json({
      job: songViewOf(await settleSongJob(c.env, c.get('database'), found.row, rolesOf(c))),
    })
  })

  .get('/jobs/:id/cover', async (c) => {
    const found = await jobOf(c)
    if (found.refusal) return found.refusal
    const key = found.row.coverKey
    if (key === null) return c.json({ error: 'the song has no cover yet' }, 404)
    const cover = await serveLatest(c.env.STUDIO_ASSETS, key, { cacheHeaders: ownerCacheHeaders })
    return cover ?? c.json({ error: 'the cover is missing from storage' }, 404)
  })

  // A picture for a song that has none: it is older than the drawn covers, or its own did not draw.
  .post('/jobs/:id/cover', async (c) => {
    const found = await jobOf(c)
    if (found.refusal) return found.refusal
    const database = c.get('database')
    const job = await settleSongJob(c.env, database, found.row, rolesOf(c))
    if (!wantsCover(job)) {
      return c.json(
        { error: job.coverKey ? 'the song has its picture' : 'its picture is being drawn' },
        409,
      )
    }
    const lyrics = songViewOf(job).settings?.lyrics ?? ''
    const art = await artOf(c, job.game, job.prompt, lyrics, job.title ?? undefined, job.take)
    if ('error' in art.cover) return c.json({ error: art.cover.error }, 409)
    return c.json({ job: songViewOf(await rewriteArt(database, job, art)) }, 202)
  })

  .post('/jobs/:id/poll', async (c) => {
    const found = await jobOf(c)
    if (found.refusal) return found.refusal
    const job = found.row
    if (job.model !== null) {
      const settled = await settleSongJob(c.env, c.get('database'), job, rolesOf(c))
      return c.json({ status: settled.status, error: settled.error })
    }
    if (job.status === 'done' || job.status === 'failed') {
      return c.json({ status: job.status, audioUrl: job.audioUrl, error: job.error })
    }
    return pollSuno(c, job)
  })

  .post('/jobs/:id/save', async (c) => {
    const found = await jobOf(c)
    if (found.refusal) return found.refusal
    const job = found.row
    if (job.model === null) return saveSuno(c, job)
    const settled = songViewOf(await settleSongJob(c.env, c.get('database'), job, rolesOf(c)))
    if (settled.status !== 'done' || settled.assetKey === null) {
      return c.json({ error: 'The song has not landed yet' }, 400)
    }
    return c.json({ assetKey: settled.assetKey, version: settled.version })
  })
