import type { WorkerCapabilities } from '../../../../shared'
/**
 * The models a connected worker refused with `model_switched_off` (docs/specs/015-studio/
 * worker-pool.md, "Outcomes"): its operator has not switched them on. Neither dispatch path offers
 * that worker a job of a refused model until the worker announces something new, reconnects, or the
 * refusal ages out, so the job waits for another worker instead of returning on every heartbeat.
 */
import { isPlainObject } from '../../../../shared/kernel'

/**
 * How long a refusal holds without a change in what the worker announces. Provenance: a switch
 * flipped on is announced at once (its model joins `supportedModels`), so this only bounds a worker
 * that announces nothing new; safe range 1 to 60 minutes.
 */
export const REFUSED_MODEL_TTL_MS = 10 * 60_000

/** Each refused model id, with `Date.now()` of its refusal. */
export type ModelRefusals = Readonly<Record<string, number>>

const sameMembers = (
  before: readonly string[] | undefined,
  after: readonly string[] | undefined,
): boolean => {
  const first = new Set(before ?? [])
  const second = new Set(after ?? [])
  return first.size === second.size && first.isSubsetOf(second)
}

const holds = (refusedAt: number, now: number): boolean => now - refusedAt < REFUSED_MODEL_TTL_MS

export const ModelRefusals = {
  /** The refusals with `model` refused at `now`, those aged out dropped. */
  refuse: (refusals: ModelRefusals | undefined, model: string, now: number): ModelRefusals => ({
    ...Object.fromEntries(
      Object.entries(refusals ?? {}).filter(([, refusedAt]) => holds(refusedAt, now)),
    ),
    [model]: now,
  }),

  /** The model ids still refused at `now`. */
  active: (refusals: ModelRefusals | undefined, now: number): string[] =>
    Object.entries(refusals ?? {})
      .filter(([, refusedAt]) => holds(refusedAt, now))
      .map(([model]) => model),

  /** Whether the worker announces other kinds, engines or models: a switch was flipped. */
  announcedChanged: (before: WorkerCapabilities, after: WorkerCapabilities): boolean =>
    !sameMembers(before.taskKinds, after.taskKinds) ||
    !sameMembers(before.modelEngines, after.modelEngines) ||
    !sameMembers(before.supportedModels, after.supportedModels),

  /** Whether a WebSocket attachment's value is a refusal map. */
  isWellFormed: (value: unknown): value is ModelRefusals =>
    isPlainObject(value) &&
    Object.values(value).every((refusedAt) => typeof refusedAt === 'number'),
} as const
