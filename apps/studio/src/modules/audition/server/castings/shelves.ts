import { and, eq, sql } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core'
import type { Database } from '../../../../server/db/database'
import { CastingWords } from '../../../../shared/casting/castingApi'
import type { OrderedTake } from '../../../../shared/casting/castingWork'
import type { JudgeSubject, MeasuredTake } from '../../../../shared/types/audioJudge'
import { MUSIC_MODEL_ID } from '../../../../shared/types/music'
import { SOUND_MODEL_ID } from '../../../../shared/types/sound'
import { Songs } from '../music'
import { auditionMusic, auditionSong, auditionSound, auditionTake } from '../schema'
import { storedChoiceOf } from '../storedChoice'

/**
 * Where the page of a game finds what a casting has for it (docs/specs/010-audition/castings.md): the sounds of a
 * moment, or the songs of a place. What a person chose there never goes with the shortlist it came from.
 */

type Place = { readonly gameId: string; readonly momentId: string }

export type ShelvedTake = OrderedTake & {
  readonly file: string
  /** Its place in the shortlist, from 0. */
  readonly index: number
  readonly seconds: number | null
  readonly measured: MeasuredTake | null
}

/** Its file, and what a brief calls it. */
export type ChosenTake = { readonly file: string; readonly name: string }

type Shelf = {
  /** What a person chose at each of these moments. */
  readonly chosen: (
    db: Database,
    gameId: string,
    momentIds: readonly string[],
  ) => Promise<ReadonlyMap<string, readonly ChosenTake[]>>
  readonly put: (
    db: Database,
    place: Place & { readonly startedBy: string },
    takes: readonly ShelvedTake[],
    now: Date,
  ) => readonly BatchItem<'sqlite'>[]
  readonly takeAway: (
    db: Database,
    place: Place,
    files: readonly string[],
  ) => readonly BatchItem<'sqlite'>[]
}

const among = (momentId: SQLiteColumn, momentIds: readonly string[]) =>
  sql`${momentId} IN (SELECT value FROM json_each(${JSON.stringify(momentIds)}))`

/** A sound's place on the page of its game: after those that were made before a casting. */
const FIRST_PLACE = 30

const sounds: Shelf = {
  chosen: async (db, gameId, momentIds) => {
    const rows = await db
      .select()
      .from(auditionSound)
      .where(and(eq(auditionSound.gameId, gameId), among(auditionSound.momentId, momentIds)))
    return new Map(
      rows.map((row) => [
        row.momentId,
        storedChoiceOf(row).pool.map(({ take, name }) => ({ file: take, name })),
      ]),
    )
  },
  put: (db, { gameId, momentId, startedBy }, takes, now) =>
    takes.map(({ file, index, name, prompt, seed }) =>
      db
        .insert(auditionTake)
        .values({
          gameId,
          momentId,
          file,
          place: FIRST_PLACE + index,
          name,
          prompt,
          seed,
          model: SOUND_MODEL_ID,
          madeBy: startedBy,
          madeAt: now,
        })
        .onConflictDoNothing(),
    ),
  takeAway: (db, { gameId, momentId }, files) =>
    files.map((file) =>
      db.delete(auditionTake).where(
        and(
          eq(auditionTake.gameId, gameId),
          eq(auditionTake.momentId, momentId),
          eq(auditionTake.file, file),
          sql`NOT EXISTS (SELECT 1 FROM ${auditionSound} AS chosen WHERE chosen.gameId = ${gameId}
          AND chosen.momentId = ${momentId} AND (instr(chosen.pool, ${file}) OR instr(chosen.more, ${file})))`,
        ),
      ),
    ),
}

/** The song model levels every song at this, in LUFS: what a song has that nobody measured. */
const LEVELLED = -16
/** What the page reads of a song at least: a person may bring back one that the gate turned away. */
const SOFTEST = -70
const SHORTEST = 5
/** A song nobody measured is drawn flat. */
const FLAT: readonly number[] = Array.from({ length: 200 }, () => 50)

const songs: Shelf = {
  chosen: async (db, gameId, momentIds) => {
    const pools = await Songs.pools(db, gameId, momentIds)
    if (pools.size === 0) return new Map()
    const made = await db
      .select({
        momentId: auditionSong.momentId,
        file: auditionSong.file,
        title: auditionSong.title,
        about: auditionSong.about,
      })
      .from(auditionSong)
      .where(and(eq(auditionSong.gameId, gameId), among(auditionSong.momentId, [...pools.keys()])))
    const nameOf = (momentId: string, file: string): readonly ChosenTake[] =>
      made
        .filter((one) => one.momentId === momentId && one.file === file)
        .map(({ title, about }) => ({
          file,
          name: about === null ? title : `${title} (${about})`,
        }))
    return new Map(
      [...pools].map(([momentId, pool]) => [
        momentId,
        pool.flatMap((file) => nameOf(momentId, file)),
      ]),
    )
  },
  put: (db, { gameId, momentId, startedBy }, takes, now) =>
    takes.map(({ file, index, name, prompt, seed, seconds, measured }) =>
      db
        .insert(auditionSong)
        .values({
          gameId,
          momentId,
          file,
          title: name,
          about: CastingWords.about(measured),
          prompt,
          model: MUSIC_MODEL_ID,
          seed,
          seconds: Math.max(SHORTEST, measured?.seconds ?? seconds ?? 0),
          level: Math.max(SOFTEST, measured?.loudness ?? LEVELLED),
          shape: JSON.stringify(measured?.music?.shape ?? FLAT),
          madeBy: startedBy,
          // The page shows the songs of a place in the order of their time.
          madeAt: new Date(now.getTime() + index),
        })
        .onConflictDoNothing(),
    ),
  takeAway: (db, { gameId, momentId }, files) =>
    files.map((file) =>
      db.delete(auditionSong).where(
        and(
          eq(auditionSong.gameId, gameId),
          eq(auditionSong.momentId, momentId),
          eq(auditionSong.file, file),
          sql`NOT EXISTS (SELECT 1 FROM ${auditionMusic} AS chosen WHERE chosen.gameId = ${gameId}
          AND chosen.momentId = ${momentId} AND instr(chosen.pool, ${file}))`,
        ),
      ),
    ),
}

const SHELVES: Readonly<Record<JudgeSubject, Shelf>> = { sound: sounds, music: songs }

export const shelfOf = (subject: JudgeSubject): Shelf => SHELVES[subject]
