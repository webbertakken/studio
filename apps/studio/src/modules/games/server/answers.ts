// What a game asks of a person, and what was answered (docs/specs/011-games/games.md, Questions). An answer is no errand:
// it stands from the moment it is said, and the game reads it in its stock.
import { and, asc, desc, eq, isNotNull, sql } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import type { Database } from '../../../server/db/database'
import type { Answered, Asks, Stock } from '../../../shared/games/gamesApi'
import { onwardFrom } from './onward'
import { isOwnersOwn } from './ownersOwn'
import type { LineOf } from './parcels'
import { gameItem, gameWord } from './schema'

type Answer = NonNullable<Stock['items'][number]['answer']>

/** The answers that stand on a line, by item: the owner's own before one that came in at the same moment. */
const ofLine = async (
  db: Database,
  { gameId, line }: LineOf,
): Promise<ReadonlyMap<string, Answer>> => {
  const rows = await db
    .select({
      item: gameWord.item,
      yes: gameWord.yes,
      at: gameWord.saidAt,
      byOwner: isOwnersOwn.mapWith(Boolean),
    })
    .from(gameWord)
    .where(
      and(
        eq(gameWord.gameId, gameId),
        eq(gameWord.line, line),
        eq(gameWord.kind, 'answer'),
        sql`${gameWord.state} <> 'withdrawn'`,
      ),
    )
    .orderBy(asc(isOwnersOwn), asc(gameWord.saidAt))
  return new Map(
    rows.map(({ item, yes, at, byOwner }) => [
      item,
      { yes: yes === true, at: at.toISOString(), byOwner },
    ]),
  )
}

type Asking = { readonly item: string; readonly answered: Answered }

/** Every item of a line that asks something, the newest first, with how it was answered. */
const asking = async (db: Database, of: LineOf): Promise<readonly Asking[]> => {
  const rows = await db
    .select({ item: gameItem.item })
    .from(gameItem)
    .where(
      and(eq(gameItem.gameId, of.gameId), eq(gameItem.line, of.line), isNotNull(gameItem.asks)),
    )
    .orderBy(desc(gameItem.at), asc(gameItem.item))
  if (rows.length === 0) return []
  const answers = await ofLine(db, of)
  return rows.map(({ item }) => {
    const answer = answers.get(item)
    return { item, answered: answer === undefined ? 'not' : answer.yes ? 'yes' : 'no' }
  })
}

/** How many of a line were answered, and how; null for a line that asks nothing. */
const count = async (db: Database, of: LineOf): Promise<Asks | null> => {
  const all = await asking(db, of)
  if (all.length === 0) return null
  const so = (how: Answered) => all.filter(({ answered }) => answered === how).length
  return { waits: so('not'), yes: so('yes'), no: so('no') }
}

/** The one after `after` that was answered so, on through the older ones and round again. */
const next = async (
  db: Database,
  of: LineOf,
  after: string | null,
  answered: Answered,
): Promise<string | null> =>
  onwardFrom(await asking(db, of), after, (one) => one.answered === answered)?.item ?? null

/** The write that ends the answers of items that go, or of a whole line: one that comes back is asked anew. */
const endedWith = (
  db: Database,
  { gameId, line }: LineOf,
  gone: readonly string[] | 'all',
  now: Date,
): BatchItem<'sqlite'> =>
  db
    .update(gameWord)
    .set({ state: 'withdrawn', endedAt: now })
    .where(
      and(
        eq(gameWord.gameId, gameId),
        eq(gameWord.line, line),
        eq(gameWord.kind, 'answer'),
        eq(gameWord.state, 'plays'),
        gone === 'all'
          ? undefined
          : sql`${gameWord.item} IN (SELECT value FROM json_each(${JSON.stringify(gone)}))`,
      ),
    )

export const Answers = { ofLine, count, next, endedWith } as const
