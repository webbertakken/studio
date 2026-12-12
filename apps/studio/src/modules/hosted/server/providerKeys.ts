import type { Context } from 'hono'
import { isPlainObject } from '../../../shared/kernel'
import {
  notConfiguredMessage,
  providerKeyStatus,
  toolsOff,
  type ProviderKeyName,
} from '../../../shared/providers/providerKeys'
import { telemetry } from '../../../shared/telemetry'

/**
 * Refuses a call whose provider key this studio lacks, by name, so the provider is never called
 * with an empty key (docs/specs/015-studio/studio-platform.md#provider-keys). Null when configured.
 */
export function refuseWithoutKey(c: Context, secret: ProviderKeyName): Response | null {
  const env: unknown = c.env
  const value = isPlainObject(env) ? env[secret] : undefined
  if (typeof value === 'string' && value.trim() !== '') return null
  telemetry.degraded('providerKeys', notConfiguredMessage(secret), { secret })
  return c.json({ error: notConfiguredMessage(secret), code: 'provider_not_configured' }, 503)
}

/**
 * The cron's health check, by name only: a missing key with a tool switches that tool off, which the
 * studio shows (`trace`); a missing key with no tool fails calls unannounced (`degraded`).
 */
export function reportMissingProviderKeys(
  env: Partial<Record<ProviderKeyName, string | undefined>>,
): void {
  const keys = providerKeyStatus(env)
  const off = toolsOff(keys)
  if (off.length > 0)
    telemetry.trace('providerKeys', 'Studio tools off: provider key not set', { toolsOff: off })
  const missing = keys
    .filter(({ tool, configured }) => tool === null && !configured)
    .map(({ secret }) => secret)
  if (missing.length === 0) return
  telemetry.degraded('providerKeys', 'Provider keys are not configured on this studio', { missing })
}
