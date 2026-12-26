/**
 * The contribution ledger (docs/specs/015-studio/worker-pool.md#contribution): done studio jobs per
 * worker, kind and UTC day, kept together across reinstalls by the machine id.
 */
import { and, eq, isNull, ne, or, sql, sum } from 'drizzle-orm'
import type { GraphicsDatabase } from '../../../server/db/graphicsClient'
import { graphicsJobs, studioWorkerContributions } from '../../../server/db/graphicsSchema'
import type { WorkerContribution } from '../../../shared'
import { CalendarDate } from '../../../shared/kernel'

/** Days a contribution lists, today included: the 53 weeks a worker's Home page shows. */
export const CONTRIBUTION_DAYS = 371

/**
 * The batch statement that counts one completion of a job by `workerId`. Put it in the same batch
 * as, and before, the update that marks the job `done`: it counts only a job that is not `done` yet,
 * so a repeated completion never counts twice.
 */
export function countCompletion(
  database: GraphicsDatabase,
  args: { readonly workerId: string; readonly jobId: string; readonly gameId: string },
) {
  // A query builder, not `database.run(sql)`: drizzle's D1 batch cannot bind a raw statement's
  // parameters.
  const ledger = studioWorkerContributions
  return database
    .insert(ledger)
    .select(
      database
        .select({
          workerId: sql<string>`${args.workerId}`.as('workerId'),
          machineId: sql<
            string | null
          >`(SELECT machineId FROM studioWorkers WHERE id = ${args.workerId})`.as('machineId'),
          kind: graphicsJobs.kind,
          day: sql<string>`date('now')`.as('day'),
          jobs: sql<number>`1`.as('jobs'),
        })
        .from(graphicsJobs)
        .where(
          and(
            eq(graphicsJobs.id, args.jobId),
            eq(graphicsJobs.gameId, args.gameId),
            ne(graphicsJobs.status, 'done'),
          ),
        ),
    )
    .onConflictDoUpdate({
      target: [ledger.workerId, ledger.kind, ledger.day],
      set: {
        jobs: sql`${ledger.jobs} + 1`,
        machineId: sql`COALESCE(excluded.machineId, ${ledger.machineId})`,
      },
    })
}

/** Tag a worker's untagged ledger rows with its machine id. Answers how many it tagged. */
export async function tagContributions(
  database: GraphicsDatabase,
  workerId: string,
  machineId: string,
): Promise<number> {
  const result = await database
    .update(studioWorkerContributions)
    .set({ machineId })
    .where(
      and(
        eq(studioWorkerContributions.workerId, workerId),
        isNull(studioWorkerContributions.machineId),
      ),
    )
    .run()
  return result.meta.changes
}

/** A worker's contribution: its own rows and, with a machine id, every row of its machine. */
export async function readContribution(
  database: GraphicsDatabase,
  workerId: string,
  machineId: string | undefined,
  today: string = CalendarDate.fromEpochMs(Date.now()),
): Promise<WorkerContribution> {
  const ownedBy = eq(studioWorkerContributions.workerId, workerId)
  const rows = await database
    .select({
      kind: studioWorkerContributions.kind,
      jobs: sum(studioWorkerContributions.jobs).mapWith(Number),
      day: studioWorkerContributions.day,
    })
    .from(studioWorkerContributions)
    .where(
      machineId === undefined
        ? ownedBy
        : or(ownedBy, eq(studioWorkerContributions.machineId, machineId)),
    )
    .groupBy(studioWorkerContributions.kind, studioWorkerContributions.day)
    .orderBy(studioWorkerContributions.day)
    .all()
  return Contribution.of(rows, today)
}

type LedgerRow = { readonly kind: string; readonly day: string; readonly jobs: number }

const jobsPerKind = (rows: ReadonlyArray<LedgerRow>): Record<string, number> => {
  const jobs = new Map<string, number>()
  for (const row of rows) jobs.set(row.kind, (jobs.get(row.kind) ?? 0) + row.jobs)
  return Object.fromEntries(jobs)
}

export const Contribution = {
  /** The contribution of ledger rows, oldest day first: jobs per kind, the first day, and the last days one by one. */
  of: (rows: ReadonlyArray<LedgerRow>, today: string): WorkerContribution => {
    const counted = rows.filter((row) => row.jobs > 0)
    const oldest = CalendarDate.addDays(today, 1 - CONTRIBUTION_DAYS)
    const recent = Map.groupBy(
      counted.filter((row) => row.day >= oldest),
      (row) => row.day,
    )
    return {
      total: jobsPerKind(counted),
      since: counted[0]?.day ?? null,
      days: Object.fromEntries([...recent].map(([day, ofDay]) => [day, jobsPerKind(ofDay)])),
    }
  },
} as const
