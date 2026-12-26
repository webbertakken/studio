/**
 * Studio SFX, mounted under `/sfx`: generation, storage and favourite routes behind the studio's
 * auth, asset downloads before it.
 */
import { createSfxDatabase, type SfxDatabase } from '../../../../server/db/sfxClient'
import { favouriteRoutes } from '../../../../server/favourites'
import { studioModule } from '../../../../server/shared/studioModule'
import { assetDownloadRoutes, storageRoutes } from '../../../../server/storage'
import { generateRoutes, type SfxEnv } from './routes/generate'

type SfxApp = { Bindings: SfxEnv; Variables: { database: SfxDatabase } }

export default studioModule<SfxApp>({
  name: 'sfx',
  provide: async (c, next) => {
    c.set('database', createSfxDatabase(c.env.STUDIO_DB))
    await next()
  },
  publicRoutes: (api) => api.route('/', assetDownloadRoutes),
  appRoutes: {
    scopes: { read: 'jobs:read', write: 'jobs:run' },
    routes: (api) => api.route('/', generateRoutes).route('/', storageRoutes),
  },
  routes: (api) => api.route('/', favouriteRoutes),
})
