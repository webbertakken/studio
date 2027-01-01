// The page of the games (docs/specs/011-games/games.md): every game that a person may see, or one, with its newest work.
import type { Caller } from '../../../server/caller'
import type { Database } from '../../../server/db/database'
import type { Board, GameCard, Standing } from '../../../shared/games/gamesApi'
import { DoneLately } from '../../audition/server/doneLately'
import { Games as Audition } from '../../audition/server/games'
import { Answers } from './answers'
import { Doors, noSuchGame, type OpenedGame } from './doors'
import { heardLines } from './heardLines'
import { linesOf } from './lines'
import { Plays } from './plays'
import { type Shown, Tells } from './tells'

type Sheet = Awaited<ReturnType<typeof Audition.openable>>[number]

/** What Audition lets a person do, as these pages have it. */
const MAY = { listens: 'looks', chooses: 'steers', owns: 'owns' } as const satisfies Record<
  Sheet['may'],
  Standing
>

/** One game as the page shows it: one that tells of its work, with its sheet when it has one, or a sheet by itself. */
type Entry = { readonly id: string; readonly name: string } & (
  | { readonly game: OpenedGame; readonly sheet: Sheet | undefined }
  | { readonly game?: undefined; readonly sheet: Sheet }
)

const isOf = ({ row }: OpenedGame, { sheetId, houseId }: Sheet): boolean =>
  row.sheet !== null && row.sheet === sheetId && row.houseId === houseId

const entriesOf = (games: readonly OpenedGame[], sheets: readonly Sheet[]): readonly Entry[] => [
  ...games.map((game) => ({
    id: game.row.id,
    name: game.row.name,
    game,
    sheet: sheets.find((sheet) => isOf(game, sheet)),
  })),
  ...sheets
    .filter((sheet) => !games.some((game) => isOf(game, sheet)))
    .map((sheet) => ({ id: sheet.id, name: sheet.name, sheet })),
]

const toldLines = (
  db: Database,
  reader: string,
  { row }: OpenedGame,
  shown: readonly Shown[],
): Promise<GameCard['lines']> =>
  Promise.all(
    linesOf(row).map(async (line) => {
      const found = shown.find((one) => one.gameId === row.id && one.line === line.id)
      const isPlayed = line.funnel?.some(({ plays }) => plays) ?? false
      return {
        ...line,
        items: [...(found?.items ?? [])],
        more: found?.more ?? false,
        asks: await Answers.count(db, { gameId: row.id, line: line.id }),
        plays: isPlayed ? await Plays.count(db, reader, { gameId: row.id, line: line.id }) : null,
        audition: null,
      }
    }),
  )

type Asked = {
  /** One game alone; every game without it. */
  readonly only?: string
  /** How many items of a line, at most. */
  readonly most: number
  /** The item that stands open on the page, which comes along however old it is. */
  readonly open: { readonly game: string; readonly line: string; readonly item: string } | null
}

export const boardFor = async (
  db: Database,
  caller: Caller,
  { only, most, open }: Asked,
): Promise<Board> => {
  const [games, sheets] = await Promise.all([Doors.seen(db, caller), Audition.openable(db, caller)])
  const every = entriesOf(games, sheets)
  const wanted = only === undefined ? every : every.filter((one) => one.id === only)
  if (only !== undefined && wanted.length === 0) return noSuchGame()

  const asked = wanted.flatMap(({ game }) =>
    game ? linesOf(game.row).map(({ id }) => ({ gameId: game.row.id, line: id })) : [],
  )
  const cardOf = async ({ id, name, game, sheet }: Entry, shown: readonly Shown[]) => {
    const heard = sheet
      ? heardLines(sheet.id, await DoneLately.of(db, await Audition.rowOf(db, sheet.id), most))
      : []
    return {
      id,
      name,
      slug: game?.row.slug ?? null,
      may: game ? game.may : MAY[sheet.may],
      agents: game?.row.agents ?? 0,
      heardAt: game?.row.toldAt.toISOString() ?? null,
      lines: [...(game ? await toldLines(db, caller.userId, game, shown) : []), ...heard],
    } satisfies GameCard
  }
  const newest = await Tells.newest(db, caller.userId, asked, most)
  const shown = open ? await Tells.withItem(db, caller.userId, newest, open) : newest
  return {
    games: await Promise.all(wanted.map((one) => cardOf(one, shown))),
    names: every
      .map(({ id, name, game, sheet }) => ({
        id,
        name,
        slug: game?.row.slug ?? null,
        makes: sheet !== undefined || (game !== undefined && linesOf(game.row).length > 0),
      }))
      .toSorted((one, other) => one.name.localeCompare(other.name)),
  }
}
