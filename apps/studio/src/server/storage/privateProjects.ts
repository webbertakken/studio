/**
 * Whose a private project's jobs and files are (public-api.md, Private projects): their maker's alone. A job keeps
 * its maker, and a file is its job's.
 */
import { and, eq, inArray, notInArray, or, type SQL, sql } from 'drizzle-orm'
import { createGraphicsDatabase } from '../db/graphicsClient'
import { graphicsJobs } from '../db/graphicsSchema'
import type { AssetFolder } from './assetFolder'
import { isPrivateProject, PRIVATE_PROJECTS } from './privateAssets'

/** Who makes and reads jobs: a member (their agents act for them), or a connected app calling with its own token. */
export type JobMaker = { readonly kind: 'member' | 'app'; readonly id: string }

type Caller = { readonly uid: string; readonly app: { readonly id: string } | null }

export const JobMaker = {
  of: ({ uid, app }: Caller): JobMaker =>
    app === null ? { kind: 'member', id: uid } : { kind: 'app', id: app.id },

  /** The maker as a job's row keeps it. */
  stored: ({ kind, id }: JobMaker): string => `${kind}:${id}`,
} as const

/** The jobs `maker` may read and change: every job of a shared project, and their own of a private one. */
export const jobsOpenTo = (maker: JobMaker): SQL | undefined =>
  or(
    notInArray(graphicsJobs.gameId, [...PRIVATE_PROJECTS]),
    eq(graphicsJobs.maker, JobMaker.stored(maker)),
  )

/** On an insert that meets a row of the same id: the row is replaced unless it is another's private job. */
export const replacesOwnJob: SQL = sql`(${notInArray(graphicsJobs.gameId, [...PRIVATE_PROJECTS])} OR ${graphicsJobs.maker} = excluded.maker)`

/** The maker kept on the job `project`/`id`; null when there is no such job, or nobody is known to have made it. */
const makerOfJob = async (
  db: D1Database,
  project: string,
  id: string,
): Promise<{ readonly maker: string | null } | null> =>
  (await createGraphicsDatabase(db)
    .select({ maker: graphicsJobs.maker })
    .from(graphicsJobs)
    .where(and(eq(graphicsJobs.gameId, project), eq(graphicsJobs.id, id)))
    .get()) ?? null

/** Whether `maker` may queue `project`/`id`: anything in a shared project, else a new id or a job of their own. */
export const mayQueue = async (
  db: D1Database,
  { project, id }: { readonly project: string; readonly id: string },
  maker: JobMaker,
): Promise<boolean> => {
  if (!isPrivateProject(project)) return true
  const job = await makerOfJob(db, project, id)
  return job === null || job.maker === JobMaker.stored(maker)
}

/** Whether `maker` may read the run `id`: no private project's job of another goes by that id. */
export const mayReadRun = async (db: D1Database, id: string, maker: JobMaker): Promise<boolean> =>
  (await anothersPrivateJobs(db, [id], maker)).size === 0

/** Which of `ids` are private jobs of somebody other than `maker`. */
export const anothersPrivateJobs = async (
  db: D1Database,
  ids: ReadonlyArray<string>,
  maker: JobMaker,
): Promise<ReadonlySet<string>> => {
  if (ids.length === 0) return new Set()
  const rows = await createGraphicsDatabase(db)
    .select({ id: graphicsJobs.id })
    .from(graphicsJobs)
    .where(
      and(
        inArray(graphicsJobs.id, [...ids]),
        inArray(graphicsJobs.gameId, [...PRIVATE_PROJECTS]),
        sql`${graphicsJobs.maker} IS NOT ${JobMaker.stored(maker)}`,
      ),
    )
    .all()
  return new Set(rows.map((row) => row.id))
}

type AssetRequest = {
  readonly env: { readonly STUDIO_DB: D1Database }
  readonly get: {
    (key: 'uid'): string
    (key: 'app'): { readonly id: string } | null
  }
}

/** Whether the caller may read and write an asset's versions: a private project's are its job's maker's. */
export const mayTouchAsset = async (
  c: AssetRequest,
  { game, name }: AssetFolder,
): Promise<boolean> => {
  if (!isPrivateProject(game)) return true
  const job = await makerOfJob(c.env.STUDIO_DB, game, name)
  return job?.maker === JobMaker.stored(JobMaker.of({ uid: c.get('uid'), app: c.get('app') }))
}
