import { hostedGatewayOf } from '../modules/hosted/server/index'
import { reportMissingProviderKeys } from '../modules/hosted/server/providerKeys'
import { runHostedSweep } from '../modules/hosted/server/sweep'
import { createApp } from './app'
import type { StudioEnv } from './env'

export { WorkerConnections } from '../modules/generation/server/WorkerConnections/WorkerConnections'

const app = createApp()

export default {
  fetch: (request, env, context) => app.fetch(request, env, context),
  // Every five minutes: hosted calls nobody is watching still land before their provider addresses
  // expire; on the hour, the provider keys this studio lacks are named in the log.
  scheduled: async (controller, env) => {
    await runHostedSweep(() => hostedGatewayOf(env))
    if (new Date(controller.scheduledTime).getUTCMinutes() < 5) reportMissingProviderKeys(env)
  },
} satisfies ExportedHandler<StudioEnv>
