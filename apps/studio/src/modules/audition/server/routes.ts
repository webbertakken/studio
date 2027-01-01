// Audition's routes (docs/specs/010-audition/audition.md): a game's own key pushes its sheet and pulls what is settled;
// everybody else is a person or their agent, checked for that one game on every request. A game is named by its random
// id alone, so that no address and no log line gives its name away.
import { and, eq } from 'drizzle-orm'
import { type Context, Hono } from 'hono'
import { z } from 'zod'
import { type CallerContext, requireCaller, resolveCaller } from '../../../server/caller'
import type { StudioEnv } from '../../../server/env'
import { refuse } from '../../../server/errors'
import { parseBody } from '../../../server/shared/parseBody'
import {
  askedIdeas,
  askedVoice,
  MAY,
  newSong,
  newTake,
  type PushDone,
  type PushLook,
  type Pulled,
  type StudioVoice,
} from '../../../shared/audition/auditionApi'
import { Music } from '../../../shared/audition/musicChoice'
import { Script } from '../../../shared/audition/scriptChoice'
import { FILE_NAME, SoundChoice } from '../../../shared/audition/soundChoice'
import { castingRoutes } from './castings/castingRoutes'
import { steeringRoutes } from './castings/steeringRoutes'
import { FinishedSound } from './finishedSound'
import { GameFiles } from './gameFiles'
import { auditionDatabase, Games } from './games'
import { Songs } from './music'
import { opened, openedSheet } from './openedGame'
import { Push } from './push'
import { CHARACTERS_MOST, Recordings } from './recordings'
import { sayLine } from './sayLine'
import { auditionTake } from './schema'
import { Scripts } from './scripts'
import { speakerOf } from './speaker'
import { writeIdeas } from './writeIdeas'

const newGame = z.strictObject({ name: z.string().trim().min(1).max(90) })
const access = z.strictObject({ may: z.enum(MAY) })
const chosen = z.strictObject({
  choice: SoundChoice.saved,
  revision: z.number().int().min(0),
})

const written = z.strictObject({
  choice: Script.saved,
  revision: z.number().int().min(0),
})

const chosenMusic = z.strictObject({
  choice: Music.saved,
  revision: z.number().int().min(0),
})

const ofKey = (context: Context<{ Bindings: StudioEnv }>) => {
  const header = context.req.header('authorization') ?? ''
  return Games.ofKey(auditionDatabase(context.env.STUDIO_DB), header.replace(/^Bearer /, ''))
}

/** What a game does with its key, and all it can do. */
const keyRoutes = new Hono<{ Bindings: StudioEnv }>()
  .post('/push/look', async (context) => {
    const game = await ofKey(context)
    const push = await Push.read(context.req.raw, game)
    return context.json((await Push.look(context.env.STUDIO_ASSETS, game, push)) satisfies PushLook)
  })
  .put('/push/files/:file', async (context) => {
    const game = await ofKey(context)
    const file = context.req.param('file')
    if (!FILE_NAME.test(file)) return refuse(400, 'bad_asset', 'A file is named <sha256>.<ext>')
    const data = await context.req.arrayBuffer()
    const kept = await GameFiles.keep(context.env.STUDIO_ASSETS, game.id, {
      data,
      ext: file.slice(file.indexOf('.') + 1),
    })
    if (kept !== file) return refuse(400, 'bad_asset', `These bytes are ${kept}, not ${file}`)
    return context.body(null, 204)
  })
  .post('/push', async (context) => {
    const game = await ofKey(context)
    const push = await Push.read(context.req.raw, game)
    const db = auditionDatabase(context.env.STUDIO_DB)
    const says = await Push.keep(db, context.env.STUDIO_ASSETS, { game, push }, new Date())
    return context.json({ says } satisfies PushDone)
  })
  .get('/pull', async (context) => {
    const game = await ofKey(context)
    const db = auditionDatabase(context.env.STUDIO_DB)
    // The moment before the reading: what is settled while it is read has not reached the game.
    const now = new Date()
    const pulled = await Games.settled(db, game)
    await Games.pulled(db, game.id, now)
    return context.json(pulled satisfies Pulled)
  })
  .get('/pull/sounds/:moment/:sound', async (context) => {
    const game = await ofKey(context)
    const { moment, sound } = context.req.param()
    const { sounds } = await Games.settled(auditionDatabase(context.env.STUDIO_DB), game)
    const settled = sounds
      .find((one) => one.moment === moment)
      ?.pool.find((one) => one.id === sound)
    if (settled === undefined) return refuse(404, 'not_found', 'No such settled sound')
    const finished = await FinishedSound.finish(context.env.STUDIO_ASSETS, game.id, settled)
    return context.body(finished, 200, {
      'Content-Type': 'audio/wav',
      'Cache-Control': 'private, no-store',
    })
  })
  .get('/pull/lines/:moment/:line/:language', async (context) => {
    const game = await ofKey(context)
    const db = auditionDatabase(context.env.STUDIO_DB)
    const file = await Scripts.voiceAt(db, game.id, Games.sheetOf(game), context.req.param())
    const { STUDIO_ASSETS } = context.env
    const answer =
      file === null ? null : await GameFiles.answer(STUDIO_ASSETS, game.id, file, context.req.raw)
    return answer ?? refuse(404, 'not_found', 'No settled line was said again there')
  })

  .get('/pull/songs/:moment/:file', async (context) => {
    const game = await ofKey(context)
    const { moment, file } = context.req.param()
    const { STUDIO_DB, STUDIO_ASSETS } = context.env
    const places = await Songs.settled(auditionDatabase(STUDIO_DB), game.id)
    const isSettled = places.some(
      (one) => one.moment === moment && one.songs.some((song) => song.file === file),
    )
    const answer = isSettled
      ? await GameFiles.answer(STUDIO_ASSETS, game.id, file, context.req.raw)
      : null
    return answer ?? refuse(404, 'not_found', 'No such settled song')
  })

/** A form of a file and what is said of it in JSON, as whoever made it files it. */
const filed = async <Told>(request: Request, name: string, told: z.ZodType<Told>) => {
  const form = await request.formData().catch(() => null)
  const [words, file] = [form?.get(name), form?.get('file')]
  if (typeof words !== 'string' || !(file instanceof File))
    return refuse(400, 'bad_request', `This is a form: \`${name}\` (JSON) and \`file\``)
  return {
    told: await parseBody(new Request(request.url, { method: 'POST', body: words }), told),
    data: await file.arrayBuffer(),
    ext: file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase(),
  }
}

const personRoutes = new Hono<CallerContext>()
  .use(resolveCaller)
  .get('/games', async (context) => {
    const caller = requireCaller(context.get('caller'))
    const items = await Games.list(auditionDatabase(context.env.STUDIO_DB), caller)
    return context.json({ items, nextCursor: null })
  })
  .post('/games', async (context) => {
    const caller = requireCaller(context.get('caller'))
    const { name } = await parseBody(context.req.raw, newGame)
    const db = auditionDatabase(context.env.STUDIO_DB)
    return context.json(await Games.add(db, caller, name, new Date()), 201)
  })
  .get('/games/:game', async (context) => {
    const { db, row, may } = await openedSheet(context, 'listens')
    context.header('Cache-Control', 'private, no-store')
    return context.json(await Games.read(db, row, may))
  })
  .post('/games/:game/key', async (context) => {
    const { db, row } = await opened(context, 'owns')
    return context.json({ key: await Games.rekey(db, row.id) }, 201)
  })
  .get('/games/:game/files/:file', async (context) => {
    const { row } = await opened(context, 'listens')
    const { STUDIO_ASSETS } = context.env
    const file = context.req.param('file')
    const answer = await GameFiles.answer(STUDIO_ASSETS, row.id, file, context.req.raw)
    return answer ?? refuse(404, 'not_found', 'No such file')
  })
  .post('/games/:game/takes', async (context) => {
    const { db, caller, row } = await opened(context, 'chooses')
    const { told, ...sound } = await filed(context.req.raw, 'take', newTake)
    const file = await GameFiles.keep(context.env.STUDIO_ASSETS, row.id, sound)
    await Games.addTake(db, { gameId: row.id, madeBy: caller.userId, file }, told, new Date())
    return context.json({ file }, 201)
  })
  .post('/games/:game/songs', async (context) => {
    const { db, caller, row } = await opened(context, 'chooses')
    const { told, ...song } = await filed(context.req.raw, 'song', newSong)
    const file = await GameFiles.keep(context.env.STUDIO_ASSETS, row.id, song)
    await Songs.add(db, { gameId: row.id, madeBy: caller.userId, file }, told, new Date())
    return context.json({ file }, 201)
  })
  .put('/games/:game/music/:moment', async (context) => {
    const { db, caller, row } = await opened(context, 'chooses')
    const asked = await parseBody(context.req.raw, chosenMusic)
    const at = {
      gameId: row.id,
      momentId: context.req.param('moment'),
      changedBy: caller.userId,
    }
    return context.json({ revision: await Songs.choose(db, at, asked, new Date()) })
  })
  .post('/games/:game/sounds/:moment/ideas', async (context) => {
    const { db, caller, row, may } = await openedSheet(context, 'chooses')
    const asked = await parseBody(context.req.raw, askedIdeas)
    const moment = context.req.param('moment')
    const game = await Games.read(db, row, may)
    return context.json({ ideas: await writeIdeas(context, caller, game, { ...asked, moment }) })
  })
  .put('/games/:game/sounds/:moment', async (context) => {
    const { db, caller, row } = await opened(context, 'chooses')
    const { choice, revision } = await parseBody(context.req.raw, chosen)
    const momentId = context.req.param('moment')
    const made = await db
      .select({ file: auditionTake.file })
      .from(auditionTake)
      .where(and(eq(auditionTake.gameId, row.id), eq(auditionTake.momentId, momentId)))
    const files = new Set(made.map((one) => one.file))
    if ([...choice.pool, ...choice.more].some((one) => !files.has(one.take)))
      return refuse(400, 'bad_request', 'A chosen sound was never made for this moment')
    const kept = await Games.choose(
      db,
      { gameId: row.id, momentId, changedBy: caller.userId },
      { choice, revision },
      new Date(),
    )
    return context.json({ revision: kept })
  })
  .put('/games/:game/scripts/:moment', async (context) => {
    const { db, caller, row } = await openedSheet(context, 'chooses')
    const { choice, revision } = await parseBody(context.req.raw, written)
    const momentId = context.req.param('moment')
    const moment = Games.sheetOf(row)?.moments.find((one) => one.id === momentId)
    if (moment?.narration === undefined)
      return refuse(404, 'not_found', 'This game says nothing at that moment')
    const kept = await Scripts.choose(
      db,
      { gameId: row.id, momentId, changedBy: caller.userId },
      { choice, revision },
      new Date(),
    )
    return context.json({ revision: kept })
  })
  .get('/games/:game/voice', async (context) => {
    const { db } = await opened(context, 'chooses')
    const [standing, left] = await Promise.all([
      speakerOf(context.env).standing(),
      Recordings.left(db),
    ])
    context.header('Cache-Control', 'private, no-store')
    return context.json({ standing, left, most: CHARACTERS_MOST } satisfies StudioVoice)
  })
  .post('/games/:game/scripts/:moment/lines/:line/say', async (context) => {
    const { db, caller, row } = await openedSheet(context, 'chooses')
    const asked = await parseBody(context.req.raw, askedVoice)
    const { moment, line } = context.req.param()
    const place = { db, gameId: row.id, sheet: Games.sheetOf(row), moment, line }
    return context.json(await sayLine(context, caller, place, asked), 201)
  })
  .get('/games/:game/people', async (context) => {
    const { db, row } = await opened(context, 'owns')
    return context.json({ items: await Games.people(db, row.id), nextCursor: null })
  })
  .put('/games/:game/people/:member', async (context) => {
    const { db, caller, row } = await opened(context, 'owns')
    const { may } = await parseBody(context.req.raw, access)
    const given = { gameId: row.id, userId: context.req.param('member'), may }
    await Games.give(db, { ...given, givenBy: caller.userId }, new Date())
    return context.json({ may })
  })
  .delete('/games/:game/people/:member', async (context) => {
    const { db, row } = await opened(context, 'owns')
    await Games.withdraw(db, row.id, context.req.param('member'))
    return context.body(null, 204)
  })

export const auditionRoutes = new Hono<CallerContext>()
  .route('/', keyRoutes)
  .route('/', personRoutes)
  .route('/', castingRoutes)
  .route('/', steeringRoutes)
