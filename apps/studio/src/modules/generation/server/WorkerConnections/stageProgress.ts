/**
 * The stage a worker names for the job it holds (docs/specs/009-generation/worker-pool.md, "Stage progress"), kept
 * on the job. One for a job the worker does not hold is ignored: the studio may have taken the job back while the
 * worker still ran it.
 */
import { telemetry } from '../../../../shared/telemetry'
import { JobProgress, type JobStage } from '../../../../shared/types/jobProgress'
import type { WorkerConnectionsRepository } from './repository'
import type { SessionRecord } from './sessionStore'

/** Keep `frame`'s stage on the job `session` holds, named at `now`; answers the game whose jobs changed, or null. */
export async function keepJobStage(
  repo: Pick<WorkerConnectionsRepository, 'recordJobProgress'>,
  session: SessionRecord,
  frame: JobStage & { readonly jobId: string },
  now: number,
): Promise<string | null> {
  const { jobId, stage, step, steps } = frame
  const held = session.currentJob?.jobId === jobId ? session.currentJob : undefined
  const kept =
    held !== undefined &&
    (await repo.recordJobProgress({
      jobId,
      gameId: held.gameId,
      workerId: session.workerId,
      progressJson: JobProgress.stored({ stage, step, steps }, new Date(now).toISOString()),
    }))
  if (held === undefined || !kept) {
    telemetry.trace('workerConnections', 'progress ignored', {
      workerId: session.workerId,
      jobId,
      stage,
      holds: session.currentJob?.jobId ?? null,
    })
    return null
  }
  telemetry.trace('workerConnections', 'job stage', {
    workerId: session.workerId,
    jobId,
    stage,
    step,
    steps,
  })
  return held.gameId
}
