// WorkerConnections holds the browsers' realtime sockets (architecture.md, Shape); the studio
// workers' sockets join it with the workers module. Sockets hibernate between messages.
import { DurableObject } from 'cloudflare:workers'
import type { StudioEnv } from '../../../server/env'
import type { RealtimeMessage, RealtimeTopic } from '../../../shared/realtime'
import { telemetry } from '../../../shared/telemetry'

const BROWSER_TAG = 'browser'

/** One instance serves the whole studio: a small team fits one object. */
export const WORKER_CONNECTIONS_NAME = 'studio'

export class WorkerConnections extends DurableObject<StudioEnv> {
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected a WebSocket upgrade', { status: 426 })
    }
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server, [BROWSER_TAG])
    server.send(JSON.stringify({ type: 'hello' } satisfies RealtimeMessage))
    telemetry.trace('realtime', 'browser socket opened', {
      browsers: this.ctx.getWebSockets(BROWSER_TAG).length,
    })
    return new Response(null, { status: 101, webSocket: client })
  }

  /** Tells every browser that a topic's data changed; they fetch it again over HTTP. */
  async invalidate(topic: RealtimeTopic): Promise<number> {
    const message = JSON.stringify({ type: 'invalidate', topic } satisfies RealtimeMessage)
    const sockets = this.ctx.getWebSockets(BROWSER_TAG)
    for (const socket of sockets) socket.send(message)
    return sockets.length
  }

  override async webSocketClose(socket: WebSocket, code: number, reason: string): Promise<void> {
    socket.close(code, reason)
    telemetry.trace('realtime', 'browser socket closed', { code })
  }

  override async webSocketError(_socket: WebSocket, error: unknown): Promise<void> {
    telemetry.transient('realtime', 'browser socket failed', { error })
  }
}
