import { createMiddleware } from 'hono/factory'
import { telemetry } from '../../shared/kernel'
import type { StudioAuthContext } from './types'

type StudioAuthEnvironment = { Variables: StudioAuthContext['Variables'] }

/**
 * Route middleware for the studio's shared infrastructure (models, task profiles, worker approval,
 * logs, storage usage): admins only. A creator authors their games but never changes what every
 * game relies on.
 */
export const requireStudioAdmin = createMiddleware<StudioAuthEnvironment>(async (c, next) => {
  if (c.get('role') !== 'owner') {
    telemetry.trace('studioAccess', 'owner-only route refused', {
      uid: c.get('uid'),
      method: c.req.method,
      path: c.req.path,
    })
    return c.json({ error: 'Only the owner may do this', code: 'owner_only' }, 403)
  }
  await next()
  return undefined
})
