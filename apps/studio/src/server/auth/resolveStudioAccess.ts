import { AGENT_ACCESS_TOKEN_PREFIX, StudioActor } from '../../shared/agentAccess'
import { telemetry, type PlayerUid } from '../../shared/kernel'
import { Permission, PLATFORM_OWNER_UID } from '../../shared/kernel'
import { createStudioDatabase } from '../db/studioClient'
import { AgentTokenStore } from './agentTokens'
import { verifyOperatorSession } from './operatorSession'
import { loadStudioPermissions } from './permissionsLookup'
import type { StudioAuthEnv } from './types'

const DEV_BYPASS_GRANTED_AT = '1970-01-01T00:00:00.000Z'
const DEFAULT_API_BASE_URL = 'http://localhost:9787'

export type StudioAccess =
  | {
      readonly ok: true
      readonly uid: PlayerUid
      readonly email: string
      readonly displayName: string
      readonly permissions: Permission[]
      /** Who acts, and how (docs/specs/015-studio/agent-access.md#actors). */
      readonly actor: StudioActor
    }
  | {
      readonly ok: false
      readonly status: 401 | 403 | 503
      readonly error: string
      readonly code?: string
    }

/** Where the caller came in: the dashboard's HTTP routes or the realtime WebSocket upgrade. */
export type StudioAccessChannel = 'http' | 'websocket'

const UNAVAILABLE = { ok: false, status: 503, error: 'Studio temporarily unavailable' } as const

const apiBaseUrlOf = (env: StudioAuthEnv): string => env.API_BASE_URL ?? DEFAULT_API_BASE_URL

/** The operator's permissions, then the studio role: the steps every kind of caller shares. */
async function admit(
  env: StudioAuthEnv,
  channel: StudioAccessChannel,
  identity: { uid: PlayerUid; email: string; displayName: string; actor: StudioActor },
): Promise<StudioAccess> {
  // The studio asks as itself: one credential, never the person's token, and never the API's
  // per-IP limit shared by every operator.
  const permissions = await loadStudioPermissions(
    apiBaseUrlOf(env),
    identity.uid,
    env.GAME_SYNC_TOKEN,
  )
  if (permissions === null) return UNAVAILABLE
  if (!Permission.canOpenStudio(permissions)) {
    telemetry.trace('studioAccess', 'Studio access denied', {
      uid: identity.uid,
      channel,
      actorKind: identity.actor.kind,
    })
    return { ok: false, status: 403, error: 'No studio role' }
  }
  return { ok: true, ...identity, permissions }
}

/** An agent token: the operator it acts for, as an agent (HTTP only). */
async function resolveAgent(
  env: StudioAuthEnv,
  token: string,
  channel: StudioAccessChannel,
): Promise<StudioAccess> {
  const refused = {
    ok: false,
    status: 401,
    error: 'Agent token invalid, expired or revoked',
    code: 'agentTokenInvalid',
  } as const
  // The realtime channel serves the dashboard only.
  if (channel === 'websocket') return refused
  const row = await new AgentTokenStore(createStudioDatabase(env.STUDIO_DB)).verifyAccess(token)
  if (!row) {
    telemetry.trace('agentAccess', 'agent token refused', { channel })
    return refused
  }
  const actor = await StudioActor.agent({ uid: row.uid, label: row.label, tokenId: row.id })
  return admit(env, channel, { uid: row.uid, email: '', displayName: actor.label, actor })
}

/** An operator's session token: who it names, asked of the API (decision D5). */
async function resolveOperator(
  env: StudioAuthEnv,
  token: string,
  channel: StudioAccessChannel,
): Promise<StudioAccess> {
  const verdict = await verifyOperatorSession({
    apiBaseUrl: apiBaseUrlOf(env),
    token,
    syncToken: env.GAME_SYNC_TOKEN,
  })
  if (verdict.kind === 'unavailable') return UNAVAILABLE
  if (verdict.kind === 'refused') {
    telemetry.trace('studioAccess', 'Operator token refused', {
      channel,
      refusal: verdict.refusal,
    })
    return { ok: false, status: 401, error: 'Invalid or expired token' }
  }
  const { identity } = verdict
  const actor = await StudioActor.person(identity)
  return admit(env, channel, {
    uid: identity.uid,
    email: identity.email ?? '',
    displayName: identity.name,
    actor,
  })
}

/**
 * Decide whether a caller may use the studio, and who it is: an agent token (checked in every
 * environment), the dev bypass, or an operator's session verified by the API; then the operator's
 * permissions from the API, then the studio role (`Permission.canOpenStudio`). The HTTP middleware
 * and the realtime WebSocket both run exactly this sequence.
 */
export async function resolveStudioAccess(
  env: StudioAuthEnv,
  token: string | undefined,
  channel: StudioAccessChannel,
): Promise<StudioAccess> {
  if (token?.startsWith(AGENT_ACCESS_TOKEN_PREFIX)) return resolveAgent(env, token, channel)

  if (env.MODE === 'development' && env.BYPASS_AUTH === 'true') {
    return {
      ok: true,
      uid: PLATFORM_OWNER_UID,
      email: 'dev@localhost',
      displayName: 'Dev User',
      permissions: [
        { uid: PLATFORM_OWNER_UID, role: 'admin', scope: '*', grantedAt: DEV_BYPASS_GRANTED_AT },
      ],
      actor: { kind: 'person', uid: PLATFORM_OWNER_UID, label: 'Dev User', tokenId: null },
    }
  }

  if (!token) return { ok: false, status: 401, error: 'Authentication required' }
  return resolveOperator(env, token, channel)
}
