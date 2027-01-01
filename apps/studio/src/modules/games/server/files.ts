import { and, eq, sql } from 'drizzle-orm'
import type { Database } from '../../../server/db/database'
import { privateFiles } from '../../../server/storage/privateFiles'
import { GAMES_FOLDER } from '../../../shared/games/gamesApi'
import { gameFile } from './schema'

const folder = privateFiles(GAMES_FOLDER)

/** The bucket holds the files; the database knows their names, as only a list of them all tells those of the bucket. */
export type FileStore = { readonly db: Database; readonly bucket: R2Bucket }

/** Keeps a file under the name its bytes give it, and answers that name. */
const keep = async (
  { db, bucket }: FileStore,
  gameId: string,
  sent: { readonly data: ArrayBuffer; readonly ext: string },
): Promise<string> => {
  const name = await folder.keep(bucket, gameId, sent)
  await db.insert(gameFile).values({ gameId, name }).onConflictDoNothing()
  return name
}

const among = (gameId: string, names: readonly string[]) =>
  and(
    eq(gameFile.gameId, gameId),
    sql`${gameFile.name} IN (SELECT value FROM json_each(${JSON.stringify(names)}))`,
  )

/** Those of `names` that the game did not send yet, each once. */
const missing = async (
  db: Database,
  gameId: string,
  names: readonly string[],
): Promise<readonly string[]> => {
  const kept = await db.select({ name: gameFile.name }).from(gameFile).where(among(gameId, names))
  const there = new Set(kept.map(({ name }) => name))
  return [...new Set(names)].filter((name) => !there.has(name))
}

/** The name of every file that the game sent. */
const namesOf = async (db: Database, gameId: string): Promise<readonly string[]> => {
  const kept = await db
    .select({ name: gameFile.name })
    .from(gameFile)
    .where(eq(gameFile.gameId, gameId))
  return kept.map(({ name }) => name)
}

/** As many as the bucket takes away in one call. */
const AT_ONCE = 1000

/** Takes files away, their names first: what is left of a file without a name goes next time. */
const remove = async (
  { db, bucket }: FileStore,
  gameId: string,
  names: readonly string[],
): Promise<void> => {
  for (let from = 0; from < names.length; from += AT_ONCE) {
    const some = names.slice(from, from + AT_ONCE)
    await db.delete(gameFile).where(among(gameId, some))
    await folder.remove(bucket, gameId, some)
  }
}

/** The pictures and sounds that a game tells its items with, in a folder of the game. */
export const ItemFiles = {
  list: folder.list,
  answer: folder.answer,
  keep,
  missing,
  namesOf,
  remove,
} as const
