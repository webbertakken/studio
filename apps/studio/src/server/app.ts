// The Worker's HTTP surface (architecture.md, Shape): the public API under /api/v1; the app's
// files are served by the assets binding before the Worker ever runs.
import { Hono } from 'hono'
import { WORKER_CONNECTIONS_NAME } from '../modules/workers/server/workerConnections'
import { REALTIME_PATH } from '../shared/realtime'
import { telemetry } from '../shared/telemetry'
import type { StudioEnv } from './env'
import { ApiRefusal, answerRefusal } from './errors'

export type StudioApp = { Bindings: StudioEnv }

export const createApp = () => {
  const app = new Hono<StudioApp>()

  app.get(REALTIME_PATH, (context) => {
    const connections = context.env.WORKER_CONNECTIONS
    return connections.get(connections.idFromName(WORKER_CONNECTIONS_NAME)).fetch(context.req.raw)
  })

  app.all('/api/*', (context) =>
    answerRefusal(context, new ApiRefusal(404, 'not_found', 'No such route')),
  )

  app.onError((error, context) => {
    if (error instanceof ApiRefusal) return answerRefusal(context, error)
    telemetry.incident('http', 'unhandled error', {
      error,
      method: context.req.method,
      path: context.req.path,
    })
    return answerRefusal(context, new ApiRefusal(500, 'internal', 'Something went wrong'))
  })

  return app
}
