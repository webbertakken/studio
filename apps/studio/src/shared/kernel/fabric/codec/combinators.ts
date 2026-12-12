import { memberOf } from '../patterns/isOneOf'
import { Result } from '../patterns/Result'
import { isWholeNumber } from '../patterns/wholeNumber'
import {
  describeValue,
  isPlainObject,
  joinIndex,
  joinKey,
  type DecodeFailure,
  type Decoder,
} from './Decoder'

const fail = (message: string, path?: string): Result<never, DecodeFailure> =>
  Result.fail(path === undefined ? { message } : { message, path })

/** Re-fail a nested result under a composed field key, keeping its flags. */
const underKey = <T>(key: string, result: Result<T, DecodeFailure>): Result<T, DecodeFailure> =>
  result.ok
    ? result
    : Result.fail({ ...result.violation, path: joinKey(key, result.violation.path) })

/** Re-fail a nested result under a composed array index, keeping its flags. */
const underIndex = <T>(index: number, result: Result<T, DecodeFailure>): Result<T, DecodeFailure> =>
  result.ok
    ? result
    : Result.fail({ ...result.violation, path: joinIndex(index, result.violation.path) })

// --- Primitives -------------------------------------------------------------

const string: Decoder<string> = (value) =>
  typeof value === 'string'
    ? Result.ok(value)
    : fail(`Expected string, got ${describeValue(value)}`)

const number: Decoder<number> = (value) =>
  typeof value === 'number' && !Number.isNaN(value)
    ? Result.ok(value)
    : fail(`Expected number, got ${describeValue(value)}`)

const boolean: Decoder<boolean> = (value) =>
  typeof value === 'boolean'
    ? Result.ok(value)
    : fail(`Expected boolean, got ${describeValue(value)}`)

/** Accept any value unchanged — an explicit escape hatch for opaque fields. */
const unknownDecoder: Decoder<unknown> = (value) => Result.ok(value)

/**
 * Accept any value and hand back an empty record: the payload of a member message that carries
 * nothing (a resign, a reset), whatever a client sends with it.
 */
const ignored: Decoder<Record<string, never>> = () => Result.ok({})

/** A refused literal: a number, boolean or `null` by value (a stored version), a string only by kind. */
const describeRefusedLiteral = (value: unknown): string =>
  typeof value === 'number' || typeof value === 'boolean' ? String(value) : describeValue(value)

/** Match an exact primitive literal (string, number, boolean, or `null`). */
function literal<const T extends string | number | boolean | null>(expected: T): Decoder<T> {
  return (value) =>
    value === expected
      ? Result.ok(expected)
      : fail(`Expected ${JSON.stringify(expected)}, got ${describeRefusedLiteral(value)}`)
}

/**
 * Decode through a domain parser: `parse` returns the value it recognises, or `null`. For types a
 * pattern defines (a square such as `e4`, a date key), so the parser stays their one definition.
 */
function parsed<T>(parse: (value: unknown) => T | null, expected: string): Decoder<T> {
  return (value) => {
    const result = parse(value)
    return result === null
      ? fail(`Expected ${expected}, got ${describeValue(value)}`)
      : Result.ok(result)
  }
}

/**
 * A whole number from `min` to `max`, both inclusive, as `isWholeNumber` reads one: a count from `0`
 * up by default, signed with `Number.NEGATIVE_INFINITY` as `min`. `expected` names it in the failure
 * (`a shard count`, `an avatar slot`).
 */
function wholeNumber(expected: string, min = 0, max = Number.POSITIVE_INFINITY): Decoder<number> {
  return parsed((value) => (isWholeNumber(value, min, max) ? value : null), expected)
}

/** Match one of a closed list of primitive literals, e.g. a `const` array of ids. */
function oneOf<const T extends string | number | boolean>(values: ReadonlyArray<T>): Decoder<T> {
  return (value) => {
    const match = memberOf(values, value)
    return match === null
      ? fail(`Expected one of ${values.map((candidate) => JSON.stringify(candidate)).join(', ')}`)
      : Result.ok(match)
  }
}

/**
 * A member of a list the server can grow (a tier, an icon, a stage): one this build knows, or a
 * failure flagged `unknownMember` naming the newer one, which `Tolerant` turns into a fallback, an
 * absent key or a dropped entry. Strict on its own; a value that is not text fails unflagged.
 */
function growable<const T extends string>(values: ReadonlyArray<T>): Decoder<T> {
  const expected = values.map((candidate) => JSON.stringify(candidate)).join(', ')
  return (value) => {
    const match = memberOf(values, value)
    if (match !== null) return Result.ok(match)
    if (typeof value !== 'string')
      return fail(`Expected one of ${expected}, got ${describeValue(value)}`)
    return Result.fail({
      message: `Expected one of ${expected}, got ${JSON.stringify(value)}`,
      unknownMember: true,
    })
  }
}

// --- Optional brand ---------------------------------------------------------

const optionalBrand = Symbol('codec.optional')

/** A decoder that also permits `undefined`, marking its object key optional. */
export interface OptionalDecoder<T> extends Decoder<T | undefined> {
  readonly [optionalBrand]: true
}

const isOptional = (decoder: Decoder<unknown>): decoder is OptionalDecoder<unknown> =>
  optionalBrand in decoder

/** Permit `undefined` (an absent object key) in addition to the inner type. */
function optional<T>(decoder: Decoder<T>): OptionalDecoder<T> {
  const decode: Decoder<T | undefined> = (value) =>
    value === undefined ? Result.ok(undefined) : decoder(value)
  return Object.assign(decode, { [optionalBrand]: true as const })
}

/**
 * A field that may hold `null` for "none" (one a client copies from a profile): `null` reads as absent, like a
 * missing key, and any other value must be the inner type.
 */
function absentable<T>(decoder: Decoder<T>): OptionalDecoder<T | undefined> {
  return optional<T | undefined>((value) =>
    value === null ? Result.ok(undefined) : decoder(value),
  )
}

/** Permit `null` in addition to the inner type. */
function nullable<T>(decoder: Decoder<T>): Decoder<T | null> {
  return (value) => (value === null ? Result.ok(null) : decoder(value))
}

/**
 * Substitute a freshly-built default when the value is `undefined`. The default
 * is produced per call, so mutable defaults (arrays, objects) are never shared —
 * this is the deploy-skew tolerance knob: a broadcast that omits a field keeps a
 * safe value instead of crashing a reducer.
 */
function withDefault<T>(decoder: Decoder<T>, makeDefault: () => T): Decoder<T> {
  return (value) => (value === undefined ? Result.ok(makeDefault()) : decoder(value))
}

// --- Containers -------------------------------------------------------------

// A decoder only yields its type, so every decoder is a `Decoder<unknown>`.
type AnyDecoder = Decoder<unknown>
type DecoderOf<D> = D extends Decoder<infer T> ? T : never

/** The value a decoder yields: a wire type named by its decoder. */
export type Decoded<D> = DecoderOf<D>
type Prettify<T> = { [K in keyof T]: T[K] } & {}

type ObjectSchema = Record<string, AnyDecoder>
type OptionalKeys<S extends ObjectSchema> = {
  [K in keyof S]: S[K] extends OptionalDecoder<unknown> ? K : never
}[keyof S]
type RequiredKeys<S extends ObjectSchema> = Exclude<keyof S, OptionalKeys<S>>
type InferObject<S extends ObjectSchema> = Prettify<
  { [K in RequiredKeys<S>]: DecoderOf<S[K]> } & {
    [K in OptionalKeys<S>]?: Exclude<DecoderOf<S[K]>, undefined>
  }
>

/**
 * Decode a fixed-shape object. Unknown keys are stripped; an optional key that is
 * missing or `undefined` is omitted, so it is absent, never present-but-undefined;
 * the first failing field short-circuits with a composed path.
 */
function object<S extends ObjectSchema>(schema: S): Decoder<InferObject<S>> {
  const keys = Object.keys(schema)
  return (value) => {
    if (!isPlainObject(value)) return fail(`Expected object, got ${describeValue(value)}`)
    const out: Record<string, unknown> = {}
    for (const key of keys) {
      const decoder = schema[key]
      // `keys` comes from `schema` itself, so a missing decoder is impossible.
      if (decoder === undefined) continue
      const result = underKey(key, decoder(value[key]))
      if (!result.ok) return result
      if (result.value !== undefined) out[key] = result.value
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- every schema key was decoded into `out` above; a mapped type over a generic schema cannot be built key by key
    return Result.ok(out as InferObject<S>)
  }
}

/** Decode a homogeneous array, composing `[index]` into failure paths. */
function array<T>(item: Decoder<T>): Decoder<T[]> {
  return (value) => {
    if (!Array.isArray(value)) return fail(`Expected array, got ${describeValue(value)}`)
    const out: T[] = []
    for (let index = 0; index < value.length; index += 1) {
      const result = underIndex(index, item(value[index]))
      if (!result.ok) return result
      out.push(result.value)
    }
    return Result.ok(out)
  }
}

/** Decode a two-element tuple (a map entry, a stored move), composing `[index]` into paths. */
function pair<A, B>(first: Decoder<A>, second: Decoder<B>): Decoder<[A, B]> {
  return (value) => {
    if (!Array.isArray(value) || value.length !== 2) {
      return fail(`Expected a pair, got ${describeValue(value)}`)
    }
    const head = underIndex(0, first(value[0]))
    if (!head.ok) return head
    const tail = underIndex(1, second(value[1]))
    if (!tail.ok) return tail
    return Result.ok([head.value, tail.value])
  }
}

/** Decode a homogeneous string-keyed map, composing the key into paths. */
function record<T>(valueDecoder: Decoder<T>): Decoder<Record<string, T>> {
  return (value) => {
    if (!isPlainObject(value)) return fail(`Expected object, got ${describeValue(value)}`)
    const out: Record<string, T> = {}
    for (const key of Object.keys(value)) {
      const result = underKey(key, valueDecoder(value[key]))
      if (!result.ok) return result
      out[key] = result.value
    }
    return Result.ok(out)
  }
}

/**
 * Decode a map over a closed key list (a count per status, a value per mode): every key present
 * and decoded, unknown keys stripped, so the value holds exactly the record its type names.
 */
function keyed<const K extends string, T>(
  keys: ReadonlyArray<K>,
  valueDecoder: Decoder<T>,
): Decoder<Record<K, T>> {
  return (value) => {
    if (!isPlainObject(value)) return fail(`Expected object, got ${describeValue(value)}`)
    const out: Record<string, T> = {}
    for (const key of keys) {
      const result = underKey(key, valueDecoder(value[key]))
      if (!result.ok) return result
      out[key] = result.value
    }
    return Result.ok(out)
  }
}

/**
 * Decode a map over a closed key list where each key may be absent (a value per style a picture
 * has): every listed key present is decoded, absent ones stay absent, unknown keys are stripped.
 */
function keyedPartial<const K extends string, T>(
  keys: ReadonlyArray<K>,
  valueDecoder: Decoder<T>,
): Decoder<Partial<Record<K, T>>> {
  return (value) => {
    if (!isPlainObject(value)) return fail(`Expected object, got ${describeValue(value)}`)
    const out: Partial<Record<K, T>> = {}
    for (const key of keys) {
      if (value[key] === undefined) continue
      const result = underKey(key, valueDecoder(value[key]))
      if (!result.ok) return result
      out[key] = result.value
    }
    return Result.ok(out)
  }
}

/** Try each decoder in order, returning the first success. */
function union<T extends ReadonlyArray<unknown>>(
  ...decoders: { readonly [K in keyof T]: Decoder<T[K]> }
): Decoder<T[number]> {
  return (value) => {
    const reasons: string[] = []
    for (const decoder of decoders) {
      const result = decoder(value)
      if (result.ok) return result
      reasons.push(result.violation.message)
    }
    return fail(`No union variant matched (${reasons.join('; ')})`)
  }
}

/**
 * Hand-rolled decoder combinators (zero dependencies, FP-namespace style). Compose to
 * describe any wire payload; every combinator yields a `Result<T, DecodeFailure>`
 * with a composed field path so a boundary failure pinpoints the bad field.
 */
export const Codec = {
  string,
  number,
  boolean,
  unknown: unknownDecoder,
  ignored,
  literal,
  oneOf,
  growable,
  parsed,
  wholeNumber,
  optional,
  absentable,
  nullable,
  withDefault,
  object,
  array,
  pair,
  record,
  keyed,
  keyedPartial,
  union,
  isOptional,
} as const
