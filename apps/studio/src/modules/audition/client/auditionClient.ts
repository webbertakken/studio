// Audition's calls from the app (docs/specs/010-audition/audition.md, Who may open a game; Sounds).
import { callApi, commandApi, jsonBody } from '../../../client/api'
import {
  addedGame,
  gameLine,
  gamePerson,
  keptChoice,
  type May,
  newKey,
  openGame,
} from '../../../shared/audition/auditionApi'
import type { SoundChoice } from '../../../shared/audition/soundChoice'
import { pageSchema } from '../../../shared/team'

const GAMES = '/audition/games'

export const auditionClient = {
  games: () => callApi(GAMES, pageSchema(gameLine)),
  open: (game: string) => callApi(`${GAMES}/${game}`, openGame),
  add: (name: string) => callApi(GAMES, addedGame, { method: 'POST', ...jsonBody({ name }) }),
  rekey: (game: string) => callApi(`${GAMES}/${game}/key`, newKey, { method: 'POST' }),
  people: (game: string) => callApi(`${GAMES}/${game}/people`, pageSchema(gamePerson)),
  give: (game: string, member: string, may: May) =>
    commandApi(`${GAMES}/${game}/people/${member}`, { method: 'PUT', ...jsonBody({ may }) }),
  withdraw: (game: string, member: string) =>
    commandApi(`${GAMES}/${game}/people/${member}`, { method: 'DELETE' }),
  choose: (game: string, moment: string, choice: SoundChoice, revision: number) =>
    callApi(`${GAMES}/${game}/sounds/${moment}`, keptChoice, {
      method: 'PUT',
      ...jsonBody({ choice, revision }),
    }),
  fileUrl: (game: string, file: string) => `/api/v1${GAMES}/${game}/files/${file}`,
} as const

export type AuditionClient = typeof auditionClient
