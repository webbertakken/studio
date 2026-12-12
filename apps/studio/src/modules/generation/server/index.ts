/**
 * The graphics module, mounted under `/graphics`: operator auth for the studio UI's routes, and
 * bootstrap-token or worker-token auth for the Rust studio-worker pipeline.
 */
import { createGraphicsDatabase } from '../../../server/db/graphicsClient'
import { creatureFileLoader, styleGuideLoader } from '../../../game-content/game-of-elements'
import { StudioAuditLog } from '../../../shared/audit/studioAuditLog'
import { createStudioDatabase } from '../../../shared/db/client'
import { initPromptComposer } from '../../../shared/games/index'
import { assetDownloadRoutes, storageRoutes } from '../../../shared/storage'
import { studioModule } from '../../../server/shared/studioModule'
import { clientLogRoutes } from './routes/clientLog'
import { favouriteRoutes } from './routes/favourites'
import { gameSettingsRoutes } from './routes/gameSettings'
import { logsRoutes } from './routes/logs'
import { manifestRoutes } from './routes/manifest'
import { modelConversionRoutes } from './routes/modelConversions'
import { modelsRoutes } from './routes/models'
import { profilesRoutes } from './routes/profiles'
import { queueRoutes } from './routes/queue'
import { queueWorkerRoutes } from './routes/queueWorkerRoutes'
import { realtimeRoutes } from './routes/realtime'
import { styleGuideRoutes } from './routes/style-guide'
import { workerAdminRoutes, workerAgentRoutes } from './routes/workers'
import type { GraphicsApp } from './types'

// Initialise prompt composer with bundled content loaders
initPromptComposer(styleGuideLoader, creatureFileLoader)

export default studioModule<GraphicsApp>({
  mount: '/graphics',
  provide: async (c, next) => {
    c.set('database', createGraphicsDatabase(c.env.STUDIO_DB))
    c.set('auditLog', new StudioAuditLog(createStudioDatabase(c.env.STUDIO_DB)))
    await next()
  },
  // Asset downloads; the worker pipeline (bootstrap or worker token, no operator session); the
  // studio UI's realtime channel, which authenticates through the WS subprotocol because a browser
  // cannot send a Bearer header on a WebSocket.
  publicRoutes: (api) =>
    api
      .route('/', assetDownloadRoutes)
      .route('/', workerAgentRoutes)
      .route('/', queueWorkerRoutes)
      .route('/', realtimeRoutes),
  routes: (api) =>
    api
      .route('/', logsRoutes)
      .route('/', clientLogRoutes)
      .route('/', modelsRoutes)
      .route('/', profilesRoutes)
      .route('/', gameSettingsRoutes)
      .route('/', queueRoutes)
      .route('/', modelConversionRoutes)
      .route('/', workerAdminRoutes)
      .route('/', manifestRoutes)
      .route('/', favouriteRoutes)
      .route('/', storageRoutes)
      .route('/', styleGuideRoutes),
})
