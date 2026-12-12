import { and, count, desc, eq, inArray } from 'drizzle-orm'
import type { PlayerUid } from '../../shared/kernel'
import type { StudioDatabase } from '../db/studioClient'
import { studioFavourites } from '../db/studioSchema'
/**
 * Drizzle query helpers for the studioFavourites table.
 */

type BulkFavouriteState = {
  readonly isFavourited: boolean
  readonly count: number
}

/** Adds a favourite record for a user + asset path. Ignores duplicates. */
export const addFavourite = async (
  database: StudioDatabase,
  uid: PlayerUid,
  assetPath: string,
): Promise<void> => {
  await database.insert(studioFavourites).values({ uid, assetPath }).onConflictDoNothing().run()
}

/** Removes a favourite record for a user + asset path. */
export const removeFavourite = async (
  database: StudioDatabase,
  uid: PlayerUid,
  assetPath: string,
): Promise<void> => {
  await database
    .delete(studioFavourites)
    .where(and(eq(studioFavourites.uid, uid), eq(studioFavourites.assetPath, assetPath)))
    .run()
}

/** Returns all asset paths favourited by a user. */
export const getUserFavourites = async (
  database: StudioDatabase,
  uid: PlayerUid,
): Promise<string[]> => {
  const rows = await database
    .select({ assetPath: studioFavourites.assetPath })
    .from(studioFavourites)
    .where(eq(studioFavourites.uid, uid))
    .orderBy(desc(studioFavourites.createdAt))
    .all()

  return rows.map((r) => r.assetPath)
}

/** Returns the total number of users who have favourited an asset. */
export const getFavouriteCount = async (
  database: StudioDatabase,
  assetPath: string,
): Promise<number> => {
  const result = await database
    .select({ count: count() })
    .from(studioFavourites)
    .where(eq(studioFavourites.assetPath, assetPath))
    .get()

  return result?.count ?? 0
}

/**
 * Returns the favourite state and count for multiple asset paths.
 * Uses two queries: one for counts across all provided paths, one for the user's own state.
 */
export const getBulkFavouriteState = async (
  database: StudioDatabase,
  uid: PlayerUid,
  assetPaths: string[],
): Promise<Record<string, BulkFavouriteState>> => {
  if (assetPaths.length === 0) return {}

  const countRows = await database
    .select({ assetPath: studioFavourites.assetPath, count: count() })
    .from(studioFavourites)
    .where(inArray(studioFavourites.assetPath, assetPaths))
    .groupBy(studioFavourites.assetPath)
    .all()

  const userRows = await database
    .select({ assetPath: studioFavourites.assetPath })
    .from(studioFavourites)
    .where(and(eq(studioFavourites.uid, uid), inArray(studioFavourites.assetPath, assetPaths)))
    .all()

  const countMap = new Map(countRows.map((r) => [r.assetPath, r.count]))
  const userSet = new Set(userRows.map((r) => r.assetPath))

  const result: Record<string, BulkFavouriteState> = {}
  for (const path of assetPaths) {
    result[path] = {
      isFavourited: userSet.has(path),
      count: countMap.get(path) ?? 0,
    }
  }

  return result
}
