import type { Context } from 'hono'
import { type CallerContext, requireCaller } from '../../../server/caller'
import type { Standing } from '../../../shared/audition/auditionApi'
import { auditionDatabase, Games, noSuchGame } from './games'

/** The game of the address with what the caller may do with it, or the one 404. */
export const opened = async (context: Context<CallerContext>, need: Standing) => {
  const caller = requireCaller(context.get('caller'))
  const db = auditionDatabase(context.env.STUDIO_DB)
  const id = context.req.param('game') ?? noSuchGame()
  return { db, caller, ...(await Games.open(db, caller, id, need)) }
}
