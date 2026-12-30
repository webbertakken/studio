/**
 * The Brainstorming module, mounted under `/brainstorm` (docs/specs/015-studio/brainstorming.md):
 * a canvas for exploring a question. It belongs to no game, so its routes need the studio role
 * only, and each reads and writes the caller's own rows.
 */

import { retryableD1 } from '../../../server/db/withD1Retry'
import { studioModule } from '../../../server/shared/studioModule'
import { wordsDependenciesOf } from '../../words/server/askWords'
import { galleryRoutes, partRoutes } from './parts'
import { pictureRoutes } from './pictures'
import { BrainstormRepository } from './repository'
import { brainstormRoutes } from './routes'
import type { BrainstormApp } from './types'
import { warmUpRoutes } from './warmUp'

export default studioModule<BrainstormApp>({
  name: 'brainstorm',
  provide: async (c, next) => {
    c.set('brainstormRepository', new BrainstormRepository(retryableD1(c.env.STUDIO_DB)))
    c.set('wordsWriter', wordsDependenciesOf(c.env).writer)
    c.set('now', () => new Date())
    c.set('newId', () => crypto.randomUUID())
    c.set('background', (task) => c.executionCtx.waitUntil(task))
    await next()
  },
  routes: (api) =>
    api
      .route('/', brainstormRoutes)
      .route('/', partRoutes)
      .route('/', galleryRoutes)
      .route('/', pictureRoutes)
      .route('/', warmUpRoutes),
})
