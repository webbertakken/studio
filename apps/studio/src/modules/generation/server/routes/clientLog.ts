import { Hono } from 'hono'
/**
 * `POST /client-log`: studio browsers ship their log entries (errors and generation steps) here so
 * they reach the Worker's telemetry. Rate-limited per operator, size-capped, validated and
 * sanitised with the same rules the browser applies (`shared/logging/clientLogEntry.ts`).
 */
import { boundedJson } from '../../../../shared/kernel'
import { parseClientLogBatch } from '../../../../shared/logging/clientLogEntry'
import { telemetry } from '../../../../shared/telemetry'
import type { GraphicsApp } from '../types'

/** Largest request body accepted; a full batch of sanitised entries fits well within it. */
export const CLIENT_LOG_MAX_BODY_BYTES = 32_768

export const clientLogRoutes = new Hono<GraphicsApp>().post('/client-log', async (c) => {
  const uid = c.get('uid')
  const body = await boundedJson(c.req.raw, CLIENT_LOG_MAX_BODY_BYTES)
  if (!body.ok && body.refusal === 'tooLarge') {
    return c.json({ error: 'client log batch too large' }, 413)
  }
  if (c.env.CLIENT_LOG_RATE_LIMIT) {
    const decision = await c.env.CLIENT_LOG_RATE_LIMIT.limit({ key: uid })
    if (!decision.success) return c.json({ error: 'rate limit exceeded; try again later' }, 429)
  }

  const batch = parseClientLogBatch(body.ok ? body.value : null)
  if (!batch.ok) return c.json({ error: batch.error }, 400)

  for (const entry of batch.entries) {
    const message = `Browser ${entry.category}: ${entry.method} ${entry.path}`.replace('  ', ' ')
    const fields = { uid, ...entry }
    if (entry.level === 'info') telemetry.trace('client', message, fields)
    else telemetry.degraded('client', message, fields)
  }
  return c.json({ ok: true, accepted: batch.entries.length })
})
