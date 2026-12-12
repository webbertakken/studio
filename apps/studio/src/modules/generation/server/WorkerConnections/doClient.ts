/**
 * Thin RPC client for the `WorkerConnections` Durable Object.
 *
 * Every regular Worker route that mutates job state pings the DO so it
 * can fan-out an offer over the WebSocket session.  Notification
 * failures are intentionally swallowed: a transient DO outage must not
 * take down the route that called us — the next heartbeat or
 * readyForMore tick will recover.  Reads (`readLiveWorkers`) throw, so
 * the caller can say the answer is unavailable.
 */
import { requireDecodedBody, requireOk } from '../../../../shared/kernel'
import { telemetry } from '../../../../shared/telemetry'
import { DoMessage } from './doMessages'
import type { LiveWorker } from './liveness'

const DO_NAME = 'global'

type JobCreatedPayload = {
  jobId: string
  gameId: string
  model: string
  vramGbEstimate: number
  /** JSON-encoded `ModelSource` carried straight through to the offer. */
  modelSource?: string | null
}

function stub(namespace: DurableObjectNamespace): DurableObjectStub {
  const id = namespace.idFromName(DO_NAME)
  return namespace.get(id)
}

/**
 * Best-effort `notifyJobCreated`.  Logs failures via stderr so the
 * Cloudflare runtime captures them in `wrangler tail` but never
 * throws.
 */
export async function notifyJobCreated(
  namespace: DurableObjectNamespace,
  payload: JobCreatedPayload,
): Promise<void> {
  try {
    await stub(namespace).fetch('https://do/notify-job-created', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
  } catch (error) {
    telemetry.transient('doClient', 'notifyJobCreated failed', { error })
  }
}

export async function notifyJobCompleted(
  namespace: DurableObjectNamespace,
  workerId: string,
  gameId?: string,
): Promise<void> {
  try {
    await stub(namespace).fetch('https://do/notify-job-completed', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workerId, gameId }),
    })
  } catch (error) {
    telemetry.transient('doClient', 'notifyJobCompleted failed', { error })
  }
}

/**
 * Tell the DO a worker was deleted so it closes that worker's live WS
 * session immediately (close code 4004 `worker_deleted`). Without this a
 * worker whose row was deleted keeps its already-established socket and
 * keeps receiving job offers until its next failed HTTP call. Best-effort.
 */
export async function notifyWorkerDeleted(
  namespace: DurableObjectNamespace,
  workerId: string,
): Promise<void> {
  try {
    await stub(namespace).fetch('https://do/notify-worker-deleted', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workerId }),
    })
  } catch (error) {
    telemetry.transient('doClient', 'notifyWorkerDeleted failed', { error })
  }
}

/**
 * Tell the DO the studio paused or resumed a worker (`PATCH /workers/:id`), so its live session
 * stops taking offers at once instead of at the next reconnect. Best-effort.
 */
export async function notifyWorkerPaused(
  namespace: DurableObjectNamespace,
  workerId: string,
  paused: boolean,
): Promise<void> {
  try {
    await stub(namespace).fetch('https://do/notify-worker-paused', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workerId, paused }),
    })
  } catch (error) {
    telemetry.transient('doClient', 'notifyWorkerPaused failed', { error })
  }
}

/**
 * Rewrite an inbound WS-upgrade `Request` so the DO sees a clean URL
 * (`/connect`) and trusts the workerId we resolved from the bearer
 * token.  All upgrade headers are preserved verbatim.
 */
export function buildConnectRequest(request: Request, workerId: string): Request {
  const headers = new Headers(request.headers)
  headers.set('X-Worker-Id', workerId)
  return new Request('https://do/connect', {
    method: request.method,
    headers,
    // GET upgrades never carry a body.
    redirect: 'manual',
  })
}

/**
 * Resolve the singleton DO for an incoming worker WS request and
 * forward the upgrade.  Returns the 101 Response straight from the DO.
 */
export async function forwardConnect(
  namespace: DurableObjectNamespace,
  request: Request,
  workerId: string,
): Promise<Response> {
  return stub(namespace).fetch(buildConnectRequest(request, workerId))
}

/**
 * Rewrite an inbound browser UI WS-upgrade `Request` so the DO sees a
 * clean `/connect-client` URL. The session token (offered as a
 * `Sec-WebSocket-Protocol` value next to the marker) is stripped here
 * — the DO only needs the marker, which it echoes back so the browser
 * accepts the upgrade. The token never reaches the DO or any log.
 */
export function buildClientConnectRequest(request: Request, protocol: string): Request {
  const headers = new Headers(request.headers)
  if (request.headers.get('Sec-WebSocket-Protocol')) {
    headers.set('Sec-WebSocket-Protocol', protocol)
  }
  return new Request('https://do/connect-client', {
    method: request.method,
    headers,
    redirect: 'manual',
  })
}

/**
 * Resolve the singleton DO for an incoming browser UI WS request and
 * forward the upgrade. `protocol` is the clean subprotocol marker the
 * DO should echo back (the token has already been verified + stripped).
 */
export async function forwardClientConnect(
  namespace: DurableObjectNamespace,
  request: Request,
  protocol: string,
): Promise<Response> {
  return stub(namespace).fetch(buildClientConnectRequest(request, protocol))
}

/**
 * The live worker sessions, read from the DO (docs/specs/015-studio/worker-pool.md#liveness).
 * Throws when the DO cannot answer: liveness is never guessed from D1.
 */
export async function readLiveWorkers(namespace: DurableObjectNamespace): Promise<LiveWorker[]> {
  const response = await stub(namespace).fetch('https://do/live-workers')
  requireOk(response, 'Live workers')
  const body = await requireDecodedBody(response, DoMessage.liveWorkers, 'live workers')
  return body.workers
}
