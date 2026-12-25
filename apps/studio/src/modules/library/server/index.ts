/**
 * The Library module, mounted under `/library` (information-architecture.md, Library): every finished asset of the
 * team, whoever made it, read by members, their agents and apps allowed to read assets.
 */
import { retryableD1 } from '../../../server/db/withD1Retry'
import { studioModule } from '../../../server/shared/studioModule'
import { LibraryIndex } from './libraryIndex'
import { type LibraryApp, libraryRoutes } from './routes'

export default studioModule<LibraryApp>({
  name: 'library',
  provide: async (c, next) => {
    c.set('libraryIndex', new LibraryIndex(retryableD1(c.env.STUDIO_DB)))
    await next()
  },
  appRoutes: {
    scopes: { read: 'assets:read', write: 'assets:write' },
    routes: (api) => api.route('/', libraryRoutes),
  },
})
