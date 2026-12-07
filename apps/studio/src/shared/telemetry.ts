// Four channels, one meaning each (architecture.md, Observability): trace is a breadcrumb,
// transient an expected infrastructure blip, degraded a fallback that kept the flow going, and
// incident a broken invariant that needs a person. Every entry is one JSON line with its scope.

export type TelemetryScope =
  | 'admission'
  | 'auth'
  | 'development'
  | 'http'
  | 'realtime'
  | 'room'
  | 'team'

export type TelemetryFields = Readonly<Record<string, unknown>>

type Channel = 'trace' | 'transient' | 'degraded' | 'incident'

export type TelemetryEntry = {
  readonly channel: Channel
  readonly scope: TelemetryScope
  readonly message: string
  readonly fields: TelemetryFields
}

type Sink = (entry: TelemetryEntry) => void

const serialise = (fields: TelemetryFields): TelemetryFields => {
  const error = fields['error']
  if (!(error instanceof Error)) return fields
  return { ...fields, error: { name: error.name, message: error.message, stack: error.stack } }
}

const consoleSink: Sink = (entry) => {
  const line = JSON.stringify({ ...entry, fields: serialise(entry.fields) })
  // oxlint-disable-next-line no-console -- the one place the facade meets the runtime's log
  if (entry.channel === 'incident') console.error(line)
  // oxlint-disable-next-line no-console -- the one place the facade meets the runtime's log
  else if (entry.channel === 'trace') console.info(line)
  // oxlint-disable-next-line no-console -- the one place the facade meets the runtime's log
  else console.warn(line)
}

let sink: Sink = consoleSink

const emit =
  (channel: Channel) =>
  (scope: TelemetryScope, message: string, fields: TelemetryFields = {}): void => {
    sink({ channel, scope, message, fields })
  }

export const telemetry = {
  trace: emit('trace'),
  transient: emit('transient'),
  degraded: emit('degraded'),
  incident: emit('incident'),
} as const

/** Tests read structured entries instead of console prose; the returned function restores. */
export const captureTelemetry = (): { entries: TelemetryEntry[]; restore: () => void } => {
  const entries: TelemetryEntry[] = []
  const previous = sink
  sink = (entry) => entries.push(entry)
  return {
    entries,
    restore: () => {
      sink = previous
    },
  }
}
