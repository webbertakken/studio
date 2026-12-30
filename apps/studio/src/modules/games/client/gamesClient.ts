// The games' calls from the app (docs/specs/011-games/games.md, The routes).
import { callApi, commandApi, jsonBody } from '../../../client/api'
import {
  board,
  type Cursor,
  type Grant,
  houseKey,
  houses,
  type NewWord,
  olderItems,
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
  game: (game: string, open: Named = {}) =>
    callApi(`${GAMES}/${game}${queryOf({ ...open, game })}`, board),
  older: (game: string, after: { line: string } & Cursor) =>
    callApi(`${GAMES}/${game}/items?${new URLSearchParams(after).toString()}`, olderItems),
  say: ({ game, line, item }: ItemPlace, word: NewWord) =>
    callApi(`${GAMES}/${game}/lines/${line}/items/${item}/words`, saidWord, {
      method: 'POST',
      ...jsonBody(word),
    }),
  takeBack: (game: string, word: string) =>
    commandApi(`${GAMES}/${game}/words/${word}`, { method: 'DELETE' }),
  fileUrl: (game: string, file: string) => `/api/v1${GAMES}/${game}/files/${file}`,
  houses: () => callApi(`${GAMES}/houses`, houses),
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
