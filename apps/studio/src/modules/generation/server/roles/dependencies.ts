/**
 * The run-a-role service as the Worker builds it per request (docs/specs/015-studio/playground.md,
 * "Running a role"): the model roles in D1, the graphics queue, run inputs in R2, and the hosted
 * gateway. The Playground and the Find the Differences editor both run roles through it.
 */

import { eq } from 'drizzle-orm'
import { createGraphicsDatabase } from '../../../../server/db/graphicsClient'
import { graphicsJobs } from '../../../../server/db/graphicsSchema'
import { retryableD1 } from '../../../../shared/db/withD1Retry'
import { enqueueGraphicsJob } from '../differences/enqueue'
import { ModelRoleRepository } from '../differences/modelRoleRepository'
import type { HostedEnv } from '../../../hosted/server/clients'
import { hostedGatewayOf } from '../../../hosted/server'
import type { RunRoleDependencies } from './runRole'

export type RunRoleEnv = HostedEnv & {
  readonly STUDIO_DB: D1Database
  readonly STUDIO_ASSETS: R2Bucket
  readonly WORKER_CONNECTIONS: DurableObjectNamespace
}

export const runRoleDependenciesOf = (env: RunRoleEnv, origin: string): RunRoleDependencies => {
  const roles = new ModelRoleRepository(retryableD1(env.STUDIO_DB))
  return {
    roles: { defaults: () => roles.defaults(), overrides: (gameId) => roles.overrides(gameId) },
    enqueueLocal: (input) => enqueueGraphicsJob(env, input),
    putInput: async (key, bytes, contentType) => {
      await env.STUDIO_ASSETS.put(key, bytes, { httpMetadata: { contentType } })
    },
    gateway: hostedGatewayOf(env),
    readLocalJob: async (jobId) => {
      const row = await createGraphicsDatabase(env.STUDIO_DB)
        .select({
          status: graphicsJobs.status,
          lastError: graphicsJobs.lastError,
          gameId: graphicsJobs.gameId,
        })
        .from(graphicsJobs)
        .where(eq(graphicsJobs.id, jobId))
        .get()
      return row ?? null
    },
    origin,
    now: () => new Date().toISOString(),
  }
}
