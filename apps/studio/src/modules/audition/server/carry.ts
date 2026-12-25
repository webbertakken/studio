// What a push does to what was chosen (docs/specs/010-audition/audition.md, The push): it follows its moment to a new
// name, into both halves of a split and into a joined one; what is gone stays where it was, set aside.
import { and, eq, inArray, sql } from 'drizzle-orm'
import type { Database } from '../../../server/db/database'
import type { CueSheetChange } from '../../../shared/audition/cueSheetChange'
import { auditionSound, auditionTake } from './schema'
import { storedChoiceOf } from './storedChoice'

type Moments = CueSheetChange['moments']
type SoundRow = typeof auditionSound.$inferSelect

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
    more: JSON.stringify(apart(choices.flatMap((one) => one.more)).slice(0, PLACES)),
  }
}

/** The statements that let `gameId`'s takes and choices follow its moments, to run in one batch with the new sheet. */
export const carry = async (
  db: Database,
  gameId: string,
  { renamed, split, joined }: Moments,
  now: Date,
) => {
  const copies = [
    ...split.flatMap(({ from, into }) => into.map((to) => ({ from: [from], to }))),
    ...joined.map(({ from, into }) => ({ from: [...from], to: into })),
  ]
  const sources = [...new Set(copies.flatMap((one) => one.from))]
  const chosen =
    sources.length === 0
      ? []
      : await db
          .select()
          .from(auditionSound)
          .where(and(eq(auditionSound.gameId, gameId), inArray(auditionSound.momentId, sources)))
  const moved = renamed.flatMap(({ from, to }) =>
    [auditionTake, auditionSound].map((table) =>
      db.run(
        sql`UPDATE OR IGNORE ${table} SET momentId = ${to} WHERE gameId = ${gameId} AND momentId = ${from}`,
      ),
    ),
  )
  const copied = copies.flatMap(({ from, to }) => {
    const rows = from.flatMap((id) => chosen.filter((one) => one.momentId === id))
    const [first] = rows
    return [
      ...from.map((source, index) =>
        db.run(sql`INSERT OR IGNORE INTO auditionTake
          SELECT gameId, ${to}, file, place + ${index * PLACES}, name, prompt, model, seed, madeBy, madeAt
          FROM auditionTake WHERE gameId = ${gameId} AND momentId = ${source}`),
      ),
      ...(first === undefined
        ? []
        : [
            db
              .insert(auditionSound)
              .values({
                ...first,
                ...joinedOf(rows),
                momentId: to,
                settled: false,
                revision: 1,
                changedAt: now,
              })
              .onConflictDoNothing(),
          ]),
    ]
  })
  return [...moved, ...copied]
}
