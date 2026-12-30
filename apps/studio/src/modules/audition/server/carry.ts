// What a push does to what was chosen (docs/specs/010-audition/audition.md, The push): it follows its moment to a new
// name, into both halves of a split and into a joined one; what is gone stays where it was, set aside.
import { and, eq, inArray, notInArray, sql } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import type { Database } from '../../../server/db/database'
import type { CueSheetChange } from '../../../shared/audition/cueSheetChange'
import { Steering } from './castings/steering'
import { Songs } from './music'
import { auditionSound, auditionTake } from './schema'
import { Scripts } from './scripts'
import { storedChoiceOf } from './storedChoice'

type Moments = CueSheetChange['moments']
type SoundRow = typeof auditionSound.$inferSelect
type Statement = BatchItem<'sqlite'>

/** Each takes the whole of its three rows of ten. */
const PLACES = 30

/** One id for a sound that two joined moments both had. */
const apart = <Sound extends { readonly id: string }>(sounds: readonly Sound[]): Sound[] => [
  ...new Map(sounds.map((one) => [one.id, one])).values(),
]

const joinedOf = (rows: readonly SoundRow[]): Pick<SoundRow, 'pool' | 'more'> => {
  const choices = rows.map(storedChoiceOf)
  return {
    pool: JSON.stringify(apart(choices.flatMap((one) => one.pool))),
    more: JSON.stringify(apart(choices.flatMap((one) => one.more))),
  }
}

const takesAt = (gameId: string, momentId: string) =>
  and(eq(auditionTake.gameId, gameId), eq(auditionTake.momentId, momentId))

const soundAt = (gameId: string, momentId: string) =>
  and(eq(auditionSound.gameId, gameId), eq(auditionSound.momentId, momentId))

/** The takes of `from` at `to` as well, `offset` places further on; a sound that stands there already stays once. */
const copyTakes = (
  db: Database,
  gameId: string,
  { from, to, offset }: { readonly from: string; readonly to: string; readonly offset: number },
): Statement =>
  db
    .insert(auditionTake)
    .select(
      db
        .select({
          gameId: auditionTake.gameId,
          momentId: sql<string>`${to}`.as('momentId'),
          file: auditionTake.file,
          place: sql<number>`${auditionTake.place} + ${offset}`.as('place'),
          name: auditionTake.name,
          prompt: auditionTake.prompt,
          model: auditionTake.model,
          seed: auditionTake.seed,
          madeBy: auditionTake.madeBy,
          madeAt: auditionTake.madeAt,
        })
        .from(auditionTake)
        .where(takesAt(gameId, from)),
    )
    .onConflictDoNothing()

/** A choice that was set aside under the new name long ago gives way to the one that arrives. */
const rename = (
  db: Database,
  gameId: string,
  { from, to }: Moments['renamed'][number],
  isChosen: boolean,
): readonly Statement[] => {
  const heldThere = db
    .select({ file: auditionTake.file })
    .from(auditionTake)
    .where(takesAt(gameId, to))
  return [
    db
      .update(auditionTake)
      .set({ momentId: to })
      .where(and(takesAt(gameId, from), notInArray(auditionTake.file, heldThere))),
    db.delete(auditionTake).where(takesAt(gameId, from)),
    ...(isChosen
      ? [
          db.delete(auditionSound).where(soundAt(gameId, to)),
          db.update(auditionSound).set({ momentId: to }).where(soundAt(gameId, from)),
        ]
      : []),
  ]
}

/** The statements that let `gameId`'s takes and choices follow its moments, to run in one batch with the new sheet. */
export const carry = async (
  db: Database,
  gameId: string,
  { renamed, split, joined }: Moments,
  now: Date,
): Promise<readonly Statement[]> => {
  const copies = [
    ...split.flatMap(({ from, into }) => into.map((to) => ({ from: [from], to }))),
    ...joined.map(({ from, into }) => ({ from: [...from], to: into })),
  ]
  const sources = [
    ...new Set([...renamed.map(({ from }) => from), ...copies.flatMap(({ from }) => from)]),
  ]
  if (sources.length === 0) return []
  const scripts = await Scripts.carry(db, gameId, { renamed, copied: copies }, now)
  const music = await Songs.carry(db, gameId, { renamed, copied: copies }, now)
  const chosen = await db
    .select()
    .from(auditionSound)
    .where(and(eq(auditionSound.gameId, gameId), inArray(auditionSound.momentId, sources)))
  const chosenAt = (id: string) => chosen.filter((one) => one.momentId === id)
  return [
    ...scripts,
    ...music,
    ...split.flatMap(({ from, into }) =>
      into.slice(1).map((to) => Steering.share(db, gameId, from, to)),
    ),
    // A casting and what was refused follow into the first half of a split: neither can stand in both.
    ...Steering.follow(
      db,
      gameId,
      Object.fromEntries<string>([
        ...copies.toReversed().flatMap(({ from, to }) => from.map((one) => [one, to] as const)),
        ...renamed.map(({ from, to }) => [from, to] as const),
      ]),
    ),
    ...renamed.flatMap((one) => rename(db, gameId, one, chosenAt(one.from).length > 0)),
    ...copies.flatMap(({ from, to }) => {
      const rows = from.flatMap(chosenAt)
      const [first] = rows
      const arrived = first && {
        ...first,
        ...joinedOf(rows),
        momentId: to,
        settled: false,
        revision: 1,
        changedAt: now,
      }
      return [
        ...from.map((source, index) =>
          copyTakes(db, gameId, { from: source, to, offset: index * PLACES }),
        ),
        ...(arrived
          ? [
              db
                .insert(auditionSound)
                .values(arrived)
                .onConflictDoUpdate({
                  target: [auditionSound.gameId, auditionSound.momentId],
                  set: arrived,
                }),
            ]
          : []),
      ]
    }),
  ]
}
