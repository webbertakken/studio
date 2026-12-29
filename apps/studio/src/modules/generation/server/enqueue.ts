/**
 * Bridges a studio job (an edit by shape, a role's local run, a chat turn) onto the
 * shared graphics queue.
 *
 * The studio worker pipeline pulls jobs from the `graphicsJobs` table via the WorkerConnections
 * DO, so we insert a queued row there (mirroring `POST /jobs/create`) and nudge the DO.
 */

import { eq, sql } from 'drizzle-orm'
import { createGraphicsDatabase } from '../../../server/db/graphicsClient'
import { graphicsJobs, studioModels } from '../../../server/db/graphicsSchema'
import { JobMaker, replacesOwnJob } from '../../../server/storage/privateProjects'
import type { WorkerTaskPayload } from '../../../shared'
import { isTextOnlyLlmTask, TextLlmForbidden } from '../../../shared/types/languageModels'
import { ModelParameters, type ParameterValues } from '../../../shared/types/modelParameters'
import { QUEUED_ANEW_SQL } from './jobResolution'
import { type OwnHolder, readJobOverrides } from './modelParameterStore'
import { resolveModelSourceFromDatabase } from './resolveModelSource'
import { nowIso } from './routes/timestamps'
import { taskInputOf } from './WorkerConnections/candidateSelection'
import { notifyJobCreated } from './WorkerConnections/doClient'

export type EnqueueInput = {
  readonly jobId: string
  /** The project the job belongs to (its picture lands under `<project>/image/<jobId>`). */
  readonly gameId: string
  readonly model: string
  /** Optional override; when absent the model's registry VRAM estimate is used. */
  readonly vramGbEstimate?: number
  readonly prompt: string
  readonly task: WorkerTaskPayload
}

type QueueEnv = { STUDIO_DB: D1Database; WORKER_CONNECTIONS: DurableObjectNamespace }

/**
 * Insert a queued job of its task's kind + notify the DO so a connected worker is offered it. `own` is who queues
 * it, a member or an app: the job is theirs, and takes their own parameter overrides over the team's.
 */
export async function enqueueGraphicsJob(
  env: QueueEnv,
  input: EnqueueInput,
  own: OwnHolder,
): Promise<void> {
  await enqueueGraphicsJobs(env, [input], own)
}

/**
 * `task` with its model's overrides (models-and-profiles.md, "Parameters": the caller's own over the team's) under its
 * own options, for the kinds that carry options; unchanged without overrides.
 */
export const withParameterDefaults = (
  task: WorkerTaskPayload,
  overrides: ParameterValues,
): WorkerTaskPayload => {
  if (Object.keys(overrides).length === 0) return task
  if (task.kind !== 'image' && task.kind !== 'music' && task.kind !== 'mesh') return task
  const options = ModelParameters.options(
    ModelParameters.forTask(overrides, ModelParameters.flatten(task.options ?? {})),
  )
  return { ...task, options }
}

/**
 * Insert queued jobs in one D1 batch, then notify the DO of each, so a set of pictures (a
 * Brainstorming lens, docs/specs/015-studio/generation-queue.md) is queued together. Each model's
 * source and VRAM estimate are resolved once.
 */
export async function enqueueGraphicsJobs(
  env: QueueEnv,
  inputs: ReadonlyArray<EnqueueInput>,
  own: OwnHolder,
): Promise<void> {
  // Text-only language models are forbidden in the studio for now (models-and-profiles.md).
  for (const input of inputs)
    if (isTextOnlyLlmTask(input.task)) throw new TextLlmForbidden(`job ${input.jobId}`)
  const [first, ...rest] = inputs
  if (first === undefined) return
  const database = createGraphicsDatabase(env.STUDIO_DB)
  // Main's orchestrator ships the `modelSource` stored on the row (resolved from the D1 model
  // registry at create time) and refuses any offer that lacks it, so resolve and store it here,
  // exactly like `POST /jobs/create`.
  const modelIds = [...new Set(inputs.map((input) => input.model))]
  // VRAM gates which workers may claim the job: the caller's override, else the model's registry estimate, else 0
  // (claimable by any worker). Every read goes together: each model's source and estimate, and the overrides.
  const [overrides, ...resolved] = await Promise.all([
    readJobOverrides(database, modelIds, own),
    ...modelIds.map((model) =>
      Promise.all([
        resolveModelSourceFromDatabase(database, model),
        database
          .select({ vram: studioModels.vramGbEstimate })
          .from(studioModels)
          .where(eq(studioModels.id, model))
          .get(),
      ]),
    ),
  ])
  const models = new Map<
    string,
    { modelSourceJson: string; vram: number; overrides: ParameterValues }
  >()
  for (const [index, model] of modelIds.entries()) {
    const [modelSource, vramRow] = resolved[index] ?? []
    if (!modelSource) {
      throw new Error(
        `model "${model}" is not in the studio registry (studioModels): cannot enqueue`,
      )
    }
    models.set(model, {
      modelSourceJson: JSON.stringify(modelSource),
      vram: vramRow?.vram ?? 0,
      overrides: overrides.get(model) ?? {},
    })
  }
  const rowOf = (input: EnqueueInput) => {
    const model = models.get(input.model)
    return {
      gameId: input.gameId,
      vramGbEstimate: input.vramGbEstimate ?? model?.vram ?? 0,
      modelSource: model?.modelSourceJson ?? '',
    }
  }
  const insertOf = (input: EnqueueInput) => {
    const row = rowOf(input)
    return database
      .insert(graphicsJobs)
      .values({
        id: input.jobId,
        gameId: row.gameId,
        status: 'queued',
        model: input.model,
        vramGbEstimate: row.vramGbEstimate,
        attempts: 0,
        prompt: input.prompt,
        kind: input.task.kind,
        task: JSON.stringify(
          withParameterDefaults(input.task, models.get(input.model)?.overrides ?? {}),
        ),
        modelSource: row.modelSource,
        maker: JobMaker.stored(own),
      })
      .onConflictDoUpdate({
        target: [graphicsJobs.gameId, graphicsJobs.id],
        setWhere: replacesOwnJob,
        set: {
          status: sql`'queued'`,
          model: sql`excluded.model`,
          vramGbEstimate: sql`excluded.vramGbEstimate`,
          attempts: sql`0`,
          prompt: sql`excluded.prompt`,
          kind: sql`excluded.kind`,
          task: sql`excluded.task`,
          modelSource: sql`excluded.modelSource`,
          maker: sql`excluded.maker`,
          claimedBy: sql`NULL`,
          claimedAt: sql`NULL`,
          startedAt: sql`NULL`,
          completedAt: sql`NULL`,
          lastError: sql`NULL`,
          ...QUEUED_ANEW_SQL,
          updatedAt: nowIso(),
        },
      })
  }
  const written = await database.batch([insertOf(first), ...rest.map(insertOf)])
  const refused = inputs.filter((_, index) => written[index]?.meta.changes === 0)
  if (refused.length > 0)
    throw new Error(`jobs of another maker: ${refused.map((input) => input.jobId).join(', ')}`)

  await Promise.all(
    inputs.map((input) => {
      const row = rowOf(input)
      return notifyJobCreated(env.WORKER_CONNECTIONS, {
        jobId: input.jobId,
        gameId: row.gameId,
        model: input.model,
        vramGbEstimate: row.vramGbEstimate,
        kind: input.task.kind,
        modelSource: row.modelSource,
        taskInput: taskInputOf(JSON.stringify(input.task)),
      })
    }),
  )
}

type GraphicsJobState = { readonly status: string; readonly lastError: string | null }

/** Read the current queue state of a graphics job (used by reconcile). */
export async function readGraphicsJob(
  env: { STUDIO_DB: D1Database },
  jobId: string,
): Promise<GraphicsJobState | null> {
  const database = createGraphicsDatabase(env.STUDIO_DB)
  const row = await database
    .select({ status: graphicsJobs.status, lastError: graphicsJobs.lastError })
    .from(graphicsJobs)
    .where(eq(graphicsJobs.id, jobId))
    .get()
  return row ? { status: row.status, lastError: row.lastError ?? null } : null
}
