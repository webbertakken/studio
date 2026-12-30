import type { StudioAuditLog } from '../../../server/audit/studioAuditLog'
import type { StudioAuthContext } from '../../../server/auth'
import type { StudioAuthEnv } from '../../../server/auth'
import type { GraphicsDatabase } from '../../../server/db/graphicsClient'
import type { WorkerRegistrationRequest } from '../../../server/db/graphicsSchema'

/** Environment bindings for the studio-graphics worker. */
export type GraphicsEnv = StudioAuthEnv & {
  ASSETS: Fetcher
  STUDIO_DB: D1Database
  STUDIO_ASSETS: R2Bucket
  /**
   * Durable Object namespace that owns every connected studio-worker
   * WebSocket session.  See `WorkerConnections/`.
   */
  WORKER_CONNECTIONS: DurableObjectNamespace
  /** One object for each machine that others lend their processor to (`lending/LendingRoad.ts`). */
  LENDING_ROAD: DurableObjectNamespace
  /**
   * Cloudflare Rate Limiting binding for the unauthenticated
   * `POST /workers/register-request` route.  Configured in
   * `wrangler.toml`.  Returns `{ success: false }` when the source
   * IP has exceeded the quota.
   */
  REGISTER_REQUEST_RATE_LIMIT?: RateLimit
  /** Cloudflare Rate Limiting binding for `POST /client-log`, keyed by operator uid. */
  CLIENT_LOG_RATE_LIMIT?: RateLimit
}

/** Hono app type with auth context and bindings. */
export type GraphicsApp = {
  Bindings: GraphicsEnv
  Variables: StudioAuthContext['Variables'] & {
    database: GraphicsDatabase
    /** The studio audit log: worker pauses and resumes (agent-access.md). */
    auditLog: StudioAuditLog
  }
}

/** Hono app type for worker-only routes (worker-token auth, no operator session). */
export type WorkerApp = {
  Bindings: GraphicsEnv
  Variables: {
    database: GraphicsDatabase
    workerId: string
  }
}

/** The poll endpoint's context once `requireRegistrationSecret` has verified the caller. */
export type RegistrationPollApp = {
  Bindings: GraphicsEnv
  Variables: WorkerApp['Variables'] & {
    /** The registration request the Bearer secret unlocked. */
    pendingRequest: WorkerRegistrationRequest
    /** The raw registration secret the middleware verified. */
    registrationSecret: string
  }
}
