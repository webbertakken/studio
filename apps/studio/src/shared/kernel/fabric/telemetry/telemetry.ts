import { formatConsoleArguments } from '../logging/consoleSerialisation'

/**
 * Telemetry channels — the error-routing policy as an API, not as folklore.
 *
 * ## The policy (the canonical statement — replaces the comment epidemic)
 *
 * The api / studio workers and the web SDK route `console.*` to Sentry by
 * severity: `console.log` and `console.warn` ship to the low-cost Sentry
 * **Logs** product; only `console.error` ships to Sentry **Issues** (events
 * that alert / page). See `buildSentryOptions` (`captureConsoleIntegration`
 * on `error`, `consoleLoggingIntegration` on `log` + `warn`).
 *
 * That severity-split is real, incident-hardened domain knowledge: transient
 * infra noise (D1 / R2 / Durable Object blips, hibernation wake-ups, network
 * resets) must **never** page across the fleet, while broken invariants must.
 * Before this facade the policy lived in ~54 copies of an explanatory comment,
 * each re-justifying a `console.warn`-vs-`console.error` choice by citing
 * precedent commits like case law (194ca5a fireAndForget storage writes,
 * f7f382e FruitSweeper round-end syncs, 55535e1 profile + stats sagas,
 * e58cdc5 the minute rankings alarm, 15fc290 the record-event alarm, 62c9731 Relay
 * syncCounts). Reading all of them, they collapse into four channels — so the
 * epidemic was the absence of four words:
 *
 * - {@link Telemetry.transient} — expected infra blip (retry-friendly). → Logs.
 *   Never pages. (`console.warn`)
 * - {@link Telemetry.degraded} — a feature fell back but the flow continued
 *   (defaults, fallbacks). → Logs, with context. (`console.warn`)
 * - {@link Telemetry.incident} — invariant broken / data at risk. → Issues.
 *   Pages. (`console.error`)
 * - {@link Telemetry.trace} — operational breadcrumb (state transitions,
 *   counts). → Logs. Change-only helpers. (`console.log`)
 *
 * `scope` replaces the hand-typed `[Room]` / `[GameManager]` bracket prefixes:
 * typed, greppable, consistent. The default (console) sink renders `[scope]`
 * so the existing console→Sentry pipe and its readable-console `beforeSend`
 * work unchanged. `{ once }` / `{ changeOnly }` fold the module-scoped guard
 * booleans (the "once per isolate" and "change-only drumbeat" micro-genres)
 * into an option. A test sink ({@link installTelemetrySink}) records the
 * structured entries so log tests assert events, not string fragments.
 *
 * Worker- and browser-safe: no Sentry SDK import, only `console`.
 */

/**
 * Structured context attached to a telemetry entry (rendered as JSON in Sentry).
 *
 * A caught exception goes under the conventional `error` key — the facade lifts
 * it out into the entry's dedicated {@link TelemetryEntry.error} slot so the
 * console sink renders it as a trailing argument (preserving the stack; a nested
 * `Error` would otherwise serialise to `{}` through `JSON.stringify`).
 */
export type Fields = Record<string, unknown>

/**
 * The origin of a telemetry entry — replaces the `[Tag]` bracket prefix. Kept
 * as a plain string so every app / game contributes its own scopes without a
 * central registry; narrow it per app with {@link createTelemetry}.
 */
export type Scope = string

/** The four severity channels. */
export type TelemetryChannel = 'transient' | 'degraded' | 'incident' | 'trace'

/** A single recorded telemetry event. */
export interface TelemetryEntry {
  readonly channel: TelemetryChannel
  readonly scope: Scope
  readonly message: string
  readonly fields?: Fields
  /** Present for {@link Telemetry.background} failures (the rejection reason). */
  readonly error?: unknown
}

/** Rate-limiting helpers shared by every channel. */
export interface TelemetryOptions {
  /** Emit at most once per isolate for this key (dedupe boot / config warnings). */
  readonly once?: string
  /** Emit only when the message + fields signature changes for this key. */
  readonly changeOnly?: string
}

/** Options for {@link Telemetry.background}. */
export interface BackgroundOptions {
  /** Which channel a rejection routes to. Defaults to `'transient'`. */
  readonly onFailure?: 'transient' | 'incident'
  /** Extra structured context to attach to a failure entry. */
  readonly fields?: Fields
}

/** A destination for telemetry entries (console in prod, a recorder in tests). */
export interface TelemetrySink {
  emit(entry: TelemetryEntry): void
}

const CHANNEL_CONSOLE_METHOD: Record<TelemetryChannel, 'log' | 'warn' | 'error'> = {
  trace: 'log',
  transient: 'warn',
  degraded: 'warn',
  incident: 'error',
}

/**
 * Default sink: render `[scope] message` + trailing fields / error, routed to
 * the `console` method whose Sentry integration matches the channel severity.
 */
export const consoleTelemetrySink: TelemetrySink = {
  emit({ channel, scope, message, fields, error }) {
    const method = CHANNEL_CONSOLE_METHOD[channel]
    const line = `[${scope}] ${message}`
    const extra: unknown[] = []
    if (fields !== undefined) extra.push(fields)
    if (error !== undefined) extra.push(error)
    console[method](line, ...extra)
  },
}

let currentSink: TelemetrySink = consoleTelemetrySink
const onceKeys = new Set<string>()
const changeSignatures = new Map<string, string>()

/** Swap the telemetry sink (used by the test recorder). */
export function setTelemetrySink(sink: TelemetrySink): void {
  currentSink = sink
}

/** Restore the default console sink. */
export function resetTelemetrySink(): void {
  currentSink = consoleTelemetrySink
}

/** Clear the `once` / `changeOnly` guard state (call between tests). */
export function resetTelemetryRateState(): void {
  onceKeys.clear()
  changeSignatures.clear()
}

function signatureOf(message: string, fields?: Fields): string {
  return formatConsoleArguments([message, fields ?? null])
}

function passesRateGate(options?: TelemetryOptions): boolean {
  return options === undefined || (options.once === undefined && options.changeOnly === undefined)
    ? true
    : gate(options)
}

function gate(options: TelemetryOptions): boolean {
  if (options.once !== undefined) {
    if (onceKeys.has(options.once)) return false
    onceKeys.add(options.once)
  }
  return true
}

function passesChangeGate(
  options: TelemetryOptions | undefined,
  message: string,
  fields?: Fields,
): boolean {
  if (options?.changeOnly === undefined) return true
  const signature = signatureOf(message, fields)
  if (changeSignatures.get(options.changeOnly) === signature) return false
  changeSignatures.set(options.changeOnly, signature)
  return true
}

function splitError(
  fields: Fields | undefined,
  error: unknown,
): { fields: Fields | undefined; error: unknown } {
  if (error !== undefined) return { fields, error }
  if (fields === undefined || !('error' in fields)) return { fields, error: undefined }
  const { error: lifted, ...rest } = fields
  return { fields: Object.keys(rest).length > 0 ? rest : undefined, error: lifted }
}

function emit(
  channel: TelemetryChannel,
  scope: Scope,
  message: string,
  fields?: Fields,
  options?: TelemetryOptions,
  error?: unknown,
): void {
  if (!passesRateGate(options)) return
  if (!passesChangeGate(options, message, fields)) return
  const split = splitError(fields, error)
  const entry: TelemetryEntry = {
    channel,
    scope,
    message,
    ...(split.fields !== undefined ? { fields: split.fields } : {}),
    ...(split.error !== undefined ? { error: split.error } : {}),
  }
  currentSink.emit(entry)
}

/** A channel emitter: `telemetry.<channel>(scope, message, fields?, options?)`. */
export type ChannelEmitter<S extends Scope = Scope> = (
  scope: S,
  message: string,
  fields?: Fields,
  options?: TelemetryOptions,
) => void

/** The telemetry facade shape (see the module doc block for the policy). */
export interface Telemetry<S extends Scope = Scope> {
  /** Expected infra blip (D1 / R2 / DO). → Sentry Logs. Never pages. */
  transient: ChannelEmitter<S>
  /** A feature degraded but the flow continued. → Sentry Logs, with context. */
  degraded: ChannelEmitter<S>
  /** Invariant broken / data at risk. → Sentry Issue. Pages. */
  incident: ChannelEmitter<S>
  /** Operational breadcrumb (transitions, counts). → Sentry Logs. */
  trace: ChannelEmitter<S>
  /**
   * Observe a fire-and-forget promise so a rejection surfaces instead of being
   * silently swallowed. The severity choice is a visible parameter
   * (`onFailure`) rather than a function-name suffix. A `void` promise is a
   * no-op (callbacks typed `void | Promise<void>` are safe to pass).
   */
  background(
    scope: S,
    name: string,
    promise: Promise<unknown> | void,
    options?: BackgroundOptions,
  ): void
}

function background(
  scope: Scope,
  name: string,
  promise: Promise<unknown> | void,
  options?: BackgroundOptions,
): void {
  if (!promise) return
  const channel: TelemetryChannel = options?.onFailure === 'incident' ? 'incident' : 'transient'
  promise.catch((error: unknown) => {
    emit(channel, scope, `${name} failed:`, options?.fields, undefined, error)
  })
}

/**
 * Create a telemetry facade with a scope type narrowed to `S`. All instances
 * share the one global sink and rate state; this only tightens the compile-time
 * scope argument. Apps do `export const telemetry = createTelemetry<ApiScope>()`.
 */
export function createTelemetry<S extends Scope = Scope>(): Telemetry<S> {
  return {
    transient: (scope, message, fields, options) =>
      emit('transient', scope, message, fields, options),
    degraded: (scope, message, fields, options) =>
      emit('degraded', scope, message, fields, options),
    incident: (scope, message, fields, options) =>
      emit('incident', scope, message, fields, options),
    trace: (scope, message, fields, options) => emit('trace', scope, message, fields, options),
    background,
  }
}

/** The shared telemetry facade. Import and pick the channel that matches. */
export const telemetry: Telemetry = createTelemetry()
