// Who is calling (architecture.md, Auth; team.md, Agents). One resolver for the API and the
// realtime socket: a member's session cookie, or an agent token a member approved. An agent acts
// for its member but never with the owner's role, and stops working the moment its member leaves.
import { eq } from 'drizzle-orm'
import { AGENT_ACCESS_TOKEN_PREFIX, StudioActor } from '../../shared/agentAccess'
import { PlayerUid } from '../../shared/kernel'
import { isRole, type Role } from '../../shared/roles'
import { telemetry } from '../../shared/telemetry'
import { database } from '../db/database'
import { createStudioDatabase } from '../db/studioClient'
import type { StudioEnv } from '../env'
import { AgentTokenStore } from './agentTokens'
import { authServer } from './authServer'
import { user } from './schema'

export type StudioAccess =
  | {
      readonly ok: true
      readonly uid: PlayerUid
      readonly email: string
      readonly displayName: string
      readonly role: Role
      readonly actor: StudioActor
    }
  | {
      readonly ok: false
      readonly status: 401
      readonly error: string
      readonly code: 'signed_out' | 'agentTokenInvalid'
    }

const BEARER_PREFIX = 'Bearer '

const SIGNED_OUT = {
  ok: false,
  status: 401,
  error: 'Sign in first',
  code: 'signed_out',
} as const

const AGENT_REFUSED = {
  ok: false,
  status: 401,
  error: 'Agent token invalid, expired or revoked',
  code: 'agentTokenInvalid',
} as const

const bearerOf = (request: Request): string | undefined => {
  const header = request.headers.get('authorization')
  return header?.startsWith(BEARER_PREFIX) ? header.slice(BEARER_PREFIX.length) : undefined
}

const memberOf = async (env: Pick<StudioEnv, 'STUDIO_DB'>, uid: string) => {
  const row = await database(env.STUDIO_DB)
    .select({ id: user.id, name: user.name, email: user.email, role: user.role })
    .from(user)
    .where(eq(user.id, uid))
    .get()
  return row && isRole(row.role) ? { ...row, role: row.role } : null
}

const resolveAgent = async (
  env: Pick<StudioEnv, 'STUDIO_DB'>,
  token: string,
): Promise<StudioAccess> => {
  const row = await new AgentTokenStore(createStudioDatabase(env.STUDIO_DB)).verifyAccess(token)
  if (!row) {
    telemetry.trace('agentAccess', 'agent token refused', { reason: 'unknown or expired' })
    return AGENT_REFUSED
  }
  const member = await memberOf(env, row.uid)
  if (!member) {
    telemetry.trace('agentAccess', 'agent token refused', {
      reason: 'member left',
      tokenId: row.id,
    })
    return AGENT_REFUSED
  }
  const actor = await StudioActor.agent({ uid: row.uid, label: row.label, tokenId: row.id })
  return {
    ok: true,
    uid: row.uid,
    email: member.email,
    displayName: actor.label,
    role: 'member',
    actor,
  }
}

export const resolveStudioAccess = async (
  env: StudioEnv,
  request: Request,
): Promise<StudioAccess> => {
  const token = bearerOf(request)
  if (token?.startsWith(AGENT_ACCESS_TOKEN_PREFIX)) return resolveAgent(env, token)
  const found = await authServer(env).api.getSession({ headers: request.headers })
  const role = found?.user.role
  const uid = PlayerUid.parse(found?.user.id)
  if (!found || !isRole(role) || !uid.ok) return SIGNED_OUT
  const { name, email } = found.user
  const actor = await StudioActor.person({ uid: uid.value, name, email })
  return { ok: true, uid: uid.value, email, displayName: name, role, actor }
}
