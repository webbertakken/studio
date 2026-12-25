import { and, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { graphicsJobs } from '../../../../server/db/graphicsSchema'
import { defer } from '../../../../server/shared/defer'
import { OwnersProjects } from '../../../../server/storage/ownersProjects'
import { JobMaker, jobReaderOf, jobsOpenTo } from '../../../../server/storage/privateProjects'
/**
 * Model conversion routes (docs/specs/015-studio/model-conversion.md), behind the studio auth and
 * the game's access check:
 *   POST /model-conversions      — queue a `model_convert` job for a game, model `tf2onnx`
 *   GET  /model-conversions/:id  — its status, its report once done, and its file's asset path
 *
 * The worker uploads the ONNX file and its report through the shared `/complete` route; the file
 * downloads through the public asset routes.
 */
import { Codec, decodedBody, Json } from '../../../../shared/kernel'
import { telemetry } from '../../../../shared/telemetry'
import {
  conversionAssetPath,
  decodeConversionGameId,
  decodeModelConvertTask,
  MODEL_CONVERSION_MODEL_ID,
  type ModelConversionStatus,
} from '../../../../shared/types/modelConversion'
import { jobStatusOf } from '../jobStatus'
import { resolveModelSourceFromDatabase } from '../resolveModelSource'
import type { GraphicsApp } from '../types'
import { notifyJobCreated } from '../WorkerConnections/doClient'
import { extractPromptFromTask } from './taskPrompt'

const KIND = 'model_convert'

/** A done job's report as the worker sent it; one that no longer parses reads as null, logged. */
const reportOf = (jobId: string, generationMeta: string | null): unknown => {
  if (generationMeta === null) return null
  const parsed = Json.parse(generationMeta)
  if (parsed.ok) return parsed.value
  telemetry.degraded('modelConversion', 'stored conversion report is not JSON', { jobId })
  return null
}

export const modelConversionRoutes = new Hono<GraphicsApp>()

  .post('/model-conversions', async (c) => {
    const decoded = await decodedBody(
      c.req,
      Codec.object({ projectId: decodeConversionGameId, task: decodeModelConvertTask }),
    )
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const { projectId: gameId, task } = decoded.value
    const closed = OwnersProjects.refusal(c.get('role'), gameId)
    if (closed !== null) return c.json(closed, 403)

    const database = c.get('database')
    const modelSource = await resolveModelSourceFromDatabase(database, MODEL_CONVERSION_MODEL_ID)
    if (!modelSource) {
      telemetry.degraded('modelConversion', 'conversion model unavailable', {
        model: MODEL_CONVERSION_MODEL_ID,
        gameId,
      })
      return c.json(
        { error: `model "${MODEL_CONVERSION_MODEL_ID}" is not in the registry (or is disabled)` },
        503,
      )
    }

    const id = crypto.randomUUID()
    const modelSourceJson = JSON.stringify(modelSource)
    await database
      .insert(graphicsJobs)
      .values({
        id,
        gameId,
        status: 'queued',
        model: MODEL_CONVERSION_MODEL_ID,
        modelSource: modelSourceJson,
        vramGbEstimate: 0,
        attempts: 0,
        prompt: extractPromptFromTask(task),
        kind: KIND,
        task: JSON.stringify(task),
        maker: JobMaker.stored(jobReaderOf(c).maker),
      })
      .run()

    telemetry.trace('modelConversion', 'conversion queued', {
      jobId: id,
      gameId,
      source: task.source,
      file: task.file,
      uid: c.get('uid'),
    })
    defer(
      c,
      notifyJobCreated(c.env.WORKER_CONNECTIONS, {
        jobId: id,
        gameId,
        model: MODEL_CONVERSION_MODEL_ID,
        vramGbEstimate: 0,
        kind: KIND,
        modelSource: modelSourceJson,
        taskInput: null,
      }),
    )
    return c.json({ conversion: { id, gameId, assetName: `${gameId}/${KIND}/${id}` } }, 201)
  })

  .get('/model-conversions/:id', async (c) => {
    const gameId = c.req.query('project') ?? ''
    const id = c.req.param('id')

    const row = await c
      .get('database')
      .select({
        status: graphicsJobs.status,
        attempts: graphicsJobs.attempts,
        lastError: graphicsJobs.lastError,
        completedAt: graphicsJobs.completedAt,
        generationMeta: graphicsJobs.generationMeta,
      })
      .from(graphicsJobs)
      .where(
        and(
          eq(graphicsJobs.gameId, gameId),
          eq(graphicsJobs.id, id),
          eq(graphicsJobs.kind, KIND),
          jobsOpenTo(jobReaderOf(c)),
        ),
      )
      .get()
    if (!row) return c.json({ error: `no model conversion ${id} for ${gameId}` }, 404)

    const status = jobStatusOf(row.status)
    const done = status === 'done'
    const conversion: ModelConversionStatus = {
      id,
      gameId,
      status,
      attempts: row.attempts,
      lastError: row.lastError,
      completedAt: row.completedAt,
      assetPath: done ? conversionAssetPath(gameId, id) : null,
      report: done ? reportOf(id, row.generationMeta) : null,
    }
    return c.json({ conversion })
  })
