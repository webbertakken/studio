import { StudioAuditLog } from '../../../server/audit/studioAuditLog'
/**
 * The generation module (architecture.md, Modules): the queue, the workers, the model registry and
 * profiles. People and agents reach it under the public API; studio workers on the frozen wire paths.
 */
import { createGraphicsDatabase } from '../../../server/db/graphicsClient'
import { createStudioDatabase } from '../../../server/db/studioClient'
import { studioModule } from '../../../server/shared/studioModule'
import { assetDownloadRoutes, storageRoutes } from '../../../server/storage'
import { clientLogRoutes } from './routes/clientLog'
import { favouriteRoutes } from './routes/favourites'
import { hearingInputRoutes, hearingRoutes } from './routes/hearings'
import { jobsBoardRoutes } from './routes/jobsBoard'
import { judgeBenchmarkRoutes } from './routes/judgeBenchmark'
import { lendingAdminRoutes, lendingRoadRoutes } from './routes/lending'
import { logsRoutes } from './routes/logs'
import { modelConversionRoutes } from './routes/modelConversions'
import { modelParameterRoutes } from './routes/modelParameters'
import { modelRoleRoutes } from './routes/modelRoles'
import { modelsRoutes } from './routes/models'
import {
  benchInputRoutes,
  benchModelRoutes,
  pictureBenchmarkRoutes,
} from './routes/pictureBenchmark'
import { profilesRoutes } from './routes/profiles'
import { queueRoutes } from './routes/queue'
import { queueWorkerRoutes } from './routes/queueWorkerRoutes'
import { realtimeRoutes } from './routes/realtime'
import { runRoutes } from './routes/runs'
import { workerAdminRoutes, workerAgentRoutes } from './routes/workers'
import type { GraphicsApp } from './types'

export default studioModule<GraphicsApp>({
  name: 'generation',
  provide: async (c, next) => {
    c.set('database', createGraphicsDatabase(c.env.STUDIO_DB))
    c.set('auditLog', new StudioAuditLog(createStudioDatabase(c.env.STUDIO_DB)))
    await next()
  },
  // Asset downloads; the worker pipeline (bootstrap or worker token, no operator session); the
  // studio UI's realtime channel, which authenticates through the WS subprotocol because a browser
  // cannot send a Bearer header on a WebSocket; a judge's takes and a benchmark's originals, opened by the key in their address.
  publicRoutes: (api) =>
    api
      .route('/', assetDownloadRoutes)
      .route('/', realtimeRoutes)
      .route('/', hearingInputRoutes)
      .route('/', benchInputRoutes),
  wireRoutes: (wire) =>
    wire.route('/', workerAgentRoutes).route('/', queueWorkerRoutes).route('/', lendingRoadRoutes),
  appRoutes: {
    scopes: { read: 'jobs:read', write: 'jobs:run' },
    routes: (api) =>
      api
        .route('/', logsRoutes)
        .route('/', clientLogRoutes)
        .route('/', modelsRoutes)
        .route('/', modelParameterRoutes)
        .route('/', modelRoleRoutes)
        .route('/', benchModelRoutes)
        .route('/', profilesRoutes)
        // Before the queue, whose `/jobs/:id` would take it for a job.
        .route('/', jobsBoardRoutes)
        .route('/', queueRoutes)
        .route('/', runRoutes)
        .route('/', modelConversionRoutes)
        .route('/', workerAdminRoutes)
        .route('/', lendingAdminRoutes)
        .route('/', storageRoutes),
  },
  routes: (api) =>
    api
      .route('/', favouriteRoutes)
      .route('/', hearingRoutes)
      .route('/', judgeBenchmarkRoutes)
      .route('/', pictureBenchmarkRoutes),
})
