// What a person says of sounds (docs/specs/010-audition/castings.md, Steering): wishes, refusals, words changed by a
// wish, and a sound that a casting left out brought back. Whoever may choose for a game steers its castings.
import { Hono } from 'hono'
import type { CallerContext } from '../../../../server/caller'
import { refuse } from '../../../../server/errors'
import { parseBody } from '../../../../server/shared/parseBody'
import { FILE_NAME } from '../../../../shared/audition/soundChoice'
import { askedRefusal, askedWish, askedWords } from '../../../../shared/casting/steering'
import { type GameRow, Games } from '../games'
import { opened } from '../openedGame'
import { CastingStore } from './castingStore'
import { changeWords } from './changeWords'
import { Steering } from './steering'

const mayWishAt = (game: GameRow, moment: string | null): boolean =>
  moment === null ||
  Games.sheetOf(game)?.moments.some((one) => one.id === moment && one.sound !== undefined) === true

export const steeringRoutes = new Hono<CallerContext>()
  .get('/games/:game/wishes', async (context) => {
    const { db, row } = await opened(context, 'listens')
    return context.json({ items: await Steering.wishes(db, row.id), nextCursor: null })
  })
  .post('/games/:game/wishes', async (context) => {
    const { db, caller, row } = await opened(context, 'chooses')
    const asked = await parseBody(context.req.raw, askedWish)
    if (!mayWishAt(row, asked.moment))
      return refuse(404, 'not_found', 'No such moment with a sound')
    const by = { gameId: row.id, madeBy: caller.userId }
    return context.json(await Steering.addWish(db, by, asked, new Date()), 201)
  })
  .delete('/games/:game/wishes/:id', async (context) => {
    const { db, row } = await opened(context, 'chooses')
    if (!(await Steering.takeBack(db, row.id, context.req.param('id'))))
      return refuse(404, 'not_found', 'No such wish')
    return context.body(null, 204)
  })
  .get('/games/:game/refusals', async (context) => {
    const { db, row } = await opened(context, 'listens')
    return context.json({ items: await Steering.refusals(db, row.id), nextCursor: null })
  })
  .put('/games/:game/refusals/:moment/:file', async (context) => {
    const { db, caller, row } = await opened(context, 'chooses')
    const { why } = await parseBody(context.req.raw, askedRefusal)
    const { moment: momentId, file } = context.req.param()
    if (!FILE_NAME.test(file)) return refuse(400, 'bad_request', 'A sound is named by its file')
    const by = { why, refusedBy: caller.userId }
    await Steering.refuseTake(db, { gameId: row.id, momentId, file }, by, new Date())
    return context.body(null, 204)
  })
  .delete('/games/:game/refusals/:moment/:file', async (context) => {
    const { db, row } = await opened(context, 'chooses')
    const { moment: momentId, file } = context.req.param()
    await Steering.forgive(db, { gameId: row.id, momentId, file })
    return context.body(null, 204)
  })
  .post('/games/:game/sounds/:moment/words', async (context) => {
    const { caller, row } = await opened(context, 'chooses')
    const asked = await parseBody(context.req.raw, askedWords)
    const moment = context.req.param('moment')
    return context.json(await changeWords(context.env, caller.userId, row, { ...asked, moment }))
  })
  .post('/games/:game/castings/:id/takes/:take/rescue', async (context) => {
    const { db, row } = await opened(context, 'chooses')
    const casting = await CastingStore.read(db, row.id, context.req.param('id'))
    const file =
      casting === null
        ? null
        : await CastingStore.rescue(db, casting, context.req.param('take'), new Date())
    return file === null
      ? refuse(404, 'not_found', 'This casting made no such sound')
      : context.json({ file })
  })
