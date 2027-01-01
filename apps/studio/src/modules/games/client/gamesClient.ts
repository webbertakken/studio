// The games' calls from the app (docs/specs/011-games/games.md, The routes).
import { callApi, commandApi, jsonBody } from '../../../client/api'
import {
  type Answered,
  board,
  feedback,
  type Grant,
  houseKey,
  houses,
  type NewWord,
  nextItem,
  saidWord,
} from '../../../shared/games/gamesApi'

const GAMES = '/games'

/** Where an item stands. */
export type ItemPlace = { readonly game: string; readonly line: string; readonly item: string }

/** The item that stands open, which comes along however old it is. */
type Named = { readonly [Part in keyof ItemPlace]?: string | undefined }

const queryOf = ({ game, line, item }: Named): string =>
  game && line && item ? `?${new URLSearchParams({ game, line, item }).toString()}` : ''

export const gamesClient = {
  board: (open: Named = {}) => callApi(`${GAMES}${queryOf(open)}`, board),
  /** One game, with so many pages of its older items. */
  game: (
    game: string,
    { pages, ...open }: Named & { readonly pages?: number | undefined } = {},
  ) => {
    const query = new URLSearchParams(pages === undefined ? {} : { pages: String(pages) })
    if (open.line && open.item) {
      query.set('line', open.line)
      query.set('item', open.item)
    }
    return callApi(`${GAMES}/${game}?${query.toString()}`, board)
  },
  say: ({ game, line, item }: ItemPlace, word: NewWord) =>
    callApi(`${GAMES}/${game}/lines/${line}/items/${item}/words`, saidWord, {
      method: 'POST',
      ...jsonBody(word),
    }),
  /** What there is to play after an item, or first of all; with `answered`, what was answered so or not at all. */
  next: (
    { game, line, item }: Omit<ItemPlace, 'item'> & { readonly item?: string },
    answered?: Answered,
  ) => {
    const query = new URLSearchParams({
      ...(item !== undefined && { after: item }),
      ...(answered !== undefined && { answered }),
    }).toString()
    return callApi(
      `${GAMES}/${game}/lines/${line}/next${query === '' ? '' : `?${query}`}`,
      nextItem,
    )
  },
  /** What nobody has answered yet. */
  feedback: () => callApi(`${GAMES}/feedback`, feedback),
  takeBack: (game: string, word: string) =>
    commandApi(`${GAMES}/${game}/words/${word}`, { method: 'DELETE' }),
  fileUrl: (game: string, file: string) => `/api/v1${GAMES}/${game}/files/${file}`,
  houses: () => callApi(`${GAMES}/houses`, houses),
  tieSheet: (house: string, sheet: string, isTied: boolean) =>
    commandApi(`${GAMES}/houses/${house}/sheets/${sheet}`, { method: isTied ? 'PUT' : 'DELETE' }),
  addHouse: (name: string) =>
    callApi(`${GAMES}/houses`, houseKey, { method: 'POST', ...jsonBody({ name }) }),
  rekey: (house: string) => callApi(`${GAMES}/houses/${house}/key`, houseKey, { method: 'POST' }),
  give: (house: string, member: string, given: { may: Grant; game: string | null }) =>
    commandApi(`${GAMES}/houses/${house}/people/${member}`, { method: 'PUT', ...jsonBody(given) }),
  withdraw: (house: string, member: string, game: string | null) =>
    commandApi(`${GAMES}/houses/${house}/people/${member}${game === null ? '' : `?game=${game}`}`, {
      method: 'DELETE',
    }),
}

export type GamesClient = typeof gamesClient
