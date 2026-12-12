/**
 * Queue routes.
 *
 * Human-facing:
 *   POST /jobs/create       — enqueue a structured task (image/llm/audio/video)
 *   POST /jobs/promote      — move pending jobs into queued state
 *   POST /jobs/:id/retry    — reset a job to queued (attempts back to 0)
 *   POST /jobs/:id/cancel   — mark a pending job as failed
 *   GET  /jobs              — list jobs (with optional filters)
 *   GET  /jobs/:id          — single job detail
 *   GET  /jobs/:id/prompt   — preview the composed prompt
 *   GET  /stats             — counts per status
 *   POST /regenerate        — reset jobs to pending
 *
 * The worker-facing upload lives in `queueWorkerRoutes.ts`.
 */
import { Codec, decodedBody } from '../../../../shared/kernel'
import { and, desc, eq, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { graphicsJobs } from '../../../../server/db/graphicsSchema'
import { forbidUnlessGameAccess } from '../../../../shared/auth/gameAccess'
import { canAuthorStudioGame, countQueueStats, findGame } from '../../../../shared'
import type { GlobalJobView, GraphicsJob } from '../../../../shared'
import { isTextOnlyLlmTask, TextLlmForbidden } from '../../../../shared/types/languageModels'
import { decodeWorkerTaskPayload } from '../../../../shared/types/workerDecoders'
// The resolver layers manifest-default + per-game D1 overrides into
// the task payload before it lands on the offer.
import { buildResolvedImageTask } from '../imageTaskResolver'
import { persistJobState } from '../jobStateDatabase'
import { jobStatusOf } from '../jobStatus'
import { resolveModelSourceFromDatabase } from '../resolveModelSource'
import type { GraphicsApp } from '../types'
import { notifyJobCreated } from '../WorkerConnections/doClient'
import {
  defer,
  invalidateJobStore,
  getJobStore,
  extractPromptFromTask,
  toView,
} from './queueJobStore'
import { nowIso } from './timestamps'

/** The jobs a request sends back through the queue, their game, and an optional new prompt. */
const requeuedJobs = {
  jobIds: Codec.array(Codec.string),
  game: Codec.optional(Codec.string),
  promptOverride: Codec.optional(Codec.string),
}

/** The body of `POST /regenerate`: the jobs go back to pending. */
const regenerateBody = Codec.object(requeuedJobs)

/** The body of `POST /jobs/promote`: the jobs are queued, on `model` when it is given. */
const promoteBody = Codec.object({ ...requeuedJobs, model: Codec.optional(Codec.string) })

export const queueRoutes = new Hono<GraphicsApp>()

  .get('/jobs', async (c) => {
    const gameId = c.req.query('game') ?? 'game-of-elements'
    const denied = forbidUnlessGameAccess(c, gameId)
    if (denied) return denied
    const store = await getJobStore(gameId, c.get('database'))
    let jobs = [...store.values()]

    const status = c.req.query('status')
    const worker = c.req.query('worker')
    const model = c.req.query('model')
    const tier = c.req.query('tier')
    const creature = c.req.query('creature')

    if (status) jobs = jobs.filter((j) => j.status === status)
    if (worker) jobs = jobs.filter((j) => j.claimedBy === worker)
    if (model) jobs = jobs.filter((j) => (j.model ?? j.defaultModel) === model)
    if (tier) jobs = jobs.filter((j) => j.categories.tier === tier)
    if (creature) jobs = jobs.filter((j) => j.categories.creature === creature)

    return c.json({ jobs: jobs.map(toView) })
  })

  // Studio-wide jobs overview: read the raw `graphicsJobs` table across every game so the global
  // Jobs page shows FTD + ad-hoc jobs too (the per-game `/jobs` view only reconstructs a game's
  // manifest jobs). Optional filters: game, status, worker, model.
  .get('/jobs/all', async (c) => {
    const conditions = []
    const game = c.req.query('game')
    if (game) {
      const denied = forbidUnlessGameAccess(c, game)
      if (denied) return denied
    }
    const status = c.req.query('status')
    const worker = c.req.query('worker')
    const model = c.req.query('model')
    if (game) conditions.push(eq(graphicsJobs.gameId, game))
    if (status) conditions.push(eq(graphicsJobs.status, status))
    if (worker) conditions.push(eq(graphicsJobs.claimedBy, worker))
    if (model) conditions.push(eq(graphicsJobs.model, model))

    const rows = await c
      .get('database')
      .select({
        id: graphicsJobs.id,
        gameId: graphicsJobs.gameId,
        kind: graphicsJobs.kind,
        model: graphicsJobs.model,
        vramGbEstimate: graphicsJobs.vramGbEstimate,
        status: graphicsJobs.status,
        attempts: graphicsJobs.attempts,
        claimedBy: graphicsJobs.claimedBy,
        claimedAt: graphicsJobs.claimedAt,
        startedAt: graphicsJobs.startedAt,
        completedAt: graphicsJobs.completedAt,
        updatedAt: graphicsJobs.updatedAt,
        lastError: graphicsJobs.lastError,
        prompt: graphicsJobs.prompt,
      })
      .from(graphicsJobs)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(graphicsJobs.updatedAt))
      .limit(500)
      .all()

    const permissions = c.get('permissions')
    const jobs: GlobalJobView[] = rows
      .filter((row) => canAuthorStudioGame(permissions, row.gameId))
      .map((row) => ({
        id: row.id,
        gameId: row.gameId,
        kind: row.kind,
        model: row.model,
        vramGbEstimate: row.vramGbEstimate,
        status: jobStatusOf(row.status),
        attempts: row.attempts,
        claimedBy: row.claimedBy,
        claimedAt: row.claimedAt,
        startedAt: row.startedAt,
        completedAt: row.completedAt,
        updatedAt: row.updatedAt,
        lastError: row.lastError,
        prompt: row.prompt,
      }))
    return c.json({ jobs })
  })

  .get('/jobs/:id', async (c) => {
    const gameId = c.req.query('game') ?? 'game-of-elements'
    const denied = forbidUnlessGameAccess(c, gameId)
    if (denied) return denied
    const store = await getJobStore(gameId, c.get('database'))
    const job = store.get(c.req.param('id'))
    if (!job) return c.json({ error: 'Job not found' }, 404)
    return c.json(toView(job))
  })

  .get('/jobs/:id/prompt', async (c) => {
    const gameId = c.req.query('game') ?? 'game-of-elements'
    const denied = forbidUnlessGameAccess(c, gameId)
    if (denied) return denied
    const game = findGame(gameId)
    if (!game?.assets.graphics) return c.json({ error: 'Game not found' }, 404)
    const store = await getJobStore(gameId, c.get('database'))
    const job = store.get(c.req.param('id'))
    if (!job) return c.json({ error: 'Job not found' }, 404)
    const prompt = job.prompt ?? (await game.assets.graphics.promptComposer(job))
    return c.json({ prompt })
  })

  .get('/stats', async (c) => {
    const gameId = c.req.query('game') ?? 'game-of-elements'
    const denied = forbidUnlessGameAccess(c, gameId)
    if (denied) return denied
    const store = await getJobStore(gameId, c.get('database'))
    return c.json(countQueueStats(store.values()))
  })

  .get('/activity', async (c) => {
    const gameId = c.req.query('game') ?? 'game-of-elements'
    const denied = forbidUnlessGameAccess(c, gameId)
    if (denied) return denied
    const store = await getJobStore(gameId, c.get('database'))
    const allJobs = [...store.values()]
    const generating = allJobs.filter((j) => j.status === 'claimed').map(toView)
    const recent = allJobs
      .filter((j) => j.status === 'done' && j.generatedAt)
      .toSorted((a, b) => (b.generatedAt ?? '').localeCompare(a.generatedAt ?? ''))
      .slice(0, 50)
      .map(toView)
    return c.json({ generating, recent })
  })

  // Create a queued job from a structured task payload.  Used by the new
  // multi-modal flows (LLM, STT, TTS, video) and by tooling that wants
  // to enqueue ad-hoc jobs without going through the studio game.
  .post('/jobs/create', async (c) => {
    const decoded = await decodedBody(
      c.req,
      Codec.object({
        id: Codec.optional(Codec.string),
        gameId: Codec.optional(Codec.string),
        assetName: Codec.optional(Codec.string),
        model: Codec.string,
        vramGbEstimate: Codec.optional(Codec.number),
        task: decodeWorkerTaskPayload,
      }),
    )
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const body = decoded.value
    if (body.model === '') return c.json({ error: 'model + task.kind are required' }, 400)
    // Text-only language models are forbidden in the studio for now (models-and-profiles.md).
    if (isTextOnlyLlmTask(body.task)) {
      const refused = new TextLlmForbidden(body.id === undefined ? 'job' : `job ${body.id}`)
      return c.json({ error: refused.code, reason: refused.message }, 400)
    }
    const gameId = body.gameId ?? 'adhoc'
    const denied = forbidUnlessGameAccess(c, gameId)
    if (denied) return denied
    const id = body.id ?? crypto.randomUUID()
    const assetName = body.assetName ?? `${gameId}/${body.task.kind}/${id}`
    const vramGbEstimate = body.vramGbEstimate ?? 0
    const database = c.get('database')
    const prompt = extractPromptFromTask(body.task)

    const modelSource = await resolveModelSourceFromDatabase(database, body.model)
    if (!modelSource) {
      return c.json({ error: `model "${body.model}" is not in the registry (or is disabled)` }, 400)
    }
    const modelSourceJson = JSON.stringify(modelSource)
    await database
      .insert(graphicsJobs)
      .values({
        id,
        gameId,
        status: 'queued',
        model: body.model,
        modelSource: modelSourceJson,
        vramGbEstimate,
        attempts: 0,
        prompt,
        kind: body.task.kind,
        task: JSON.stringify(body.task),
      })
      .onConflictDoUpdate({
        target: [graphicsJobs.gameId, graphicsJobs.id],
        set: {
          status: sql`'queued'`,
          model: sql`excluded.model`,
          modelSource: sql`excluded.modelSource`,
          vramGbEstimate: sql`excluded.vramGbEstimate`,
          attempts: sql`0`,
          prompt: sql`excluded.prompt`,
          kind: sql`excluded.kind`,
          task: sql`excluded.task`,
          claimedBy: sql`NULL`,
          claimedAt: sql`NULL`,
          startedAt: sql`NULL`,
          completedAt: sql`NULL`,
          lastError: sql`NULL`,
          updatedAt: nowIso(),
        },
      })
      .run()

    invalidateJobStore(gameId)
    defer(
      c,
      notifyJobCreated(c.env.WORKER_CONNECTIONS, {
        jobId: id,
        gameId,
        model: body.model,
        vramGbEstimate,
        modelSource: modelSourceJson,
      }),
    )
    return c.json({ id, gameId, kind: body.task.kind, assetName }, 201)
  })

  .post('/jobs/promote', async (c) => {
    const decoded = await decodedBody(c.req, promoteBody)
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const body = decoded.value
    const gameId = body.game ?? 'game-of-elements'
    const denied = forbidUnlessGameAccess(c, gameId)
    if (denied) return denied
    const game = findGame(gameId)
    if (!game?.assets.graphics) return c.json({ error: 'Game not found' }, 404)
    const store = await getJobStore(gameId, c.get('database'))
    const database = c.get('database')

    let promoted = 0
    for (const id of body.jobIds) {
      const job = store.get(id)
      if (!job) continue
      const prompt = body.promptOverride ?? (await game.assets.graphics.promptComposer(job))
      const resolvedModel = body.model ?? job.model ?? job.defaultModel
      const modelSource = await resolveModelSourceFromDatabase(database, resolvedModel)
      const updated: GraphicsJob = {
        ...job,
        status: 'queued',
        attempts: 0,
        lastError: undefined,
        prompt,
        model: resolvedModel,
        claimedBy: undefined,
        claimedAt: undefined,
        startedAt: undefined,
        completedAt: undefined,
      }
      store.set(id, updated)
      // Layer per-game D1 overrides on top of the manifest defaults.
      // When no studioGameSettings row exists for `(gameId,
      // profileKey)` the resolver falls through to the manifest path,
      // so behaviour is identical until the operator edits a binding.
      const resolved = await buildResolvedImageTask(database, gameId, updated, prompt, c.req.url)
      const finalModel = resolved.modelId ?? resolvedModel
      const finalModelSource = resolved.modelId
        ? await resolveModelSourceFromDatabase(database, finalModel)
        : modelSource
      const modelSourceJson = finalModelSource ? JSON.stringify(finalModelSource) : null
      const taskJson = JSON.stringify(resolved.task)
      const persisted: GraphicsJob = { ...updated, model: finalModel }
      store.set(id, persisted)
      await persistJobState(database, gameId, {
        ...persisted,
        modelSource: modelSourceJson,
        task: taskJson,
      })
      defer(
        c,
        notifyJobCreated(c.env.WORKER_CONNECTIONS, {
          jobId: updated.id,
          gameId,
          model: updated.model ?? updated.defaultModel,
          vramGbEstimate: updated.vramGbEstimate,
          modelSource: modelSourceJson,
        }),
      )
      promoted++
    }
    return c.json({ promoted })
  })

  .post('/jobs/:id/retry', async (c) => {
    const gameId = c.req.query('game') ?? 'game-of-elements'
    const denied = forbidUnlessGameAccess(c, gameId)
    if (denied) return denied
    const store = await getJobStore(gameId, c.get('database'))
    const job = store.get(c.req.param('id'))
    if (!job) return c.json({ error: 'Job not found' }, 404)
    const reset: GraphicsJob = {
      ...job,
      status: 'queued',
      attempts: 0,
      lastError: undefined,
      claimedBy: undefined,
      claimedAt: undefined,
      startedAt: undefined,
    }
    store.set(job.id, reset)
    const database = c.get('database')
    const baseModelSource = await resolveModelSourceFromDatabase(
      database,
      reset.model ?? reset.defaultModel,
    )
    // Re-bake the asset task payload with the same layering used by
    // /jobs/promote so the worker sees the operator's latest
    // per-game overrides on retry.
    const resolved = reset.prompt
      ? await buildResolvedImageTask(database, gameId, reset, reset.prompt, c.req.url)
      : null
    const finalModel = resolved?.modelId ?? reset.model ?? reset.defaultModel
    const finalModelSource = resolved?.modelId
      ? await resolveModelSourceFromDatabase(database, finalModel)
      : baseModelSource
    const modelSourceJson = finalModelSource ? JSON.stringify(finalModelSource) : null
    const taskJson = resolved ? JSON.stringify(resolved.task) : null
    const finalReset: GraphicsJob = { ...reset, model: finalModel }
    await persistJobState(database, gameId, {
      ...finalReset,
      modelSource: modelSourceJson,
      task: taskJson,
    })
    store.set(job.id, finalReset)
    defer(
      c,
      notifyJobCreated(c.env.WORKER_CONNECTIONS, {
        jobId: finalReset.id,
        gameId,
        model: finalReset.model ?? finalReset.defaultModel,
        vramGbEstimate: finalReset.vramGbEstimate,
        modelSource: modelSourceJson,
      }),
    )
    return c.json({ status: 'queued' })
  })

  .post('/jobs/:id/cancel', async (c) => {
    const gameId = c.req.query('game') ?? 'game-of-elements'
    const denied = forbidUnlessGameAccess(c, gameId)
    if (denied) return denied
    const store = await getJobStore(gameId, c.get('database'))
    const job = store.get(c.req.param('id'))
    if (!job) return c.json({ error: 'Job not found' }, 404)
    if (job.status === 'pending' || job.status === 'queued') {
      const cancelled: GraphicsJob = { ...job, status: 'failed', lastError: 'Cancelled by user' }
      store.set(job.id, cancelled)
      await persistJobState(c.get('database'), gameId, cancelled)
    }
    return c.json({ status: 'cancelled' })
  })

  .post('/regenerate', async (c) => {
    const decoded = await decodedBody(c.req, regenerateBody)
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const body = decoded.value
    const gameId = body.game ?? 'game-of-elements'
    const denied = forbidUnlessGameAccess(c, gameId)
    if (denied) return denied
    const store = await getJobStore(gameId, c.get('database'))
    for (const id of body.jobIds) {
      const job = store.get(id)
      if (!job) continue
      const updated: GraphicsJob = {
        ...job,
        status: 'pending',
        attempts: 0,
        lastError: undefined,
        prompt: body.promptOverride ?? job.prompt,
        claimedBy: undefined,
        claimedAt: undefined,
        startedAt: undefined,
        completedAt: undefined,
      }
      store.set(id, updated)
      await persistJobState(c.get('database'), gameId, updated)
    }
    return c.json({ reset: body.jobIds.length })
  })

// ---------------------------------------------------------------------------
// Worker-facing routes
//
// All worker traffic now flows over the WebSocket session owned by the
// `WorkerConnections` Durable Object — except the multipart `/complete`
// route below, which keeps streaming image/audio/video bytes straight
// into R2.  After a successful upload the route nudges the DO so the
// same worker is offered the next queued job without waiting for the
// next WS heartbeat.
//
// Legacy HTTP routes deleted in this phase: /workers/:id/heartbeat
// (moved to workers.ts, now also deleted), /workers/:id/claim,
// /workers/:id/jobs/:jobId/complete-json, /workers/:id/jobs/:jobId/fail,
// /workers/:id/logs.  All of these are message types on the WS now.
// ---------------------------------------------------------------------------
