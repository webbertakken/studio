/**
 * The WorkerConnections alarm as a sweep deadline, not a tick (docs/specs/015-studio/worker-pool.md#liveness):
 * due the moment the most silent session turns stale, none while no session is connected. It is
 * rewritten only when it is unset, later than the deadline, or more than `SWEEP_REARM_MS` early, so
 * heartbeats rarely write it and it never fires while they arrive. Every firing is a billed request.
 */
import { STALE_AFTER_MS } from './liveness'

/**
 * How far the set alarm may lag the sweep deadline before a heartbeat rewrites it: half the stale
 * window, so the alarm is written about every 15 s and never fires while workers heartbeat every 5 s.
 */
export const SWEEP_REARM_MS = STALE_AFTER_MS / 2

/** The first moment a session is past stale, or null with no session. */
export function sweepDeadline(
  lastHeartbeats: Iterable<number>,
  staleHeartbeatMs: number,
): number | null {
  let oldest: number | null = null
  for (const lastHeartbeatAt of lastHeartbeats) {
    if (oldest === null || lastHeartbeatAt < oldest) oldest = lastHeartbeatAt
  }
  return oldest === null ? null : oldest + staleHeartbeatMs + 1
}

/** Whether an alarm set at `scheduled` must be rewritten to fire at `deadline`. */
export function needsRearm(scheduled: number | null, deadline: number): boolean {
  return scheduled === null || scheduled > deadline || deadline - scheduled > SWEEP_REARM_MS
}

type AlarmStorage = Pick<DurableObjectStorage, 'getAlarm' | 'setAlarm'>

/** The one alarm of a WorkerConnections object, as its instance knows it. */
export class SweepAlarm {
  private readonly storage: AlarmStorage
  /** When the alarm is due, as this instance last set or read it; undefined until known. */
  private scheduledAt: number | null | undefined = undefined

  constructor(storage: AlarmStorage) {
    this.storage = storage
  }

  /** The alarm fired: the runtime has cleared it. */
  fired(): void {
    this.scheduledAt = null
  }

  /** Keeps the alarm at `deadline`, writing it only when `needsRearm` says so. */
  async arm(deadline: number | null): Promise<void> {
    if (deadline === null) return
    if (this.scheduledAt === undefined) this.scheduledAt = await this.storage.getAlarm()
    if (!needsRearm(this.scheduledAt, deadline)) return
    await this.storage.setAlarm(deadline)
    this.scheduledAt = deadline
  }
}
