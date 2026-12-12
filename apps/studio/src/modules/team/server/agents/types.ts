import type { StudioAuditLog } from '../../../../server/audit/studioAuditLog'
import type { StudioAuthEnv } from '../../../../server/auth'
import type { StudioAuthContext } from '../../../../server/auth'
import type { AgentLoginStore, AgentTokenStore } from '../../../../server/auth/agentTokens'

/** Environment bindings for the access module. */
export type AccessEnv = StudioAuthEnv & {
  /** Per-key limiter shared with worker registration: 10 a minute per key. */
  REGISTER_REQUEST_RATE_LIMIT?: RateLimit
}

/** Stores every access route reads, built per request. */
type AccessStores = {
  tokens: AgentTokenStore
  logins: AgentLoginStore
  auditLog: StudioAuditLog
}

/** The public sign-in routes: no studio auth context. */
export type AccessPublicApp = { Bindings: AccessEnv; Variables: AccessStores }

/** The authenticated access routes. */
export type AccessApp = {
  Bindings: AccessEnv
  Variables: StudioAuthContext['Variables'] & AccessStores
}
