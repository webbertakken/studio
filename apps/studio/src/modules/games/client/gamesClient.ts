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

export const gamesClient = {
  board: () => callApi(GAMES, board),
  /** One game; an item that its address names comes along, however old it is. */
  game: (game: string, named: { line?: string | undefined; item?: string | undefined } = {}) =>
    callApi(
      named.line && named.item
        ? `${GAMES}/${game}?${new URLSearchParams({ line: named.line, item: named.item }).toString()}`
        : `${GAMES}/${game}`,
      board,
    ),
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
