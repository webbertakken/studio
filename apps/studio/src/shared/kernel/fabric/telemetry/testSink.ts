import {
  resetTelemetryRateState,
  resetTelemetrySink,
  setTelemetrySink,
  type Fields,
  type TelemetryChannel,
  type TelemetryEntry,
  type Scope,
} from './telemetry'

/** A partial match query for {@link TelemetrySinkHandle.expectTelemetry}. */
export interface TelemetryQuery {
  readonly channel?: TelemetryChannel
  readonly scope?: Scope
  readonly message?: string
  /** Every listed field must be present with the same value (partial match). */
  readonly fieldsContaining?: Fields
}

/** Handle returned by {@link installTelemetrySink}. */
export interface TelemetrySinkHandle {
  /** Entries recorded in emit order. */
  readonly entries: readonly TelemetryEntry[]
  /** Assert at least one recorded entry matches the query (throws otherwise). */
  expectTelemetry(query: TelemetryQuery): TelemetryEntry
  /** Discard recorded entries (keeps the sink installed). */
  clear(): void
  /** Restore the default console sink and clear rate state. */
  uninstall(): void
}

function matches(entry: TelemetryEntry, query: TelemetryQuery): boolean {
  if (query.channel !== undefined && entry.channel !== query.channel) return false
  if (query.scope !== undefined && entry.scope !== query.scope) return false
  if (query.message !== undefined && entry.message !== query.message) return false
  if (query.fieldsContaining !== undefined) {
    const fields = entry.fields ?? {}
    for (const [key, value] of Object.entries(query.fieldsContaining)) {
      if (fields[key] !== value) return false
    }
  }
  return true
}

/**
 * Redirect the telemetry facade into an in-memory recorder for the duration of
 * a test. Log tests assert structured events (`{ channel, scope, fields }`)
 * instead of pinning `console.*` prose, so a message reword never breaks them.
 *
 * ```ts
 * const sink = installTelemetrySink()
 * afterEach(() => sink.uninstall())
 * // ...exercise code...
 * sink.expectTelemetry({ channel: 'incident', scope: 'gameManager' })
 * ```
 */
export function installTelemetrySink(): TelemetrySinkHandle {
  const entries: TelemetryEntry[] = []
  resetTelemetryRateState()
  setTelemetrySink({ emit: (entry) => entries.push(entry) })

  return {
    entries,
    expectTelemetry(query) {
      const match = entries.find((entry) => matches(entry, query))
      if (!match) {
        throw new Error(
          `Expected a telemetry entry matching ${JSON.stringify(query)}, but recorded:\n` +
            (entries.length === 0
              ? '  (none)'
              : entries.map((entry) => `  ${JSON.stringify(entry)}`).join('\n')),
        )
      }
      return match
    },
    clear() {
      entries.length = 0
    },
    uninstall() {
      resetTelemetrySink()
      resetTelemetryRateState()
    },
  }
}
