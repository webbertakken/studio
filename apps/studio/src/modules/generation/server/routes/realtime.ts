import { Hono } from 'hono'
/**
 * Studio UI realtime channel.
 *
 *   GET /realtime  (websocket upgrade)
 *
 * The browser opens `new WebSocket(url, StudioRealtimeWsAuth.buildProtocols(token))`.
 * A WebSocket can't carry an `Authorization` header, so the operator's
 * session token rides as a second `Sec-WebSocket-Protocol` value. We verify
 * it, strip it, and forward a clean upgrade to the `WorkerConnections` DO,
 * which registers the socket as a write-only UI client and pushes
 * `StudioRealtimeEvent` frames whenever a job or worker state changes.
 *
 * Mounted before the auth middleware (alongside the worker routes)
 * because that middleware expects a Bearer header this upgrade can't set.
 */
import { verifyStudioWsAccess } from '../../../../server/auth'
import { REALTIME_WS_PROTOCOL, StudioRealtimeWsAuth } from '../../../../shared'
import type { GraphicsApp } from '../types'
import { forwardClientConnect } from '../WorkerConnections/doClient'

export const realtimeRoutes = new Hono<GraphicsApp>().get('/realtime', async (c) => {
  if (c.req.header('Upgrade') !== 'websocket') {
    return c.json({ error: 'expected websocket upgrade' }, 400)
  }

  const token = StudioRealtimeWsAuth.extractToken(c.req.header('Sec-WebSocket-Protocol'))
  const access = await verifyStudioWsAccess(c.env, token ?? undefined)
  if (!access.ok) {
    // A retryable rejection means the session or the permissions are unreadable, not that auth
    // failed: answer 503 so the client backs off and retries the upgrade.
    return c.json({ error: access.reason }, access.retryable ? 503 : 401)
  }

  return forwardClientConnect(c.env.WORKER_CONNECTIONS, c.req.raw, REALTIME_WS_PROTOCOL)
})
