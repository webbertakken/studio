/**
 * The studio settings module, mounted under `/settings`: the hosted providers' spend and caps
 * (docs/specs/015-studio/hosted-models.md, "Settings"). Every route sits behind the studio's
 * operator auth (`studioAuthMiddleware`).
 */

import { hostedRepositoryOf } from '..'
import { studioModule } from '../../../../server/shared/studioModule'
import { hostedClientsOf } from '../clients'
import { settingsRoutes } from './routes'
import type { SettingsApp } from './types'

export default studioModule<SettingsApp>({
  name: 'hosted',
  provide: async (c, next) => {
    c.set('hostedRepository', hostedRepositoryOf(c.env))
    c.set('configuredProviders', new Set(Object.keys(hostedClientsOf(c.env))))
    c.set('now', () => new Date().toISOString())
    await next()
  },
  appRoutes: {
    scopes: { read: 'models:read', write: 'models:read' },
    routes: (api) => api.route('/', settingsRoutes),
  },
})
