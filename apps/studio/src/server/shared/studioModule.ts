import { Hono, type Env, type MiddlewareHandler } from 'hono'
import { moduleApi, WORKER_WIRE_BASE } from '../../shared/apiPaths'
import type { Scope } from '../../shared/scopes'
import { telemetry } from '../../shared/telemetry'
import { authCheck } from '../auth/authCheck'
import { studioAuthMiddleware } from '../auth/studioAuthMiddleware'
import type { StudioAuthContext } from '../auth/types'
import { refuse } from '../errors'

/** Mounts route groups on the module's API root, e.g. `(api) => api.route('/', publicRoutes)`. */
type MountGroups<App extends Env> = (api: Hono<App>) => unknown

/** What a studio module declares; `studioModule` owns everything around it. */
export type StudioModuleShape<App extends Env> = {
  /** The module's name; its API answers under `/api/v1/<name>`. */
  readonly name: string
  /** Puts the module's per-request services (repositories, audit log, clocks) on the context. */
  readonly provide: MiddlewareHandler<App>
  /** Groups that answer before the studio's auth, each guarding itself: asset and job-input routes. */
  readonly publicRoutes?: MountGroups<App>
  /** Groups on the frozen studio-worker wire, each checking the worker's own token. */
  readonly wireRoutes?: MountGroups<App>
  /**
   * The groups behind the studio's auth for a member and their agents alone: a connected app is refused
   * (public-api.md, What an app reaches). What a member keeps to themselves goes here, and so does every group nobody
   * thought about.
   */
  readonly routes?: MountGroups<App>
  /** The groups a connected app reaches too, acting for its member; a module without them is closed to apps. */
  readonly appRoutes?: AppRoutes<App>
}

type AppRoutes<App extends Env> = {
  /** The scopes an app token needs here (public-api.md, Shape): `read` for reads, `write` otherwise. */
  readonly scopes: { readonly read: Scope; readonly write: Scope }
  readonly routes: MountGroups<App>
}

const READ_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS'])

type Guard = MiddlewareHandler<{ Variables: StudioAuthContext['Variables'] }>

/** Holds an app token to the module's scopes; members and agents hold every member scope. */
const requireModuleScope =
  (scopes: AppRoutes<Env>['scopes']): Guard =>
  async (c, next) => {
    const granted = c.get('app')?.scopes
    const needed = READ_METHODS.has(c.req.method) ? scopes.read : scopes.write
    if (granted && !granted.includes(needed))
      return refuse(403, 'scope_missing', `This needs ${needed}`, needed)
    await next()
    return undefined
  }

/** Refuses a connected app: what follows is a member's own, for them and their agents. */
const membersOnly: Guard = async (c, next) => {
  const app = c.get('app')
  if (app) {
    telemetry.trace('access', 'app refused where only members go', {
      appId: app.id,
      method: c.req.method,
      path: c.req.path,
    })
    return refuse(403, 'members_only', 'A connected app may not do this for a member')
  }
  await next()
  return undefined
}

/**
 * The one shape of a studio module's API (architecture.md, Modules): the module's services, an
 * open `/health`, its public groups, then the studio's auth, the `/auth/check` probe, the groups it
 * opens to connected apps, and behind them everything that is its members' alone. The studio serves every module from its own origin, so no module answers CORS.
 */
export function studioModule<App extends Env>(shape: StudioModuleShape<App>): Hono<App> {
  const api = new Hono<App>()
  api.use('/*', shape.provide)
  api.get('/health', (c) => c.json({ ok: true }))
  shape.publicRoutes?.(api)
  api.use('/*', studioAuthMiddleware)
  api.get('/auth/check', authCheck)
  if (shape.appRoutes) {
    api.use('/*', requireModuleScope(shape.appRoutes.scopes))
    shape.appRoutes.routes(api)
  }
  api.use('/*', membersOnly)
  shape.routes?.(api)
  const module = new Hono<App>()
  if (shape.wireRoutes) {
    const wire = new Hono<App>()
    wire.use('/*', shape.provide)
    shape.wireRoutes(wire)
    module.route(WORKER_WIRE_BASE, wire)
  }
  module.route(moduleApi(shape.name), api)
  return module
}
