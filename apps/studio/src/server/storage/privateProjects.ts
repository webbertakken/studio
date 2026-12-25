/**
 * Whose a private project's jobs and files are (public-api.md, Private projects): their maker's alone. A job keeps
 * its maker, and a file is its job's. The owner's projects (`OwnersProjects`) are the studio's owner's instead.
 */
import { and, eq, inArray, notInArray, or, type SQL, sql } from 'drizzle-orm'
import type { Role } from '../../shared/roles'
import { createGraphicsDatabase } from '../db/graphicsClient'
import { graphicsJobs } from '../db/graphicsSchema'
import type { AssetFolder } from './assetFolder'
import { OwnersProjects } from './ownersProjects'
import { isPrivateProject, PRIVATE_PROJECTS } from './privateAssets'

/** Who makes and reads jobs: a member (their agents act for them), or a connected app calling with its own token. */
export type JobMaker = { readonly kind: 'member' | 'app'; readonly id: string }

type Caller = { readonly uid: string; readonly app: { readonly id: string } | null }

/** Who asks for jobs and files: the maker they are, and their role, which an agent never has of its person. */
export type JobReader = { readonly maker: JobMaker; readonly role: Role }

export const JobMaker = {
  of: ({ uid, app }: Caller): JobMaker =>
    app === null ? { kind: 'member', id: uid } : { kind: 'app', id: app.id },

  /** The maker as a job's row keeps it. */
  stored: ({ kind, id }: JobMaker): string => `${kind}:${id}`,
} as const

/** A job's project, as SQL text that names its column. */
const PROJECT = 'graphicsJobs.gameId'

const outsideOwnersProjects = sql.raw(OwnersProjects.leftOut(PROJECT))

/**
 * The jobs a caller may read and change: every job of a shared project, their own of a private one, and those of the
 * owner's projects as the studio's owner.
 */
export const jobsOpenTo = ({ maker, role }: JobReader): SQL | undefined =>
  and(
    or(
      notInArray(graphicsJobs.gameId, [...PRIVATE_PROJECTS]),
      eq(graphicsJobs.maker, JobMaker.stored(maker)),
    ),
    role === 'owner' ? undefined : outsideOwnersProjects,
  )

/** Whether a caller may read one job, as `jobsOpenTo` says it of all. */
export const isJobOpenTo = (
  { maker, role }: JobReader,
  job: { readonly gameId: string; readonly maker: string | null },
): boolean =>
  (!isPrivateProject(job.gameId) || job.maker === JobMaker.stored(maker)) &&
  OwnersProjects.areOpenTo(role, job.gameId)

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

/** Whether a caller may read the run `id`: no job that is closed to them goes by that id. */
export const mayReadRun = async (db: D1Database, id: string, reader: JobReader): Promise<boolean> =>
  (await jobsClosedTo(db, [id], reader)).size === 0

/** Which of `ids` are jobs a caller may not read. */
export const jobsClosedTo = async (
  db: D1Database,
  ids: ReadonlyArray<string>,
  reader: JobReader,
): Promise<ReadonlySet<string>> => {
  if (ids.length === 0) return new Set()
  const rows = await createGraphicsDatabase(db)
    .select({ id: graphicsJobs.id, gameId: graphicsJobs.gameId, maker: graphicsJobs.maker })
    .from(graphicsJobs)
    .where(inArray(graphicsJobs.id, [...ids]))
    .all()
  return new Set(rows.filter((row) => !isJobOpenTo(reader, row)).map((row) => row.id))
}

type AssetRequest = {
  readonly env: { readonly STUDIO_DB: D1Database }
  readonly get: {
    (key: 'uid'): string
    (key: 'app'): { readonly id: string } | null
    (key: 'role'): Role
  }
}

/**
 * Whether the caller may read and write an asset's versions: a private project's are its job's maker's, and those of
 * the owner's projects the studio's owner's.
 */
export const mayTouchAsset = async (
  c: AssetRequest,
  { game, name }: AssetFolder,
): Promise<boolean> => {
  if (!OwnersProjects.areOpenTo(c.get('role'), game)) return false
  if (!isPrivateProject(game)) return true
  const job = await makerOfJob(c.env.STUDIO_DB, game, name)
  return job?.maker === JobMaker.stored(JobMaker.of({ uid: c.get('uid'), app: c.get('app') }))
}
