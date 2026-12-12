/**
 * The agent access module, mounted under `/access` (docs/specs/015-studio/agent-access.md).
 * The sign-in routes an agent uses before it holds a token are public and rate-limited; everything
 * else sits behind the studio auth middleware.
 */

import { StudioAuditLog } from '../../../../server/audit/studioAuditLog'
import { AgentLoginStore, AgentTokenStore } from '../../../../server/auth/agentTokens'
import { createStudioDatabase } from '../../../../server/db/studioClient'
import { studioModule } from '../../../../server/shared/studioModule'
import { accessPublicRoutes } from './publicRoutes'
import { accessRoutes } from './routes'
import type { AccessApp } from './types'

export default studioModule<AccessApp>({
  name: 'agents',
  scopes: { read: 'team:write', write: 'team:write' },
  provide: async (c, next) => {
    const database = createStudioDatabase(c.env.STUDIO_DB)
    c.set('tokens', new AgentTokenStore(database))
    c.set('logins', new AgentLoginStore(database))
    c.set('auditLog', new StudioAuditLog(database))
    await next()
  },
  publicRoutes: (api) => api.route('/', accessPublicRoutes),
  routes: (api) => api.route('/', accessRoutes),
})
