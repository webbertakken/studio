/** What a worker tells of its lent runs (docs/specs/009-generation/worker-pool.md, "Lent runs"), kept for Jobs. */
import { telemetry } from '../../../../shared/telemetry'
import { LENT_PROJECT, type LentRun } from '../../../../shared/types/lentRun'
import type { WorkerConnectionsRepository } from './repository'
import type { SessionRecord } from './sessionStore'
import { broadcastToClients } from './workerTransport'

/**
 * Keep the `runs` of a worker, and tell the pages when they would show a change. A write that failed ends no session:
 * the worker tells it all again.
 */
export async function keepToldLentRuns(
  repo: Pick<WorkerConnectionsRepository, 'keepLentRuns'>,
  state: DurableObjectState,
  { workerId }: SessionRecord,
  runs: ReadonlyArray<LentRun>,
  now: number,
): Promise<void> {
  try {
    if (!(await repo.keepLentRuns(workerId, runs, now))) return
    telemetry.trace('lending', 'lent runs changed', { workerId, told: runs.length })
    broadcastToClients(state, { type: 'jobsChanged', gameId: LENT_PROJECT })
  } catch (error) {
    telemetry.transient('lending', 'lent runs could not be kept', { workerId, error })
  }
}
