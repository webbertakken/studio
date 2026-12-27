/**
 * What a worker's answers to its offers say of the job's model, kept on its session (docs/specs/009-generation/
 * worker-pool.md, "Outcomes"): switched off there, or no memory for it. Neither is the job's fault, so the worker is
 * kept from that model for a while instead of being offered the job on every heartbeat.
 */
import type { WorkerRejectCode } from '../../../../shared'
import { telemetry } from '../../../../shared/telemetry'
import { MemoryShortages } from './memoryShortages'
import { ModelRefusals } from './modelRefusals'
import type { SessionRecord, SessionStore } from './sessionStore'

/** `session` with `model` refused at `now` for `code`, and what the log says of it. */
const refusalOf = (
  session: SessionRecord,
  model: string,
  code: 'model_switched_off' | 'insufficient_memory',
  now: number,
): { readonly message: string; readonly detail: object; readonly session: SessionRecord } => {
  if (code === 'model_switched_off') {
    const refusedModels = ModelRefusals.refuse(session.refusedModels, model, now)
    return {
      message: 'worker refused a switched-off model',
      detail: {},
      session: { ...session, refusedModels },
    }
  }
  const memoryShortages = MemoryShortages.refuse(session.memoryShortages, model, now)
  return {
    message: 'worker is short of memory for a model',
    detail: { shortForMs: now - (memoryShortages[model]?.since ?? now) },
    session: { ...session, memoryShortages },
  }
}

export const RememberedRefusals = {
  /** The worker refused `jobId`, which it still holds, with `code`; any code not about its model says nothing. */
  refused: (
    store: SessionStore,
    {
      workerId,
      jobId,
      code,
    }: { workerId: string; jobId: string; code: WorkerRejectCode | undefined },
    now: number,
  ): void => {
    if (code !== 'model_switched_off' && code !== 'insufficient_memory') return
    const current = store.get(workerId)
    const model = current?.currentJob?.jobId === jobId ? current.currentJob.model : undefined
    if (!current || model === undefined) {
      const detail = { workerId, jobId, code }
      telemetry.degraded('workerConnections', 'a refused model could not be remembered', detail)
      return
    }
    const { message, detail, session } = refusalOf(current, model, code, now)
    telemetry.trace('workerConnections', message, { workerId, jobId, model, ...detail })
    store.upsert(session)
  },

  /** The worker took the job it holds: it has the memory for its model. */
  accepted: (store: SessionStore, workerId: string): void => {
    const current = store.get(workerId)
    const model = current?.currentJob?.model
    if (!current?.memoryShortages || model === undefined) return
    const memoryShortages = MemoryShortages.end(current.memoryShortages, model)
    store.upsert({ ...current, memoryShortages })
  },
} as const
