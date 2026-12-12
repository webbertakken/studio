/**
 * Studio Music, mounted under `/music`: generation, prompt, storage and favourite routes behind
 * the studio's auth, asset downloads before it.
 */
import { createMusicDatabase, type MusicDatabase } from '../../../../server/db/musicClient'
import { favouriteRoutes } from '../../../../shared/favourites'
import type { StudioAuthContext } from '../../../../shared'
import { assetDownloadRoutes, storageRoutes } from '../../../../shared/storage'
import { studioModule } from '../../../../server/shared/studioModule'
import { generateRoutes, type MusicEnv } from './routes/generate'
import { promptRoutes } from './routes/prompts'

type MusicApp = {
  Bindings: MusicEnv
  Variables: StudioAuthContext['Variables'] & { database: MusicDatabase }
}

export default studioModule<MusicApp>({
  mount: '/music',
  provide: async (c, next) => {
    c.set('database', createMusicDatabase(c.env.STUDIO_DB))
    await next()
  },
  publicRoutes: (api) => api.route('/', assetDownloadRoutes),
  routes: (api) =>
    api
      .route('/', generateRoutes)
      .route('/', promptRoutes)
      .route('/', favouriteRoutes)
      .route('/', storageRoutes),
})
