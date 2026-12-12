import { attemptDueDeliveries } from '../modules/apps/server/deliveries'
import { hostedGatewayOf } from '../modules/hosted/server/index'
import { reportMissingProviderKeys } from '../modules/hosted/server/providerKeys'
import { runHostedSweep } from '../modules/hosted/server/sweep'
import { telemetry } from '../shared/telemetry'
import { createApp } from './app'
import { authSecret } from './auth/authServer'
import { database } from './db/database'
import type { StudioEnv } from './env'

export { WorkerConnections } from '../modules/generation/server/WorkerConnections/WorkerConnections'

const app = createApp()

export default {
  fetch: (request, env, context) => app.fetch(request, env, context),
  // Every five minutes: hosted calls nobody is watching still land before their provider addresses
  // expire, and due asset deliveries are attempted again; on the hour, the provider keys this studio lacks are named in the log.
  scheduled: async (controller, env) => {
    await runHostedSweep(() => hostedGatewayOf(env))
    if (env.STUDIO_ORIGIN && env.BETTER_AUTH_SECRET) {
      const attempted = await attemptDueDeliveries({
        db: database(env.STUDIO_DB),
        bucket: env.STUDIO_ASSETS,
        studioOrigin: env.STUDIO_ORIGIN,
        rootSecret: authSecret(env),
        fetcher: fetch,
        now: () => new Date(),
      })
      if (attempted > 0) telemetry.trace('apps', 'due deliveries attempted', { attempted })
    }
    if (new Date(controller.scheduledTime).getUTCMinutes() < 5) reportMissingProviderKeys(env)
  },
} satisfies ExportedHandler<StudioEnv>
