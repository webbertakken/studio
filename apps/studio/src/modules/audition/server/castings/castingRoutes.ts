// The routes of castings (docs/specs/010-audition/castings.md, The API and the command): whoever may listen to a game
// sees them, whoever may choose for it begins and ends them. A look steps one that was left alone.
import { Hono } from 'hono'
import type { CallerContext } from '../../../../server/caller'
import { refuse } from '../../../../server/errors'
import { defer } from '../../../../server/shared/defer'
import { parseBody } from '../../../../server/shared/parseBody'
import { askedCastings, castingSubject } from '../../../../shared/casting/castingApi'
import { Hearings } from '../../../generation/server/hearings/hearings'
import { opened, openedSheet } from '../openedGame'
import { beginCastings } from './beginCastings'
import { Castings } from './castings'
import { type Casting, CastingStore } from './castingStore'
import { lineOf, wholeOf } from './castingViews'
import { castingWorldOf } from './castingWorld'

const found = async (db: Parameters<typeof CastingStore.read>[0], game: string, id: string) =>
  (await CastingStore.read(db, game, id)) ?? refuse(404, 'not_found', 'No such casting')

export const castingRoutes = new Hono<CallerContext>()
  .post('/games/:game/castings', async (context) => {
    const { caller, row } = await openedSheet(context, 'chooses')
    const asked = await parseBody(context.req.raw, askedCastings)
    const begun = await beginCastings(castingWorldOf(context.env), row, caller.userId, asked)
    const [first] = begun.begun
    // The first brings the next that waits for its place, and so on.
    if (first !== undefined) defer(context, Castings.step(context.env, first.id))
    return context.json(begun, 201)
  })
  .get('/games/:game/castings', async (context) => {
    const { db, row } = await opened(context, 'listens')
    const subject = castingSubject.safeParse(context.req.query('subject') ?? 'sound')
    if (!subject.success)
      return refuse(400, 'bad_request', 'A casting is of a `sound` or of `music`')
    const { STUDIO_DB } = context.env
    const [castings, sound, music] = await Promise.all([
      CastingStore.newest(db, row.id, {
        momentId: context.req.query('moment') ?? null,
        subject: subject.data,
      }),
      Hearings.judgeFor(STUDIO_DB, 'sound'),
      Hearings.judgeFor(STUDIO_DB, 'music'),
    ])
    context.header('Cache-Control', 'private, no-store')
    return context.json({
      items: castings.map(lineOf),
      judges: { sound: sound !== null, music: music !== null },
      nextCursor: null,
    })
  })
  .get('/games/:game/castings/:id', async (context) => {
    const { db, row } = await opened(context, 'listens')
    const casting = await found(db, row.id, context.req.param('id'))
    const takes = await CastingStore.takes(db, casting.id)
    context.header('Cache-Control', 'private, no-store')
    return context.json(wholeOf(casting, takes))
  })
  .get('/games/:game/castings/:id/progress', async (context) => {
    const { db, row } = await opened(context, 'listens')
    const casting: Casting = await found(db, row.id, context.req.param('id'))
    if (Castings.isDue(casting, new Date())) defer(context, Castings.step(context.env, casting.id))
    context.header('Cache-Control', 'private, no-store')
    return context.json(lineOf(casting))
  })
  .post('/games/:game/castings/:id/stop', async (context) => {
    const { db, row } = await opened(context, 'chooses')
    const { id } = await found(db, row.id, context.req.param('id'))
    const how = { state: 'stopped', why: 'It was stopped.' } as const
    await Castings.stop({ db, now: new Date() }, id, how)
    return context.json(lineOf(await found(db, row.id, id)))
  })
