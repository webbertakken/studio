/**
 * The worker's contribution for `welcome` (docs/specs/009-generation/worker-pool.md#contribution): its ledger rows
 * tagged with its machine id first; `null` when D1 cannot answer, which never fails the hello.
 */
import type { WorkerContribution } from '../../../../shared'
import { telemetry } from '../../../../shared/telemetry'
import type { WorkerConnectionsRepository } from './repository'

export async function welcomeContributionOf(
  repo: Pick<WorkerConnectionsRepository, 'tagContributions' | 'readContribution'>,
  workerId: string,
  machineId: string | undefined,
): Promise<WorkerContribution | null> {
  try {
    if (machineId !== undefined) {
      const tagged = await repo.tagContributions(workerId, machineId)
      if (tagged > 0) {
        telemetry.trace('workerConnections', 'contribution tagged with machine id', {
          workerId,
          machineId,
          tagged,
        })
      }
    }
    return await repo.readContribution(workerId, machineId)
  } catch (error) {
    telemetry.degraded('workerConnections', 'contribution unavailable', { workerId, error })
    return null
  }
}
