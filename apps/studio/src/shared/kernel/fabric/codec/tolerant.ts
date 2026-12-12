import { telemetry, type TelemetryFields as Fields } from '../../../telemetry'
import { Result } from '../patterns/Result'
import { Codec, type OptionalDecoder } from './combinators'
import { joinIndex, type DecodeFailure, type Decoder } from './Decoder'

/** Logs, once per value, that a newer member than this build knows was read tolerantly. */
function reportNewer(what: string, violation: DecodeFailure, outcome: Fields): void {
  telemetry.degraded(
    'codec',
    'A newer value than this build knows was read tolerantly',
    {
      what,
      ...(violation.path === undefined ? {} : { path: violation.path }),
      reason: violation.message,
      ...outcome,
    },
    { once: `codec:${what}:${violation.message}` },
  )
}

/**
 * Deploy skew made survivable: an old tab reading what a newer server sends. Each wrapper turns a
 * failure flagged `unknownMember` (a `Codec.growable` member this build does not know) into a
 * fallback, an absent key or a dropped entry, logged once per value; every other failure still
 * fails, so a malformed answer is never read as a newer one.
 */
export const Tolerant = {
  /** The member, or `fallback` when it is newer than this build knows. */
  fallback:
    <T>(decoder: Decoder<T>, fallback: T, what: string): Decoder<T> =>
    (value) => {
      const result = decoder(value)
      if (result.ok || result.violation.unknownMember !== true) return result
      reportNewer(what, result.violation, { fallback })
      return Result.ok(fallback)
    },

  /** An optional key whose newer member is read as absent. */
  absent: <T>(decoder: Decoder<T>, what: string): OptionalDecoder<T | undefined> =>
    Codec.optional<T | undefined>((value) => {
      if (value === undefined) return Result.ok(undefined)
      const result = decoder(value)
      if (result.ok || result.violation.unknownMember !== true) return result
      reportNewer(what, result.violation, { outcome: 'absent' })
      return Result.ok(undefined)
    }),

  /** A list whose entries holding a newer member are dropped, the rest kept in order. */
  list:
    <T>(item: Decoder<T>, what: string): Decoder<T[]> =>
    (value) => {
      const entries = Codec.array(Codec.unknown)(value)
      if (!entries.ok) return entries
      const kept: T[] = []
      for (const [index, entry] of entries.value.entries()) {
        const result = item(entry)
        if (result.ok) {
          kept.push(result.value)
          continue
        }
        const violation = { ...result.violation, path: joinIndex(index, result.violation.path) }
        if (violation.unknownMember !== true) return Result.fail(violation)
        reportNewer(what, violation, { outcome: 'dropped' })
      }
      return Result.ok(kept)
    },
} as const
