import type { StudioAuditLog } from '../../../../shared/audit/studioAuditLog'
import type { AgentLoginStore, AgentTokenStore } from '../../../../shared/auth/agentTokens'
import type { StudioAuthContext, StudioAuthEnv } from '../../../../shared'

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
