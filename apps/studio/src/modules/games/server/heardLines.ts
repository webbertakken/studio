// A game's sounds and music as rows beside its other lines (docs/specs/011-games/games.md, Sounds): read from Audition,
// which keeps them, for whoever may open the game there.
import { and, count, desc, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Caller } from '../../../server/caller'
import type { Database } from '../../../server/db/database'
import type { Moment } from '../../../shared/audition/cueSheet'
import type { CastingState } from '../../../shared/casting/castingWork'
import type { Item, Result, ShownLine, Standing } from '../../../shared/games/gamesApi'
import { parseStored } from '../../../shared/storedJson'
import type { JudgeSubject } from '../../../shared/types/audioJudge'
import { auditionCasting } from '../../audition/server/castings/schema'
import { type GameRow as HeardGame, Games as Audition } from '../../audition/server/games'
import {
  auditionMusic,
  auditionSong,
  auditionSound,
  auditionTake,
} from '../../audition/server/schema'
import { storedChoiceOf } from '../../audition/server/storedChoice'

const STOPS: ShownLine['stops'] = [
  { id: 'moment', name: 'The moment' },
  { id: 'takes', name: 'Takes' },
  { id: 'chosen', name: 'Chosen' },
  { id: 'taken', name: 'Taken by the game' },
]

const NAMES = { sound: 'Sounds', music: 'Music' } as const satisfies Record<JudgeSubject, string>

/** What Audition may be asked to do there, as the games' pages have it. */
const MAY = { listens: 'looks', chooses: 'steers', owns: 'owns' } as const satisfies Record<
  string,
  Standing
>

const DOES: Readonly<Partial<Record<CastingState, string>>> = {
  writing: 'Claude writes the ideas',
  making: 'Takes are being made',
  hearing: 'A judge listens',
}

type Choice = { readonly names: readonly string[]; readonly settled: boolean; readonly at: Date }
type Running = { readonly says: string; readonly since: Date }
type Told = { choice?: Choice; running?: Running; at: Date }

/** So many castings of a game are looked at for what was last cast; the older ones say nothing new (default). */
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

/** What was last done at each moment, by its subject. */
const toldOf = async (db: Database, gameId: string) => {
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
  const told = { sound: new Map<string, Told>(), music: new Map<string, Told>() }
  const keep = (subject: JudgeSubject, moment: string, { at, ...what }: Told) => {
    const before = told[subject].get(moment)
    told[subject].set(moment, { ...before, ...what, at: later(at, before?.at) })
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
    const names = pool.map((one) => one.name)
    keep('sound', row.momentId, {
      at: row.changedAt,
      choice: { names, settled, at: row.changedAt },
    })
  }
  for (const row of places) {
    const files = z.array(z.string()).parse(parseStored(row.pool))
    const names = files.map((file) => titles.get(file) ?? 'A song')
    const { settled, changedAt: at } = row
    keep('music', row.momentId, { at, choice: { names, settled, at } })
  }
  return told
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

const cut = (words: string, most: number): string =>
  words.length > most ? `${words.slice(0, most - 1).trimEnd()}…` : words

const takesOf = (made: number, running: Running | undefined): Result | null =>
  made === 0 && !running
    ? null
    : {
        stop: 'takes',
        words: made === 0 ? 'None yet' : `${made} ${made === 1 ? 'take' : 'takes'}`,
        ...(running && {
          now: { says: cut(running.says, 80), since: running.since.toISOString() },
        }),
      }

const chosenOf = ({ names, settled, at }: Choice): Result => ({
  stop: 'chosen',
  words: cut(names.join(', '), 200),
  at: at.toISOString(),
  ...(!settled && { note: 'not settled yet' }),
})

/** The row of one moment: what is heard there, what was made for it, what was chosen, and whether the game has it. */
const itemOf = async (
  db: Database,
  game: HeardGame,
  { id, name, when, picture }: Moment,
  subject: JudgeSubject,
  { choice, running, at }: Told,
): Promise<Item> => {
  const file = picture && Audition.filesOf(game)[picture.src]
  const takes = takesOf(await madeFor(db, game.id, id, subject), running)
  const { pulledAt } = game
  const isTaken = choice?.settled === true && pulledAt !== null && pulledAt >= choice.at
  return {
    id,
    line: subject,
    name: cut(name, 120),
    at: at.toISOString(),
    said: [],
    results: [
      file
        ? { stop: 'moment', pictures: [{ file, alt: cut(picture.alt, 200) }] }
        : { stop: 'moment', words: cut(when, 200) },
      ...(takes ? [takes] : []),
      ...(choice && choice.names.length > 0 ? [chosenOf(choice)] : []),
      ...(isTaken ? [{ stop: 'taken', words: 'The game has it', at: pulledAt.toISOString() }] : []),
    ],
  }
}

export type HeardCard = {
  readonly id: string
  readonly name: string
  readonly sheet: string | null
  readonly may: Standing
  readonly lines: readonly ShownLine[]
}

const linesOf = async (
  db: Database,
  game: HeardGame,
  most: number,
): Promise<readonly ShownLine[]> => {
  const sheet = Audition.sheetOf(game)
  if (sheet === null) return []
  const told = await toldOf(db, game.id)
  const lines = (['sound', 'music'] as const).map(async (subject) => {
    const newest = sheet.moments
      .flatMap((moment) => {
        const what = told[subject].get(moment.id)
        return what && moment[subject] !== undefined ? [{ moment, what }] : []
      })
      .toSorted((one, other) => other.what.at.getTime() - one.what.at.getTime())
    const items = newest
      .slice(0, most)
      .map(({ moment, what }) => itemOf(db, game, moment, subject, what))
    return {
      id: subject,
      name: NAMES[subject],
      stops: STOPS,
      items: await Promise.all(items),
      older: null,
      audition: { game: game.id, more: newest.length > most },
    }
  })
  return (await Promise.all(lines)).filter((line) => line.items.length > 0)
}

/** The games that `caller` may open in Audition, each with what was last done for its sounds and its music. */
export const heardCards = async (
  db: Database,
  caller: Caller,
  { most, only }: { readonly most: number; readonly only?: (game: HeardGame) => boolean },
): Promise<readonly HeardCard[]> => {
  const games = await Audition.seen(db, caller)
  return Promise.all(
    games
      .filter(({ row }) => only?.(row) ?? true)
      .map(async ({ row, may }) => ({
        id: row.id,
        name: row.name,
        sheet: row.sheetId,
        may: MAY[may],
        lines: await linesOf(db, row, most),
      })),
  )
}
