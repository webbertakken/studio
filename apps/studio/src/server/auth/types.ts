import type { StudioActor } from '../../shared/agentAccess'
import type { PlayerUid } from '../../shared/kernel'
import type { Permission } from '../../shared/kernel'

/** Environment bindings required by the studio auth middleware */
export type StudioAuthEnv = {
  MODE?: string
  BYPASS_AUTH?: string
  /** Base URL of the main API, which verifies operator sessions and owns permissions (e.g. https://api.minis.gg). */
  API_BASE_URL?: string
  /** The studio database: agent tokens and the audit log. */
  STUDIO_DB: D1Database
  /** Shared studio and API secret: the studio asks the API as itself (sessions, permissions). */
  GAME_SYNC_TOKEN?: string
}

/** Variables attached to Hono context after successful authentication */
export type StudioAuthContext = {
  Variables: {
    uid: PlayerUid
    email: string
    displayName: string
    /** The caller's permissions from the main API; they always include a studio role. */
    permissions: Permission[]
    /** Who acted, and how (docs/specs/015-studio/agent-access.md#actors). */
    actor: StudioActor
    /** Set by a route that audited its own change, so the agent-write record is not doubled. */
    audited: boolean
  }
}
