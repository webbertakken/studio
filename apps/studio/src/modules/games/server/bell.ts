// The bell of a house (docs/specs/011-games/games.md, The stock and the bell): it says that a stock became another, and
// never what. One that nobody hears is not rung again, as the game reads the stock by its own clock too.
import { eq } from 'drizzle-orm'
import type { Database } from '../../../server/db/database'
import { telemetry } from '../../../shared/telemetry'
import { signatureOf } from '../../apps/server/appSignature'
import type { GameRow } from './doors'
import { gameHouse } from './schema'
import { Stocks } from './stock'

/** The longest that a house may take to answer it. */
const HEARD_WITHIN_MS = 5000

const hang = async (db: Database, houseId: string, url: string | null): Promise<void> => {
  await db.update(gameHouse).set({ bell: url }).where(eq(gameHouse.id, houseId))
  telemetry.trace('games', url === null ? 'a bell was taken off' : 'a bell was hung', {
    house: houseId,
  })
}

type Hung = { readonly url: string; readonly secret: string }

const bellOf = async (db: Database, houseId: string): Promise<Hung | null> => {
  const house = await db
    .select({ url: gameHouse.bell, secret: gameHouse.keyHash })
    .from(gameHouse)
    .where(eq(gameHouse.id, houseId))
    .get()
  return house?.url ? { url: house.url, secret: house.secret } : null
}

const ring = async ({ url, secret }: Hung, game: GameRow): Promise<void> => {
  const body = JSON.stringify({ games: [game.slug] })
  try {
    const answer = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'studio-signature': await signatureOf(secret, body, new Date()),
      },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(HEARD_WITHIN_MS),
    })
    await answer.body?.cancel()
    if (!answer.ok) throw new Error(`answered ${answer.status}`)
    telemetry.trace('games', 'a bell was rung', { game: game.id })
  } catch (error) {
    telemetry.transient('games', 'a bell was not heard', { game: game.id, error })
  }
}

/**
 * Does `work`, and rings when the stock of the game became another by it. What is compared is the stock itself, so that
 * nothing which changes it can be forgotten here; it is looked at, and rung for, after the answer went out.
 */
const around = async <Done>(
  { db, later }: { readonly db: Database; readonly later: (work: Promise<void>) => void },
  game: GameRow,
  work: () => Promise<Done>,
): Promise<Done> => {
  const bell = await bellOf(db, game.houseId)
  if (!bell) return work()
  const before = await Stocks.everything(db, game)
  const done = await work()
  const ringIfChanged = async () => {
    if ((await Stocks.everything(db, game)) !== before) await ring(bell, game)
  }
  later(ringIfChanged())
  return done
}

export const Bell = { hang, around } as const
