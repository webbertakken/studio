/**
 * The model a machine made its last jobs with (docs/specs/009-generation/worker-pool.md, "A machine stays with its
 * model"). It is asked for the jobs of that model first for a while, since every change of model has one to load.
 */
import { isPlainObject } from '../../../../shared/kernel'
import type { SessionStore } from './sessionStore'

/**
 * The longest a machine stays while jobs of other models wait. Evidence: the evening of 28 December 2026, replayed, has
 * 58 changes of model instead of 92 and an average wait of 52 s instead of 90. A longer stay wins little more there,
 * and makes a person who asks for one picture among many songs wait longer. Safe range 3 to 10 min.
 */
export const MOST_STAY_MS = 5 * 60_000

export type ModelStay = {
  readonly model: string
  /** `Date.now()` of the offer of the first job the machine made of it in a row. */
  readonly since: number
}

export const ModelStay = {
  /** The stay after a job of `model` that was offered at `offeredAt`. */
  after: (stay: ModelStay | undefined, model: string, offeredAt: number): ModelStay =>
    stay?.model === model ? stay : { model, since: offeredAt },

  /** The model whose jobs come first at `now`, or null when the line goes by age. */
  modelAt: (stay: ModelStay | undefined, now: number): string | null =>
    stay !== undefined && now - stay.since < MOST_STAY_MS ? stay.model : null,

  /** Whether a WebSocket attachment's value is a stay. */
  isWellFormed: (value: unknown): value is ModelStay =>
    isPlainObject(value) && typeof value.model === 'string' && typeof value.since === 'number',

  /** The worker made `jobId`; says nothing when it holds another job by now. */
  jobMade: (
    store: SessionStore,
    { workerId, jobId }: { readonly workerId: string; readonly jobId: string },
  ): void => {
    const session = store.get(workerId)
    const model = session?.currentJob?.jobId === jobId ? session.currentJob.model : undefined
    if (session?.lastOfferedAt === undefined || model === undefined) return
    store.upsert({
      ...session,
      modelStay: ModelStay.after(session.modelStay, model, session.lastOfferedAt),
    })
  },

  /** A job did not come of its offer, and goes last in line: the worker is asked by age again. */
  end: (store: SessionStore, workerId: string): void => {
    const session = store.get(workerId)
    if (session?.modelStay === undefined) return
    const { modelStay: _, ...asked } = session
    store.upsert(asked)
  },
} as const
