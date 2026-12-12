/**
 * The contribution ledger (docs/specs/015-studio/worker-pool.md#contribution): done studio jobs per
 * worker, kind and UTC day, kept together across reinstalls by the machine id.
 */
import { and, eq, isNull, min, ne, or, sql, sum } from 'drizzle-orm'
import type { GraphicsDatabase } from '../../../server/db/graphicsClient'
import { graphicsJobs, studioWorkerContributions } from '../../../server/db/graphicsSchema'
import type { WorkerContribution } from '../../../shared'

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
): Promise<WorkerContribution> {
  const ownedBy = eq(studioWorkerContributions.workerId, workerId)
  const rows = await database
    .select({
      kind: studioWorkerContributions.kind,
      jobs: sum(studioWorkerContributions.jobs).mapWith(Number),
      since: min(studioWorkerContributions.day),
    })
    .from(studioWorkerContributions)
    .where(
      machineId === undefined
        ? ownedBy
        : or(ownedBy, eq(studioWorkerContributions.machineId, machineId)),
    )
    .groupBy(studioWorkerContributions.kind)
    .all()
  return Contribution.of(rows)
}

export const Contribution = {
  /** The contribution of grouped ledger rows: jobs per kind and the earliest day. */
  of: (
    rows: ReadonlyArray<{
      readonly kind: string
      readonly jobs: number
      readonly since: string | null
    }>,
  ): WorkerContribution => {
    const counted = rows.filter((row) => row.jobs > 0)
    const days = counted.flatMap((row) => (row.since === null ? [] : [row.since])).toSorted()
    return {
      total: Object.fromEntries(counted.map((row) => [row.kind, row.jobs])),
      since: days[0] ?? null,
    }
  },
} as const
