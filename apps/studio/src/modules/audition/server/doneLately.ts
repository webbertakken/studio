// What was last done for the sounds and the music of a game (docs/specs/011-games/games.md, Sounds), for the page of the
// games: which moments were cast or chosen for, the newest first.
import { and, count, desc, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Database } from '../../../server/db/database'
import type { CastingState } from '../../../shared/casting/castingWork'
import { parseStored } from '../../../shared/storedJson'
import type { JudgeSubject } from '../../../shared/types/audioJudge'
import { auditionCasting } from './castings/schema'
import { type GameRow, Games } from './games'
import { auditionMusic, auditionSong, auditionSound, auditionTake } from './schema'
import { storedChoiceOf } from './storedChoice'

type Choice = { readonly names: readonly string[]; readonly settled: boolean; readonly at: Date }
/** A casting that is under way: what it does, or what it waits for. */
type Running = { readonly says: string; readonly since: Date }
type Done = { readonly choice?: Choice; readonly running?: Running; readonly at: Date }

export type DoneMoment = Done & {
  readonly id: string
  readonly name: string
  readonly when: string
  readonly picture: { readonly file: string; readonly alt: string } | null
  readonly made: number
  /** When the game took back what is settled here; null while it did not. */
  readonly takenAt: Date | null
}

const DOES: Readonly<Partial<Record<CastingState, string>>> = {
  writing: 'Claude writes the ideas',
  making: 'Takes are being made',
  hearing: 'A judge listens',
}

/** So many castings of a game are looked at for what was last cast; a moment cast before them has its row by its choice
 *  alone (default). */
const CASTINGS_READ = 40

const castingsOf = (db: Database, gameId: string) =>
  db
    .select({
      moment: auditionCasting.momentId,
      subject: auditionCasting.subject,
      state: auditionCasting.state,
      waits: auditionCasting.waits,
      startedAt: auditionCasting.startedAt,
      endedAt: auditionCasting.endedAt,
    })
    .from(auditionCasting)
    .where(eq(auditionCasting.gameId, gameId))
    .orderBy(desc(auditionCasting.startedAt))
    .limit(CASTINGS_READ)

const later = (one: Date, other: Date | undefined): Date =>
  other === undefined || one > other ? one : other

const doneIn = async (db: Database, gameId: string) => {
  const [castings, sounds, places, songs] = await Promise.all([
    castingsOf(db, gameId),
    db.select().from(auditionSound).where(eq(auditionSound.gameId, gameId)),
    db.select().from(auditionMusic).where(eq(auditionMusic.gameId, gameId)),
    db
      .select({ file: auditionSong.file, title: auditionSong.title })
      .from(auditionSong)
      .where(eq(auditionSong.gameId, gameId)),
  ])
  const titles = new Map(songs.map(({ file, title }) => [file, title]))
  const done = { sound: new Map<string, Done>(), music: new Map<string, Done>() }
  const keep = (subject: JudgeSubject, moment: string, { at, ...what }: Done) => {
    const before = done[subject].get(moment)
    done[subject].set(moment, { ...before, ...what, at: later(at, before?.at) })
  }
  for (const { moment, subject, state, waits, startedAt, endedAt } of castings) {
    const does = DOES[state]
    keep(subject, moment, {
      at: endedAt ?? startedAt,
      ...(endedAt === null && does && { running: { says: waits ?? does, since: startedAt } }),
    })
  }
  for (const row of sounds) {
    const { pool, settled } = storedChoiceOf(row)
    const at = row.changedAt
    keep('sound', row.momentId, {
      at,
      choice: { names: pool.map((one) => one.name), settled, at },
    })
  }
  for (const row of places) {
    const files = z.array(z.string()).parse(parseStored(row.pool))
    const { settled, changedAt: at } = row
    const names = files.map((file) => titles.get(file) ?? 'A song')
    keep('music', row.momentId, { at, choice: { names, settled, at } })
  }
  return done
}

const madeFor = async (db: Database, gameId: string, moment: string, subject: JudgeSubject) => {
  const made = subject === 'sound' ? auditionTake : auditionSong
  const row = await db
    .select({ made: count() })
    .from(made)
    .where(and(eq(made.gameId, gameId), eq(made.momentId, moment)))
    .get()
  return row?.made ?? 0
}

/** The moments of a subject that something was done for, at most `most` of them, and whether there are more. */
const of = async (
  db: Database,
  game: GameRow,
  most: number,
): Promise<
  Readonly<
    Record<JudgeSubject, { readonly moments: readonly DoneMoment[]; readonly more: boolean }>
  >
> => {
  const [done, files] = [await doneIn(db, game.id), Games.filesOf(game)]
  const { pulledAt } = game
  const newest = async (subject: JudgeSubject) => {
    const all = (Games.sheetOf(game)?.moments ?? [])
      .flatMap((moment) => {
        const what = done[subject].get(moment.id)
        return what && moment[subject] !== undefined ? [{ moment, what }] : []
      })
      .toSorted((one, other) => other.what.at.getTime() - one.what.at.getTime())
    const moments = all
      .slice(0, most)
      .map(async ({ moment: { id, name, when, picture }, what }): Promise<DoneMoment> => {
        const file = picture && files[picture.src]
        const isTaken =
          what.choice?.settled === true && pulledAt !== null && pulledAt >= what.choice.at
        return {
          ...what,
          id,
          name,
          when,
          picture: file ? { file, alt: picture.alt } : null,
          made: await madeFor(db, game.id, id, subject),
          takenAt: isTaken ? pulledAt : null,
        }
      })
    return { moments: await Promise.all(moments), more: all.length > most }
  }
  const [sound, music] = await Promise.all([newest('sound'), newest('music')])
  return { sound, music }
}

export const DoneLately = { of } as const
