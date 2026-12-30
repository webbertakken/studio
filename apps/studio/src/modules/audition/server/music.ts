// The songs of a game (docs/specs/010-audition/audition.md, Music): what was made for each place with music, which of
// them the game plays there, and what it takes back once a place is settled.
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import type { Database } from '../../../server/db/database'
import { refuse } from '../../../server/errors'
import {
  type ChosenMusic,
  type NewSong,
  newSong,
  type SettledMusic,
  type Song,
} from '../../../shared/audition/auditionApi'
import { licenceOf } from '../../../shared/audition/licences'
import { Music, type MusicChoice, SONGS_MOST } from '../../../shared/audition/musicChoice'
import type { FiledSong } from '../../../shared/casting/castingWork'
import { parseStored } from '../../../shared/storedJson'
import { auditionMusic, auditionSong } from './schema'
import { takesChoice } from './storedChoice'

type Row = typeof auditionMusic.$inferSelect
type SongRow = typeof auditionSong.$inferSelect
type Statement = BatchItem<'sqlite'>

const choiceOf = ({ pool, settled }: Pick<Row, 'pool' | 'settled'>): MusicChoice =>
  Music.stored.parse({ pool: parseStored(pool), settled })

const songOf = (row: SongRow): Song => ({
  file: row.file,
  title: row.title,
  about: row.about,
  prompt: row.prompt,
  model: row.model,
  seed: row.seed,
  seconds: row.seconds,
  level: row.level,
  shape: newSong.shape.shape.parse(parseStored(row.shape)),
})

const at = (gameId: string, momentId: string) =>
  and(eq(auditionMusic.gameId, gameId), eq(auditionMusic.momentId, momentId))

const songsAt = (gameId: string, momentId: string) =>
  and(eq(auditionSong.gameId, gameId), eq(auditionSong.momentId, momentId))

/** The songs of every place, in the order they were made. */
const songs = (db: Database, gameId: string): Promise<readonly SongRow[]> =>
  db
    .select()
    .from(auditionSong)
    .where(eq(auditionSong.gameId, gameId))
    .orderBy(asc(auditionSong.madeAt), asc(auditionSong.file))

const read = async (db: Database, gameId: string) => {
  const [made, chosen] = await Promise.all([
    songs(db, gameId),
    db.select().from(auditionMusic).where(eq(auditionMusic.gameId, gameId)),
  ])
  const byPlace = Map.groupBy(made, (one) => one.momentId)
  return {
    songs: Object.fromEntries([...byPlace].map(([place, rows]) => [place, rows.map(songOf)])),
    music: Object.fromEntries(
      chosen.map((row): [string, ChosenMusic] => [
        row.momentId,
        { ...choiceOf(row), revision: row.revision },
      ]),
    ),
  }
}

/** The songs that lie at each of these places, in the order they were made. */
const lying = async (
  db: Database,
  gameId: string,
  momentIds: readonly string[],
): Promise<ReadonlyMap<string, readonly FiledSong[]>> => {
  const wanted = new Set(momentIds)
  const made = (await songs(db, gameId)).filter(({ momentId }) => wanted.has(momentId))
  return new Map(
    [...Map.groupBy(made, ({ momentId }) => momentId)].map(([place, rows]) => [
      place,
      rows.map(({ file, title, prompt, seconds }) => ({ file, name: title, prompt, seconds })),
    ]),
  )
}

/** The files of the songs that are in at each of these places, in the order they play. */
const pools = async (
  db: Database,
  gameId: string,
  momentIds: readonly string[],
): Promise<ReadonlyMap<string, readonly string[]>> => {
  const among = sql`${auditionMusic.momentId} IN (SELECT value FROM json_each(${JSON.stringify(momentIds)}))`
  const rows = await db
    .select()
    .from(auditionMusic)
    .where(and(eq(auditionMusic.gameId, gameId), among))
  return new Map(rows.map((row) => [row.momentId, choiceOf(row).pool]))
}

/** Files a song for a place; the same bytes there again only bring what is said of them up to date. */
const add = async (
  db: Database,
  { gameId, madeBy, file }: { readonly gameId: string; readonly madeBy: string; file: string },
  { moment, shape, about, ...song }: NewSong,
  now: Date,
): Promise<void> => {
  const made = { ...song, about: about ?? null, shape: JSON.stringify(shape) }
  await db
    .insert(auditionSong)
    .values({ gameId, momentId: moment, file, madeBy, madeAt: now, ...made })
    .onConflictDoUpdate({
      target: [auditionSong.gameId, auditionSong.momentId, auditionSong.file],
      set: made,
    })
}

/** Keeps a choice made on `revision`; one made on an older one is refused, so that nobody's work is lost. */
const choose = async (
  db: Database,
  { gameId, momentId, changedBy }: { gameId: string; momentId: string; changedBy: string },
  { choice, revision }: { readonly choice: MusicChoice; readonly revision: number },
  now: Date,
): Promise<number> => {
  const made = await db
    .select({ file: auditionSong.file })
    .from(auditionSong)
    .where(songsAt(gameId, momentId))
  const files = new Set(made.map((one) => one.file))
  if (!choice.pool.every((file) => files.has(file)))
    return refuse(400, 'bad_request', 'This place has no such song')
  const kept = {
    pool: JSON.stringify(choice.pool),
    settled: choice.settled,
    revision: revision + 1,
    changedBy,
    changedAt: now,
  }
  const [row] = await db
    .insert(auditionMusic)
    .values({ gameId, momentId, ...kept })
    .onConflictDoUpdate({
      target: [auditionMusic.gameId, auditionMusic.momentId],
      set: kept,
      setWhere: takesChoice(
        auditionMusic.revision,
        revision,
        and(eq(auditionMusic.pool, kept.pool), eq(auditionMusic.settled, kept.settled)),
      ),
    })
    .returning({ revision: auditionMusic.revision })
  return row?.revision ?? refuse(409, 'conflict', 'Somebody chose here since; look again')
}

/** The settled places, each with its songs in the order they play. */
const settled = async (db: Database, gameId: string): Promise<readonly SettledMusic[]> => {
  const [made, rows] = await Promise.all([
    songs(db, gameId),
    db
      .select()
      .from(auditionMusic)
      .where(and(eq(auditionMusic.gameId, gameId), eq(auditionMusic.settled, true)))
      .orderBy(asc(auditionMusic.momentId)),
  ])
  return rows.map((row) => ({
    moment: row.momentId,
    settledAt: row.changedAt.toISOString(),
    songs: choiceOf(row).pool.flatMap((file) => {
      const song = made.find((one) => one.momentId === row.momentId && one.file === file)
      if (song === undefined) return []
      const { shape: _, ...told } = songOf(song)
      return [{ ...told, licence: licenceOf(song.model) }]
    }),
  }))
}

type Carried = {
  readonly renamed: readonly { readonly from: string; readonly to: string }[]
  /** Places that begin with a copy of what others held. */
  readonly copied: readonly { readonly from: readonly string[]; readonly to: string }[]
}

const copySongs = (db: Database, gameId: string, from: string, to: string): Statement =>
  db
    .insert(auditionSong)
    .select(
      db
        .select({
          gameId: auditionSong.gameId,
          momentId: sql<string>`${to}`.as('momentId'),
          file: auditionSong.file,
          title: auditionSong.title,
          about: auditionSong.about,
          prompt: auditionSong.prompt,
          model: auditionSong.model,
          seed: auditionSong.seed,
          seconds: auditionSong.seconds,
          level: auditionSong.level,
          shape: auditionSong.shape,
          madeBy: auditionSong.madeBy,
          madeAt: auditionSong.madeAt,
        })
        .from(auditionSong)
        .where(songsAt(gameId, from)),
    )
    .onConflictDoNothing()

/** The statements that let songs and choices follow their places, to run in one batch with the new sheet. */
const carry = async (
  db: Database,
  gameId: string,
  { renamed, copied }: Carried,
  now: Date,
): Promise<readonly Statement[]> => {
  const sources = [
    ...new Set([...renamed.map(({ from }) => from), ...copied.flatMap(({ from }) => from)]),
  ]
  if (sources.length === 0) return []
  const rows = await db
    .select()
    .from(auditionMusic)
    .where(and(eq(auditionMusic.gameId, gameId), inArray(auditionMusic.momentId, sources)))
  const rowsAt = (momentId: string) => rows.filter((one) => one.momentId === momentId)
  return [
    ...renamed.flatMap(({ from, to }) => [
      copySongs(db, gameId, from, to),
      db.delete(auditionSong).where(songsAt(gameId, from)),
      ...(rowsAt(from).length === 0
        ? []
        : [
            db.delete(auditionMusic).where(at(gameId, to)),
            db.update(auditionMusic).set({ momentId: to }).where(at(gameId, from)),
          ]),
    ]),
    ...copied.flatMap(({ from, to }) => {
      const held = from.flatMap(rowsAt)
      const [first] = held
      const pool = [...new Set(held.flatMap((row) => choiceOf(row).pool))].slice(0, SONGS_MOST)
      const arrived = first && {
        ...first,
        pool: JSON.stringify(pool),
        momentId: to,
        settled: false,
        revision: 1,
        changedAt: now,
      }
      return [
        ...from.map((source) => copySongs(db, gameId, source, to)),
        ...(arrived === undefined
          ? []
          : [
              db
                .insert(auditionMusic)
                .values(arrived)
                .onConflictDoUpdate({
                  target: [auditionMusic.gameId, auditionMusic.momentId],
                  set: arrived,
                }),
            ]),
      ]
    }),
  ]
}

export const Songs = { read, lying, pools, add, choose, settled, carry } as const
