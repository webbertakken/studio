// What an item hands to its game (docs/specs/011-games/games.md, The stock and the bell): kept apart from the item, so
// that neither is read for the sake of the other.
import { and, eq, sql } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import type { Database } from '../../../server/db/database'
import { type Parcels as HandedOut, parcels, type SentItem } from '../../../shared/games/gamesApi'
import { sha256Hex } from '../../../shared/kernel'
import { parseStored } from '../../../shared/storedJson'
import { gameParcel } from './schema'

export type LineOf = { readonly gameId: string; readonly line: string }

const among = ({ gameId, line }: LineOf, items: readonly string[]) =>
  and(
    eq(gameParcel.gameId, gameId),
    eq(gameParcel.line, line),
    sql`${gameParcel.item} IN (SELECT value FROM json_each(${JSON.stringify(items)}))`,
  )

/** A parcel as it is kept, with the mark that its content gives it. */
const pack = async ({ id, parcel }: SentItem) => {
  if (!parcel) return []
  const packed = JSON.stringify(parcel)
  return [{ item: id, mark: await sha256Hex(packed), parcel: packed }]
}

/** The writes that leave every parcel as it was sent: kept under its mark, or no more. */
const writes = async (
  db: Database,
  of: LineOf,
  { items, gone }: { readonly items: readonly SentItem[]; readonly gone: readonly string[] },
): Promise<readonly BatchItem<'sqlite'>[]> => {
  const packed = (await Promise.all(items.map(pack))).flat()
  const without = items.flatMap(({ id, parcel }) => (parcel ? [] : [id]))
  return [
    db.delete(gameParcel).where(among(of, [...without, ...gone])),
    ...packed.map(({ item, ...kept }) =>
      db
        .insert(gameParcel)
        .values({ ...of, item, ...kept })
        .onConflictDoUpdate({
          target: [gameParcel.gameId, gameParcel.line, gameParcel.item],
          set: kept,
        }),
    ),
  ]
}

/** The parcels of these items; one that is no more is left out. */
const handOut = async (db: Database, of: LineOf, items: readonly string[]): Promise<HandedOut> => {
  const rows = await db.select().from(gameParcel).where(among(of, items))
  return parcels.parse({
    parcels: rows.map(({ item, mark, parcel }) => ({ item, mark, parcel: parseStored(parcel) })),
  })
}

export const Parcels = { writes, handOut } as const
