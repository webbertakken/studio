/**
 * The run-a-role service as the Worker builds it per request (docs/specs/015-studio/playground.md,
 * "Running a role"): the model roles in D1, the graphics queue, run inputs in R2, and the hosted
 * gateway. Make and the public runs both run roles through it. A local job takes `own()`'s parameter overrides over
 * the team's: the caller's, or the app's when an app runs it; read when the job is queued, once the caller is known.
 */

import { eq } from 'drizzle-orm'
import { createGraphicsDatabase } from '../../../../server/db/graphicsClient'
import { graphicsJobs, studioModels } from '../../../../server/db/graphicsSchema'
import { retryableD1 } from '../../../../server/db/withD1Retry'
import { JobMaker } from '../../../../server/storage/privateProjects'
import { hostedGatewayOf } from '../../../hosted/server'
import type { HostedEnv } from '../../../hosted/server/clients'
import { enqueueGraphicsJob } from '../enqueue'
import { type OwnHolder, parameterSchemaOf } from '../modelParameterStore'
import { ModelRoleRepository } from './modelRoleRepository'
import type { RunRoleDependencies } from './runRole'

export type RunRoleEnv = HostedEnv & {
  readonly STUDIO_DB: D1Database
  readonly STUDIO_ASSETS: R2Bucket
  readonly WORKER_CONNECTIONS: DurableObjectNamespace
}

export const runRoleDependenciesOf = (
  env: RunRoleEnv,
  origin: string,
  own: () => OwnHolder,
): RunRoleDependencies => {
  const roles = new ModelRoleRepository(retryableD1(env.STUDIO_DB))
  const gateway = hostedGatewayOf(env)
  return {
    roles: { defaults: () => roles.defaults(), overrides: (gameId) => roles.overrides(gameId) },
    enqueueLocal: (input) => enqueueGraphicsJob(env, input, own()),
    putInput: async (key, bytes, contentType) => {
      await env.STUDIO_ASSETS.put(key, bytes, { httpMetadata: { contentType } })
    },
    gateway: {
      submit: (input) => gateway.submit({ ...input, maker: JobMaker.stored(own()) }),
      advance: gateway.advance,
    },
    readLocalJob: async (jobId) => {
      const row = await createGraphicsDatabase(env.STUDIO_DB)
        .select({
          status: graphicsJobs.status,
          lastError: graphicsJobs.lastError,
          gameId: graphicsJobs.gameId,
          maker: graphicsJobs.maker,
          startedAt: graphicsJobs.startedAt,
        })
        .from(graphicsJobs)
        .where(eq(graphicsJobs.id, jobId))
        .get()
      return row ?? null
    },
    parameterSchemaOf: async (registryModelId) => {
      const row = await createGraphicsDatabase(env.STUDIO_DB)
        .select({ parameterSchemaJson: studioModels.parameterSchemaJson })
        .from(studioModels)
        .where(eq(studioModels.id, registryModelId))
        .get()
      return row === undefined ? null : parameterSchemaOf(registryModelId, row.parameterSchemaJson)
    },
    origin,
    now: () => new Date().toISOString(),
  }
}
