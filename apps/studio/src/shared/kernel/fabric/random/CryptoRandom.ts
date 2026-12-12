import { isPlainObject } from '../codec/Decoder'
import { atOrThrow } from '../patterns/Indexed'
import { isWholeNumber } from '../patterns/wholeNumber'
import { SeededRandom, UINT32_RANGE } from './SeededRandom'

/**
 * The platform's crypto-strength random source: a fresh seed or draw nothing can predict from
 * another, for a match seed, a deal or a roll. A development seed named in the worker env replaces
 * it, so a deal or a match replays; outside `MODE=development` the env is never read. The one place
 * a game reads `crypto.getRandomValues` for a number; a dialect gate keeps it the only one.
 */

/** A fresh crypto-strength unsigned 32-bit seed. */
const seed = (): number =>
  atOrThrow(crypto.getRandomValues(new Uint32Array(1)), 0, 'the crypto word')

/** A crypto-strength uniform value in [0, 1). */
const next = (): number => seed() / UINT32_RANGE

/** A seed written as a whole number of at least 0, else `null`. */
const wholeSeed = (written: unknown): number | null => {
  if (typeof written === 'string' && written.trim() === '') return null
  const parsed = typeof written === 'string' ? Number(written) : written
  return isWholeNumber(parsed) ? parsed : null
}

/** The seed `variable` names in a development env, or `null` outside development or without one. */
const developmentSeed = (env: unknown, variable: string): number | null =>
  isPlainObject(env) && env.MODE === 'development' ? wholeSeed(env[variable]) : null

/** The development seed `variable` names, else a fresh crypto seed. */
const seedFrom = (env: unknown, variable: string): number =>
  developmentSeed(env, variable) ?? seed()

/**
 * A uniform source in [0, 1): the seeded stream of the development seed `variable` names, else
 * crypto-strength draws.
 */
const sourceFrom = (env: unknown, variable: string): (() => number) => {
  const named = developmentSeed(env, variable)
  return named === null ? next : SeededRandom.create(named).next
}

export const CryptoRandom = { seed, next, seedFrom, sourceFrom } as const
