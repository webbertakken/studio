/**
 * Browser log entries, as the studio client buffers them and `POST /api/v1/generation/client-log`
 * receives them. Both ends sanitise with the same rules so no personal data leaves the browser or
 * reaches telemetry: paths lose their query string, free text loses e-mail addresses and tokens,
 * metadata keeps only primitive values, and headers and bodies are dropped.
 */
import { isPlainObject, isOneOf } from '../kernel'
import type { LogEntry, LogLevel } from './types'

/** Most entries one `POST /client-log` may carry. */
export const CLIENT_LOG_MAX_BATCH = 20
/** Longest free-text field (path, error, metadata string) kept. */
export const CLIENT_LOG_MAX_TEXT = 300
/** Longest category or method kept. */
const MAX_LABEL = 40
/** Most metadata keys kept. */
const MAX_METADATA_KEYS = 10

const LEVELS: readonly LogLevel[] = ['info', 'warn', 'error']

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g
const BEARER = /(Bearer\s+)\S+/gi
const JWT = /\beyJ[\w-]+\.[\w-]+\.[\w-]+/g

/** Redact e-mail addresses and tokens, then cap the length. */
export function scrubText(text: string, max = CLIENT_LOG_MAX_TEXT): string {
  return text
    .replaceAll(EMAIL, '[email]')
    .replaceAll(BEARER, '$1[token]')
    .replaceAll(JWT, '[token]')
    .slice(0, max)
}

const stripQuery = (path: string): string => path.split(/[?#]/, 1)[0] ?? ''

function sanitiseMetadata(
  metadata: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!metadata) return undefined
  const kept: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(metadata).slice(0, MAX_METADATA_KEYS)) {
    if (typeof value === 'string') kept[key] = scrubText(value)
    else if (typeof value === 'number' || typeof value === 'boolean') kept[key] = value
  }
  return Object.keys(kept).length > 0 ? kept : undefined
}

/** The entry with every field reduced to what may leave the browser. */
export function sanitiseClientLogEntry(entry: LogEntry): LogEntry {
  const metadata = sanitiseMetadata(entry.metadata)
  return {
    timestamp: entry.timestamp,
    level: entry.level,
    category: scrubText(entry.category, MAX_LABEL),
    method: scrubText(entry.method, MAX_LABEL),
    path: scrubText(stripQuery(entry.path)),
    status: entry.status,
    durationMs: entry.durationMs,
    ...(entry.error === undefined ? {} : { error: scrubText(entry.error) }),
    ...(metadata === undefined ? {} : { metadata }),
  }
}

function isLogEntry(value: unknown): value is LogEntry {
  if (!isPlainObject(value)) return false
  return (
    typeof value.timestamp === 'string' &&
    isOneOf(LEVELS, value.level) &&
    typeof value.category === 'string' &&
    typeof value.method === 'string' &&
    typeof value.path === 'string' &&
    typeof value.status === 'number' &&
    typeof value.durationMs === 'number' &&
    (value.error === undefined || typeof value.error === 'string') &&
    (value.metadata === undefined || isPlainObject(value.metadata))
  )
}

export type ClientLogBatch =
  | { readonly ok: true; readonly entries: readonly LogEntry[] }
  | { readonly ok: false; readonly error: string }

/** Validate a `POST /client-log` body and sanitise its entries. */
export function parseClientLogBatch(body: unknown): ClientLogBatch {
  if (!isPlainObject(body) || !Array.isArray(body.entries)) {
    return { ok: false, error: 'entries must be an array' }
  }
  const { entries } = body
  if (entries.length === 0 || entries.length > CLIENT_LOG_MAX_BATCH) {
    return { ok: false, error: `entries must hold 1 to ${CLIENT_LOG_MAX_BATCH} items` }
  }
  const invalid = entries.findIndex((entry) => !isLogEntry(entry))
  if (invalid >= 0) return { ok: false, error: `entries[${invalid}] is not a valid log entry` }
  return { ok: true, entries: entries.filter(isLogEntry).map(sanitiseClientLogEntry) }
}
