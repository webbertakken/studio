import { and, count, desc, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { unionAll } from 'drizzle-orm/sqlite-core'
import { type Context, Hono } from 'hono'
import { database as appDatabase } from '../../../../server/db/database'
import { graphicsJobs } from '../../../../server/db/graphicsSchema'
import { defer } from '../../../../server/shared/defer'
import { AssetFolder } from '../../../../server/storage/assetFolder'
import { OpenAsset } from '../../../../server/storage/openAsset'
import { OwnersProjects } from '../../../../server/storage/ownersProjects'
import {
  isJobOpenTo,
  JobMaker,
  jobReaderOf,
  jobsOpenTo,
  mayQueue,
  replacesOwnJob,
} from '../../../../server/storage/privateProjects'
import { serveObject } from '../../../../server/storage/serveObject'
import type { GlobalJobView, JobCount } from '../../../../shared'
/**
 * The generation queue's routes for people and agents (generation-queue.md): every job of the
 * team, one job, and enqueue, retry and cancel by id. Jobs come from runs and connected apps; a
 * project's own job manifests live in that project's app, not here.
 *
 * The worker-facing upload lives in `queueWorkerRoutes.ts`.
 */
import { Codec, decodedBody, sha256Hex } from '../../../../shared/kernel'
import { telemetry } from '../../../../shared/telemetry'
import { JobProgress } from '../../../../shared/types/jobProgress'
import { isTextOnlyLlmTask, TextLlmForbidden } from '../../../../shared/types/languageModels'
import type { WorkerTaskPayload } from '../../../../shared/types/worker'
import { decodeWorkerTaskPayload } from '../../../../shared/types/workerDecoders'
import {
  checkDeliverTo,
  deliverDoneJobSafely,
  rememberDeliverTo,
} from '../../../apps/server/jobDeliveries'
import { deliveryWorld } from '../../../apps/server/routes'
import { withParameterDefaults } from '../enqueue'
import { QUEUED_ANEW, QUEUED_ANEW_SQL } from '../jobResolution'
import { jobStatusOf } from '../jobStatus'
import { countLentRuns, selectLentRuns, veiledLentRun } from '../lending/lentRuns'
import { OverrideHolder, readJobOverrides } from '../modelParameterStore'
import { resolveModelSourceFromDatabase } from '../resolveModelSource'
import { RunInputs } from '../roles/runInputs'
import { StartSound } from '../startSound'
import { TaskSizes } from '../taskSizes'
import type { GraphicsApp } from '../types'
import { taskInputOf } from '../WorkerConnections/candidateSelection'
import { notifyJobCreated } from '../WorkerConnections/doClient'
import { extractPromptFromTask } from './taskPrompt'
import { nowIso } from './timestamps'

/** Why a job failed that somebody cancelled as it waited: no machine ran it then. */
export const CANCELLED = 'Cancelled by user'

/** The states a job may be cancelled or retried from; one that waits for a later try may be retried too. */
const CANCELLABLE = ['pending', 'queued'] as const
const RETRYABLE = ['failed', 'completed', 'pending'] as const

/** How `GET /jobs/all` treats resolved failures: left out (absent), listed too, or listed alone. */
const RESOLVED_FILTERS = ['include', 'only'] as const
/** Jobs one page of `GET /jobs/all` holds at most, and unless it asks for fewer. */
const JOBS_PAGE_MAX = 500
/** Most jobs one resolution marks, and the longest reason it keeps. */
const RESOLVE_MAX_JOBS = 500
const RESOLUTION_MAX_LENGTH = 500
/** Ids per statement: D1 binds at most 100 parameters, and the update binds three besides. */
const RESOLVE_IDS_PER_STATEMENT = 90

const ResolveBody = Codec.object({
  ids: Codec.array(Codec.string),
  reason: Codec.string,
})

const chunked = <T>(items: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  )

/** The states in which a machine is, or is about to be, busy with a job. */
const BUSY = ['queued', 'claimed', 'running'] as const

/** The jobs `c`'s caller may read and change that go by `id`. */
const jobOpenTo = (c: Context<GraphicsApp>, id: string) =>
  and(eq(graphicsJobs.id, id), jobsOpenTo(jobReaderOf(c)))

/**
 * Another maker's private job as everybody else sees it: that a machine is busy, with which model and since when. It
 * goes by a name of its own, so its id opens nothing.
 */
const veiled = async (job: GlobalJobView): Promise<GlobalJobView> => ({
  id: `private-${(await sha256Hex(job.id)).slice(0, 16)}`,
  isPrivate: true,
  gameId: job.gameId,
  kind: job.kind,
  model: job.model,
  vramGbEstimate: job.vramGbEstimate,
  status: job.status,
  attempts: job.attempts,
  retryAt: job.retryAt,
  claimedBy: job.claimedBy,
  lastWorkerId: job.claimedBy,
  claimedAt: job.claimedAt,
  startedAt: job.startedAt,
  completedAt: null,
  updatedAt: job.updatedAt,
  lastError: null,
  prompt: null,
  progress: job.progress,
  resultPath: null,
  resolvedAt: null,
  resolvedBy: null,
  resolution: null,
  lent: null,
})

/**
 * The jobs a list or a count is asked for, by project, states, machine, model and resolution, of those the caller may
 * know of: their own and the shared ones, and another's private job while a machine is busy with it.
 */
const jobsAskedFor = (c: Context<GraphicsApp>) => {
  const query = c.req
  const resolved = query.query('resolved')
  if (resolved !== undefined && !RESOLVED_FILTERS.some((filter) => filter === resolved)) {
    return { ok: false, reason: `resolved is ${RESOLVED_FILTERS.join(' or ')}` } as const
  }
  const project = query.query('project')
  const status = query.query('status')
  const worker = query.query('worker')
  const model = query.query('model')
  return {
    ok: true,
    where: and(
      or(jobsOpenTo(jobReaderOf(c)), inArray(graphicsJobs.status, [...BUSY])),
      resolved === undefined ? isNull(graphicsJobs.resolvedAt) : undefined,
      resolved === 'only' ? isNotNull(graphicsJobs.resolvedAt) : undefined,
      project ? eq(graphicsJobs.gameId, project) : undefined,
      status ? inArray(graphicsJobs.status, status.split(',')) : undefined,
      worker ? eq(graphicsJobs.claimedBy, worker) : undefined,
      model ? eq(graphicsJobs.model, model) : undefined,
    ),
  } as const
}

/**
 * What of the runs that machines lend to each other goes with the jobs that are asked for: none unless asked
 * (`lent=include`), as nobody can mend, cancel or run them again here.
 */
const lentAskedFor = ({ req }: Context<GraphicsApp>) =>
  req.query('lent') === 'include'
    ? {
        project: req.query('project'),
        status: req.query('status'),
        worker: req.query('worker'),
        model: req.query('model'),
        resolved: req.query('resolved'),
      }
    : null

/** A whole number of `least` or more from a query, `fallback` when absent, or null when it is none. */
const wholeNumber = (text: string | undefined, least: number, fallback: number): number | null => {
  if (text === undefined) return fallback
  const value = Number(text)
  return /^\d+$/u.test(text) && Number.isSafeInteger(value) && value >= least ? value : null
}

/** Why no job of this task is made by hand, or null when one may be. */
const barredTask = (task: WorkerTaskPayload, id: string | undefined) => {
  // Text-only language models are forbidden in the studio for now (models-and-profiles.md).
  if (isTextOnlyLlmTask(task)) {
    const refused = new TextLlmForbidden(id === undefined ? 'job' : `job ${id}`)
    return { error: refused.code, reason: refused.message }
  }
  // The addresses of its takes are the studio's to make, so a hearing has a way in of its own.
  return task.kind === 'audio_judge' ? { error: 'a hearing is asked for at POST /hearings' } : null
}

export const queueRoutes = new Hono<GraphicsApp>()

  .get('/jobs/all', async (c) => {
    const caller = jobReaderOf(c)
    const asked = jobsAskedFor(c)
    if (!asked.ok) return c.json({ error: asked.reason }, 400)
    const limit = wholeNumber(c.req.query('limit'), 1, JOBS_PAGE_MAX)
    const offset = wholeNumber(c.req.query('offset'), 0, 0)
    if (limit === null || limit > JOBS_PAGE_MAX || offset === null) {
      return c.json({ error: `limit is 1 to ${JOBS_PAGE_MAX}, offset 0 or more` }, 400)
    }

    const database = c.get('database')
    const jobsAsked = database
      .select({
        id: graphicsJobs.id,
        gameId: graphicsJobs.gameId,
        kind: graphicsJobs.kind,
        model: graphicsJobs.model,
        vramGbEstimate: graphicsJobs.vramGbEstimate,
        status: graphicsJobs.status,
        attempts: graphicsJobs.attempts,
        retryAt: graphicsJobs.retryAt,
        claimedBy: graphicsJobs.claimedBy,
        lastWorkerId: graphicsJobs.lastWorkerId,
        claimedAt: graphicsJobs.claimedAt,
        startedAt: graphicsJobs.startedAt,
        completedAt: graphicsJobs.completedAt,
        updatedAt: graphicsJobs.updatedAt,
        lastError: graphicsJobs.lastError,
        prompt: graphicsJobs.prompt,
        progressJson: graphicsJobs.progressJson,
        resultExt: graphicsJobs.resultExt,
        resolvedAt: graphicsJobs.resolvedAt,
        resolvedBy: graphicsJobs.resolvedBy,
        resolution: graphicsJobs.resolution,
        maker: graphicsJobs.maker,
        lentTo: sql<string | null>`NULL`.as('lentTo'),
        exitCode: sql<number | null>`NULL`.as('exitCode'),
      })
      .from(graphicsJobs)
      .where(asked.where)
    const lent = lentAskedFor(c)
    const lentAsked = lent && selectLentRuns(database, lent, Date.now())
    const newestFirst = [desc(graphicsJobs.updatedAt), desc(graphicsJobs.id)]
    const rows = await (
      lentAsked
        ? unionAll(jobsAsked, lentAsked).orderBy(...newestFirst)
        : jobsAsked.orderBy(...newestFirst)
    )
      .limit(limit)
      .offset(offset)
      .all()

    const viewOf = (row: (typeof rows)[number]): GlobalJobView => ({
      id: row.id,
      isPrivate: false,
      gameId: row.gameId,
      kind: row.kind,
      model: row.model,
      vramGbEstimate: row.vramGbEstimate,
      status: jobStatusOf(row.status),
      attempts: row.attempts,
      retryAt: row.retryAt,
      claimedBy: row.claimedBy,
      lastWorkerId: row.lastWorkerId,
      claimedAt: row.claimedAt,
      startedAt: row.startedAt,
      completedAt: row.completedAt,
      updatedAt: row.updatedAt,
      lastError: row.lastError,
      prompt: row.prompt,
      progress: JobProgress.read(row.status, row.progressJson),
      resultPath: row.lentTo === null ? resultPathOf(row) : null,
      resolvedAt: row.resolvedAt,
      resolvedBy: row.resolvedBy,
      resolution: row.resolution,
      lent: row.lentTo === null ? null : { to: row.lentTo, exitCode: row.exitCode },
    })
    const seen = async (row: (typeof rows)[number]): Promise<GlobalJobView> => {
      if (row.lentTo !== null)
        return caller.role === 'owner' ? viewOf(row) : veiledLentRun(viewOf(row))
      return isJobOpenTo(caller, row) ? viewOf(row) : veiled(viewOf(row))
    }
    const jobs = await Promise.all(rows.map(seen))
    return c.json({ jobs })
  })

  // How many jobs the whole queue holds, whatever a page of the list shows (generation-queue.md,
  // "Reading the queue"): one count for each project, state and last machine.
  .get('/jobs/counts', async (c) => {
    const asked = jobsAskedFor(c)
    if (!asked.ok) return c.json({ error: asked.reason }, 400)
    const database = c.get('database')
    const lent = lentAskedFor(c)
    const jobsCounted = database
      .select({
        gameId: graphicsJobs.gameId,
        status: graphicsJobs.status,
        lastWorkerId: graphicsJobs.lastWorkerId,
        jobs: count(),
      })
      .from(graphicsJobs)
      .where(asked.where)
      // In the order of the index `graphicsJobsCounted`, so that it alone answers.
      .groupBy(graphicsJobs.status, graphicsJobs.gameId, graphicsJobs.lastWorkerId)
      .all()
    const [rows, lentCounts] = await Promise.all([
      jobsCounted,
      lent ? countLentRuns(database, lent, Date.now()) : Promise.resolve([]),
    ])
    const counts: JobCount[] = rows.map((row) => ({ ...row, status: jobStatusOf(row.status) }))
    return c.json({ counts: [...counts, ...lentCounts] })
  })

  // Marks failed jobs resolved (generation-queue.md, "Resolved failures"): each stays failed, with
  // who, when and why, and leaves the lists. A job not failed, already resolved or unknown is
  // answered unchanged.
  .post('/jobs/resolve', async (c) => {
    const decoded = await decodedBody(c.req, ResolveBody)
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const ids = [...new Set(decoded.value.ids)]
    const reason = decoded.value.reason.trim()
    if (ids.length === 0 || ids.length > RESOLVE_MAX_JOBS) {
      return c.json({ error: `name 1 to ${RESOLVE_MAX_JOBS} jobs` }, 400)
    }
    if (reason === '' || reason.length > RESOLUTION_MAX_LENGTH) {
      return c.json({ error: `a reason of 1 to ${RESOLUTION_MAX_LENGTH} characters` }, 400)
    }
    const database = c.get('database')
    const resolvedAt = nowIso()
    const resolvedBy = c.get('actor').label
    const openToCaller = jobsOpenTo(jobReaderOf(c))
    const changed = await Promise.all(
      chunked(ids, RESOLVE_IDS_PER_STATEMENT).map((part) =>
        database
          .update(graphicsJobs)
          .set({ resolvedAt, resolvedBy, resolution: reason })
          .where(
            and(
              inArray(graphicsJobs.id, part),
              openToCaller,
              eq(graphicsJobs.status, 'failed'),
              isNull(graphicsJobs.resolvedAt),
            ),
          )
          .returning({ id: graphicsJobs.id })
          .all(),
      ),
    )
    const resolvedIds = new Set(changed.flat().map((row) => row.id))
    const resolved = ids.filter((id) => resolvedIds.has(id))
    const unchanged = ids.filter((id) => !resolvedIds.has(id))
    telemetry.trace('queue', 'failed jobs resolved', {
      resolved: resolved.length,
      unchanged: unchanged.length,
      by: resolvedBy,
      reason,
    })
    return c.json({ resolved, unchanged })
  })

  .get('/jobs/:id', async (c) => {
    const row = await c
      .get('database')
      .select()
      .from(graphicsJobs)
      .where(jobOpenTo(c, c.req.param('id')))
      .get()
    if (!row) return c.json({ error: 'Job not found' }, 404)
    // A done job whose caller named a destination starts its delivery on this read (job deliveries).
    if (jobStatusOf(row.status) === 'done')
      defer(
        c,
        deliverDoneJobSafely(() => deliveryWorld(c.env), row.id),
      )
    return c.json({
      ...row,
      task: RunInputs.leftOut(row.task),
      status: jobStatusOf(row.status),
    })
  })

  // A finished job's file for whoever may read the job: how a private project's maker gets it, as it has no open address.
  .get('/jobs/:id/file', async (c) => {
    const row = await c
      .get('database')
      .select()
      .from(graphicsJobs)
      .where(jobOpenTo(c, c.req.param('id')))
      .get()
    const key = row ? resultKeyOf(row) : null
    const served =
      key === null
        ? null
        : await serveObject(c.env.STUDIO_ASSETS, key, {
            range: c.req.header('range') ?? null,
            cacheHeaders: () => ({ 'Cache-Control': 'private, no-cache' }),
          })
    return served ?? c.json({ error: 'Job not found' }, 404)
  })

  .post('/jobs/create', async (c) => {
    const decoded = await decodedBody(
      c.req,
      Codec.object({
        id: Codec.optional(Codec.string),
        projectId: Codec.optional(Codec.string),
        assetName: Codec.optional(Codec.string),
        model: Codec.string,
        vramGbEstimate: Codec.optional(Codec.number),
        task: decodeWorkerTaskPayload,
        deliverTo: Codec.optional(Codec.object({ app: Codec.string, destination: Codec.string })),
      }),
    )
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const body = decoded.value
    if (body.model === '') return c.json({ error: 'model + task.kind are required' }, 400)
    const barred = barredTask(body.task, body.id)
    if (barred !== null) return c.json(barred, 400)
    const gameId = body.projectId ?? 'adhoc'
    const id = body.id ?? crypto.randomUUID()
    const refusal = AssetFolder.refusal({ game: gameId, type: body.task.kind, name: id })
    if (refusal !== null) return c.json({ error: refusal, code: 'bad_asset' }, 400)
    const closed = OwnersProjects.refusal(c.get('role'), gameId)
    if (closed !== null) return c.json(closed, 403)
    if (!(await mayQueue(c.env.STUDIO_DB, { project: gameId, id }, jobReaderOf(c).maker)))
      return c.json({ error: 'Job not found' }, 404)
    const assetName = body.assetName ?? `${gameId}/${body.task.kind}/${id}`
    const vramGbEstimate = body.vramGbEstimate ?? 0
    const database = c.get('database')
    const prompt = extractPromptFromTask(body.task)

    const modelSource = await resolveModelSourceFromDatabase(database, body.model)
    if (!modelSource) {
      return c.json({ error: `model "${body.model}" is not in the registry (or is disabled)` }, 400)
    }
    const sizeRefusal = TaskSizes.refusal(body.task, modelSource.cliDefaults.maxSeconds)
    if (sizeRefusal !== null) return c.json({ error: sizeRefusal }, 400)
    if (body.deliverTo) {
      const checked = await checkDeliverTo(appDatabase(c.env.STUDIO_DB), body.deliverTo, assetName)
      if (!checked.ok) return c.json({ error: checked.reason, code: 'bad_deliver_to' }, 400)
    }
    const modelSourceJson = JSON.stringify(modelSource)
    const overrides = await readJobOverrides(
      database,
      [body.model],
      OverrideHolder.ownOf(c.get('uid'), c.get('app')),
    )
    const task = await StartSound.storedIn(
      c.env.STUDIO_ASSETS,
      { id, game: gameId, origin: c.env.STUDIO_ORIGIN ?? new URL(c.req.url).origin },
      body.task,
    )
    const written = await database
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
        task: JSON.stringify(withParameterDefaults(task, overrides.get(body.model) ?? {})),
        maker: JobMaker.stored(jobReaderOf(c).maker),
      })
      .onConflictDoUpdate({
        target: [graphicsJobs.gameId, graphicsJobs.id],
        setWhere: replacesOwnJob,
        set: {
          status: sql`'queued'`,
          model: sql`excluded.model`,
          modelSource: sql`excluded.modelSource`,
          vramGbEstimate: sql`excluded.vramGbEstimate`,
          attempts: sql`0`,
          prompt: sql`excluded.prompt`,
          kind: sql`excluded.kind`,
          task: sql`excluded.task`,
          maker: sql`excluded.maker`,
          claimedBy: sql`NULL`,
          claimedAt: sql`NULL`,
          startedAt: sql`NULL`,
          completedAt: sql`NULL`,
          ...QUEUED_ANEW_SQL,
          lastError: sql`NULL`,
          updatedAt: nowIso(),
        },
      })
      .run()
    if (written.meta.changes === 0) return c.json({ error: 'Job not found' }, 404)
    // Remembered once the job reads as queued, so a read in between never delivers a requeued job's old file.
    if (body.deliverTo)
      await rememberDeliverTo(
        appDatabase(c.env.STUDIO_DB),
        { jobId: id, deliverTo: body.deliverTo, asset: assetName, requestedBy: c.get('uid') },
        new Date(),
      )

    defer(
      c,
      notifyJobCreated(c.env.WORKER_CONNECTIONS, {
        jobId: id,
        gameId,
        model: body.model,
        vramGbEstimate,
        kind: body.task.kind,
        modelSource: modelSourceJson,
        taskInput: taskInputOf(JSON.stringify(task)),
      }),
    )
    return c.json({ id, gameId, kind: body.task.kind, assetName }, 201)
  })

  .post('/jobs/:id/retry', async (c) => {
    const database = c.get('database')
    const row = await database
      .select()
      .from(graphicsJobs)
      .where(jobOpenTo(c, c.req.param('id')))
      .get()
    if (!row) return c.json({ error: 'Job not found' }, 404)
    if (row.retryAt === null && !RETRYABLE.some((status) => status === row.status)) {
      return c.json({ error: `A ${row.status} job cannot be retried` }, 409)
    }
    await database
      .update(graphicsJobs)
      .set({
        status: 'queued',
        // A run's inputs come from the studio as it is now: a job queued before a move of the studio
        // names its old origin.
        task: RunInputs.at(row.task, c.env.STUDIO_ORIGIN ?? new URL(c.req.url).origin),
        attempts: 0,
        lastError: null,
        claimedBy: null,
        claimedAt: null,
        startedAt: null,
        completedAt: null,
        ...QUEUED_ANEW,
        updatedAt: nowIso(),
      })
      .where(and(eq(graphicsJobs.gameId, row.gameId), eq(graphicsJobs.id, row.id)))
      .run()
    defer(
      c,
      notifyJobCreated(c.env.WORKER_CONNECTIONS, {
        jobId: row.id,
        gameId: row.gameId,
        model: row.model ?? '',
        vramGbEstimate: row.vramGbEstimate,
        kind: row.kind,
        modelSource: row.modelSource,
        taskInput: taskInputOf(row.task),
      }),
    )
    return c.json({ status: 'queued' })
  })

  .post('/jobs/:id/cancel', async (c) => {
    const result = await c
      .get('database')
      .update(graphicsJobs)
      .set({
        status: 'failed',
        lastError: CANCELLED,
        retryAt: null,
        updatedAt: nowIso(),
      })
      .where(and(jobOpenTo(c, c.req.param('id')), inArray(graphicsJobs.status, [...CANCELLABLE])))
      .run()
    return c.json({ status: result.meta.changes > 0 ? 'cancelled' : 'unchanged' })
  })

type FinishedJob = {
  readonly gameId: string
  readonly kind: string
  readonly id: string
  readonly status: string
  readonly resultExt: string | null
}

/** The latest key of the file a finished job stored, or null while it has none. */
const resultKeyOf = (row: FinishedJob): string | null =>
  jobStatusOf(row.status) !== 'done' || row.resultExt === null
    ? null
    : `${row.gameId}/${row.kind || 'creatures'}/${row.id}/latest.${row.resultExt}`

/** Where a finished job's file downloads from, when it is open. */
export const resultPathOf = (row: FinishedJob): string | null => {
  const key = resultKeyOf(row)
  return key === null ? null : OpenAsset.pathOf(key)
}
