import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import type { ChosenMusic, OpenGame, Song, Standing } from '../../../../shared/audition/auditionApi'
import { docks, harbour, readSheet, storm } from '../../../../shared/audition/harbourLights.fixture'
import type { CastingLine } from '../../../../shared/casting/castingApi'
import { castingCallsOf } from '../casting/castingCalls.fixture'
import type { CastingCalls } from '../casting/castingClient'
import type { Tab } from '../GameHead'
import { MusicPage } from './MusicPage'
import type { SongVoice } from './songDeck'
import type { SongClient } from './useSongDesks'

/** Harbour Lights with songs on a page that hears nothing: what is asked of the studio and of the voices is told. */

const noop = () => undefined

export const songOf = (title: string, change: Partial<Song> = {}): Song => ({
  file: `${title.toLowerCase().replaceAll(' ', '-')}.mp3`,
  title,
  about: '96 beats a minute',
  prompt: `${title}, for a quiet night`,
  model: 'ace-music-v1-flash',
  seed: 1,
  seconds: 164,
  level: -20,
  shape: [10, 60, 100, 30],
  ...change,
})
export const [tide, ferry, squall] = [
  songOf('Low Tide'),
  songOf('The Last Ferry'),
  songOf('Black Water', { about: null, model: 'an-old-organ', shape: [50, 50, 50, 50] }),
]
export const quiet = { ...harbour, id: 'quiet', name: 'The quiet hour' }
const evening = {
  id: 'evening',
  name: 'An evening',
  seconds: 40,
  film: 'scenes/evening.mp4',
  hits: [
    { at: 0, moment: 'harbour' },
    { at: 3, moment: 'boat.docks' },
  ],
}

type Asked = {
  readonly may?: Standing
  readonly moment?: string
  readonly music?: Record<string, ChosenMusic>
  readonly songs?: OpenGame['songs']
  readonly castings?: readonly CastingLine[]
  readonly hasJudge?: boolean
  readonly calls?: Partial<CastingCalls>
}

export const openMusic = ({
  may = 'chooses',
  moment = 'harbour',
  music = {},
  songs = { harbour: [tide, ferry], storm: [squall] },
  castings = [],
  hasJudge = true,
  calls: change = {},
}: Asked = {}) => {
  const calls = castingCallsOf(castings, change, hasJudge)
  const game: OpenGame = {
    game: { id: 'g', name: 'Harbour Lights', may, pushedAt: '2026-12-25T03:00:00.000Z' },
    sheet: readSheet({ moments: [docks, harbour, quiet, storm], scenes: [evening] }),
    files: { 'scenes/evening.mp4': 'f.mp4' },
    takes: {},
    sounds: {},
    scripts: {},
    recordings: [],
    songs,
    music,
  }
  const voiceOf = () => {
    let at = 0
    return {
      cue: vi.fn<SongVoice['cue']>(async (song) => {
        at = song.at
        return true
      }),
      play: async () => true,
      hold: noop,
      second: () => at,
      hasEnded: () => false,
      fade: noop,
    }
  }
  const pair = [voiceOf(), voiceOf()] as const
  const chooseMusic = vi.fn<SongClient['chooseMusic']>(async () => ({
    ok: true,
    value: { revision: 1 },
  }))
  const client: SongClient = {
    fileUrl: (_, name) => `/files/${name}`,
    chooseMusic,
    open: async () => ({ ok: true, value: game }),
    castings: () => calls,
  }
  const onMoment = vi.fn<(moment: string) => void>()
  const onRound = vi.fn<(from: string, round: string) => void>()
  const onTab = vi.fn<(tab: Tab) => void>()
  const { unmount } = render(
    <MusicPage
      game={game}
      sheet={game.sheet ?? readSheet()}
      moment={moment}
      castings={castings}
      hasJudge={hasJudge}
      client={client}
      tabs={[
        { tab: 'sounds', settled: 0, of: 1 },
        { tab: 'music', settled: 0, of: 3 },
      ]}
      onTab={onTab}
      onMoment={onMoment}
      onRound={onRound}
      onGames={noop}
      access={null}
      openVoices={() => ({ pair, wake: noop, duck: noop })}
    />,
  )
  return { user: userEvent.setup(), calls, pair, chooseMusic, onMoment, onRound, onTab, unmount }
}

export const rows = () => screen.getAllByRole('listitem').filter((one) => one.matches('.song'))
export const row = (title: string) => {
  const found = rows().find((one) => within(one).queryByRole('heading', { name: title }))
  if (found === undefined) throw new Error(`no song ${title}`)
  return within(found)
}
/** What is said of the song in hand. */
export const notes = () => screen.getByRole('region', { name: 'The song in hand' })
export const bar = () => screen.getByRole('region', { name: 'What can be done now' })
export const notice = () => document.querySelector('.aud-notice')?.textContent

/** Ears that are never spoken to: the round's own sounds do not matter here. */
class DeafContext {
  currentTime = 0
  state = 'running'
  destination = {}
  createGain = () => ({ gain: { setTargetAtTime: () => undefined }, connect: () => undefined })
}

/** What a page of songs asks of a browser that has no sound. */
export const deafen = () => {
  HTMLMediaElement.prototype.play = async () => undefined
  HTMLMediaElement.prototype.pause = noop
  vi.stubGlobal('AudioContext', DeafContext)
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }))
  Element.prototype.scrollIntoView = noop
}
