import type { StudioActor } from '../../shared/agentAccess'
import type { PlayerUid } from '../../shared/kernel'
import type { Role } from '../../shared/roles'
import type { Scope } from '../../shared/scopes'
import type { StudioEnv } from '../env'

/** Environment bindings required by the studio auth middleware */
export type StudioAuthEnv = StudioEnv

/** Variables attached to Hono context after successful authentication */
export type StudioAuthContext = {
  Variables: {
    uid: PlayerUid
    email: string
    displayName: string
    /** The caller's role; an agent is a member whatever its person's role (team.md, Agents). */
    role: Role
    /** Who acted, and how (docs/specs/015-studio/agent-access.md#actors). */
    actor: StudioActor
    /** Set by a route that audited its own change, so the agent-write record is not doubled. */
    audited: boolean
    /** A connected app's approved scopes when an app token called; null for members and agents. */
    appScopes: ReadonlyArray<Scope> | null
  }
}
