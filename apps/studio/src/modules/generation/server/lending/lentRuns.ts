/**
 * The runs that machines lend to others, as the studio keeps and reads them (worker-pool.md, Lent runs). A machine
 * tells all that it runs at every change and each minute meanwhile, so what it names no more has ended, and one that
 * says nothing for long has gone.
 */
import { and, count, desc, eq, gte, inArray, lt, notInArray, type SQL, sql } from 'drizzle-orm'
import type { GraphicsDatabase } from '../../../../server/db/graphicsClient'
import { lentRuns } from '../../../../server/db/graphicsSchema'
import { sha256Hex } from '../../../../shared/kernel'
import { LENT_PROJECT, LentRun } from '../../../../shared/types/lentRun'
import type { GlobalJobView, JobCount } from '../../../../shared/types/worker'
import { jobStatusOf } from '../jobStatus'

/** How long a run counts as running without a word of its machine, which speaks each minute. */
export const SILENT_AFTER_MS = 3 * 60_000
/** How long a run is kept. */
const KEPT_MS = 30 * 24 * 60 * 60_000

const SILENT = 'The machine went silent'
const FORGOTTEN = 'The machine stopped before it ended'

const iso = (at: number): string => new Date(at).toISOString()

/** A moment of the machine's clock, never later than the studio's own. */
const noLater = (moment: string, now: string): string => (moment < now ? moment : now)

/** Keep what a machine says it runs for another, and answer whether a page would show a change. */
export async function keepLentRuns(
  database: GraphicsDatabase,
  workerId: string,
  told: ReadonlyArray<LentRun>,
  now: number,
): Promise<boolean> {
  const itsRunning = and(eq(lentRuns.workerId, workerId), eq(lentRuns.status, 'claimed'))
  const known = await database.select({ id: lentRuns.id }).from(lentRuns).where(itsRunning).all()
  if (told.length === 0 && known.length === 0) return false

  const at = iso(now)
  const running = told.filter((run) => LentRun.statusOf(run) === 'claimed').map((run) => run.id)
  const kept = told.map((run) => {
    const state = {
      status: LentRun.statusOf(run),
      endedAt: run.endedAt === null ? null : noLater(run.endedAt, at),
      exitCode: run.exitCode,
      why: run.why,
      heardAt: at,
    }
    const updatedAt = state.endedAt ?? noLater(run.startedAt, at)
    const { id, lentTo, name, repository } = run
    return database
      .insert(lentRuns)
      .values({
        workerId,
        id,
        lentTo,
        name,
        repository,
        startedAt: noLater(run.startedAt, at),
        updatedAt,
        ...state,
      })
      .onConflictDoUpdate({
        target: [lentRuns.workerId, lentRuns.id],
        set: { ...state, updatedAt },
        // An end that was told before is not written again.
        setWhere: sql`${lentRuns.status} <> excluded.status OR excluded.status = 'claimed'`,
      })
  })
  await database.batch([
    database
      .update(lentRuns)
      .set({ status: 'failed', endedAt: at, updatedAt: at, why: FORGOTTEN })
      .where(
        and(
          itsRunning,
          notInArray(
            lentRuns.id,
            told.map((run) => run.id),
          ),
        ),
      ),
    database.delete(lentRuns).where(lt(lentRuns.updatedAt, iso(now - KEPT_MS))),
    ...kept,
  ])
  return (
    told.length > running.length ||
    known.length !== running.length ||
    known.some(({ id }) => !running.includes(id))
  )
}

/** What of them is asked for, in the words of `GET /jobs/all`. */
export type LentAsked = {
  readonly project: string | undefined
  readonly status: string | undefined
  readonly worker: string | undefined
  readonly model: string | undefined
  readonly resolved: string | undefined
}

/** Its state now: one whose machine fell silent has failed. */
const statusNow = (now: number): SQL<string> =>
  sql<string>`iif(${lentRuns.status} = 'claimed' AND ${lentRuns.heardAt} < ${iso(now - SILENT_AFTER_MS)}, 'failed', ${lentRuns.status})`

/** The runs that are asked for; undefined when none can be, as they have no model and are never resolved. */
const whereAsked = (asked: LentAsked, now: number): { readonly where: SQL | undefined } | null => {
  const { project, status, worker, model, resolved } = asked
  if (model || resolved === 'only' || (project && project !== LENT_PROJECT)) return null
  return {
    where: and(
      status ? inArray(statusNow(now), status.split(',')) : undefined,
      worker ? eq(lentRuns.workerId, worker) : undefined,
    ),
  }
}

/** The columns of a job's row, so that both stand in one list. */
export const selectLentRuns = (database: GraphicsDatabase, asked: LentAsked, now: number) => {
  const chosen = whereAsked(asked, now)
  if (chosen === null) return null
  const none = sql<string | null>`NULL`
  return database
    .select({
      id: sql<string>`'lent-' || ${lentRuns.workerId} || '-' || ${lentRuns.id}`.as('id'),
      gameId: sql<string>`${LENT_PROJECT}`.as('gameId'),
      kind: sql<string>`'tests'`.as('kind'),
      model: sql<string | null>`${lentRuns.repository}`.as('model'),
      vramGbEstimate: sql<number>`0`.as('vramGbEstimate'),
      status: statusNow(now).as('status'),
      attempts: sql<number>`1`.as('attempts'),
      retryAt: none.as('retryAt'),
      claimedBy: sql<string | null>`${lentRuns.workerId}`.as('claimedBy'),
      lastWorkerId: sql<string | null>`${lentRuns.workerId}`.as('lastWorkerId'),
      claimedAt: sql<string | null>`${lentRuns.startedAt}`.as('claimedAt'),
      startedAt: sql<string | null>`${lentRuns.startedAt}`.as('startedAt'),
      completedAt: sql<
        string | null
      >`iif(${statusNow(now)} = 'failed', coalesce(${lentRuns.endedAt}, ${lentRuns.heardAt}), ${lentRuns.endedAt})`.as(
        'completedAt',
      ),
      updatedAt: lentRuns.updatedAt,
      lastError: sql<
        string | null
      >`iif(${statusNow(now)} = 'failed', coalesce(${lentRuns.why}, ${SILENT}), NULL)`.as(
        'lastError',
      ),
      prompt: sql<string | null>`${lentRuns.name}`.as('prompt'),
      progressJson: none.as('progressJson'),
      resultExt: none.as('resultExt'),
      resolvedAt: none.as('resolvedAt'),
      resolvedBy: none.as('resolvedBy'),
      resolution: none.as('resolution'),
      maker: none.as('maker'),
      lentTo: sql<string | null>`${lentRuns.lentTo}`.as('lentTo'),
      exitCode: sql<number | null>`${lentRuns.exitCode}`.as('exitCode'),
    })
    .from(lentRuns)
    .where(chosen.where)
}

/** A run that began longer ago than this is looked for no more, as the index goes by when it began or ended. */
const LONGEST_MS = 24 * 60 * 60_000

/** The runs that ran at any moment since `since`, the newest first. */
export async function lentRunsSince(database: GraphicsDatabase, since: number, now: number) {
  const rows = await database
    .select()
    .from(lentRuns)
    .where(
      and(
        gte(lentRuns.updatedAt, iso(since - LONGEST_MS)),
        sql`coalesce(${lentRuns.endedAt}, ${lentRuns.heardAt}) >= ${iso(since)}`,
      ),
    )
    .orderBy(desc(lentRuns.updatedAt))
    .all()
  return rows.map((row) => {
    const isSilent = row.status === 'claimed' && row.heardAt < iso(now - SILENT_AFTER_MS)
    const hasFailed = isSilent || row.status === 'failed'
    return {
      id: `lent-${row.workerId}-${row.id}`,
      gameId: LENT_PROJECT,
      machineId: row.workerId,
      lentTo: row.lentTo,
      name: row.name,
      repository: row.repository,
      state: hasFailed
        ? ('failed' as const)
        : row.status === 'done'
          ? ('done' as const)
          : ('running' as const),
      startedAt: row.startedAt,
      endedAt: isSilent ? row.heardAt : row.endedAt,
      exitCode: row.exitCode,
      lastError: hasFailed ? (row.why ?? SILENT) : null,
    }
  })
}

/** How many there are, for each state and machine. */
export async function countLentRuns(
  database: GraphicsDatabase,
  asked: LentAsked,
  now: number,
): Promise<JobCount[]> {
  const chosen = whereAsked(asked, now)
  if (chosen === null) return []
  const status = statusNow(now)
  const rows = await database
    .select({ status: status.as('statusNow'), lastWorkerId: lentRuns.workerId, jobs: count() })
    .from(lentRuns)
    .where(chosen.where)
    .groupBy(sql`statusNow`, lentRuns.workerId)
    .all()
  return rows.map((row) => ({
    ...row,
    gameId: LENT_PROJECT,
    status: jobStatusOf(row.status),
  }))
}

/**
 * A lent run as everybody but the studio's owner sees it: which machine is busy for which, since when, and how that
 * ended, without what it was.
 */
export const veiledLentRun = async (run: GlobalJobView): Promise<GlobalJobView> => ({
  ...run,
  id: `private-${(await sha256Hex(run.id)).slice(0, 16)}`,
  isPrivate: true,
  model: null,
  prompt: null,
  lastError: null,
  lent: run.lent && { to: run.lent.to, exitCode: null },
})
