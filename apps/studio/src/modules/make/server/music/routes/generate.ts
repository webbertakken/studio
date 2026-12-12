/**
 * Music generation routes.
 * POST /generate — validate params, submit to Suno, create pending job
 * GET /jobs — list jobs for a game
 * POST /jobs/:id/poll — poll Suno status, update job
 * POST /jobs/:id/save — fetch audio from Suno, upload to R2
 */

import { Codec, decodedBody, messageOf } from '../../../../../shared/kernel'
import { desc, eq } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import type { MusicDatabase } from '../../../../../server/db/musicClient'
import { studioMusicJobs } from '../../../../../server/db/musicSchema'
import { authorableRow, forbidUnlessGameAccess } from '../../../../../shared/auth/gameAccess'
import { uploadAsset } from '../../../../../shared'
import type { StudioAuthEnv, StudioAuthContext } from '../../../../../shared'
import { logProviderFailure } from '../../../../../server/shared/ProviderApiError'
import { refuseWithoutKey } from '../../../../hosted/server/providerKeys'
import { submitGeneration, pollStatus } from '../providers/suno'

export type MusicEnv = StudioAuthEnv & {
  ASSETS: Fetcher
  STUDIO_DB: D1Database
  STUDIO_ASSETS: R2Bucket
  APIFRAME_API_KEY?: string
}

type MusicRouteEnv = {
  Bindings: MusicEnv
  Variables: { database: MusicDatabase }
} & StudioAuthContext

/** The job `:id` names, when the caller may author its game; else the answer to send. */
const jobOf = async (c: Context<MusicRouteEnv>) =>
  authorableRow(
    c,
    await c
      .get('database')
      .select()
      .from(studioMusicJobs)
      .where(eq(studioMusicJobs.id, c.req.param('id') ?? ''))
      .get(),
    'Job not found',
  )

export const generateRoutes = new Hono<MusicRouteEnv>()

  .post('/generate', async (c) => {
    const decoded = await decodedBody(
      c.req,
      Codec.object({
        game: Codec.optional(Codec.string),
        prompt: Codec.optional(Codec.string),
        tags: Codec.optional(Codec.string),
        mood: Codec.optional(Codec.string),
        duration: Codec.optional(Codec.number),
        makeInstrumental: Codec.optional(Codec.boolean),
        title: Codec.optional(Codec.string),
      }),
    )
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const body = decoded.value

    if (!body.prompt?.trim()) {
      return c.json({ error: 'Prompt is required' }, 400)
    }

    if (!body.game?.trim()) {
      return c.json({ error: 'Game is required' }, 400)
    }
    const denied = forbidUnlessGameAccess(c, body.game)
    if (denied) return denied

    if (body.duration !== undefined && body.duration < 30) {
      return c.json({ error: 'Duration must be at least 30 seconds' }, 400)
    }

    const uid = c.get('uid')

    // Combine tags and mood into Suno's tags field
    const tagParts = [body.tags, body.mood].filter(Boolean)
    const combinedTags = tagParts.length > 0 ? tagParts.join(' ') : undefined

    const unconfigured = refuseWithoutKey(c, 'APIFRAME_API_KEY')
    if (unconfigured) return unconfigured

    let taskId: string
    try {
      const result = await submitGeneration(c.env.APIFRAME_API_KEY ?? '', {
        prompt: body.prompt,
        tags: combinedTags,
        duration: body.duration,
        makeInstrumental: body.makeInstrumental,
        title: body.title,
      })
      taskId = result.taskId
    } catch (error) {
      const message = messageOf(error, 'Failed to submit generation')
      logProviderFailure('[MUSIC] Generation submit failed', error)
      return c.json({ error: message }, 502)
    }

    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    const database = c.get('database')

    await database.insert(studioMusicJobs).values({
      id,
      game: body.game,
      prompt: body.prompt,
      tags: body.tags ?? null,
      mood: body.mood ?? null,
      duration: body.duration ?? null,
      status: 'pending',
      taskId,
      createdAt: now,
      updatedAt: now,
      createdBy: uid,
    })

    return c.json({ id, taskId, status: 'pending' }, 201)
  })

  .get('/jobs', async (c) => {
    const game = c.req.query('game')

    if (!game) {
      return c.json({ error: 'game query parameter is required' }, 400)
    }
    const denied = forbidUnlessGameAccess(c, game)
    if (denied) return denied

    const database = c.get('database')
    const jobs = await database
      .select()
      .from(studioMusicJobs)
      .where(eq(studioMusicJobs.game, game))
      .orderBy(desc(studioMusicJobs.createdAt))

    return c.json({ jobs })
  })

  .post('/jobs/:id/poll', async (c) => {
    const id = c.req.param('id')
    const database = c.get('database')

    const found = await jobOf(c)
    if (found.refusal) return found.refusal
    const job = found.row

    if (job.status === 'done' || job.status === 'failed') {
      return c.json({ status: job.status, audioUrl: job.audioUrl, error: job.error })
    }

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

    const now = new Date().toISOString()

    if (pollResult.status === 'finished' && pollResult.songs?.length) {
      const audioUrl = pollResult.songs[0]?.audioUrl
      await database
        .update(studioMusicJobs)
        .set({ status: 'done', audioUrl, updatedAt: now })
        .where(eq(studioMusicJobs.id, id))

      return c.json({ status: 'done', audioUrl })
    }

    if (pollResult.status === 'failed') {
      await database
        .update(studioMusicJobs)
        .set({ status: 'failed', error: pollResult.error ?? 'Generation failed', updatedAt: now })
        .where(eq(studioMusicJobs.id, id))

      return c.json({ status: 'failed', error: pollResult.error })
    }

    // Still processing
    await database
      .update(studioMusicJobs)
      .set({ status: 'processing', updatedAt: now })
      .where(eq(studioMusicJobs.id, id))

    return c.json({ status: 'processing', percentage: pollResult.percentage })
  })

  .post('/jobs/:id/save', async (c) => {
    const id = c.req.param('id')
    const uid = c.get('uid')
    const database = c.get('database')

    const found = await jobOf(c)
    if (found.refusal) return found.refusal
    const job = found.row

    if (job.status !== 'done' || !job.audioUrl) {
      return c.json({ error: 'Job is not ready for saving (must be done with audio URL)' }, 400)
    }

    // Fetch audio from Suno URL
    const audioResponse = await fetch(job.audioUrl)
    if (!audioResponse.ok) {
      return c.json({ error: 'Failed to fetch audio from source' }, 502)
    }

    const audioBuffer = await audioResponse.arrayBuffer()

    const uploadResult = await uploadAsset(c.env.STUDIO_ASSETS, {
      game: job.game,
      type: 'music',
      name: id,
      data: audioBuffer,
      contentType: 'audio/mpeg',
      ext: 'mp3',
      createdBy: uid,
    })

    const now = new Date().toISOString()
    await database
      .update(studioMusicJobs)
      .set({ assetKey: uploadResult.versionedKey, updatedAt: now })
      .where(eq(studioMusicJobs.id, id))

    return c.json({
      assetKey: uploadResult.versionedKey,
      version: uploadResult.version,
    })
  })
