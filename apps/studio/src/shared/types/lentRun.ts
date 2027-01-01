/**
 * What a machine runs for another one (docs/specs/009-generation/worker-pool.md, Lent runs), as its worker tells it.
 * Mirrors `LentRun` in the worker's `src/lending/lent_runs.rs`.
 */
import { isPlainObject } from '../kernel'

export type LentRun = {
  readonly id: string
  /** What the machine it runs for is called. */
  readonly lentTo: string
  readonly name: string
  readonly repository: string
  readonly startedAt: string
  /** Null while it runs. */
  readonly endedAt: string | null
  /** What it ended with; null while it runs, and for one that broke off. */
  readonly exitCode: number | null
  /** Why it broke off. */
  readonly why: string | null
}

/** The project that lent runs stand under, which no job can have. */
export const LENT_PROJECT = '_lent'

/** The runs one frame tells of at most. */
const MOST_RUNS = 64
/** The longest text that is kept of a run. */
const MOST_TEXT = 300

const clipped = (value: unknown): string | null =>
  typeof value === 'string' ? value.slice(0, MOST_TEXT) : null

const momentOf = (value: unknown): string | null => {
  const at = typeof value === 'string' ? Date.parse(value) : Number.NaN
  return Number.isNaN(at) ? null : new Date(at).toISOString()
}

const parse = (value: unknown): LentRun | null => {
  if (!isPlainObject(value)) return null
  const [id, lentTo, name, repository] = [value.id, value.lentTo, value.name, value.repository].map(
    clipped,
  )
  const startedAt = momentOf(value.startedAt)
  if (!id || !lentTo || name == null || repository == null || startedAt === null) return null
  const endedAt = momentOf(value.endedAt)
  if (endedAt === null && value.endedAt != null) return null
  const exitCode = Number.isSafeInteger(value.exitCode) ? Number(value.exitCode) : null
  return { id, lentTo, name, repository, startedAt, endedAt, exitCode, why: clipped(value.why) }
}

export const LentRun = {
  /** The runs a frame tells of, or null when it is malformed. */
  parseAll: (value: unknown): ReadonlyArray<LentRun> | null => {
    if (!Array.isArray(value) || value.length > MOST_RUNS) return null
    const runs = value.map(parse)
    return runs.every((run) => run !== null) ? runs : null
  },

  /** Its state, as a job says it: one that came to its end is done, whatever it found there. */
  statusOf: ({ endedAt, exitCode }: LentRun): 'claimed' | 'done' | 'failed' => {
    if (endedAt === null) return 'claimed'
    return exitCode === null ? 'failed' : 'done'
  },
} as const
