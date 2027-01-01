// Four channels, one meaning each (architecture.md, Observability): trace is a breadcrumb,
// transient an expected infrastructure blip, degraded a fallback that kept the flow going, and
// incident a broken invariant that needs a person. Every entry is one JSON line with its scope.
// Worker- and browser-safe: it meets the runtime through `console` only.
import { formatConsoleArguments } from './kernel/fabric/logging/consoleSerialisation'

/** Where an entry comes from: a module, a subsystem or a boundary of the studio. */
export type TelemetryScope =
  | 'access'
  | 'admission'
  | 'apps'
  | 'reports'
  | 'review'
  | 'agentAccess'
  | 'assets'
  | 'audit'
  | 'audition'
  | 'games'
  | 'brainstorm'
  | 'auth'
  | 'client'
  | 'codec'
  | 'd1'
  | 'development'
  | 'dispatch'
  | 'doClient'
  | 'generation'
  | 'hosted'
  | 'http'
  | 'lending'
  | 'library'
  | 'listening'
  | 'modelConversion'
  | 'models'
  | 'music'
  | 'musicPrompts'
  | 'playground'
  | 'provider'
  | 'providerKeys'
  | 'queue'
  | 'r2'
  | 'realtime'
  | 'roles'
  | 'room'
  | 'sfx'
  | 'signIn'
  | 'signInLink'
  | 'team'
  | 'words'
  | 'workerAuth'
  | 'workerConnections'
  | 'workers'

/** Structured context; a caught exception goes under `error` and is lifted into its own slot. */
export type TelemetryFields = Readonly<Record<string, unknown>>

export type TelemetryChannel = 'trace' | 'transient' | 'degraded' | 'incident'

export type TelemetryEntry = {
  readonly channel: TelemetryChannel
  readonly scope: TelemetryScope
  readonly message: string
  readonly fields?: TelemetryFields
  readonly error?: unknown
}

/** Rate limits shared by every channel. */
export type TelemetryOptions = {
  /** Emit at most once per isolate for this key. */
  readonly once?: string
  /** Emit only when the message and fields change for this key. */
  readonly changeOnly?: string
}

export type BackgroundOptions = {
  /** Which channel a rejection goes to; transient unless the loss is an incident. */
  readonly onFailure?: 'transient' | 'incident'
  readonly fields?: TelemetryFields
}

/** A destination for entries: the console in a runtime, a recorder in tests. */
export type TelemetrySink = (entry: TelemetryEntry) => void

/** How many causes of an error are told: Drizzle's names the query, D1's why it failed. */
const CAUSES_TOLD = 3

/** A failed query without the values it was asked with (Drizzle's `params`): they hold what people wrote. */
const withoutValues = (message: string): string =>
  message.startsWith('Failed query: ') ? (message.split('\nparams: ', 1)[0] ?? message) : message

const causeOf = (error: Error, told = 1): unknown => {
  const { cause } = error
  if (!(cause instanceof Error)) return cause
  const behind = told < CAUSES_TOLD ? causeOf(cause, told + 1) : undefined
  return {
    name: cause.name,
    message: withoutValues(cause.message),
    ...(behind === undefined ? {} : { cause: behind }),
  }
}

const serialisedError = (error: unknown): unknown => {
  if (!(error instanceof Error)) return error
  const message = withoutValues(error.message)
  const cause = causeOf(error)
  return {
    name: error.name,
    message,
    stack: error.stack?.replace(error.message, () => message),
    ...(cause === undefined ? {} : { cause }),
  }
}

export const consoleTelemetrySink: TelemetrySink = (entry) => {
  const line = JSON.stringify({
    ...entry,
    ...(entry.error === undefined ? {} : { error: serialisedError(entry.error) }),
  })
  // oxlint-disable-next-line no-console -- the one place the facade meets the runtime's log
  if (entry.channel === 'incident') console.error(line)
  // oxlint-disable-next-line no-console -- the one place the facade meets the runtime's log
  else if (entry.channel === 'trace') console.info(line)
  // oxlint-disable-next-line no-console -- the one place the facade meets the runtime's log
  else console.warn(line)
}

let currentSink: TelemetrySink = consoleTelemetrySink
const onceKeys = new Set<string>()
const changeSignatures = new Map<string, string>()

/** Swap the sink; answers the one it replaced so a test can put it back. */
export const setTelemetrySink = (sink: TelemetrySink): TelemetrySink => {
  const previous = currentSink
  currentSink = sink
  return previous
}

/** Forget the `once` and `changeOnly` keys seen so far (between tests). */
export const resetTelemetryRateState = (): void => {
  onceKeys.clear()
  changeSignatures.clear()
}

const passesOnce = (options: TelemetryOptions | undefined): boolean => {
  if (options?.once === undefined) return true
  if (onceKeys.has(options.once)) return false
  onceKeys.add(options.once)
  return true
}

const passesChange = (
  options: TelemetryOptions | undefined,
  message: string,
  fields: TelemetryFields | undefined,
): boolean => {
  if (options?.changeOnly === undefined) return true
  const signature = formatConsoleArguments([message, fields ?? null])
  if (changeSignatures.get(options.changeOnly) === signature) return false
  changeSignatures.set(options.changeOnly, signature)
  return true
}

/** Lift `fields.error` into the entry's own `error` slot. */
const liftError = (
  fields: TelemetryFields | undefined,
  error: unknown,
): { readonly fields: TelemetryFields | undefined; readonly error: unknown } => {
  if (error !== undefined || fields === undefined || !('error' in fields)) return { fields, error }
  const { error: lifted, ...rest } = fields
  return { fields: Object.keys(rest).length > 0 ? rest : undefined, error: lifted }
}

const emit = (
  channel: TelemetryChannel,
  scope: TelemetryScope,
  message: string,
  fields?: TelemetryFields,
  options?: TelemetryOptions,
  error?: unknown,
): void => {
  if (!passesOnce(options) || !passesChange(options, message, fields)) return
  const lifted = liftError(fields, error)
  currentSink({
    channel,
    scope,
    message,
    ...(lifted.fields === undefined ? {} : { fields: lifted.fields }),
    ...(lifted.error === undefined ? {} : { error: lifted.error }),
  })
}

type ChannelEmitter = (
  scope: TelemetryScope,
  message: string,
  fields?: TelemetryFields,
  options?: TelemetryOptions,
) => void

const channel =
  (name: TelemetryChannel): ChannelEmitter =>
  (scope, message, fields, options) =>
    emit(name, scope, message, fields, options)

export const telemetry = {
  /** A breadcrumb: transitions and counts. */
  trace: channel('trace'),
  /** An expected infrastructure blip; never pages. */
  transient: channel('transient'),
  /** A feature fell back and the flow went on. */
  degraded: channel('degraded'),
  /** A broken invariant or data at risk; pages. */
  incident: channel('incident'),
  /** Watch a fire-and-forget promise so its rejection is logged, never swallowed. */
  background: (
    scope: TelemetryScope,
    name: string,
    promise: Promise<unknown> | void,
    options?: BackgroundOptions,
  ): void => {
    if (!promise) return
    const failure = options?.onFailure ?? 'transient'
    promise.catch((error: unknown) => {
      emit(failure, scope, `${name} failed:`, options?.fields, undefined, error)
    })
  },
} as const
