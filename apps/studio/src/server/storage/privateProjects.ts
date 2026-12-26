/**
 * Whose a private project's jobs and files are (public-api.md, Private projects): their maker's alone. A job keeps
 * its maker, so does a call to a hosted provider, and a file is its job's or its call's. The owner's projects (`OwnersProjects`) are the studio's owner's instead.
 */
import { and, eq, inArray, notInArray, or, type SQL, sql } from 'drizzle-orm'
import type { Role } from '../../shared/roles'
import { createGraphicsDatabase } from '../db/graphicsClient'
import { graphicsJobs } from '../db/graphicsSchema'
import { retryableD1 } from '../db/withD1Retry'
import type { AssetFolder } from './assetFolder'
import { OwnersProjects } from './ownersProjects'
import { isPrivateProject, PRIVATE_PROJECTS } from './privateAssets'

/** Who makes and reads jobs: a member (their agents act for them), or a connected app calling with its own token. */
export type JobMaker = { readonly kind: 'member' | 'app'; readonly id: string }

type Caller = { readonly uid: string; readonly app: { readonly id: string } | null }

/** Who asks for jobs and files: the maker they are, and their role, which an agent never has of its person. */
export type JobReader = { readonly maker: JobMaker; readonly role: Role }

/** A request behind the studio's auth, as far as it says who asks. */
type SignedRequest = {
  readonly get: {
    (key: 'uid'): string
    (key: 'app'): { readonly id: string } | null
    (key: 'role'): Role
  }
}

type AssetRequest = SignedRequest & { readonly env: { readonly STUDIO_DB: D1Database } }

export const JobMaker = {
  of: ({ uid, app }: Caller): JobMaker =>
    app === null ? { kind: 'member', id: uid } : { kind: 'app', id: app.id },

  /** The maker as a job's row keeps it. */
  stored: ({ kind, id }: JobMaker): string => `${kind}:${id}`,
} as const

/** Who asks for jobs and files with `c`. */
export const jobReaderOf = (c: SignedRequest): JobReader => ({
  maker: JobMaker.of({ uid: c.get('uid'), app: c.get('app') }),
  role: c.get('role'),
})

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

/** What a run keeps of whose it is; a row without a maker is nobody's known. */
type KeptRun = { readonly gameId: string; readonly maker: string | null }

/** Everything that runs or ran under `id`: a job of the studio's own queue, a call to a hosted provider, or both. */
const runsNamed = async (db: D1Database, id: string): Promise<ReadonlyArray<KeptRun>> => {
  const { results } = await retryableD1(db)
    .prepare(
      `SELECT gameId, maker FROM graphicsJobs WHERE id = ?1
       UNION ALL SELECT gameId, maker FROM studioHostedCalls WHERE id = ?1`,
    )
    .bind(id)
    .all<KeptRun>()
  return results
}

/** The makers of what `project` holds under `id`, wherever it ran. */
const makersOf = async (db: D1Database, project: string, id: string) =>
  (await runsNamed(db, id)).filter((run) => run.gameId === project).map((run) => run.maker)

/** Whether `maker` may queue `project`/`id`: anything in a shared project, else a new id or a run of their own. */
export const mayQueue = async (
  db: D1Database,
  { project, id }: { readonly project: string; readonly id: string },
  maker: JobMaker,
): Promise<boolean> => {
  if (!isPrivateProject(project)) return true
  const mine = JobMaker.stored(maker)
  return (await makersOf(db, project, id)).every((kept) => kept === mine)
}

/** Whether a caller may read the run `id`: nothing that is closed to them goes by that id, wherever it ran. */
export const mayReadRun = async (db: D1Database, id: string, reader: JobReader): Promise<boolean> =>
  (await runsNamed(db, id)).every((run) => isJobOpenTo(reader, run))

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

/**
 * Whether the caller may read and write an asset's versions: a private project's are its run's maker's, and those of
 * the owner's projects the studio's owner's.
 */
export const mayTouchAsset = async (
  c: AssetRequest,
  { game, name }: AssetFolder,
): Promise<boolean> => {
  if (!OwnersProjects.areOpenTo(c.get('role'), game)) return false
  if (!isPrivateProject(game)) return true
  const mine = JobMaker.stored(jobReaderOf(c).maker)
  const makers = await makersOf(c.env.STUDIO_DB, game, name)
  return makers.length > 0 && makers.every((maker) => maker === mine)
}
