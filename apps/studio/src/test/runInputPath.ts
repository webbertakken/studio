import type { WorkerTaskPayload } from '../shared/types/worker'

/** The path below the Playground's API that a queued job's worker fetches its picture from. */
export const runInputPathOf = (job: { readonly task: WorkerTaskPayload } | undefined): string => {
  if (job === undefined || !('imageUrl' in job.task)) throw new Error('the job names no picture')
  const path = /\/run-input\/.+$/.exec(job.task.imageUrl)?.[0]
  if (path === undefined) throw new Error(`${job.task.imageUrl} is no run input's address`)
  return path
}
