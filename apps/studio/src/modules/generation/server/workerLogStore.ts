import type { GraphicsDatabase } from '../../../server/db/graphicsClient'
import { workerLogs } from '../../../server/db/graphicsSchema'
import type { WorkerLogEntry } from '../../../shared'
/**
 * Persist worker-streamed log entries to D1 and mirror them into the
 * in-memory LogBuffer so they appear in the existing LogViewer UI.
 */
import { D1Statement } from '../../../shared/kernel'
import { workerLog } from './logging'

const MAX_BATCH = 200
/** Parameters a log row binds: worker, job, time, level, category and message. */
const WORKER_LOG_ROW_PARAMETERS = 6

export async function ingestLogs(
  database: GraphicsDatabase,
  workerId: string,
  entries: readonly WorkerLogEntry[],
): Promise<void> {
  if (!entries.length) return
  const trimmed = entries.slice(0, MAX_BATCH)

  for (const chunk of D1Statement.insertBatches(trimmed, WORKER_LOG_ROW_PARAMETERS)) {
    await database
      .insert(workerLogs)
      .values(
        chunk.map((entry) => ({
          workerId,
          jobId: entry.jobId ?? null,
          ts: entry.ts,
          level: entry.level,
          category: entry.category,
          message: entry.message,
        })),
      )
      .run()
  }

  for (const entry of trimmed) {
    const level = entry.level === 'debug' ? 'info' : entry.level
    workerLog({
      category: `worker:${entry.category}`,
      method: 'LOG',
      path: entry.jobId ? `/jobs/${entry.jobId}` : `/workers/${workerId}`,
      status: level === 'error' ? 500 : level === 'warn' ? 400 : 200,
      durationMs: 0,
      level,
      error: level === 'error' ? entry.message : undefined,
      metadata: { workerId, jobId: entry.jobId, message: entry.message },
    })
  }
}
