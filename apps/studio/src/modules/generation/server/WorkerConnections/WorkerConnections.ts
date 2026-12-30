/**
 * Hibernatable Durable Object that owns every studio-worker
 * WebSocket session.
 *
 * The class is intentionally thin: the runtime hooks
 * (`fetch` / `webSocketMessage` / `webSocketClose` / `webSocketError`
 * / `alarm`) all forward to the orchestrator, which is the single
 * place real logic lives and is unit-tested without a runtime.
 *
 * Mirrors the established pattern from `apps/api/src/Room/Room.ts`.
 */
import { DurableObject } from 'cloudflare:workers'
import { createGraphicsDatabase } from '../../../../server/db/graphicsClient'
import { Castings } from '../../../audition/server/castings/castings'
import type { GraphicsEnv } from '../types'
import { notificationRoutes } from './notificationRoutes'
import { WorkerConnectionsOrchestrator } from './orchestrator'
import { createRepository } from './repository'
import { safeCloseCode } from './safeCloseCode'
import { CLIENT_WS_TAG } from './workerTransport'

export class WorkerConnections extends DurableObject<GraphicsEnv> {
  private readonly orchestrator: WorkerConnectionsOrchestrator
  private readonly notifications: ReturnType<typeof notificationRoutes>

  constructor(ctx: DurableObjectState, env: GraphicsEnv) {
    super(ctx, env)
    const database = createGraphicsDatabase(env.STUDIO_DB)
    this.orchestrator = new WorkerConnectionsOrchestrator({
      state: ctx,
      env,
      repository: createRepository(database),
      jobEnded: (jobId) => ctx.waitUntil(Castings.jobEnded(env, jobId)),
      ...(env.STUDIO_ORIGIN === undefined ? {} : { canonicalUrl: env.STUDIO_ORIGIN }),
    })
    this.notifications = notificationRoutes(this.orchestrator)

    // Cheap keepalive that doesn't wake the DO. Used by both worker and
    // browser UI sockets.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  /**
   * Entry point for both the worker WS upgrade and the internal
   * RPC-style fetches the regular Worker uses to notify the DO of
   * D1-side events (`/jobs/created`, `/jobs/completed`).
   */
  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/connect') {
      if (request.headers.get('Upgrade') !== 'websocket') {
        return new Response('expected websocket', { status: 400 })
      }
      const workerId = request.headers.get('X-Worker-Id')
      if (!workerId) {
        return new Response('missing X-Worker-Id', { status: 400 })
      }
      // Echo the requested sub-protocol back so spec-compliant clients
      // (e.g. tokio-tungstenite) don't fail the upgrade.
      const requestedProtocol = request.headers.get('Sec-WebSocket-Protocol')
      const pair = new WebSocketPair()
      const client = pair[0]
      const server = pair[1]
      await this.orchestrator.connect(server, workerId)
      const headers: Record<string, string> = {}
      if (requestedProtocol) headers['Sec-WebSocket-Protocol'] = requestedProtocol
      return new Response(null, { status: 101, webSocket: client, headers })
    }

    if (url.pathname === '/connect-client') {
      if (request.headers.get('Upgrade') !== 'websocket') {
        return new Response('expected websocket', { status: 400 })
      }
      const pair = new WebSocketPair()
      const client = pair[0]
      const server = pair[1]
      await this.orchestrator.connectClient(server)
      // Echo back the clean marker subprotocol the route forwarded so
      // spec-compliant browsers accept the upgrade.
      const headers: Record<string, string> = {}
      const requestedProtocol = request.headers.get('Sec-WebSocket-Protocol')
      if (requestedProtocol) {
        headers['Sec-WebSocket-Protocol'] = (requestedProtocol.split(',')[0] ?? '').trim()
      }
      return new Response(null, { status: 101, webSocket: client, headers })
    }

    return this.notifications.fetch(request)
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (message === 'ping' || message === 'pong') return
    // Browser UI sockets are write-only: ignore anything they send so a
    // stray frame can't trip the worker-protocol validator and close them.
    if (this.ctx.getTags(ws).includes(CLIENT_WS_TAG)) return
    await this.orchestrator.handleWebSocketMessage(ws, message)
  }

  override async webSocketClose(
    ws: WebSocket,
    code: number,
    reason: string,
    wasClean: boolean,
  ): Promise<void> {
    ws.close(safeCloseCode(code), reason)
    await this.orchestrator.handleWebSocketClose(ws, code, reason, wasClean)
  }

  override async webSocketError(_ws: WebSocket, _error: unknown): Promise<void> {
    // The orchestrator doesn't yet specialise error handling; close
    // arrives separately and triggers the cleanup path.
  }

  override async alarm(): Promise<void> {
    await this.orchestrator.handleAlarm()
  }
}
