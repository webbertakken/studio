import type { Context } from 'hono'
import { type CallerContext, requireCaller } from '../../../server/caller'
import type { Standing } from '../../../shared/audition/auditionApi'
import { auditionDatabase, Games, noSuchGame, type Opening } from './games'

const openingOf = (context: Context<CallerContext>, need: Standing): Opening => ({
  caller: requireCaller(context.get('caller')),
  db: auditionDatabase(context.env.STUDIO_DB),
  id: context.req.param('game') ?? noSuchGame(),
  need,
})

/** The game of the address with what the caller may do with it, or the one 404. */
export const opened = async (context: Context<CallerContext>, need: Standing) => {
  const opening = openingOf(context, need)
  return { db: opening.db, caller: opening.caller, ...(await Games.open(opening)) }
}

/** The same with the game's sheet, which is large: for a route that reads it. */
export const openedSheet = async (context: Context<CallerContext>, need: Standing) => {
  const opening = openingOf(context, need)
  return { db: opening.db, caller: opening.caller, ...(await Games.openSheet(opening)) }
}
