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
import { resolveStudioAccess } from '../../../../server/auth/studioAccess'
import { REALTIME_WS_PROTOCOL } from '../../../../shared'
import type { GraphicsApp } from '../types'
import { forwardClientConnect } from '../WorkerConnections/doClient'

export const realtimeRoutes = new Hono<GraphicsApp>().get('/realtime', async (c) => {
  if (c.req.header('Upgrade') !== 'websocket') {
    return c.json({ error: 'expected websocket upgrade' }, 400)
  }

  // The browser sends its session cookie with the upgrade: the studio and its socket share one origin.
  const access = await resolveStudioAccess(c.env, c.req.raw)
  if (!access.ok) return c.json({ error: access.error, code: access.code }, access.status)

  return forwardClientConnect(c.env.WORKER_CONNECTIONS, c.req.raw, REALTIME_WS_PROTOCOL)
})
