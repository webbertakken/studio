/**
 * The board of Jobs (generation-queue.md, The board): every run of the last hour by machine, the lent ones too, and the
 * head of the queue. Each page asks every few seconds, so it reads that hour alone and sends no more than it draws.
 */
import {
  and,
  asc,
  count,
  desc,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm'
import { Hono } from 'hono'
import type { GraphicsDatabase } from '../../../../server/db/graphicsClient'
import { graphicsJobs } from '../../../../server/db/graphicsSchema'
import {
  isJobOpenTo,
  type JobReader,
  jobReaderOf,
} from '../../../../server/storage/privateProjects'
import { sha256Hex } from '../../../../shared/kernel'
import { JobProgress } from '../../../../shared/types/jobProgress'
import {
  BOARD_MS,
  BOARD_NEXT,
  type BoardName,
  type BoardRun,
  type JobsBoardView,
} from '../../../../shared/types/jobsBoard'
import { lentRunsSince } from '../lending/lentRuns'
import type { GraphicsApp } from '../types'
import { CANCELLED } from './queue'

/** The most runs of an hour it answers, the newest. */
const MOST_RUNS = 600
/** The most of a run's words: it says them on one line. */
const MOST_TEXT = 140

const clipped = (column: typeof graphicsJobs.prompt | typeof graphicsJobs.lastError) =>
  sql<string | null>`substr(${column}, 1, ${MOST_TEXT})`

const named = {
  id: graphicsJobs.id,
  gameId: graphicsJobs.gameId,
  kind: graphicsJobs.kind,
  model: graphicsJobs.model,
  prompt: clipped(graphicsJobs.prompt).as('promptClipped'),
  maker: graphicsJobs.maker,
}

const ran = {
  ...named,
  status: graphicsJobs.status,
  machineId: sql<
    string | null
  >`coalesce(${graphicsJobs.claimedBy}, ${graphicsJobs.lastWorkerId})`.as('machineId'),
  startedAt: sql<string | null>`coalesce(${graphicsJobs.startedAt}, ${graphicsJobs.claimedAt})`.as(
    'beganAt',
  ),
  completedAt: graphicsJobs.completedAt,
  updatedAt: graphicsJobs.updatedAt,
  lastError: clipped(graphicsJobs.lastError).as('errorClipped'),
  progressJson: graphicsJobs.progressJson,
}

const runningNow = (database: GraphicsDatabase) =>
  database
    .select(ran)
    .from(graphicsJobs)
    .where(inArray(graphicsJobs.status, ['claimed', 'running']))
    .all()

const endedSince = (database: GraphicsDatabase, since: string) =>
  database
    .select(ran)
    .from(graphicsJobs)
    .where(
      and(
        gte(graphicsJobs.updatedAt, since),
        // The plus keeps it off the index by state, which holds every job there ever was.
        sql`+${graphicsJobs.status} IN ('done', 'completed', 'failed')`,
        isNotNull(graphicsJobs.lastWorkerId),
        or(isNull(graphicsJobs.lastError), ne(graphicsJobs.lastError, CANCELLED)),
      ),
    )
    .orderBy(desc(graphicsJobs.updatedAt))
    .limit(MOST_RUNS)
    .all()

/** Said in full, as the index of them holds these alone. */
const isWaiting = sql`${graphicsJobs.status} = 'queued'`

const nextOf = (database: GraphicsDatabase, now: string) =>
  database
    .select(named)
    .from(graphicsJobs)
    .where(and(isWaiting, or(isNull(graphicsJobs.retryAt), lte(graphicsJobs.retryAt, now))))
    .orderBy(asc(graphicsJobs.queuedAt))
    .limit(BOARD_NEXT)
    .all()

type NamedRow = Awaited<ReturnType<typeof nextOf>>[number]
type RanRow = Awaited<ReturnType<typeof runningNow>>[number]

/** A name of its own for a run whose words are not the reader's, so that its id opens nothing. */
const veiledId = async (id: string): Promise<string> =>
  `private-${(await sha256Hex(id)).slice(0, 16)}`

const nameOf = async (row: NamedRow, reader: JobReader): Promise<BoardName> => {
  const isOpen = isJobOpenTo(reader, row)
  return {
    id: isOpen ? row.id : await veiledId(row.id),
    isPrivate: !isOpen,
    gameId: row.gameId,
    kind: row.kind,
    model: row.model,
    prompt: isOpen ? row.prompt : null,
    lent: null,
  }
}

const runOf = async (row: RanRow, reader: JobReader): Promise<BoardRun[]> => {
  if (row.machineId === null) return []
  const name = await nameOf(row, reader)
  const fields = { ...name, machineId: row.machineId, startedAt: row.startedAt }
  if (row.status === 'claimed' || row.status === 'running') {
    const progress = JobProgress.read(row.status, row.progressJson)
    return [{ ...fields, state: 'running', endedAt: null, progress, lastError: null }]
  }
  const hasFailed = row.status === 'failed'
  return [
    {
      ...fields,
      state: hasFailed ? 'failed' : 'done',
      endedAt: hasFailed ? row.updatedAt : (row.completedAt ?? row.updatedAt),
      progress: null,
      lastError: hasFailed && !name.isPrivate ? row.lastError : null,
    },
  ]
}

type LentRow = Awaited<ReturnType<typeof lentRunsSince>>[number]

/** A lent run: its words are the studio owner's alone (worker-pool.md, Lent runs). */
const lentOf = async (row: LentRow, { role }: JobReader): Promise<BoardRun> => {
  const isOpen = role === 'owner'
  const { machineId, startedAt, endedAt, state } = row
  return {
    id: isOpen ? row.id : await veiledId(row.id),
    isPrivate: !isOpen,
    gameId: row.gameId,
    kind: 'tests',
    model: isOpen ? row.repository : null,
    prompt: isOpen ? row.name.slice(0, MOST_TEXT) : null,
    lent: { to: row.lentTo, exitCode: isOpen ? row.exitCode : null },
    machineId,
    state,
    startedAt,
    endedAt,
    progress: null,
    lastError: isOpen ? row.lastError : null,
  }
}

export const jobsBoardRoutes = new Hono<GraphicsApp>().get('/jobs/board', async (c) => {
  const database = c.get('database')
  const reader = jobReaderOf(c)
  const at = Date.now()
  const now = new Date(at).toISOString()
  const [running, ended, lent, next, [waiting]] = await Promise.all([
    runningNow(database),
    endedSince(database, new Date(at - BOARD_MS).toISOString()),
    lentRunsSince(database, at - BOARD_MS, at),
    nextOf(database, now),
    database.select({ jobs: count() }).from(graphicsJobs).where(isWaiting),
  ])
  const runs = await Promise.all([...running, ...ended].map((row) => runOf(row, reader)))
  const board: JobsBoardView = {
    now,
    runs: [...runs.flat(), ...(await Promise.all(lent.map((row) => lentOf(row, reader))))],
    next: await Promise.all(next.map((row) => nameOf(row, reader))),
    waiting: waiting?.jobs ?? 0,
  }
  return c.json(board)
})
