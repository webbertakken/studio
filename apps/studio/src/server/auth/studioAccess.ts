// Who is calling (architecture.md, Auth; team.md, Agents). One resolver for the API and the
// realtime socket: a member's session cookie, or an agent token a member approved. An agent acts
// for its member but never with the owner's role, and stops working the moment its member leaves.
import { eq } from 'drizzle-orm'
import { hasInstalled } from '../../modules/apps/server/installs'
import { connectedApp } from '../../modules/apps/server/schema'
import { AGENT_ACCESS_TOKEN_PREFIX, StudioActor } from '../../shared/agentAccess'
import { PlayerUid } from '../../shared/kernel'
import { isRole, type Role } from '../../shared/roles'
import type { Scope } from '../../shared/scopes'
import { telemetry } from '../../shared/telemetry'
import { database } from '../db/database'
import { createStudioDatabase } from '../db/studioClient'
import type { StudioEnv } from '../env'
import { AgentTokenStore } from './agentTokens'
import { looksLikeAppToken, verifyAppToken } from './appTokens'
import { authSecret, authServer } from './authServer'
import { user } from './schema'

/** A connected app calling with its token: its id and the scopes still approved for it. */
export type AppCaller = { readonly id: string; readonly scopes: ReadonlyArray<Scope> }

export type StudioAccess =
  | {
      readonly ok: true
      readonly uid: PlayerUid
      readonly email: string
      readonly displayName: string
      readonly role: Role
      readonly actor: StudioActor
      /** The connected app and its approved scopes, when an app token called (connected-apps.md). */
      readonly app?: AppCaller
      /** What the answer hands the browser when this request renewed the session (`handRenewedCookies`). */
      readonly renewedCookies?: ReadonlyArray<string>
    }
  | {
      readonly ok: false
      readonly status: 401
      readonly error: string
      readonly code: 'signed_out' | 'agentTokenInvalid' | 'appTokenInvalid'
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

const APP_REFUSED = {
  ok: false,
  status: 401,
  error: 'App token invalid, expired or revoked',
  code: 'appTokenInvalid',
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

/**
 * A connected app's token (connected-apps.md, Session handoff): signed by this studio, for an app
 * that is still approved, within the scopes still approved for it, for a member who is still on the
 * team and has the app installed (connected-apps.md, App store; the owner needs no install). Disabling or removing the
 * app, or its person removing it, stops its tokens at once.
 */
const resolveApp = async (env: StudioEnv, token: string): Promise<StudioAccess> => {
  const claims = env.STUDIO_ORIGIN
    ? await verifyAppToken(
        { rootSecret: authSecret(env), issuer: env.STUDIO_ORIGIN },
        token,
        new Date(),
      )
    : null
  if (!claims) {
    telemetry.trace('access', 'app token refused', { reason: 'not valid' })
    return APP_REFUSED
  }
  const app = await database(env.STUDIO_DB)
    .select({ status: connectedApp.status, approvedScopes: connectedApp.approvedScopes })
    .from(connectedApp)
    .where(eq(connectedApp.id, claims.appId))
    .get()
  const member = await memberOf(env, claims.memberId)
  const uid = PlayerUid.parse(claims.memberId)
  if (app?.status !== 'approved' || !member || !uid.ok) {
    telemetry.trace('access', 'app token refused', {
      appId: claims.appId,
      reason: app?.status === 'approved' ? 'member left' : 'app not approved',
    })
    return APP_REFUSED
  }
  if (
    member.role !== 'owner' &&
    !(await hasInstalled(database(env.STUDIO_DB), claims.appId, member.id))
  ) {
    telemetry.trace('access', 'app token refused', {
      appId: claims.appId,
      reason: 'app not installed',
    })
    return APP_REFUSED
  }
  const actor = await StudioActor.agent({
    uid: uid.value,
    label: `app ${claims.appId}`,
    tokenId: `app:${claims.appId}`,
  })
  return {
    ok: true,
    uid: uid.value,
    email: member.email,
    displayName: actor.label,
    role: 'member',
    actor,
    app: {
      id: claims.appId,
      scopes: claims.scopes.filter((scope) => app.approvedScopes.includes(scope)),
    },
  }
}

export const resolveStudioAccess = async (
  env: StudioEnv,
  request: Request,
): Promise<StudioAccess> => {
  const token = bearerOf(request)
  if (token?.startsWith(AGENT_ACCESS_TOKEN_PREFIX)) return resolveAgent(env, token)
  if (token !== undefined && looksLikeAppToken(token)) return resolveApp(env, token)
  const { response: found, headers } = await authServer(env).api.getSession({
    headers: request.headers,
    // A socket's answer hands no cookie over, so a renewal there would reach the database alone.
    query: { disableRefresh: request.headers.get('upgrade') === 'websocket' },
    returnHeaders: true,
  })
  const role = found?.user.role
  const uid = PlayerUid.parse(found?.user.id)
  if (!found || !isRole(role) || !uid.ok) return SIGNED_OUT
  const { name, email } = found.user
  const actor = await StudioActor.person({ uid: uid.value, name, email })
  const renewedCookies = headers.getSetCookie()
  return { ok: true, uid: uid.value, email, displayName: name, role, actor, renewedCookies }
}
