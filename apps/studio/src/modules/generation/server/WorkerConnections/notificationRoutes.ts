import { Hono } from 'hono'
/**
 * The studio Worker's notifications to the `WorkerConnections` Durable Object, as a route table:
 * one row per D1-side event the orchestrator acts on, and the live workers it reports.
 */
import { decodedBody, type Decoder } from '../../../../shared/kernel'
import { telemetry } from '../../../../shared/telemetry'
import { DoMessage } from './doMessages'
import type { WorkerConnectionsOrchestrator } from './orchestrator'

/** What the notifications act on: the orchestrator's notification side. */
export type NotifiedOrchestrator = Pick<
  WorkerConnectionsOrchestrator,
  'notifyJobCreated' | 'notifyJobCompleted' | 'liveWorkers' | 'disconnectWorker' | 'setWorkerPaused'
>

/**
 * Acts on a notification from the studio Worker once its body reads; one that does not is a broken
 * contract between the two, refused with its reason and raised as an incident.
 */
async function notified<T>(
  request: Request,
  decoder: Decoder<T>,
  act: (body: T) => Promise<void>,
): Promise<Response> {
  const body = await decodedBody(request, decoder)
  if (!body.ok) {
    const path = new URL(request.url).pathname
    telemetry.incident('workerConnections', 'A notification does not read', {
      path,
      reason: body.reason,
    })
    return new Response(body.reason, { status: 400 })
  }
  await act(body.value)
  return new Response(null, { status: 204 })
}

/** The notification routes over one orchestrator; any other request is not found. */
export function notificationRoutes(orchestrator: NotifiedOrchestrator): Hono {
  const routes = new Hono()
  routes
    .post('/notify-job-created', (context) =>
      notified(context.req.raw, DoMessage.jobCreated, (job) => orchestrator.notifyJobCreated(job)),
    )
    .post('/notify-job-completed', (context) =>
      notified(context.req.raw, DoMessage.jobCompleted, ({ workerId, gameId }) =>
        orchestrator.notifyJobCompleted(workerId, gameId),
      ),
    )
    .get('/live-workers', () => Response.json({ workers: orchestrator.liveWorkers() }))
    .post('/notify-worker-deleted', (context) =>
      notified(context.req.raw, DoMessage.workerDeleted, ({ workerId }) =>
        orchestrator.disconnectWorker(workerId),
      ),
    )
    .post('/notify-worker-paused', (context) =>
      notified(context.req.raw, DoMessage.workerPaused, ({ workerId, paused }) =>
        orchestrator.setWorkerPaused(workerId, paused === true),
      ),
    )
  routes.notFound(() => new Response('not found', { status: 404 }))
  return routes
}
