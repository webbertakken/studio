import type { Result } from '../patterns/Result'

/**
 * A structured reason a value could not be decoded from untrusted input.
 * `message` is the human rendering; `path` locates the offending field when the
 * failure is nested (e.g. `players[1].bid`).
 */
export interface DecodeFailure {
  readonly message: string
  readonly path?: string
  /**
   * The value is well-formed but not a member this build knows of a list the server can grow
   * (`Codec.growable`): a newer server may send it, so `Tolerant` may fall back instead of failing.
   */
  readonly unknownMember?: true
}

/**
 * A decode failure as one line of text: its field path first when it has one
 * (`players[1].bid: Expected number`), its message alone at the top level.
 */
export const describeDecodeFailure = (failure: DecodeFailure): string =>
  failure.path === undefined ? failure.message : `${failure.path}: ${failure.message}`

/**
 * Turn an untrusted value into a typed, validated one — or fail with a
 * structured reason. This is the trust boundary: everything downstream of a
 * decoder treats its value as sound. Decoders compose via the {@link Codec}
 * combinators and back both command payloads and the event catalog.
 */
export type Decoder<T> = (value: unknown) => Result<T, DecodeFailure>

/**
 * Narrow an unknown to a record whose keys can be read: any non-null object except an array.
 * Reach for it before reading named fields of an untrusted value (a parsed body, a stored blob).
 */
export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  isObjectLike(value) && !Array.isArray(value)

/**
 * Narrow an unknown to any non-null object, an array or a class instance included. Reach for it
 * when the object itself matters rather than its keys: a walk that also enters arrays, a
 * `WeakMap` key, a prototype check.
 */
export const isObjectLike = (value: unknown): value is object =>
  typeof value === 'object' && value !== null

/**
 * Narrow an unknown to an array of unknowns. `Array.isArray` narrows to `any[]`, which hands every
 * element on unchecked; this keeps each element `unknown` until it is checked.
 */
export const isUnknownArray = (value: unknown): value is readonly unknown[] => Array.isArray(value)

/** A short, human-readable description of a value's runtime type. */
export const describeValue = (value: unknown): string => {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

/** Compose an object-field key with a nested child path. */
export const joinKey = (key: string, rest?: string): string =>
  rest === undefined ? key : rest.startsWith('[') ? `${key}${rest}` : `${key}.${rest}`

/** Compose an array index with a nested child path. */
export const joinIndex = (index: number, rest?: string): string =>
  rest === undefined
    ? `[${index}]`
    : rest.startsWith('[')
      ? `[${index}]${rest}`
      : `[${index}].${rest}`
