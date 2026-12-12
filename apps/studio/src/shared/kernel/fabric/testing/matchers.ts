/**
 * Vitest's asymmetric matchers, typed as what they stand in for. Vitest types `expect.any(String)`,
 * `expect.objectContaining(…)` and their siblings as `any`, so each one inside a typed object leaks
 * `any` into it. These hand back the very same matcher, typed as the value it matches: one checked
 * cast each, here, instead of an unchecked `any` at every call site (dialect gate
 * `raw-asymmetric-matcher`).
 */
import { expect } from 'vitest'
import { isPlainObject } from '../codec/Decoder'

/** Throws unless `value` is a vitest asymmetric matcher, so a helper never casts anything else. */
function checked(value: unknown): unknown {
  const isMatcher =
    isPlainObject(value) && typeof Reflect.get(value, 'asymmetricMatch') === 'function'
  if (!isMatcher) throw new Error('Expected a vitest asymmetric matcher')
  return value
}

/** Any string. */
export const anyString = (): string => checked(expect.any(String)) as string

/** Any number. */
export const anyNumber = (): number => checked(expect.any(Number)) as number

/** Any boolean. */
export const anyBoolean = (): boolean => checked(expect.any(Boolean)) as boolean

/** Any function. */
export const anyFunction = (): ((...args: never[]) => unknown) =>
  checked(expect.any(Function)) as (...args: never[]) => unknown

/** Any array. */
export const anyArray = (): unknown[] => checked(expect.any(Array)) as unknown[]

/** Any object. */
export const anyObject = (): object => checked(expect.any(Object)) as object

/** Any instance of `type`: an `Error`, a `Date`, an `AbortSignal`… */
export const anyInstanceOf = <T>(type: abstract new (...args: never[]) => T): T =>
  checked(expect.any(type)) as T

/** Anything but `null` and `undefined`. */
export const anything = (): unknown => checked(expect.anything())

/**
 * An object holding at least these properties. Name the type it stands in for where a typed slot
 * needs the whole of it: `objectContaining<Profile>({ uid })`.
 */
export const objectContaining = <T extends object>(expected: Partial<T>): T => {
  const partial: object = expected
  return checked(expect.objectContaining(partial)) as T
}

/** An object that does not hold all of these properties. */
export const objectNotContaining = <T extends object>(expected: T): T => {
  const partial: object = expected
  return checked(expect.not.objectContaining(partial)) as T
}

/** An array holding at least these items, in any order. */
export const arrayContaining = <T>(expected: readonly T[]): T[] => {
  const items: unknown[] = [...expected]
  return checked(expect.arrayContaining(items)) as T[]
}

/** A string holding `expected`. */
export const stringContaining = (expected: string): string =>
  checked(expect.stringContaining(expected)) as string

/** A string matching `expected`. */
export const stringMatching = (expected: string | RegExp): string =>
  checked(expect.stringMatching(expected)) as string

/** A number within `10^-digits / 2` of `expected`. */
export const closeTo = (expected: number, digits?: number): number =>
  checked(expect.closeTo(expected, digits)) as number
