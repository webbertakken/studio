/**
 * A picture run kind's dependencies as the Worker builds them per request (playground.md, "3D" and "SVG"): the
 * model registry's enabled models of that kind, the graphics queue, run inputs in R2, and a run's job as the
 * worker completed it. A job takes `own()`'s parameter overrides over the team's, read when it is queued.
 */

import { and, asc, eq } from 'drizzle-orm'
import { createGraphicsDatabase } from '../../../../server/db/graphicsClient'
import { graphicsJobs, studioModels } from '../../../../server/db/graphicsSchema'
import { enqueueGraphicsJob } from '../../../generation/server/enqueue'
import type { OwnHolder } from '../../../generation/server/modelParameterStore'
import type { PictureRunDependencies } from './pictureRuns'

type PictureRunEnv = {
  readonly STUDIO_DB: D1Database
  readonly STUDIO_ASSETS: R2Bucket
  readonly WORKER_CONNECTIONS: DurableObjectNamespace
}

export const pictureRunDependenciesOf = (
  env: PictureRunEnv,
  origin: string,
  kind: 'mesh' | 'svg',
  own: () => OwnHolder,
): PictureRunDependencies => {
  const database = createGraphicsDatabase(env.STUDIO_DB)
  return {
    models: () =>
      database
        .select({ id: studioModels.id, displayName: studioModels.displayName })
        .from(studioModels)
        .where(and(eq(studioModels.kind, kind), eq(studioModels.enabled, 1)))
        .orderBy(asc(studioModels.displayName))
        .all(),
    enqueue: (input) => enqueueGraphicsJob(env, input, own()),
    readJob: async (jobId) => {
      const row = await database
        .select({ status: graphicsJobs.status, lastError: graphicsJobs.lastError })
        .from(graphicsJobs)
        .where(eq(graphicsJobs.id, jobId))
        .get()
      return row ? { status: row.status, lastError: row.lastError ?? null } : null
    },
    putInput: async (key, bytes, contentType) => {
      await env.STUDIO_ASSETS.put(key, bytes, { httpMetadata: { contentType } })
    },
    origin,
  }
}
