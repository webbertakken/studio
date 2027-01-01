// The cases of a benchmark are private matter: the studio's owner opens them, and their agents, who bring them in.
import type { MiddlewareHandler } from 'hono'
import { isOwnerBehind } from '../../../../server/auth/ownerBehind'
import { refuse } from '../../../../server/errors'
import { telemetry } from '../../../../shared/telemetry'
import type { GraphicsApp } from '../types'

export const ownersOnly: MiddlewareHandler<GraphicsApp> = async (c, next) => {
  if (!(await isOwnerBehind(c.env, c.get('uid')))) {
    telemetry.trace('access', 'cases of the benchmark refused', {
      uid: c.get('uid'),
      method: c.req.method,
    })
    return refuse(403, 'forbidden', 'The cases of the benchmark are the studio owner’s')
  }
  await next()
  return undefined
}
