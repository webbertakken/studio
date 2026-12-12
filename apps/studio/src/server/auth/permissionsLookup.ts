import { telemetry, type PlayerUid } from '../../shared/kernel'
import { type Permission, decodePermissionRecords } from '../../shared/kernel'

/** How long a uid's permissions are reused before the API is asked again; a revoke lands within it. */
export const PERMISSIONS_CACHE_TTL_MS = 60_000

type CacheEntry = { readonly permissions: Permission[]; readonly expiresAt: number }
const permissionsCache = new Map<string, CacheEntry>()

/**
 * The permissions of `uid`, a caller the studio has verified, read from the main API as the studio
 * (`GET /api/permissions/of/:uid` with `GAME_SYNC_TOKEN`, which the API's per-IP limit lets through;
 * open in development) and cached per uid for {@link PERMISSIONS_CACHE_TTL_MS}. A failed lookup
 * falls back to the stale cache entry; with none it answers `null`, which callers turn into a
 * retryable `503` rather than "no access".
 */
export async function loadStudioPermissions(
  apiBaseUrl: string,
  uid: PlayerUid,
  syncToken: string | undefined,
): Promise<Permission[] | null> {
  const cached = permissionsCache.get(uid)
  if (cached && Date.now() < cached.expiresAt) return cached.permissions

  const url = `${apiBaseUrl}/api/permissions/of/${encodeURIComponent(uid)}`
  const headers: Record<string, string> = syncToken ? { Authorization: `Bearer ${syncToken}` } : {}
  try {
    const response = await fetch(url, { headers })
    if (!response.ok) {
      telemetry.degraded('studioAuth', 'Permissions lookup failed', {
        uid,
        status: response.status,
        cached: cached !== undefined,
      })
      return cached?.permissions ?? null
    }
    const body: unknown = await response.json()
    if (!Array.isArray(body)) {
      telemetry.degraded('studioAuth', 'Permissions lookup answered no list', {
        uid,
        cached: cached !== undefined,
      })
      return cached?.permissions ?? null
    }
    const decoded = decodePermissionRecords(body)
    if (!decoded.ok) {
      telemetry.degraded('studioAuth', 'Permissions lookup answered a misshapen list', {
        uid,
        reason: decoded.violation.message,
      })
      return cached?.permissions ?? null
    }
    const permissions = decoded.value
    permissionsCache.set(uid, { permissions, expiresAt: Date.now() + PERMISSIONS_CACHE_TTL_MS })
    return permissions
  } catch (error) {
    telemetry.degraded('studioAuth', 'Permissions lookup unreachable', {
      uid,
      cached: cached !== undefined,
      error,
    })
    return cached?.permissions ?? null
  }
}
