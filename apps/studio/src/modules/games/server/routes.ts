// The games' routes (docs/specs/011-games/games.md): a house tells and takes with its key; everybody else is a person or
// their agent, checked for that one game on every request. A game is named by its random id alone, so that no address
// and no log line gives its name away.
import { type Context, Hono } from 'hono'
import { z } from 'zod'
import { type CallerContext, requireCaller, resolveCaller } from '../../../server/caller'
import { type Database, database } from '../../../server/db/database'
import type { StudioEnv } from '../../../server/env'
import { refuse } from '../../../server/errors'
import { defer } from '../../../server/shared/defer'
import { parseBody } from '../../../server/shared/parseBody'
import { FILE_NAME } from '../../../shared/audition/soundChoice'
import {
  answered,
  bellHung,
  filesAsked,
  type Grant,
  grantAsked,
  newHouse,
  newWord,
  parcelsAsked,
  takeAsked,
  toldGames,
  toldItems,
  toldLine,
  wordEnded,
  wordHeld,
} from '../../../shared/games/gamesApi'
import { Games as Audition } from '../../audition/server/games'
import { Answers } from './answers'
import { Bell } from './bell'
import { boardFor } from './board'
import { Doors, type GameRow, noSuchGame } from './doors'
import { ItemFiles } from './files'
import { Lines } from './lines'
import { OwnerVerdicts } from './ownerVerdicts'
import { Parcels } from './parcels'
import { Plays } from './plays'
import { Stocks } from './stock'
import { Tells } from './tells'
import { Words } from './words'

/** How many of a line's items stand on the page of all games, and how many come at a time on a game's own (defaults). */
const ON_THE_BOARD = 2
const A_PAGE = 12
const PAGES_MOST = 20

const databaseOf = (env: Pick<StudioEnv, 'STUDIO_DB'>): Database => database(env.STUDIO_DB)

/** A file that a game sent, or the one 404. */
const fileOf = async (
  { env, req }: { readonly env: StudioEnv; readonly req: { readonly raw: Request } },
  gameId: string,
  file: string,
): Promise<Response> =>
  (await ItemFiles.answer(env.STUDIO_ASSETS, gameId, file, req.raw)) ?? noSuchGame()

const houseOf = async (context: Context<{ Bindings: StudioEnv }>) => {
  const db = databaseOf(context.env)
  return { db, house: await Doors.ofKey(db, context.req.header('authorization')) }
}

/** Does what may change the stock of a game, and lets its house hear when it did. */
const heard = <Env extends { Bindings: StudioEnv }, Done>(
  context: Context<Env>,
  game: GameRow,
  work: (db: Database) => Promise<Done>,
): Promise<Done> => {
  const db = databaseOf(context.env)
  return Bell.around({ db, later: (rest) => defer(context, rest) }, game, () => work(db))
}

const gameOfHouse = async (context: Context<{ Bindings: StudioEnv }>) => {
  const { db, house } = await houseOf(context)
  return { db, game: await Doors.gameNamed(db, house.id, context.req.param('game') ?? '') }
}

/** Whether the asker has the answer under this tag already; Cloudflare marks the tag of one it packed as weak. */
const isKnown = (context: Context, tag: string): boolean =>
  context.req.header('if-none-match')?.replace(/^W\//, '') === tag

/** What a house does with its key, and all it can do. */
const keyRoutes = new Hono<{ Bindings: StudioEnv }>()
  .get('/feedback', async (context, next) => {
    // Whoever comes without the key of a house is a person or their agent, and reads it below.
    if (!Doors.isKey(context.req.header('authorization'))) return next()
    const { db, house } = await houseOf(context)
    return context.json(await Words.pending(db, '', await Doors.gamesOf(db, house.id)))
  })
  .put('/tell/games', async (context) => {
    const { db, house } = await houseOf(context)
    const { games } = await parseBody(context.req.raw, toldGames)
    await Tells.games(db, house, games, new Date())
    return context.body(null, 204)
  })
  .post('/tell/:game/files', async (context) => {
    const { db, game } = await gameOfHouse(context)
    const { files } = await parseBody(context.req.raw, filesAsked)
    return context.json({ missing: await ItemFiles.missing(db, game.id, files) })
  })
  .put('/tell/:game/files/:file', async (context) => {
    const { db, game } = await gameOfHouse(context)
    const file = context.req.param('file')
    if (!FILE_NAME.test(file)) return refuse(400, 'bad_asset', 'A file is named <sha256>.<ext>')
    const kept = await ItemFiles.keep({ db, bucket: context.env.STUDIO_ASSETS }, game.id, {
      data: await context.req.arrayBuffer(),
      ext: file.slice(file.indexOf('.') + 1),
    })
    if (kept !== file) return refuse(400, 'bad_asset', `These bytes are ${kept}, not ${file}`)
    return context.body(null, 204)
  })
  .put('/tell/:game/items', async (context) => {
    const { game } = await gameOfHouse(context)
    const told = await parseBody(context.req.raw, toldItems)
    await heard(context, game, (db) => Tells.items(db, game, told, new Date()))
    return context.body(null, 204)
  })
  .put('/tell/:game/lines/:line', async (context) => {
    const { game } = await gameOfHouse(context)
    const line = await parseBody(context.req.raw, toldLine)
    if (line.id !== context.req.param('line'))
      return refuse(400, 'bad_request', 'The address names another line')
    await heard(context, game, (db) => Lines.tell(db, game, line))
    return context.body(null, 204)
  })
  .delete('/tell/:game/lines/:line', async (context) => {
    const { game } = await gameOfHouse(context)
    await heard(context, game, (db) =>
      Lines.remove(db, game, context.req.param('line'), new Date()),
    )
    return context.body(null, 204)
  })
  .put('/tell/bell', async (context) => {
    const { db, house } = await houseOf(context)
    const { url } = await parseBody(context.req.raw, bellHung)
    await Bell.hang(db, house.id, url)
    return context.body(null, 204)
  })
  .get('/stock/:game/files/:file', async (context) => {
    const { game } = await gameOfHouse(context)
    return fileOf(context, game.id, context.req.param('file'))
  })
  .get('/stock/:game/:line', async (context) => {
    const { db, game } = await gameOfHouse(context)
    const stock = await Stocks.read(db, game, context.req.param('line'))
    const tag = `"${stock.revision}"`
    context.header('ETag', tag)
    context.header('Cache-Control', 'private, no-cache')
    return isKnown(context, tag) ? context.body(null, 304) : context.json(stock)
  })
  .post('/stock/:game/:line/parcels', async (context) => {
    const { db, game } = await gameOfHouse(context)
    const { items } = await parseBody(context.req.raw, parcelsAsked)
    const line = Stocks.lineOf(game, context.req.param('line'))
    return context.json(await Parcels.handOut(db, line, items))
  })
  .post('/words/take', async (context) => {
    const { db, house } = await houseOf(context)
    const asked = await parseBody(context.req.raw, takeAsked)
    return context.json({ word: await Words.take(db, house.id, asked, new Date()) })
  })
  .put('/words/:word', async (context) => {
    const { db, house } = await houseOf(context)
    const { lease, ...held } = await parseBody(context.req.raw, wordHeld)
    await Words.hold(db, house.id, { id: context.req.param('word'), lease }, held, new Date())
    return context.body(null, 204)
  })
  .post('/words/:word/end', async (context) => {
    const { db, house } = await houseOf(context)
    const { lease, ...ended } = await parseBody(context.req.raw, wordEnded)
    await Words.end(db, house.id, { id: context.req.param('word'), lease }, ended, new Date())
    return context.body(null, 204)
  })

type PersonContext = Context<CallerContext>

const callerOf = (context: PersonContext) => requireCaller(context.get('caller'))

/** The game of the address with what the caller may do with it, or the one 404. */
const opened = async (context: PersonContext, need: Grant) => {
  const [db, caller] = [databaseOf(context.env), callerOf(context)]
  const id = context.req.param('game') ?? noSuchGame()
  return { db, caller, ...(await Doors.open(db, caller, id, need)) }
}

const openItem = z.object({
  game: z.string().max(64),
  line: z.string().max(64),
  item: z.string().max(64),
})
const pages = z.coerce.number().int().min(1).max(PAGES_MOST).catch(1)

const personRoutes = new Hono<CallerContext>()
  .use(resolveCaller)
  .get('/', async (context) => {
    const open = openItem.safeParse(context.req.query()).data ?? null
    const asked = { most: ON_THE_BOARD, open }
    return context.json(await boardFor(databaseOf(context.env), callerOf(context), asked))
  })
  .get('/feedback', async (context) => {
    const [db, caller] = [databaseOf(context.env), callerOf(context)]
    const seen = await Doors.seen(db, caller)
    const ids = seen.map(({ row }) => row.id)
    return context.json(await Words.pending(db, caller.userId, ids))
  })
  .get('/verdicts', async (context) => {
    const slug = context.req.query('game') ?? ''
    return context.json(await OwnerVerdicts.read(databaseOf(context.env), callerOf(context), slug))
  })
  .get('/houses', async (context) => {
    const [db, caller] = [databaseOf(context.env), callerOf(context)]
    const items = await Doors.houses(db, caller)
    const sheets = await Audition.openable(db, caller)
    return context.json({
      items,
      sheets: sheets.map(({ id, name, houseId }) => ({ id, name, house: houseId })),
    })
  })
  .post('/houses', async (context) => {
    const { name } = await parseBody(context.req.raw, newHouse)
    const added = await Doors.add(databaseOf(context.env), callerOf(context), name, new Date())
    return context.json(added, 201)
  })
  .post('/houses/:house/key', async (context) =>
    context.json(
      await Doors.rekey(databaseOf(context.env), callerOf(context), context.req.param('house')),
    ),
  )
  .put('/houses/:house/people/:member', async (context) => {
    const { house, member } = context.req.param()
    const given = await parseBody(context.req.raw, grantAsked)
    const at = { houseId: house, userId: member }
    await Doors.give(databaseOf(context.env), callerOf(context), { ...at, ...given }, new Date())
    return context.body(null, 204)
  })
  .delete('/houses/:house/people/:member', async (context) => {
    const { house, member } = context.req.param()
    await Doors.withdraw(databaseOf(context.env), callerOf(context), {
      houseId: house,
      userId: member,
      game: context.req.query('game') ?? null,
    })
    return context.body(null, 204)
  })
  .put('/houses/:house/sheets/:sheet', async (context) => {
    const db = databaseOf(context.env)
    Doors.requireOwner(callerOf(context))
    const { id } = await Doors.house(db, context.req.param('house'))
    await Audition.tie(db, context.req.param('sheet'), id)
    return context.body(null, 204)
  })
  .delete('/houses/:house/sheets/:sheet', async (context) => {
    Doors.requireOwner(callerOf(context))
    await Audition.tie(databaseOf(context.env), context.req.param('sheet'), null)
    return context.body(null, 204)
  })
  .get('/:game', async (context) => {
    const only = context.req.param('game')
    const query = context.req.query()
    const open = openItem.safeParse({ ...query, game: only }).data ?? null
    const asked = { only, most: A_PAGE * pages.parse(query['pages'] ?? 1), open }
    return context.json(await boardFor(databaseOf(context.env), callerOf(context), asked))
  })
  .get('/:game/files/:file', async (context) => {
    const { row } = await opened(context, 'looks')
    return fileOf(context, row.id, context.req.param('file'))
  })
  .get('/:game/lines/:line/next', async (context) => {
    const { db, caller, row } = await opened(context, 'looks')
    const at = { gameId: row.id, line: context.req.param('line') }
    const after = context.req.query('after') ?? null
    const how = answered.safeParse(context.req.query('answered')).data
    const item =
      how === undefined
        ? await Plays.next(db, caller.userId, at, after)
        : await Answers.next(db, at, after, how)
    return context.json({ item: item && (await Tells.shown(db, caller.userId, { ...at, item })) })
  })
  .post('/:game/lines/:line/items/:item/words', async (context) => {
    const { db, caller, row } = await opened(context, 'steers')
    const asked = await parseBody(context.req.raw, newWord)
    const { line, item } = context.req.param()
    const told = await Tells.one(db, row.id, line, item)
    if (told === null) return refuse(404, 'not_found', 'That one is no more')
    const at = { gameId: row.id, line, item, told }
    const word = await heard(context, row, () => Words.say(db, caller, at, asked, new Date()))
    return context.json({ word }, 201)
  })
  .delete('/:game/words/:word', async (context) => {
    const { db, caller, row } = await opened(context, 'steers')
    const word = { gameId: row.id, id: context.req.param('word') }
    await heard(context, row, () => Words.withdraw(db, caller, word, new Date()))
    return context.body(null, 204)
  })

export const gamesRoutes = new Hono<CallerContext>().route('/', keyRoutes).route('/', personRoutes)
