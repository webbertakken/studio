import { telemetry, isPlainObject, parsedBody } from '../../shared/kernel'
import {
  decodeStudioSessionIdentity,
  STUDIO_SESSION_PATH,
  StudioSessionRefusals,
  sha256Hex,
  type StudioSessionIdentity,
} from '../../shared/kernel'

/** How long a verified session is reused before the API is asked again; a revoke lands within it. */
export const OPERATOR_SESSION_CACHE_TTL_MS = 60_000

/** Verified sessions kept per isolate; the oldest leaves first. Operators hold a handful each. */
const OPERATOR_SESSION_CACHE_LIMIT = 1_000

type Refusal = typeof StudioSessionRefusals.invalidSession | typeof StudioSessionRefusals.guest

/** What the API said about an operator's token. */
export type OperatorSessionVerdict =
  | { readonly kind: 'operator'; readonly identity: StudioSessionIdentity }
  | { readonly kind: 'refused'; readonly refusal: Refusal }
  /** The API could not say: callers answer a retryable `503`, never "signed out". */
  | { readonly kind: 'unavailable' }

type CacheEntry = { readonly identity: StudioSessionIdentity; readonly expiresAt: number }

/** Keyed by the token's SHA-256, so the cache never holds a usable credential. */
const sessionCache = new Map<string, CacheEntry>()

function remember(key: string, identity: StudioSessionIdentity): void {
  sessionCache.delete(key)
  sessionCache.set(key, { identity, expiresAt: Date.now() + OPERATOR_SESSION_CACHE_TTL_MS })
  if (sessionCache.size <= OPERATOR_SESSION_CACHE_LIMIT) return
  const oldest = sessionCache.keys().next()
  if (!oldest.done) sessionCache.delete(oldest.value)
}

const refusalOf = (body: unknown): unknown =>
  isPlainObject(body) ? Reflect.get(body, 'error') : undefined

const isRefusal = (value: unknown): value is Refusal =>
  value === StudioSessionRefusals.invalidSession || value === StudioSessionRefusals.guest

/** The API refused the studio itself: a wrong secret is an incident, a missing one a known gap. */
function reportStudioRefused(syncToken: string | undefined): void {
  if (syncToken) {
    telemetry.incident('studioAuth', 'The API refused the studio: GAME_SYNC_TOKEN differs')
    return
  }
  telemetry.degraded(
    'studioAuth',
    'No GAME_SYNC_TOKEN: the API verifies no operator for this studio',
    {},
    { once: 'studioAuth:noSyncTokenForSessions' },
  )
}

type SessionLookup = {
  readonly apiBaseUrl: string
  readonly token: string
  readonly syncToken: string | undefined
}

/**
 * Who an operator's bearer token names, asked of the API as the studio
 * (`POST {apiBaseUrl}/api/auth/studio-session` with `GAME_SYNC_TOKEN`;
 * docs/specs/006-identity/better-auth-tracer.md#studio-sessions). A verified operator is cached
 * per token hash for {@link OPERATOR_SESSION_CACHE_TTL_MS}; a refusal never is. A failed or
 * unreachable lookup falls back to the stale entry when one exists, else answers `unavailable`.
 */
export async function verifyOperatorSession(
  lookup: SessionLookup,
): Promise<OperatorSessionVerdict> {
  const key = await sha256Hex(lookup.token)
  const cached = sessionCache.get(key)
  if (cached && Date.now() < cached.expiresAt) {
    return { kind: 'operator', identity: cached.identity }
  }
  // Each request asks on its own: a promise shared across Workers requests may never resume.
  return askApi(key, lookup, cached)
}

async function askApi(
  key: string,
  { apiBaseUrl, token, syncToken }: SessionLookup,
  cached: CacheEntry | undefined,
): Promise<OperatorSessionVerdict> {
  const fallBack = (): OperatorSessionVerdict =>
    cached ? { kind: 'operator', identity: cached.identity } : { kind: 'unavailable' }

  let response: Response
  try {
    response = await fetch(`${apiBaseUrl}${STUDIO_SESSION_PATH}`, {
      method: 'POST',
      headers: {
        ...(syncToken ? { Authorization: `Bearer ${syncToken}` } : {}),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ token }),
    })
  } catch (error) {
    telemetry.degraded('studioAuth', 'Operator session lookup unreachable', {
      cached: cached !== undefined,
      error,
    })
    return fallBack()
  }

  const body: unknown = await parsedBody(response)
  if (!response.ok) {
    const refusal = refusalOf(body)
    if (isRefusal(refusal)) {
      telemetry.trace('studioAuth', 'Operator session refused', { refusal })
      return { kind: 'refused', refusal }
    }
    if (refusal === StudioSessionRefusals.notStudio) {
      reportStudioRefused(syncToken)
    } else {
      telemetry.degraded('studioAuth', 'Operator session lookup failed', {
        status: response.status,
        cached: cached !== undefined,
      })
    }
    return fallBack()
  }

  const decoded = decodeStudioSessionIdentity(body)
  if (!decoded.ok) {
    telemetry.degraded('studioAuth', 'Operator session lookup answered no operator', {
      reason: decoded.violation.message,
      cached: cached !== undefined,
    })
    return fallBack()
  }
  remember(key, decoded.value)
  return { kind: 'operator', identity: decoded.value }
}
