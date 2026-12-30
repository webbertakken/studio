import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, sql } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import type { Database } from '../../../../server/db/database'
import { graphicsJobs } from '../../../../server/db/graphicsSchema'
import { AUDITION_FOLDER, type NewTake } from '../../../../shared/audition/auditionApi'
import { castingResult, CastingVerdict } from '../../../../shared/casting/castingVerdict'
import {
  type CastingState,
  castingWork,
  CastingWork,
  ROOM,
} from '../../../../shared/casting/castingWork'
import { type SoundBrief, soundBrief } from '../../../../shared/casting/soundBrief'
import { parseStored } from '../../../../shared/storedJson'
import { SOUND_MODEL_ID } from '../../../../shared/types/sound'
import { auditionSound, auditionTake } from '../schema'
import { auditionCasting, auditionCastingTake } from './schema'

/**
 * A casting in the database (docs/specs/010-audition/castings.md, Going on by itself). A step takes it, writes and lets
 * go, each in one statement or one batch that holds only while nobody else has it, so that two at once do no harm.
 */

type Row = typeof auditionCasting.$inferSelect
type TakeRow = typeof auditionCastingTake.$inferInsert

export type Casting = Omit<Row, 'brief' | 'work' | 'result'> & {
  readonly brief: SoundBrief
  readonly work: CastingWork
  readonly result: CastingResultOf
}
type CastingResultOf = ReturnType<typeof castingResult.parse>

export const castingOf = (row: Row): Casting => ({
  ...row,
  brief: soundBrief.parse(parseStored(row.brief)),
  work: castingWork.parse(parseStored(row.work)),
  result: castingResult.parse(parseStored(row.result)),
})

/** One step has a casting to itself so long: longer than the writer may take for one question, three tries of it. */
const STEP_MS = 120_000

/** The jobs every other casting has in the queue. */
const TAKEN_BY_OTHERS = sql`((SELECT coalesce(sum(inFlight), 0) FROM auditionCasting AS other
  WHERE other.subject = auditionCasting.subject AND other.inFlight > 0) - auditionCasting.inFlight)`

const isRunning = sql`endedAt IS NULL`

export type NewCasting = {
  readonly id: string
  readonly gameId: string
  readonly momentId: string
  readonly brief: SoundBrief
  readonly startedBy: string
}

/** Begins them all in this order, but for a moment that has one already; answers which began. */
const begin = async (
  db: Database,
  castings: readonly NewCasting[],
  now: Date,
): Promise<ReadonlySet<string>> => {
  const at = now.getTime()
  const [work, result] = [JSON.stringify(CastingWork.none), JSON.stringify(CastingVerdict.none)]
  // Every column, in the order of the table: an insert of a select names none.
  const [first, ...rest] = castings.map(({ id, gameId, momentId, brief, startedBy }, index) =>
    db.insert(auditionCasting).select(sql`SELECT ${id}, ${gameId}, ${momentId}, 'sound', 'writing',
        ${JSON.stringify(brief)}, ${work}, ${result}, NULL, NULL, 1, 0, 0, 0, 0, ${at}, 0, 1, ${startedBy}, ${at + index}, NULL
      WHERE NOT EXISTS (SELECT 1 FROM auditionCasting
        WHERE gameId = ${gameId} AND momentId = ${momentId} AND endedAt IS NULL)`),
  )
  if (first === undefined) return new Set()
  const written = await db.batch([first, ...rest])
  return new Set(castings.flatMap(({ id }, index) => (written[index]?.meta.changes ? [id] : [])))
}

/**
 * Has the casting to itself for one step; null when it has ended, sleeps, waits while the queue is full, or another
 * step has it. That one then looks once more.
 */
const take = async (db: Database, id: string, now: Date): Promise<Casting | null> => {
  const at = now.getTime()
  const [row] = await db
    .update(auditionCasting)
    .set({
      revision: sql`revision + 1`,
      stumbles: sql`stumbles + 1`,
      busyUntil: new Date(at + STEP_MS),
      steppedAt: now,
      again: false,
    })
    .where(
      and(
        eq(auditionCasting.id, id),
        isRunning,
        sql`busyUntil <= ${at} AND wakeAt <= ${at}`,
        sql`(wantsRoom = 0 OR ${TAKEN_BY_OTHERS} < ${ROOM.ofAll})`,
      ),
    )
    .returning()
  if (row !== undefined) return castingOf(row)
  await db
    .update(auditionCasting)
    .set({ again: true })
    .where(and(eq(auditionCasting.id, id), isRunning, sql`busyUntil > ${at} AND again = 0`))
  return null
}

type Taken = Pick<Casting, 'id' | 'revision'>

const whileTaken = ({ id, revision }: Taken) =>
  and(eq(auditionCasting.id, id), eq(auditionCasting.revision, revision), isRunning)

/**
 * Up to `wanted` places in the queue beside the `kept` jobs that are out, as far as all castings leave some; none
 * while an older one waits for a place. Counted in one statement, so that two at once never pass the most.
 */
const reserve = async (
  db: Database,
  casting: Taken,
  { kept, wanted }: { readonly kept: number; readonly wanted: number },
): Promise<number> => {
  const [row] = await db
    .update(auditionCasting)
    .set({
      inFlight: sql`${kept} + max(0, min(${wanted}, ${ROOM.ofAll} - ${kept} - ${TAKEN_BY_OTHERS}))`,
    })
    .where(
      and(
        whileTaken(casting),
        sql`NOT EXISTS (SELECT 1 FROM auditionCasting AS older
          WHERE older.subject = auditionCasting.subject AND older.wantsRoom = 1
            AND (older.startedAt, older.id) < (auditionCasting.startedAt, auditionCasting.id))`,
      ),
    )
    .returning({ inFlight: auditionCasting.inFlight })
  return row === undefined ? 0 : row.inFlight - kept
}

/** What a step changed. */
export type Kept = Pick<Casting, 'state' | 'work' | 'waits' | 'wantsRoom'> & {
  readonly result?: Casting['result'] | undefined
  readonly why?: string | null | undefined
  readonly wakeAt?: Date | undefined
  /** Takes that came in, or were lost. */
  readonly takes?: readonly Omit<TakeRow, 'castingId'>[] | undefined
  /** What the judge said, by take. */
  readonly heard?: ReadonlyMap<string, string> | undefined
  /** What is new on the shortlist, as the page of its game keeps a take. */
  readonly listed?: readonly (Omit<NewTake, 'moment'> & { readonly file: string })[] | undefined
  /** What is no longer on it. */
  readonly dropped?: readonly string[] | undefined
}

const isOver = (state: CastingState): boolean =>
  state === 'done' || state === 'stopped' || state === 'failed'

/**
 * Writes a step, whole or not at all; false when the casting was stopped or taken over meanwhile. Its takes are written
 * before it: written twice they are the same, and of a casting that was stopped nobody lists them.
 */
const keep = async (db: Database, casting: Casting, kept: Kept, now: Date): Promise<boolean> => {
  const { id, gameId, momentId, startedBy } = casting
  const rows = (kept.takes ?? []).map((one) =>
    db
      .insert(auditionCastingTake)
      .values({ castingId: id, ...one })
      .onConflictDoNothing(),
  )
  const heard = [...(kept.heard ?? [])].map(([heardTake, said]) =>
    db
      .update(auditionCastingTake)
      .set({ heard: said })
      .where(and(eq(auditionCastingTake.castingId, id), eq(auditionCastingTake.id, heardTake))),
  )
  const listed = (kept.listed ?? []).map((one) =>
    db
      .insert(auditionTake)
      .values({ gameId, momentId, madeBy: startedBy, madeAt: now, ...one })
      .onConflictDoNothing(),
  )
  const dropped = (kept.dropped ?? []).map((file) =>
    db.delete(auditionTake).where(
      and(
        eq(auditionTake.gameId, gameId),
        eq(auditionTake.momentId, momentId),
        eq(auditionTake.file, file),
        sql`NOT EXISTS (SELECT 1 FROM ${auditionSound} AS chosen WHERE chosen.gameId = ${gameId}
          AND chosen.momentId = ${momentId} AND (instr(chosen.pool, ${file}) OR instr(chosen.more, ${file})))`,
      ),
    ),
  )
  const over = isOver(kept.state)
  const written = db
    .update(auditionCasting)
    .set({
      state: kept.state,
      work: JSON.stringify(kept.work),
      ...(kept.result === undefined ? {} : { result: JSON.stringify(kept.result) }),
      waits: over ? null : kept.waits,
      ...(kept.why === undefined ? {} : { why: kept.why }),
      ...(kept.wakeAt === undefined ? {} : { wakeAt: kept.wakeAt }),
      inFlight: over ? 0 : outOf(kept.work),
      wantsRoom: !over && kept.wantsRoom,
      ...(over ? { endedAt: now } : {}),
    })
    .where(whileTaken(casting))
    .returning({ id: auditionCasting.id })
  const others: readonly BatchItem<'sqlite'>[] = [...rows, ...heard, ...listed, ...dropped]
  const [[isWritten]] = await db.batch([written, ...others])
  return isWritten !== undefined
}

/** How many of its jobs are out. */
const outOf = (work: CastingWork): number => {
  const pass = CastingWork.passOf(work)
  return pass === null ? 0 : pass.making.length + (pass.hearing === null ? 0 : 1)
}

/** Lets go of it, and says whether somebody wanted to step it meanwhile; null when it was taken away or has ended. */
const release = async (
  db: Database,
  casting: Taken,
): Promise<{ readonly again: boolean } | null> => {
  const [row] = await db
    .update(auditionCasting)
    .set({ busyUntil: new Date(0), stumbles: 0 })
    .where(whileTaken(casting))
    .returning({ again: auditionCasting.again })
  return row ?? null
}

/** Ends one that runs, with the reason; answers its jobs that were out, or null when it had ended before. */
const end = async (
  db: Database,
  id: string,
  { state, why }: { readonly state: 'stopped' | 'failed'; readonly why: string },
  now: Date,
): Promise<Casting | null> => {
  const [row] = await db
    .update(auditionCasting)
    .set({
      state,
      why,
      waits: null,
      endedAt: now,
      revision: sql`revision + 1`,
      busyUntil: new Date(0),
      inFlight: 0,
      wantsRoom: false,
    })
    .where(and(eq(auditionCasting.id, id), isRunning))
    .returning()
  return row === undefined ? null : castingOf(row)
}

/** The oldest that waits for a place, while the queue has one. */
const nextInLine = async (db: Database): Promise<string | null> => {
  const [row] = await db.all<{ id: string }>(sql`SELECT id FROM auditionCasting
    WHERE wantsRoom = 1 AND subject = 'sound' AND (SELECT coalesce(sum(inFlight), 0) FROM auditionCasting
      WHERE subject = 'sound' AND inFlight > 0) < ${ROOM.ofAll}
    ORDER BY startedAt, id LIMIT 1`)
  return row?.id ?? null
}

/** Those nobody has stepped since `before`, but for who sleeps or stands in line; the longest left first. */
const leftAlone = async (
  db: Database,
  { before, now, most }: { readonly before: Date; readonly now: Date; readonly most: number },
): Promise<readonly string[]> =>
  (
    await db
      .select({ id: auditionCasting.id })
      .from(auditionCasting)
      .where(
        and(
          isRunning,
          lt(auditionCasting.steppedAt, before),
          lte(auditionCasting.wakeAt, now),
          eq(auditionCasting.wantsRoom, false),
        ),
      )
      .orderBy(asc(auditionCasting.steppedAt))
      .limit(most)
  ).map(({ id }) => id)

const read = async (db: Database, gameId: string, id: string): Promise<Casting | null> => {
  const row = await db
    .select()
    .from(auditionCasting)
    .where(and(eq(auditionCasting.id, id), eq(auditionCasting.gameId, gameId)))
    .get()
  return row === undefined ? null : castingOf(row)
}

/** The longest list of castings of one moment. */
const NEWEST_MOST = 20

/** The castings of a moment, the newest first; or the newest of every moment of the game. */
const newest = async (
  db: Database,
  gameId: string,
  momentId: string | null,
): Promise<readonly Casting[]> => {
  const ofGame = eq(auditionCasting.gameId, gameId)
  const rows = await db
    .select()
    .from(auditionCasting)
    .where(
      momentId === null
        ? inArray(
            auditionCasting.id,
            // SQLite takes the id of the row that holds the greatest time.
            sql`(SELECT id FROM (SELECT id, max(startedAt) FROM auditionCasting WHERE gameId = ${gameId} GROUP BY momentId))`,
          )
        : and(ofGame, eq(auditionCasting.momentId, momentId)),
    )
    .orderBy(desc(auditionCasting.startedAt))
    .limit(momentId === null ? -1 : NEWEST_MOST)
  return rows.map(castingOf)
}

/** The takes of one casting, or of the one pass of it. */
const takes = (db: Database, castingId: string, pass?: number) =>
  db
    .select()
    .from(auditionCastingTake)
    .where(
      and(
        eq(auditionCastingTake.castingId, castingId),
        ...(pass === undefined
          ? []
          : [
              gte(auditionCastingTake.id, String(pass)),
              lt(auditionCastingTake.id, String(pass + 1)),
            ]),
      ),
    )
    .orderBy(asc(auditionCastingTake.id))

/** A take's place on the page of its game: after those that were made before a casting. */
export const FIRST_PLACE = 30

/** Brings a take that was left out to where the page of the game finds it, and answers its file; null without one. */
const rescue = async (
  db: Database,
  { id, gameId, momentId, work, startedBy }: Casting,
  takeId: string,
  now: Date,
): Promise<string | null> => {
  const made = CastingWork.takeOf(work, id, takeId)
  const row = await db
    .select({ file: auditionCastingTake.file })
    .from(auditionCastingTake)
    .where(and(eq(auditionCastingTake.castingId, id), eq(auditionCastingTake.id, takeId)))
    .get()
  if (made === null || !row?.file) return null
  const { file } = row
  const { name, prompt, seed } = made
  await db
    .insert(auditionTake)
    .values({
      gameId,
      momentId,
      file,
      place: FIRST_PLACE,
      name,
      prompt,
      seed,
      model: SOUND_MODEL_ID,
      madeBy: startedBy,
      madeAt: now,
    })
    .onConflictDoNothing()
  return file
}

/** The castings of a game that run, the newest first. */
const running = (db: Database, gameId: string) =>
  db
    .select({ id: auditionCasting.id, momentId: auditionCasting.momentId })
    .from(auditionCasting)
    .where(and(eq(auditionCasting.gameId, gameId), isNull(auditionCasting.endedAt)))
    .orderBy(desc(auditionCasting.startedAt))

/** Takes jobs of castings out of the queue; one that a machine is at goes on, and nobody listens to it. */
const cancelJobs = async (db: Database, ids: readonly string[], why: string, now: Date) => {
  if (ids.length === 0) return
  const at = now.toISOString()
  await db
    .update(graphicsJobs)
    .set({
      status: 'failed',
      lastError: why,
      retryAt: null,
      updatedAt: at,
      resolvedAt: at,
      resolvedBy: 'casting',
      resolution: why,
    })
    .where(
      and(
        eq(graphicsJobs.gameId, AUDITION_FOLDER),
        inArray(graphicsJobs.id, [...ids]),
        inArray(graphicsJobs.status, ['pending', 'queued']),
      ),
    )
}

/** Clears jobs that are done and whose results stand with their casting: the queue's pages read every job there is. */
const clearJobs = async (db: Database, ids: readonly string[]): Promise<void> => {
  if (ids.length === 0) return
  await db
    .delete(graphicsJobs)
    .where(
      and(
        eq(graphicsJobs.gameId, AUDITION_FOLDER),
        inArray(graphicsJobs.id, [...ids]),
        eq(graphicsJobs.status, 'done'),
      ),
    )
}

/** How the jobs that are out stand in the queue. */
const jobs = async (db: Database, ids: readonly string[]) =>
  ids.length === 0
    ? []
    : db
        .select({
          id: graphicsJobs.id,
          status: graphicsJobs.status,
          attempts: graphicsJobs.attempts,
          lastError: graphicsJobs.lastError,
          resultExt: graphicsJobs.resultExt,
          queuedAt: graphicsJobs.queuedAt,
        })
        .from(graphicsJobs)
        .where(and(eq(graphicsJobs.gameId, AUDITION_FOLDER), inArray(graphicsJobs.id, [...ids])))

export const CastingStore = {
  begin,
  take,
  reserve,
  keep,
  release,
  end,
  nextInLine,
  leftAlone,
  read,
  newest,
  takes,
  running,
  rescue,
  cancelJobs,
  clearJobs,
  jobs,
} as const
