import { rereadEveryApp } from '../modules/apps/server/apps'
import { attemptDueDeliveries } from '../modules/apps/server/deliveries'
import { Castings } from '../modules/audition/server/castings/castings'
import { Tells } from '../modules/games/server/tells'
import { hostedGatewayOf } from '../modules/hosted/server/index'
import { reportMissingProviderKeys } from '../modules/hosted/server/providerKeys'
import { runHostedSweep } from '../modules/hosted/server/sweep'
import { Handover } from '../modules/reports/server/handover'
import { Releases } from '../modules/reports/server/releases'
import { AskWords } from '../modules/words/server/askWords'
import { telemetry } from '../shared/telemetry'
import { createApp } from './app'
import { authSecret } from './auth/authServer'
import { database } from './db/database'
import type { StudioEnv } from './env'
import { runUpkeep } from './upkeep'

export { LendingRoad } from '../modules/generation/server/lending/LendingRoad'
export { WorkerConnections } from '../modules/generation/server/WorkerConnections/WorkerConnections'

const app = createApp()

/** The hour (UTC) the daily clearing runs in: a quiet hour for the team in Europe. */
const CLEARING_HOUR_UTC = 3

export default {
  fetch: (request, env, context) => app.fetch(request, env, context),
  // Every five minutes: hosted calls nobody is watching still land before their provider addresses
  // expire, castings that nobody looks at go on, and due asset deliveries are attempted again; on the hour, the provider keys this studio lacks are named in the log.
  // Before all that, what has had its time is cleared and the database's size is looked at.
  scheduled: async (controller, env) => {
    await runUpkeep(env.STUDIO_DB, new Date(controller.scheduledTime))
    await runHostedSweep(() => hostedGatewayOf(env))
    await Castings.onTheClock(env, new Date(controller.scheduledTime)).catch((error: unknown) =>
      telemetry.incident('audition', 'the clock stepped no casting', { error }),
    )
    await AskWords.tellAgain(env, new Date(controller.scheduledTime)).catch((error: unknown) =>
      telemetry.incident('words', 'Runa was told of nothing again', { error }),
    )
    // The release first: it lets the answers out that wait for it (reports.md, Its version).
    const reported = await Promise.allSettled([
      Releases.onTheClock(env, new Date(controller.scheduledTime)),
      Handover.onTheClock(env, new Date(controller.scheduledTime)),
    ])
    for (const part of reported)
      if (part.status === 'rejected')
        telemetry.incident('reports', 'the clock did nothing for the reports', {
          error: part.reason,
        })
    if (env.STUDIO_ORIGIN && env.BETTER_AUTH_SECRET) {
      const attempted = await attemptDueDeliveries({
        db: database(env.STUDIO_DB),
        bucket: env.STUDIO_ASSETS,
        studioOrigin: env.STUDIO_ORIGIN,
        rootSecret: authSecret(env),
        fetcher: (input, init) => fetch(input, init),
        now: () => new Date(),
      })
      if (attempted > 0) telemetry.trace('apps', 'due deliveries attempted', { attempted })
    }
    const at = new Date(controller.scheduledTime)
    const isOnTheHour = at.getUTCMinutes() < 5
    if (isOnTheHour) {
      reportMissingProviderKeys(env)
      // What an app changed of its tools is here within the hour (connected-apps.md, Registration).
      const reread = await rereadEveryApp(database(env.STUDIO_DB), fetch, at)
      telemetry.trace('apps', 'manifests re-read', reread)
    }
    // Once a day, the pictures of the games that nothing shows any more go (games.md, The game's half).
    if (isOnTheHour && at.getUTCHours() === CLEARING_HOUR_UTC) {
      const cleared = await Tells.clearFiles(database(env.STUDIO_DB), env.STUDIO_ASSETS, at)
      telemetry.trace('games', 'pictures that no item names were cleared', { files: cleared })
    }
  },
} satisfies ExportedHandler<StudioEnv>
