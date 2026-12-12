import { sql, type SQL } from 'drizzle-orm'

/**
 * Normalise a timestamp string to ISO 8601 UTC (`...Z`) so the
 * browser's `new Date(...)` parses it as the correct absolute
 * instant, not as local time.
 *
 * SQLite's `datetime('now')` returns naive UTC strings like
 * `2026-05-28 01:54:58`.  Without an explicit timezone marker JS
 * treats them as local, which is up to ±14 hours off depending
 * on the operator's machine.  This helper appends `Z` (and swaps
 * the space for a `T`) when needed, leaving anything that already
 * has a timezone designator untouched.
 *
 * Used everywhere a `text` timestamp column is forwarded to a
 * client (admin dashboard, worker tooling) so the wire format
 * is always RFC 3339 / ISO 8601 UTC.
 */
export function normaliseTimestamp(value: null): null
export function normaliseTimestamp(value: string): string
export function normaliseTimestamp(value: string | null): string | null
export function normaliseTimestamp(value: string | null): string | null {
  if (value == null) return null
  if (value === '') return value
  // Already explicit-timezone? (trailing Z, or trailing ±HH:MM offset)
  if (value.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(value)) return value
  const withT = value.includes('T') ? value : value.replace(' ', 'T')
  return `${withT}Z`
}

/**
 * SQL expression that yields the current instant as an ISO 8601 UTC
 * string with millisecond precision, e.g. `2026-05-28T01:54:58.123Z`.
 *
 * Use this instead of `sql\`datetime('now')\`` everywhere a timestamp
 * is written, so the value parses correctly as an absolute instant
 * on every client without going through `normaliseTimestamp` first.
 */
export function nowIso(): SQL {
  return sql`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
}
