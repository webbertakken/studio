// The games' routes (docs/specs/011-games/games.md): a house tells and takes with its key; everybody else is a person or
// their agent, checked for that one game on every request. A game is named by its random id alone, so that no address
// and no log line gives its name away.
import { type Context, Hono } from 'hono'
import { z } from 'zod'
import { type CallerContext, requireCaller, resolveCaller } from '../../../server/caller'
import { type Database, database } from '../../../server/db/database'
import { retryableD1 } from '../../../server/db/withD1Retry'
import type { StudioEnv } from '../../../server/env'
import { refuse } from '../../../server/errors'
import { parseBody } from '../../../server/shared/parseBody'
import { FILE_NAME } from '../../../shared/audition/soundChoice'
import {
  type Board,
  filesAsked,
  type GameCard,
  type Grant,
  grantAsked,
  newHouse,
  newWord,
  takeAsked,
  toldGames,
  toldItems,
  wordEnded,
  wordHeld,
} from '../../../shared/games/gamesApi'
import { Doors, noSuchGame, type OpenedGame } from './doors'
import { ItemFiles } from './files'
import { type HeardCard, heardCards } from './heardLines'
import { type After, linesOf, type Shown, Tells } from './tells'
import { Words } from './words'

/** How many of a line's items stand on the page of all games, and how many come at a time on a game's own (defaults). */
const ON_THE_BOARD = 2
const A_PAGE = 12

const databaseOf = (env: Pick<StudioEnv, 'STUDIO_DB'>): Database =>
  database(retryableD1(env.STUDIO_DB))

const houseOf = async (context: Context<{ Bindings: StudioEnv }>) => {
  const db = databaseOf(context.env)
  return { db, house: await Doors.ofKey(db, context.req.header('authorization')) }
}

/** What a house does with its key, and all it can do. */
const keyRoutes = new Hono<{ Bindings: StudioEnv }>()
  .put('/tell/games', async (context) => {
    const { db, house } = await houseOf(context)
    const { games } = await parseBody(context.req.raw, toldGames)
    await Tells.games(db, house, games, new Date())
    return context.body(null, 204)
  })
  .post('/tell/:game/files', async (context) => {
    const { db, house } = await houseOf(context)
    const game = await Doors.gameNamed(db, house.id, context.req.param('game'))
    const { files } = await parseBody(context.req.raw, filesAsked)
    return context.json({ missing: await Tells.missingOf(context.env.STUDIO_ASSETS, game, files) })
  })
  .put('/tell/:game/files/:file', async (context) => {
    const { db, house } = await houseOf(context)
    const game = await Doors.gameNamed(db, house.id, context.req.param('game'))
    const file = context.req.param('file')
    if (!FILE_NAME.test(file)) return refuse(400, 'bad_asset', 'A file is named <sha256>.<ext>')
    const kept = await ItemFiles.keep(context.env.STUDIO_ASSETS, game.id, {
      data: await context.req.arrayBuffer(),
      ext: file.slice(file.indexOf('.') + 1),
    })
    if (kept !== file) return refuse(400, 'bad_asset', `These bytes are ${kept}, not ${file}`)
    return context.body(null, 204)
  })
  .put('/tell/:game/items', async (context) => {
    const { db, house } = await houseOf(context)
    const game = await Doors.gameNamed(db, house.id, context.req.param('game'))
    const told = await parseBody(context.req.raw, toldItems)
    await Tells.items({ db, bucket: context.env.STUDIO_ASSETS }, game, told, new Date())
    return context.body(null, 204)
  })
  .post('/words/take', async (context) => {
    const { db, house } = await houseOf(context)
    const asked = await parseBody(context.req.raw, takeAsked)
    return context.json({ word: await Words.take(db, house.id, asked, new Date()) })
  })
  .put('/words/:word', async (context) => {
    const { db, house } = await houseOf(context)
    const held = await parseBody(context.req.raw, wordHeld)
    await Words.hold(db, house.id, context.req.param('word'), held, new Date())
    return context.body(null, 204)
  })
  .post('/words/:word/end', async (context) => {
    const { db, house } = await houseOf(context)
    const ended = await parseBody(context.req.raw, wordEnded)
    await Words.end(db, house.id, context.req.param('word'), ended, new Date())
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

const cardsOf = (games: readonly OpenedGame[], shown: readonly Shown[]): readonly GameCard[] =>
  games.map(({ row, may }) => ({
    id: row.id,
    name: row.name,
    may,
    agents: row.agents,
    heardAt: row.toldAt.toISOString(),
    lines: linesOf(row).map((line) => {
      const found = shown.find((one) => one.gameId === row.id && one.line === line.id)
      return {
        ...line,
        items: [...(found?.items ?? [])],
        older: found?.older ?? null,
        audition: null,
      }
    }),
  }))

/** The games with their sounds: a sheet goes with the game that names it, and one that no game names is a game itself. */
const withHeard = (
  cards: readonly GameCard[],
  sheets: ReadonlyMap<string, string | null>,
  heard: readonly HeardCard[],
): GameCard[] => {
  const named = new Set(sheets.values())
  const alone = heard.filter(({ sheet, lines }) => lines.length > 0 && !named.has(sheet))
  return [
    ...cards.map((card) => {
      const sheet = sheets.get(card.id) ?? null
      const own = sheet === null ? undefined : heard.find((one) => one.sheet === sheet)
      return own ? { ...card, lines: [...card.lines, ...own.lines] } : card
    }),
    ...alone.map(({ id, name, may, lines }) => ({
      id,
      name,
      may,
      agents: 0,
      heardAt: null,
      lines: [...lines],
    })),
  ]
}

const sheetsOf = (games: readonly OpenedGame[]): ReadonlyMap<string, string | null> =>
  new Map(games.map(({ row }) => [row.id, row.sheet]))

const linesAsked = (games: readonly OpenedGame[]) =>
  games.flatMap(({ row }) => linesOf(row).map(({ id }) => ({ gameId: row.id, line: id })))

/** The newest items of the games, and the one that stands open on the page. */
const shownOf = async (
  context: PersonContext,
  db: Database,
  games: readonly OpenedGame[],
  most: number,
): Promise<readonly Shown[]> => {
  const { userId } = callerOf(context)
  const newest = await Tells.newest(db, userId, linesAsked(games), { most })
  const { game = context.req.param('game'), line, item } = context.req.query()
  return game && line && item ? Tells.withItem(db, userId, newest, { game, line, item }) : newest
}

const pageAsked = z.object({
  line: z.string().max(64),
  at: z.iso.datetime({ offset: true }),
  item: z.string().max(64),
})

const personRoutes = new Hono<CallerContext>()
  .use(resolveCaller)
  .get('/', async (context) => {
    const [db, caller] = [databaseOf(context.env), callerOf(context)]
    const games = await Doors.seen(db, caller)
    const [shown, heard] = await Promise.all([
      shownOf(context, db, games, ON_THE_BOARD),
      heardCards(db, caller, { most: ON_THE_BOARD }),
    ])
    const cards = withHeard(cardsOf(games, shown), sheetsOf(games), heard)
    return context.json({ games: cards } satisfies Board)
  })
  .get('/houses', async (context) => {
    const items = await Doors.houses(databaseOf(context.env), callerOf(context))
    return context.json({ items })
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
  .get('/:game', async (context) => {
    const [db, caller] = [databaseOf(context.env), callerOf(context)]
    const id = context.req.param('game')
    // A sheet that no game names is a game by itself, under the id it has in Audition.
    const alone = await heardCards(db, caller, { most: A_PAGE, only: (one) => one.id === id })
    if (alone.length > 0)
      return context.json({ games: withHeard([], new Map(), alone) } satisfies Board)
    const { row, may } = await opened(context, 'looks')
    const games = [{ row, may }]
    const [shown, heard] = await Promise.all([
      shownOf(context, db, games, A_PAGE),
      heardCards(db, caller, {
        most: A_PAGE,
        only: (one) => row.sheet !== null && one.sheetId === row.sheet,
      }),
    ])
    const cards = withHeard(cardsOf(games, shown), sheetsOf(games), heard)
    return context.json({ games: cards } satisfies Board)
  })
  .get('/:game/items', async (context) => {
    const { db, caller, row } = await opened(context, 'looks')
    const asked = pageAsked.safeParse(context.req.query())
    if (!asked.success) return refuse(400, 'bad_request', z.prettifyError(asked.error))
    const { line, at, item } = asked.data
    const after: After = { at: new Date(at), item }
    const lines = [{ gameId: row.id, line }]
    const [page] = await Tells.newest(db, caller.userId, lines, { most: A_PAGE, after })
    return context.json({ items: page?.items ?? [], older: page?.older ?? null })
  })
  .get('/:game/files/:file', async (context) => {
    const { row } = await opened(context, 'looks')
    const { STUDIO_ASSETS } = context.env
    const answer = await ItemFiles.answer(
      STUDIO_ASSETS,
      row.id,
      context.req.param('file'),
      context.req.raw,
    )
    return answer ?? noSuchGame()
  })
  .post('/:game/lines/:line/items/:item/words', async (context) => {
    const { db, caller, row } = await opened(context, 'steers')
    const asked = await parseBody(context.req.raw, newWord)
    const { line, item } = context.req.param()
    const told = await Tells.one(db, row.id, line, item)
    if (told === null) return refuse(404, 'not_found', 'That one is no more')
    const at = { gameId: row.id, line, item, told }
    return context.json({ word: await Words.say(db, caller, at, asked, new Date()) }, 201)
  })
  .delete('/:game/words/:word', async (context) => {
    const { db, row } = await opened(context, 'steers')
    await Words.withdraw(db, row.id, context.req.param('word'), new Date())
    return context.body(null, 204)
  })

export const gamesRoutes = new Hono<CallerContext>().route('/', keyRoutes).route('/', personRoutes)
