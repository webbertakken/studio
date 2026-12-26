/**
 * Prints production's open failures by cause: `yarn workspace @studio/app failures`. It only reads, with the
 * Cloudflare token in `~/.secrets/cloudflare-api-token`, so an agent needs no sign-in to the studio.
 */
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { type FailedJob, groupFailures, reportLines } from './failureReport.ts'

const DATABASE_ID = 'd513ca5a-e4da-4bfd-a109-016294bac307'
const CLOUDFLARE = 'https://api.cloudflare.com/client/v4'
const LOG_LINES = 12
/** A machine checks for an update every 30 minutes; two hours leave room for a restart. Safe range 1 to 6 hours. */
const UPDATE_CHECK_WITHIN = '+2 hours'

type Answer<Result> = {
  readonly success: boolean
  readonly errors: unknown
  readonly result: Result
}

const token = (await readFile(join(homedir(), '.secrets', 'cloudflare-api-token'), 'utf8')).trim()

const ask = async <Result>(path: string, init: RequestInit = {}): Promise<Result> => {
  const response = await fetch(`${CLOUDFLARE}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  })
  const answer: Answer<Result> = await response.json()
  if (!answer.success)
    throw new Error(`Cloudflare ${response.status}: ${JSON.stringify(answer.errors)}`)
  return answer.result
}

const [account] = await ask<{ readonly id: string }[]>('/accounts')
if (!account) throw new Error('The Cloudflare token reads no account')

const read = async <Row>(sql: string, params: readonly string[] = []): Promise<Row[]> =>
  (
    await ask<{ readonly results: Row[] }[]>(
      `/accounts/${account.id}/d1/database/${DATABASE_ID}/query`,
      { method: 'POST', body: JSON.stringify({ sql, params }) },
    )
  )[0]?.results ?? []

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
for (const { jobs } of groups) {
  const [newest] = jobs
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
process.stdout.write(`${reportLines(groups, (id) => logs.get(id) ?? []).join('\n')}\n`)
