import { Hono, type Env, type MiddlewareHandler } from 'hono'
import { cors } from 'hono/cors'
import { authCheck } from '../auth/authCheck'
import { studioAuthMiddleware } from '../auth/studioAuthMiddleware'
import { studioCorsOrigin } from './corsOrigin'

/** Mounts route groups on the module's API root, e.g. `(api) => api.route('/', publicRoutes)`. */
type MountGroups<App extends Env> = (api: Hono<App>) => unknown

/** What a studio module declares; `studioModule` owns everything around it. */
export type StudioModuleShape<App extends Env> = {
  /** Where the module lives, e.g. `/glimpse`; its API answers under `<mount>/api`. */
  readonly mount: `/${string}`
  /** Puts the module's per-request services (repositories, audit log, clocks) on the context. */
  readonly provide: MiddlewareHandler<App>
  /** Groups that answer before the studio's auth: game-facing, job-input and asset routes. */
  readonly publicRoutes?: MountGroups<App>
  /** The authoring groups, behind the studio's auth. */
  readonly routes: MountGroups<App>
}

/**
 * The one shape of a studio module's API (docs/specs/015-studio/studio-platform.md#shape):
 * CORS through `studioCorsOrigin`, the module's services, an open `/health`, its public groups,
 * then the studio's auth, the AuthGate's `/auth/check` probe and its authoring groups. The probe
 * comes before every group, so a group's own guard (admins only, say) never hides it.
 */
export function studioModule<App extends Env>(shape: StudioModuleShape<App>): Hono<App> {
  const api = new Hono<App>()
  api.use('/*', cors({ origin: studioCorsOrigin }))
  api.use('/*', shape.provide)
  api.get('/health', (c) => c.json({ ok: true }))
  shape.publicRoutes?.(api)
  api.use('/*', studioAuthMiddleware)
  api.get('/auth/check', authCheck)
  shape.routes(api)
  const module = new Hono<App>()
  module.route(`${shape.mount}/api`, api)
  return module
}
