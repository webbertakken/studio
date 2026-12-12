/**
 * Typed error thrown by studio third-party provider clients (ElevenLabs,
 * Suno via apiframe.ai, …) so route handlers can route severity
 * (transient → Sentry Logs, actionable → Sentry Issues) without parsing
 * the human-readable error message.
 *
 * ## Why this exists
 *
 * A transient blip from a third-party API (HTTP 5xx during their deploy, a
 * 429 rate-limit burst, a momentary network hiccup) is an environmental
 * event the studio user can simply retry, so it must never page. Actionable
 * failures (HTTP 4xx auth, malformed request, quota exhausted) page, so a
 * misconfigured API key or schema drift is investigated. The same split as
 * {@link CloudflareGraphQlError} in `apps/api/src/cloudflare/CloudflareGraphQlClient.ts`.
 */
import { messageOf } from '../../shared/kernel'
import { telemetry } from '../../shared/telemetry'

type ProviderApiErrorKind = 'http' | 'network'

interface ProviderApiErrorOptions {
  readonly provider: string
  readonly isTransient: boolean
  readonly kind: ProviderApiErrorKind
  readonly httpStatus?: number | undefined
  readonly cause?: unknown
}

export class ProviderApiError extends Error {
  override name = 'ProviderApiError'
  readonly provider: string
  readonly isTransient: boolean
  readonly kind: ProviderApiErrorKind
  readonly httpStatus: number | undefined

  constructor(message: string, options: ProviderApiErrorOptions) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.provider = options.provider
    this.isTransient = options.isTransient
    this.kind = options.kind
    this.httpStatus = options.httpStatus
  }
}

/**
 * Classifies an HTTP response status as a transient upstream failure
 * (server outage / overload / throttling) versus an actionable client error
 * (our request is wrong / auth is broken).
 *
 * Transient:
 *   * 5xx — server-side outage / overload
 *   * 429 — rate limit (self-heals once the window resets)
 *   * 408 — request timeout (network hiccup, retry safe)
 *
 * Actionable: everything else (notably 4xx auth/validation responses).
 */
export function classifyHttpStatusAsTransient(status: number): boolean {
  if (status >= 500 && status < 600) return true
  if (status === 429) return true
  if (status === 408) return true
  return false
}

/**
 * Severity-split logger shared by every studio route handler that catches a
 * third-party provider failure (SFX / Music generate + poll routes today).
 *
 * Transient {@link ProviderApiError}s (`isTransient === true`) are
 * `telemetry.transient`: observational, Sentry **Logs**. Everything else
 * (an actionable `ProviderApiError`, a plain `Error` from our own code
 * path, a non-Error rejection) is `telemetry.incident`, a Sentry **Issue**
 * for on-call.
 *
 * Centralised here so every studio route can route severity consistently
 * without each one re-implementing the `instanceof ProviderApiError &&
 * isTransient` branch and risking drift.
 */
export function logProviderFailure(label: string, error: unknown): void {
  if (error instanceof ProviderApiError && error.isTransient) {
    telemetry.transient('provider', label, { message: error.message })
    return
  }
  const message = messageOf(error)
  telemetry.incident('provider', label, { message })
}
