import { Hono, type Env, type MiddlewareHandler } from 'hono'
import { moduleApi, WORKER_WIRE_BASE } from '../../shared/apiPaths'
import type { Scope } from '../../shared/scopes'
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
  /** The groups behind the studio's auth: a member's session, an agent token or an app token. */
  readonly routes: MountGroups<App>
  /** The scopes an app token needs here (public-api.md, Shape): `read` for reads, `write` otherwise. */
  readonly scopes: { readonly read: Scope; readonly write: Scope }
}

const READ_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS'])

/** Holds an app token to the module's scopes; members and agents hold every member scope. */
const requireModuleScope =
  (
    scopes: StudioModuleShape<Env>['scopes'],
  ): MiddlewareHandler<{
    Variables: StudioAuthContext['Variables']
  }> =>
  async (c, next) => {
    const granted = c.get('app')?.scopes
    const needed = READ_METHODS.has(c.req.method) ? scopes.read : scopes.write
    if (granted && !granted.includes(needed))
      return refuse(403, 'scope_missing', `This needs ${needed}`, needed)
    await next()
    return undefined
  }

/**
 * The one shape of a studio module's API (architecture.md, Modules): the module's services, an
 * open `/health`, its public groups, then the studio's auth, the `/auth/check` probe and its
 * groups. The studio serves every module from its own origin, so no module answers CORS.
 */
export function studioModule<App extends Env>(shape: StudioModuleShape<App>): Hono<App> {
  const api = new Hono<App>()
  api.use('/*', shape.provide)
  api.get('/health', (c) => c.json({ ok: true }))
  shape.publicRoutes?.(api)
  api.use('/*', studioAuthMiddleware)
  api.use('/*', requireModuleScope(shape.scopes))
  api.get('/auth/check', authCheck)
  shape.routes(api)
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
