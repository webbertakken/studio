/**
 * The studio settings module, mounted under `/settings`: the hosted providers' spend and caps
 * (docs/specs/015-studio/hosted-models.md, "Settings"). Every route sits behind the studio's
 * operator auth (`studioAuthMiddleware`).
 */

import { studioModule } from '../../../../server/shared/studioModule'
import { hostedClientsOf } from '../clients'
import { hostedRepositoryOf } from '..'
import { settingsRoutes } from './routes'
import type { SettingsApp } from './types'

export default studioModule<SettingsApp>({
  mount: '/settings',
  provide: async (c, next) => {
    c.set('hostedRepository', hostedRepositoryOf(c.env))
    c.set('configuredProviders', new Set(Object.keys(hostedClientsOf(c.env))))
    c.set('now', () => new Date().toISOString())
    await next()
  },
  routes: (api) => api.route('/', settingsRoutes),
})
