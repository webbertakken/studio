import { type SQL, sql } from 'drizzle-orm'
import type { Grant } from '../../../shared/games/gamesApi'

/** A grant with this in the place of a game is of the whole house, the games that come later too. */
export const WHOLE_HOUSE = ''

/**
 * Whether a person was given at least `may` of the game a cue sheet is of (docs/specs/011-games/games.md, Who may see
 * and steer): the game says what its sheet is called, and the owner tied the sheet to that game's house.
 */
export const isGivenSheet = (
  userId: string,
  { sheet, house }: { readonly sheet: SQL; readonly house: SQL },
  may: Grant,
): SQL => sql`EXISTS (
  SELECT 1 FROM gameGrant g
  JOIN houseGame h ON h.houseId = g.houseId AND g.gameId IN (${WHOLE_HOUSE}, h.id)
  WHERE g.userId = ${userId} AND h.houseId = ${house} AND h.sheet = ${sheet}
    AND (g.may = 'steers' OR ${may} = 'looks'))`
