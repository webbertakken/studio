// The Worker's HTTP surface (architecture.md, Shape): better-auth under /api/auth, the public API
// under /api/v1; the app's files are served by the assets binding before the Worker ever runs.
import { Hono } from 'hono'
import { developmentSignIn } from 'virtual:development-sign-in'
import { appRoutes } from '../modules/apps/server/routes'
import { auditionRoutes } from '../modules/audition/server/routes'
import brainstormModule from '../modules/brainstorm/server/index'
import { gamesRoutes } from '../modules/games/server/routes'
import generationModule from '../modules/generation/server/index'
import hostedModule from '../modules/hosted/server/settings/index'
import libraryModule from '../modules/library/server/index'
import musicModule from '../modules/make/server/music/index'
import playgroundModule from '../modules/make/server/playground/index'
import sfxModule from '../modules/make/server/sfx/index'
import { reportsRoutes } from '../modules/reports/server/routes'
import { reviewRoutes } from '../modules/review/server/routes'
import agentsModule from '../modules/team/server/agents/index'
import { teamRoutes } from '../modules/team/server/routes'
import { wordsRoutes } from '../modules/words/server/routes'
import { JWKS_PATH, moduleApi } from '../shared/apiPaths'
import type { SignInMethods } from '../shared/team'
import { telemetry, type TelemetryScope } from '../shared/telemetry'
import { publicJwks } from './auth/appTokens'
import { authDoor } from './auth/authDoor'
import { AUTH_BASE_PATH, AuthNotConfigured, authSecret } from './auth/authServer'
import { type CallerContext, resolveCaller } from './caller'
import { isTransientD1Error } from './db/withD1Retry'
import type { StudioEnv } from './env'
import { ApiRefusal, answerRefusal } from './errors'
import { isTransientR2Error } from './storage/isTransientR2Error'

type SilentStore = { readonly scope: TelemetryScope; readonly says: string }

/** Which store went on refusing, however often it was asked. R2 comes first: its words hold those of D1. */
const silentStoreOf = (error: unknown): SilentStore | null => {
  if (isTransientR2Error(error)) return { scope: 'r2', says: 'the file store did not answer' }
  if (isTransientD1Error(error)) return { scope: 'd1', says: 'the database did not answer' }
  return null
}

const publicApi = () => {
  const api = new Hono<CallerContext>()
  if (developmentSignIn) api.route('/', developmentSignIn)
  api.use(resolveCaller)
  api.route('/', teamRoutes)
  api.route('/', appRoutes)
  api.route('/', reviewRoutes)
  return api
}

export const createApp = () => {
  const app = new Hono<{ Bindings: StudioEnv }>()

  app.on(['GET', 'POST'], `${AUTH_BASE_PATH}/*`, authDoor)

  // Connected apps verify their tokens against this key (connected-apps.md, Session handoff).
  app.get(JWKS_PATH, async (context) =>
    context.json(await publicJwks(authSecret(context.env)), 200, {
      'cache-control': 'public, max-age=300',
    }),
  )

  // Which ways in this studio offers (information-architecture.md, Sign in); public, it names no one.
  app.get('/api/v1/sign-in/methods', (context) =>
    context.json({
      google: Boolean(context.env.GOOGLE_CLIENT_ID && context.env.GOOGLE_CLIENT_SECRET),
      email: Boolean(context.env.SIGN_IN_EMAIL),
    } satisfies SignInMethods),
  )

  // Each module answers under /api/v1/<module> (and the generation module on the worker wire too);
  // the team's routes and the session handoff under /api/v1 itself.
  app.route('/', generationModule)
  app.route('/', musicModule)
  app.route('/', sfxModule)
  app.route('/', playgroundModule)
  app.route('/', hostedModule)
  app.route('/', agentsModule)
  app.route('/', brainstormModule)
  app.route('/', libraryModule)
  app.route(moduleApi('audition'), auditionRoutes)
  app.route(moduleApi('games'), gamesRoutes)
  app.route(moduleApi('reports'), reportsRoutes)
  app.route(moduleApi('words'), wordsRoutes)
  app.route('/api/v1', publicApi())

  app.all('/api/*', (context) =>
    answerRefusal(context, new ApiRefusal(404, 'not_found', 'No such route')),
  )

  app.onError((error, context) => {
    if (error instanceof ApiRefusal) return answerRefusal(context, error)
    if (error instanceof AuthNotConfigured) {
      telemetry.incident('auth', 'auth is not configured; every signed-in route answers 503', {
        error,
        path: context.req.path,
      })
      return answerRefusal(
        context,
        new ApiRefusal(503, 'not_configured', 'Sign-in is not configured on this studio'),
      )
    }
    const silent = silentStoreOf(error)
    if (silent) {
      telemetry.incident(silent.scope, silent.says, {
        error,
        method: context.req.method,
        path: context.req.path,
      })
      return answerRefusal(
        context,
        new ApiRefusal(
          503,
          'unavailable',
          'The studio is too busy to answer. Try again in a moment',
        ),
      )
    }
    telemetry.incident('http', 'unhandled error', {
      error,
      method: context.req.method,
      path: context.req.path,
    })
    return answerRefusal(context, new ApiRefusal(500, 'internal', 'Something went wrong'))
  })

  return app
}
