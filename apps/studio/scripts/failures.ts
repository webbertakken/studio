/**
 * Prints production's open failures by cause: `yarn workspace @studio/app failures`.
 */
import {
  type DoneSince,
  type FailedJob,
  type FailureGroup,
  groupFailures,
  reportLines,
} from './failureReport.ts'
import { openProduction } from './productionDatabase.ts'

const LOG_LINES = 12
/** A machine checks for an update every 30 minutes; two hours leave room for a restart. Safe range 1 to 6 hours. */
const UPDATE_CHECK_WITHIN = '+2 hours'

const read = await openProduction()

const failures = await read<FailedJob>(
  `SELECT j.id, j.gameId, j.kind, j.model, j.status, j.attempts, j.lastError, j.updatedAt,
     w.machineName, w.agentVersion,
     (SELECT substr(l.message, 1, 200) FROM workerLogs l
      WHERE l.workerId = j.lastWorkerId AND l.ts >= j.updatedAt
        AND l.ts < strftime('%Y-%m-%dT%H:%M:%fZ', j.updatedAt, ?)
        AND l.category = 'auto-update' AND (l.message LIKE 'up to date at %' OR l.message LIKE 'update % -> %')
      ORDER BY l.ts LIMIT 1) nextUpdateCheck
   FROM graphicsJobs j LEFT JOIN studioWorkers w ON w.id = j.lastWorkerId
   WHERE j.resolvedAt IS NULL AND (j.status = 'failed' OR (j.status = 'queued' AND j.attempts > 0))
     AND coalesce(j.lastError, '') NOT IN ('Cancelled by user', 'Superseded')
   ORDER BY j.updatedAt DESC LIMIT 500`,
  [UPDATE_CHECK_WITHIN],
)
const groups = groupFailures(failures)
const logs = new Map<string, string[]>()
const done = new Map<FailureGroup, DoneSince>()
for (const group of groups) {
  const [since] = await read<DoneSince>(
    `SELECT count(*) count, max(completedAt) latest FROM graphicsJobs
     WHERE model = ? AND status = 'done' AND completedAt > ?`,
    [group.model, group.latest],
  )
  if (since) done.set(group, since)
  const [newest] = group.jobs
  if (!newest) continue
  const lines = await read<{ ts: string; level: string; message: string }>(
    'SELECT ts, level, substr(message, 1, 600) message FROM workerLogs WHERE jobId = ? ORDER BY id DESC LIMIT ?',
    [newest.id, String(LOG_LINES)],
  )
  logs.set(
    newest.id,
    lines.toReversed().map(({ ts, level, message }) => `${ts} ${level} ${message}`),
  )
}
const report = reportLines(groups, {
  logOf: (id) => logs.get(id) ?? [],
  doneSince: (group) => done.get(group) ?? { count: 0, latest: null },
})
process.stdout.write(`${report.join('\n')}\n`)
