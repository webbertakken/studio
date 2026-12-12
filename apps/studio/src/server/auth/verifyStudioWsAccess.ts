import type { PlayerUid } from '../../shared/kernel'
import { resolveStudioAccess } from './resolveStudioAccess'
import type { StudioAuthEnv } from './types'

type StudioWsAccess =
  | { ok: true; uid: PlayerUid }
  | { ok: false; reason: string; retryable?: boolean }

/**
 * Authenticate a studio UI WebSocket upgrade.
 *
 * The browser can't set an `Authorization` header on a WebSocket, so the operator's session token
 * arrives as a `Sec-WebSocket-Protocol` value (`StudioRealtimeWsAuth`) and is passed here. Runs the
 * same admission as `studioAuthMiddleware` (`resolveStudioAccess`); a session or permissions
 * lookup that fails is retryable.
 */
export async function verifyStudioWsAccess(
  env: StudioAuthEnv,
  token: string | undefined,
): Promise<StudioWsAccess> {
  const access = await resolveStudioAccess(env, token, 'websocket')
  if (access.ok) return { ok: true, uid: access.uid }
  const reason = access.error.toLowerCase()
  return access.status === 503 ? { ok: false, reason, retryable: true } : { ok: false, reason }
}
