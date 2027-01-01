import { webpOf } from '../../../server/test/mediaBytes'
import type { Item, Line, ToldGame, ToldItem } from '../../../shared/games/gamesApi'
import { sha256Hex } from '../../../shared/kernel'
import type { StudioWorker } from '../../../test/worker/studioWorker'

/** Harbour Lights, a game that does not exist, as its own house tells of it. */

export const LINE = {
  id: 'views',
  stops: [
    { id: 'photo', name: 'Photo' },
    { id: 'changes', name: 'The changes' },
    { id: 'page', name: 'On the page' },
  ],
  choice: { says: 'The page follows by itself.', seconds: 30 },
} satisfies Line

export const harbourLights = (change: Partial<ToldGame> = {}): ToldGame => ({
  id: 'harbour-lights',
  name: 'Harbour Lights',
  lines: [LINE],
  agents: 2,
  ...change,
})

export const PICTURE = webpOf('a ferry with one lamp lit')
export const pictureName = async (): Promise<string> => `${await sha256Hex(PICTURE)}.webp`

/** A view of the harbour, with a lamp that is lit or out. */
export const viewOf = (file: string, change: Partial<ToldItem> = {}): ToldItem => ({
  id: 'ferry',
  name: 'The ferry at the quay',
  by: 'Lane 1',
  at: '2030-01-02T10:00:00.000Z',
  results: [
    { stop: 'photo', pictures: [{ file }] },
    {
      stop: 'changes',
      places: [
        {
          id: 'lamp',
          name: 'The lamp',
          stands: 'lit',
          takes: [
            { id: 'lit', file, name: 'The lamp is lit' },
            { id: 'out', file, name: 'The lamp is out' },
            {
              id: 'gone',
              file,
              name: 'The lamp is gone',
              cannot: 'The rope would hang on nothing',
            },
          ],
        },
      ],
    },
  ],
  ...change,
})

type Who = { readonly cookie?: string; readonly headers?: HeadersInit }

const done = async (response: Response, status = 204): Promise<Response> => {
  if (response.status === status) return response
  throw new Error(`${response.status}, not ${status}: ${await response.text()}`)
}

export const gamesOf = (studio: StudioWorker) => {
  const call = (path: string, init: Parameters<StudioWorker['request']>[1] = {}) =>
    studio.request(`/api/v1/games${path}`, init)

  const send = (who: Who, method: string, path: string, body?: unknown) =>
    call(path, { method, ...who, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })

  const byKey = (key: string, method: string, path: string, body?: unknown) =>
    send({ headers: { authorization: `Bearer ${key}` } }, method, path, body)

  const addHouse = async (owner: Who, name = 'Quayside') =>
    (await done(await send(owner, 'POST', '/houses', { name }), 201)).json<{
      id: string
      key: string
    }>()

  const tellGames = async (key: string, ...games: readonly ToldGame[]) =>
    done(await byKey(key, 'PUT', '/tell/games', { games }))

  const sendFile = async (key: string, game = 'harbour-lights') =>
    call(`/tell/${game}/files/${await pictureName()}`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${key}` },
      body: PICTURE,
    })

  const tellItems = (key: string, items: readonly ToldItem[], gone: readonly string[] = []) =>
    byKey(key, 'PUT', '/tell/harbour-lights/items', { line: LINE.id, items, gone })

  const board = async (who: Who, path = '') =>
    (await done(await call(path, who), 200)).json<{
      games: {
        id: string
        name: string
        may: string
        lines: { items: Item[]; more: boolean }[]
      }[]
      names: { id: string; name: string; makes: boolean }[]
    }>()

  return { call, send, byKey, done, addHouse, tellGames, sendFile, tellItems, board }
}
