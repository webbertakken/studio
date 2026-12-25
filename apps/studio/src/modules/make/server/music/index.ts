/**
 * Studio Music, mounted under `/music`: generation, prompt, storage and favourite routes behind
 * the studio's auth, asset downloads before it.
 */
import type { StudioAuthContext } from '../../../../server/auth'
import { createMusicDatabase, type MusicDatabase } from '../../../../server/db/musicClient'
import { favouriteRoutes } from '../../../../server/favourites'
import { studioModule } from '../../../../server/shared/studioModule'
import { assetDownloadRoutes, storageRoutes } from '../../../../server/storage'
import { generateRoutes, type MusicEnv } from './routes/generate'
import { promptRoutes } from './routes/prompts'

type MusicApp = {
  Bindings: MusicEnv
  Variables: StudioAuthContext['Variables'] & { database: MusicDatabase }
}

export default studioModule<MusicApp>({
  name: 'music',
  provide: async (c, next) => {
    c.set('database', createMusicDatabase(c.env.STUDIO_DB))
    await next()
  },
  publicRoutes: (api) => api.route('/', assetDownloadRoutes),
  appRoutes: {
    scopes: { read: 'jobs:read', write: 'jobs:run' },
    routes: (api) =>
      api.route('/', generateRoutes).route('/', promptRoutes).route('/', storageRoutes),
  },
  routes: (api) => api.route('/', favouriteRoutes),
})
