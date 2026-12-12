// Tests read telemetry as structured entries, never as console prose (architecture.md, Observability).
import {
  resetTelemetryRateState,
  setTelemetrySink,
  type TelemetryChannel,
  type TelemetryEntry,
  type TelemetryFields,
  type TelemetryScope,
} from '../shared/telemetry'

/** A partial match: every given key must equal the entry's, `fieldsContaining` key by key. */
export type TelemetryQuery = {
  readonly channel?: TelemetryChannel
  readonly scope?: TelemetryScope
  readonly message?: string
  readonly fieldsContaining?: TelemetryFields
}

export type TelemetrySinkHandle = {
  /** Entries in the order they were emitted. */
  readonly entries: readonly TelemetryEntry[]
  /** The first entry matching the query; throws, listing what was recorded, when none does. */
  expectTelemetry(query: TelemetryQuery): TelemetryEntry
  /** Forget the recorded entries; the sink stays installed. */
  clear(): void
  /** Put the previous sink back and forget the rate keys. */
  uninstall(): void
}

const matches = (entry: TelemetryEntry, query: TelemetryQuery): boolean => {
  if (query.channel !== undefined && entry.channel !== query.channel) return false
  if (query.scope !== undefined && entry.scope !== query.scope) return false
  if (query.message !== undefined && entry.message !== query.message) return false
  const fields = entry.fields ?? {}
  return Object.entries(query.fieldsContaining ?? {}).every(([key, value]) => fields[key] === value)
}

/** Record every entry until `uninstall`. */
export const installTelemetrySink = (): TelemetrySinkHandle => {
  const entries: TelemetryEntry[] = []
  resetTelemetryRateState()
  const previous = setTelemetrySink((entry) => entries.push(entry))
  return {
    entries,
    expectTelemetry(query) {
      const match = entries.find((entry) => matches(entry, query))
      if (match) return match
      const recorded =
        entries.length === 0
          ? '  (none)'
          : entries.map((entry) => `  ${JSON.stringify(entry)}`).join('\n')
      throw new Error(
        `Expected a telemetry entry matching ${JSON.stringify(query)}, but recorded:\n${recorded}`,
      )
    },
    clear() {
      entries.length = 0
    },
    uninstall() {
      setTelemetrySink(previous)
      resetTelemetryRateState()
    },
  }
}
