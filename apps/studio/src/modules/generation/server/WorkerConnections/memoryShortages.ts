/**
 * The models a connected worker has no memory for (docs/specs/009-generation/worker-pool.md, "Outcomes"),
 * from its `insufficient_memory` refusals. The longer it has been short of memory for a model, the longer it is
 * before it is asked again, so a job starts late by at most a tenth of the time it already waited.
 */
import { isPlainObject } from '../../../../shared/kernel'

/**
 * The share of the shortage so far that the worker is left alone after a refusal. Evidence: the 45,652 refusals of
 * 13 to 26 December 2026, replayed, come to 4,539, and the 15 jobs that found room again start at most 55 s later.
 * Safe range 0.05 to 0.25.
 */
const WAIT_SHARE = 0.1

/**
 * The longest a worker is left alone, so a job starts within a minute of there being room, however long the
 * shortage lasted. Safe range 30 s to 5 min.
 */
export const MOST_WAIT_MS = 60_000

/** A worker that refused nothing for this long was not asked or had room: its next refusal starts a new shortage. */
const OVER_AFTER_MS = 2 * MOST_WAIT_MS

type MemoryShortage = {
  /** `Date.now()` of the shortage's first refusal. */
  readonly since: number
  /** `Date.now()` of its latest. */
  readonly refusedAt: number
}

/** Each model the worker is short of memory for. */
export type MemoryShortages = Readonly<Record<string, MemoryShortage>>

const lasts = ({ refusedAt }: MemoryShortage, now: number): boolean =>
  now - refusedAt <= OVER_AFTER_MS

const isWaiting = ({ since, refusedAt }: MemoryShortage, now: number): boolean =>
  now - refusedAt < Math.min(WAIT_SHARE * (refusedAt - since), MOST_WAIT_MS)

const isMemoryShortage = (value: unknown): value is MemoryShortage =>
  isPlainObject(value) && typeof value.since === 'number' && typeof value.refusedAt === 'number'

export const MemoryShortages = {
  /** The shortages with `model` refused at `now`, those that are over dropped. */
  refuse: (shortages: MemoryShortages | undefined, model: string, now: number): MemoryShortages => {
    const lasting = Object.fromEntries(
      Object.entries(shortages ?? {}).filter(([, shortage]) => lasts(shortage, now)),
    )
    return { ...lasting, [model]: { since: lasting[model]?.since ?? now, refusedAt: now } }
  },

  /** The shortages without `model`: the worker took a job of it. */
  end: (shortages: MemoryShortages, model: string): MemoryShortages =>
    Object.fromEntries(Object.entries(shortages).filter(([short]) => short !== model)),

  /** The models the worker is not asked for at `now`. */
  waiting: (shortages: MemoryShortages | undefined, now: number): string[] =>
    Object.entries(shortages ?? {})
      .filter(([, shortage]) => isWaiting(shortage, now))
      .map(([model]) => model),

  /** The models it may be asked for again at `now` but refused lately, the one refused longest ago first. */
  askedLast: (shortages: MemoryShortages | undefined, now: number): string[] =>
    Object.entries(shortages ?? {})
      .filter(([, shortage]) => lasts(shortage, now) && !isWaiting(shortage, now))
      .toSorted(([, first], [, second]) => first.refusedAt - second.refusedAt)
      .map(([model]) => model),

  /** Whether a WebSocket attachment's value is a map of shortages. */
  isWellFormed: (value: unknown): value is MemoryShortages =>
    isPlainObject(value) && Object.values(value).every(isMemoryShortage),
} as const
