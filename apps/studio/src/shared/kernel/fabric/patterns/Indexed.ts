/**
 * Indexed — accessors for collections whose element is expected to be there.
 *
 * Under `noUncheckedIndexedAccess` every `xs[i]` is `T | undefined`, which is
 * the truth. Most of the time the surrounding code proves the element exists
 * (a length check, a `findIndex` on the same array, a non-empty invariant), and
 * the choice is between restating that proof with `!` at each read or saying it
 * once, out loud, here.
 *
 * These throw with a name attached rather than asserting. If an invariant is
 * ever wrong the failure says which collection and which index, instead of
 * surfacing as `undefined is not an object` three frames later.
 */

/** The first element, or `undefined` when there is none. */
export const first = <T>(values: ReadonlyArray<T>): T | undefined => values[0]

/** The first element. Throws when the collection is empty. */
export function firstOrThrow<T>(values: ReadonlyArray<T>, what = 'collection'): T {
  const [value] = values
  if (value === undefined) throw new RangeError(`${what} is empty`)
  return value
}

/** The element at `index` of an array, typed array or string. Throws when it is missing. */
export function atOrThrow<T>(values: ArrayLike<T>, index: number, what = 'collection'): T {
  const value = values[index]
  if (value === undefined) throw new RangeError(`${what} has no element at index ${index}`)
  return value
}

/** The value for `key`. Throws when the map has no entry. */
export function requireFrom<K, V>(map: ReadonlyMap<K, V>, key: K, what = 'entry'): V {
  const value = map.get(key)
  if (value === undefined) throw new RangeError(`${what} not found: ${String(key)}`)
  return value
}

/** A record's own entry for `key`. Throws when the record has none (an inherited property is none). */
export function ownOrThrow<K extends PropertyKey, V>(
  record: Readonly<Partial<Record<K, V>>>,
  key: K,
  what = 'record',
): V {
  const value = Object.hasOwn(record, key) ? record[key] : undefined
  if (value === undefined) throw new RangeError(`${what} has no entry for ${String(key)}`)
  return value
}

/** The first element the predicate holds for. Throws when none does. */
export function findOrThrow<T, S extends T>(
  values: ReadonlyArray<T>,
  predicate: (value: T) => value is S,
  what?: string,
): S
export function findOrThrow<T>(
  values: ReadonlyArray<T>,
  predicate: (value: T) => boolean,
  what?: string,
): T
export function findOrThrow<T>(
  values: ReadonlyArray<T>,
  predicate: (value: T) => boolean,
  what = 'collection',
): T {
  const value = values.find(predicate)
  if (value === undefined) throw new RangeError(`${what} has no matching element`)
  return value
}

/**
 * A value that is expected to be there, read again where it may have gone (a match a handler reads
 * after an `await`, which a restore, a rematch or a teardown can replace or end meanwhile). Throws,
 * naming it, when it is absent.
 */
export function presentOrThrow<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new RangeError(`${what} is absent`)
  return value
}
