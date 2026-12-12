/**
 * Readable serialisation of `console.*` arguments for Sentry.
 *
 * Sentry's `captureConsoleIntegration` builds an event message with
 * `safeJoin(args, ' ')`, which stringifies every argument via `String(value)`.
 * For objects that yields the useless `[object Object]` — the exact noise seen
 * in the `game-api` project (e.g. `[QuickPlay] Request received [object
 * Object]`). These helpers serialise objects as JSON instead so structured log
 * context stays legible in Sentry, Workers Logs, and any other sink.
 *
 * Shared in `@domain` because both the api and studio Cloudflare workers and
 * the web browser SDK need identical behaviour (see AGENTS.md: any logic
 * reflected on both server and client must live in `@domain`).
 */
import { isObjectLike } from '../codec/Decoder'

/** Serialise a single console argument to a readable string. */
export function formatConsoleArgument(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'bigint') return `${value}n`
  if (typeof value === 'symbol') return value.toString()
  if (!isObjectLike(value)) return String(value)
  if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`

  try {
    return JSON.stringify(value, buildCircularSafeReplacer())
  } catch {
    return '[unserialisable object]'
  }
}

/** Join console arguments into one readable line (no `[object Object]`). */
export function formatConsoleArguments(args: readonly unknown[]): string {
  return args.map(formatConsoleArgument).join(' ')
}

/**
 * Derive a Sentry grouping fingerprint from the primitive (text) arguments
 * only, dropping object payloads. This keeps events grouped by their stable
 * `[Tag] message` prefix so high-cardinality payloads (per-room ids, player
 * ids, …) never fragment one logical issue into thousands of groups once the
 * object args are rendered into the message. Returns `undefined` when there is
 * nothing primitive to group by, so callers fall back to Sentry's default
 * grouping.
 */
export function consoleGroupingFingerprint(args: readonly unknown[]): string[] | undefined {
  const primitives = args
    .filter((value) => !isObjectLike(value))
    .map((value) => formatConsoleArgument(value))

  return primitives.length > 0 ? primitives : undefined
}

function buildCircularSafeReplacer(): (key: string, value: unknown) => unknown {
  const seen = new WeakSet<object>()
  return (_key, value) => {
    if (isObjectLike(value)) {
      if (seen.has(value)) return '[Circular]'
      seen.add(value)
    }
    return value
  }
}
