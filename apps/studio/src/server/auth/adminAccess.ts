import { createMiddleware } from 'hono/factory'
import { telemetry } from '../../shared/kernel'
import { Permission } from '../../shared/kernel'
import type { StudioAuthContext } from './types'

type StudioAuthEnvironment = { Variables: StudioAuthContext['Variables'] }

/**
 * Route middleware for the studio's shared infrastructure (models, task profiles, worker approval,
 * logs, storage usage): admins only. A creator authors their games but never changes what every
 * game relies on.
 */
export const requireStudioAdmin = createMiddleware<StudioAuthEnvironment>(async (c, next) => {
  if (!Permission.isAdmin(c.get('permissions'))) {
    telemetry.trace('studioAccess', 'Admin access denied', {
      uid: c.get('uid'),
      method: c.req.method,
      path: c.req.path,
    })
    return c.json({ error: 'Admin access required' }, 403)
  }
  await next()
  return undefined
})
