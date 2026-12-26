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
/** The longest message kept, in characters, and the longest of the short fields beside it. */
export const LOG_MESSAGE_MOST = 4_000
const LOG_FIELD_MOST = 200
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
          jobId: entry.jobId?.slice(0, LOG_FIELD_MOST) ?? null,
          ts: entry.ts.slice(0, LOG_FIELD_MOST),
          level: entry.level.slice(0, LOG_FIELD_MOST),
          category: entry.category.slice(0, LOG_FIELD_MOST),
          message: entry.message.slice(0, LOG_MESSAGE_MOST),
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
