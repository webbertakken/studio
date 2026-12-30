// Audition's calls from the app (docs/specs/010-audition/audition.md, Who may open a game; Sounds).
import { z } from 'zod'
import { callApi, commandApi, jsonBody } from '../../../client/api'
import {
  addedGame,
  type AskedIdeas,
  type AskedVoice,
  AUDITION_FOLDER,
  gameLine,
  gamePerson,
  keptChoice,
  type May,
  newKey,
  type NewTake,
  openGame,
  saidLine,
  studioVoice,
  tenIdeas,
} from '../../../shared/audition/auditionApi'
import type { MusicChoice } from '../../../shared/audition/musicChoice'
import type { ScriptChoice } from '../../../shared/audition/scriptChoice'
import type { SoundChoice } from '../../../shared/audition/soundChoice'
import { pageSchema } from '../../../shared/team'
import type { WorkerSoundTaskPayload } from '../../../shared/types/sound'
import { castingCalls } from './casting/castingClient'

const GAMES = '/audition/games'
const JOBS = '/generation/jobs'

/** What Audition reads of a job in the studio's queue. */
const soundJob = z.object({
  status: z.string(),
  lastError: z.string().nullish(),
})

/** The memory a sound model takes on a card, in GB. */
const VRAM_GB = 3

/** A sound as the queue is asked for it: words, whole seconds, whether it is held, and what it is varied from. */
export type SoundTask = Pick<WorkerSoundTaskPayload, 'initAudioUrl' | 'denoise'> & {
  readonly prompt: string
  readonly seconds: number
  readonly loop: boolean
  readonly seed: number
}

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
  ideas: (game: string, moment: string, asked: AskedIdeas) =>
    callApi(`${GAMES}/${game}/sounds/${moment}/ideas`, tenIdeas, {
      method: 'POST',
      ...jsonBody(asked),
    }),
  write: (game: string, moment: string, choice: ScriptChoice, revision: number) =>
    callApi(`${GAMES}/${game}/scripts/${moment}`, keptChoice, {
      method: 'PUT',
      ...jsonBody({ choice, revision }),
    }),
  chooseMusic: (game: string, place: string, choice: MusicChoice, revision: number) =>
    callApi(`${GAMES}/${game}/music/${place}`, keptChoice, {
      method: 'PUT',
      ...jsonBody({ choice, revision }),
    }),
  voice: (game: string) => callApi(`${GAMES}/${game}/voice`, studioVoice),
  say: (game: string, moment: string, line: string, asked: AskedVoice) =>
    callApi(`${GAMES}/${game}/scripts/${moment}/lines/${line}/say`, saidLine, {
      method: 'POST',
      ...jsonBody(asked),
    }),
  makeSound: (model: string, task: SoundTask) =>
    callApi(`${JOBS}/create`, z.object({ id: z.string() }), {
      method: 'POST',
      ...jsonBody({
        projectId: AUDITION_FOLDER,
        model,
        vramGbEstimate: VRAM_GB,
        task: { kind: 'sound', ext: 'wav', ...task },
      }),
    }),
  soundJob: (job: string) => callApi(`${JOBS}/${job}`, soundJob),
  soundJobUrl: (job: string) => `/api/v1${JOBS}/${job}/file`,
  cancelSound: (job: string) => commandApi(`${JOBS}/${job}/cancel`, { method: 'POST' }),
  fileTake: (game: string, take: NewTake, wav: Uint8Array<ArrayBuffer>) => {
    const body = new FormData()
    body.set('take', JSON.stringify(take))
    body.set('file', new File([wav], 'take.wav'))
    return callApi(`${GAMES}/${game}/takes`, z.object({ file: z.string() }), {
      method: 'POST',
      body,
    })
  },
  castings: castingCalls,
  fileUrl: (game: string, file: string) => `/api/v1${GAMES}/${game}/files/${file}`,
} as const

export type AuditionClient = typeof auditionClient
