/**
 * Wire-format types for the studio UI realtime channel.
 *
 * Separate from `workerWs.ts` (the Rust studio-worker ↔ DO protocol):
 * this is the **browser UI ↔ DO** channel. The `WorkerConnections`
 * Durable Object already observes every job + worker state transition,
 * so it doubles as the fan-out hub for the studio dashboard. When state
 * changes it pushes a compact `StudioRealtimeEvent`; the UI refetches
 * the affected resource immediately (D1 stays the single source of
 * truth). This replaces fast HTTP polling with sub-100ms push updates.
 *
 * Frames are server → client only; the browser never sends application
 * frames (the socket is write-only from the DO's perspective).
 */

import { isPlainObject } from '../kernel'
import { SubprotocolToken } from '../kernel'

/** Sent once right after the upgrade so the client knows the channel is live. */
type StudioRealtimeHelloEvent = {
  readonly type: 'hello'
  readonly serverTime: string
}

/**
 * A job's state changed (created, queued, claimed, completed, failed,
 * requeued, or its image was uploaded). `gameId` scopes the change so a
 * client only refetches when it is viewing that game; `null` means "all
 * games, refetch regardless".
 */
type StudioRealtimeJobsChangedEvent = {
  readonly type: 'jobsChanged'
  readonly gameId: string | null
}

/** A worker connected, authenticated, or disconnected. */
type StudioRealtimeWorkersChangedEvent = {
  readonly type: 'workersChanged'
}

export type StudioRealtimeEvent =
  | StudioRealtimeHelloEvent
  | StudioRealtimeJobsChangedEvent
  | StudioRealtimeWorkersChangedEvent

/**
 * WebSocket subprotocol marker offered alongside the operator's session token.
 * The server verifies the token, strips it, and echoes only this marker
 * back so the token never appears in a URL or access log.
 */
export const REALTIME_WS_PROTOCOL = 'studio-realtime'

/**
 * The operator's session token on the realtime channel: the browser opens
 * `new WebSocket(url, StudioRealtimeWsAuth.buildProtocols(token))`, the token
 * percent-encoded into a legal protocol value, and the upgrade route reads it
 * back with `extractToken`.
 */
export const StudioRealtimeWsAuth = SubprotocolToken.for(REALTIME_WS_PROTOCOL)

/**
 * Strictly parse an inbound frame. Returns `null` for anything that is
 * not a well-formed `StudioRealtimeEvent` so callers can ignore noise
 * without throwing.
 */
export function parseStudioRealtimeEvent(raw: unknown): StudioRealtimeEvent | null {
  if (typeof raw !== 'string') return null
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isPlainObject(parsed)) return null
  const record = parsed
  switch (record.type) {
    case 'hello':
      return typeof record.serverTime === 'string'
        ? { type: 'hello', serverTime: record.serverTime }
        : null
    case 'jobsChanged':
      if (record.gameId === null) return { type: 'jobsChanged', gameId: null }
      return typeof record.gameId === 'string'
        ? { type: 'jobsChanged', gameId: record.gameId }
        : null
    case 'workersChanged':
      return { type: 'workersChanged' }
    default:
      return null
  }
}
