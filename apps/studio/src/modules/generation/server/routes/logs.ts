/** The studio Worker's in-memory log buffer, for the dashboard's log viewer: admins only. */
import { Hono } from 'hono'
import { requireStudioAdmin } from '../../../../server/auth/adminAccess'
import { clearWorkerLogs, getWorkerLogs } from '../logging'
import type { GraphicsApp } from '../types'

export const logsRoutes = new Hono<GraphicsApp>()
  .get('/logs', requireStudioAdmin, (c) => c.json({ entries: getWorkerLogs() }))
  .delete('/logs', requireStudioAdmin, (c) => {
    clearWorkerLogs()
    return c.json({ ok: true })
  })
