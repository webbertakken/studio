import { base64Of } from '../bytes/base64'
import type { DecodeFailure, Decoder } from '../codec/Decoder'
import { messageOf } from '../patterns/describeUnknown'
import { Result } from '../patterns/Result'

/** `JSON.parse` as a value: the parsed tree, or the parser's complaint. */
function parse(text: string): Result<unknown, DecodeFailure> {
  try {
    const parsed: unknown = JSON.parse(text)
    return Result.ok(parsed)
  } catch (error) {
    return Result.fail({
      message: `Expected JSON, ${messageOf(error)}`,
    })
  }
}

/**
 * A typed array (or `DataView`) as its kind and the base64 of its bytes, so it serialises at about
 * its size instead of as an index object (`{"0":1,"1":2}`). Encoding only: nothing parses it back.
 */
function compactBinary(_key: string, value: unknown): unknown {
  if (!ArrayBuffer.isView(value)) return value
  return { typedArray: Object.prototype.toString.call(value).slice(8, -1), base64: base64Of(value) }
}

/** `JSON.stringify` without a replacer, typed as it behaves: `undefined` for what JSON cannot write. */
function plainText(value: unknown): string | undefined {
  return JSON.stringify(value)
}

/**
 * JSON as it behaves at runtime. `JSON.stringify` is typed to return a string, yet returns `undefined`
 * for `undefined`, a function or a symbol; `serialize` says so, so a fallback for it type-checks
 * honestly, and writes a typed array compactly (`compactBinary`), as it fingerprints and measures
 * snapshot rows (`SqliteSnapshotManager`), whose stored form keeps the typed array itself.
 * `JSON.parse` is typed to return `any`; `parse` answers `unknown` and `decode` reads the text
 * through a decoder, so malformed text and a wrong shape are both a named failure.
 * `roundTrip` is a value as it arrives on the far side of plain JSON (a wire, a stored row, a
 * snapshot): a `Date` becomes its ISO text, `undefined` properties and functions vanish, and the
 * answer is `unknown`, so a reader decodes it rather than trusting it.
 */
export const Json = {
  serialize: (value: unknown): string | undefined => {
    const serialized: string | undefined = JSON.stringify(value, compactBinary)
    return serialized
  },
  parse,
  decode: <T>(text: string, decoder: Decoder<T>): Result<T, DecodeFailure> => {
    const parsed = parse(text)
    return parsed.ok ? decoder(parsed.value) : parsed
  },
  roundTrip: (value: unknown): unknown => {
    const text = plainText(value)
    if (text === undefined) return undefined
    const arrived: unknown = JSON.parse(text)
    return arrived
  },
} as const
