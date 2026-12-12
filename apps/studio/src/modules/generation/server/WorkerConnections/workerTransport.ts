import type { StudioRealtimeEvent, WorkerOutbound } from '../../../../shared'
import { telemetry } from '../../../../shared/telemetry'

/** The tag of browser UI sockets: they only ever receive `StudioRealtimeEvent` frames. */
export const CLIENT_WS_TAG = 'client'

/**
 * A frame to a worker, or false when its socket already closed (a worker gone mid-dispatch, a
 * replaced connection): an expected blip, logged `transient`; the close handler does the rest.
 */
export function sendFrame(ws: WebSocket, frame: WorkerOutbound): boolean {
  try {
    ws.send(JSON.stringify(frame))
    return true
  } catch (error) {
    telemetry.transient('workerConnections', 'Worker socket closed before a frame', {
      frame: frame.type,
      error,
    })
    return false
  }
}

export function sendEvent(ws: WebSocket, event: StudioRealtimeEvent): void {
  ws.send(JSON.stringify(event))
}

/**
 * Fan a UI event out to every connected browser client. Best-effort:
 * a dead socket throwing must not abort the state transition that
 * triggered the broadcast.
 */
export function broadcastToClients(state: DurableObjectState, event: StudioRealtimeEvent): void {
  const payload = JSON.stringify(event)
  for (const ws of state.getWebSockets(CLIENT_WS_TAG)) {
    try {
      ws.send(payload)
    } catch {
      // Socket already closing; the next getWebSockets() drops it.
    }
  }
}
