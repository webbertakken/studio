/**
 * A generation job's seed (`WorkerTaskPayload.seed`): the whole number a worker's model starts
 * from. Every studio seed is below 2^31, a non-negative signed 32-bit integer every engine reads.
 * A fresh one per job makes a re-run a new attempt; sd-cli without one repeats its fixed default.
 */
import { CryptoRandom, isWholeNumber } from '../kernel'

/** Seeds run from 0 up to, not including, this. */
const RANGE = 2 ** 31

/** A fresh crypto-strength seed for one job: the 32-bit draw with its top bit dropped. */
const fresh = (): number => CryptoRandom.seed() >>> 1

/** Whether `value` is a seed: a whole number from 0 to 2^31 - 1. */
const is = (value: unknown): value is number => isWholeNumber(value) && value < RANGE

export const JobSeed = { RANGE, fresh, is } as const
