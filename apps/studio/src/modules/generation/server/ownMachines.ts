/**
 * The jobs only their maker's own machines may do (worker-pool.md, Own machines): a machine shows the words of its jobs
 * to whoever sits at it, so a sound for a game that is not public goes to no other. Whose a machine is stands in
 * `studioWorkers.ownerUid`, set by the studio's owner; what a machine says about itself proves nothing.
 */
import { and, eq, isNotNull, notInArray, type SQL, sql } from 'drizzle-orm'
import type { GraphicsDatabase } from '../../../server/db/graphicsClient'
import { graphicsJobs, studioWorkers } from '../../../server/db/graphicsSchema'
import { AUDITION_FOLDER } from '../../../shared/audition/auditionApi'

const PROJECTS: ReadonlyArray<string> = [AUDITION_FOLDER]

const isAsked = (project: string): boolean => PROJECTS.includes(project)

/** The maker as a job keeps it (`JobMaker.stored`) when the machine's owner queued the job. */
const ownersJobs = sql`'member:' || ${studioWorkers.ownerUid}`

/** Whether a job's row may be given to `workerId`. The claim itself asks it, so no way of offering gets round it. */
const mayTake = (workerId: string): SQL =>
  sql`(${notInArray(graphicsJobs.gameId, [...PROJECTS])} OR ${graphicsJobs.maker} =
    (SELECT ${ownersJobs} FROM ${studioWorkers} WHERE ${studioWorkers.id} = ${workerId}))`

/** The machines that may do the job `project`/`jobId`; null when any may. */
const idsFor = async (
  database: GraphicsDatabase,
  { gameId, jobId }: { readonly gameId: string; readonly jobId: string },
): Promise<ReadonlySet<string> | null> => {
  if (!isAsked(gameId)) return null
  const rows = await database
    .select({ id: studioWorkers.id })
    .from(studioWorkers)
    .innerJoin(graphicsJobs, sql`${graphicsJobs.maker} = ${ownersJobs}`)
    .where(
      and(
        isNotNull(studioWorkers.ownerUid),
        eq(graphicsJobs.gameId, gameId),
        eq(graphicsJobs.id, jobId),
      ),
    )
    .all()
  return new Set(rows.map(({ id }) => id))
}

/** What a queued job of `uid` that only their own machines may do is waiting for, in words. */
const waitedFor = async (database: GraphicsDatabase, uid: string): Promise<string> => {
  const machines = await database
    .select({ name: studioWorkers.machineName })
    .from(studioWorkers)
    .where(eq(studioWorkers.ownerUid, uid))
    .orderBy(studioWorkers.machineName)
    .all()
  return machines.length === 0
    ? 'Waits for a machine of your own, and no machine is known as yours yet. The studio’s owner says whose a machine is.'
    : `Waits for a machine of your own: ${machines.map(({ name }) => name).join(' or ')}.`
}

export const OwnMachines = { isAsked, mayTake, idsFor, waitedFor } as const
