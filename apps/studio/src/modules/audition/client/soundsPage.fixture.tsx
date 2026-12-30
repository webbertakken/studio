import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import type { OpenGame, Standing } from '../../../shared/audition/auditionApi'
import { Wav } from '../../../shared/audition/ear/wav'
import { docks, readSheet } from '../../../shared/audition/harbourLights.fixture'
import type { CastingLine } from '../../../shared/casting/castingApi'
import { type AuditionClient, auditionClient } from './auditionClient'
import { castingCallsOf } from './casting/castingCalls.fixture'
import { SoundsPage } from './SoundsPage'

/** The page of Harbour Lights' sounds, with a studio that answers at once and ears that hear nothing. */

const file = (index: number) => `${String(index).padStart(64, '0')}.wav`
const noop = () => undefined
const ok = <Value,>(value: Value) => ({ ok: true as const, value })

export const struck = Wav.write({
  rate: 8000,
  samples: Float32Array.from(
    { length: 8000 },
    (_, index) => Math.exp(-index / 300) * Math.sin(index / 3) * 0.5,
  ),
})

/** The same sound as a program writes it that does not know its length beforehand: many a take is filed so. */
export const unmeasured = struck.slice()
for (const at of [4, 40]) new DataView(unmeasured.buffer).setUint32(at, 0xffffffff, true)

const picture = { src: 'pictures/docks.webp', alt: docks.picture.alt, film: 'pictures/docks.mp4' }
const scenes = [
  {
    id: 'evening',
    name: 'An evening',
    seconds: 40,
    film: 'scenes/evening.mp4',
    hits: [
      { at: 3, moment: 'boat.docks', where: { x: 0.25, y: 0.5 } },
      { at: 9, moment: 'boat.docks', where: { x: 0.75, y: 0.5 } },
      { at: 12, moment: 'lamp.lit' },
    ],
  },
]

/** What was put in before the page is opened. */
export const chosen = {
  pool: [{ id: 'one', take: file(7), name: 'Rope 7', semitones: 0, stretch: 1, gain: 1 }],
  more: [],
  settled: false,
  revision: 1,
}

const gameFor = (may: Standing, sounds: OpenGame['sounds']): OpenGame => {
  const { moments } = readSheet()
  const sheet = readSheet({
    moments: moments.map((one) => (one.id === 'boat.docks' ? { ...one, picture } : one)),
    scenes,
  })
  return {
    game: { id: 'g', name: 'Harbour Lights', may, pushedAt: '2026-12-25T03:00:00.000Z' },
    sheet,
    files: {
      'pictures/docks.webp': `${'d'.repeat(64)}.webp`,
      'pictures/docks.mp4': `${'e'.repeat(64)}.mp4`,
      'scenes/evening.mp4': `${'f'.repeat(64)}.mp4`,
    },
    takes: {
      'boat.docks': Array.from({ length: 30 }, (_, place) => ({
        place,
        name: `Rope ${place}`,
        prompt: `A rope, ${place}.`,
        model: 'stable-audio-3-small-sfx',
        seed: place,
        file: file(place),
      })),
    },
    sounds,
    scripts: {},
    recordings: [],
    songs: {},
    music: {},
  }
}

export const openPage = (
  may: Standing = 'owns',
  sounds: OpenGame['sounds'] = {},
  castings: readonly CastingLine[] = [],
  calls = castingCallsOf(castings),
  hasJudge = true,
) => {
  let revision = 0
  let filed = 100
  const choose = vi.fn<AuditionClient['choose']>(async () => ok({ revision: (revision += 1) }))
  const makeSound = vi.fn<AuditionClient['makeSound']>(async () => ok({ id: 'job' }))
  const onMoment = vi.fn<(moment: string) => void>()
  const client: AuditionClient = {
    ...auditionClient,
    choose,
    makeSound,
    ideas: vi.fn<AuditionClient['ideas']>(async () => ok({ ideas: [] })),
    soundJob: vi.fn<AuditionClient['soundJob']>(async () => ok({ status: 'done' })),
    soundJobUrl: (job: string) => `/jobs/${job}`,
    cancelSound: vi.fn<AuditionClient['cancelSound']>(async () => ok(null)),
    fileTake: vi.fn<AuditionClient['fileTake']>(async () => ok({ file: file((filed += 1)) })),
    fileUrl: (_game: string, name: string) => `/files/${name}`,
    castings: () => calls,
  }
  const game = gameFor(may, sounds)
  if (game.sheet === null) throw new Error('no sheet')
  const page = render(
    <SoundsPage
      game={game}
      sheet={game.sheet}
      moment="boat.docks"
      castings={castings}
      hasJudge={hasJudge}
      client={client}
      onMoment={onMoment}
      onRound={noop}
      onLeaveRound={noop}
      tabs={[{ tab: 'sounds', settled: 0, of: 2 }]}
      onTab={noop}
      onGames={noop}
      access={null}
      openEars={() => ({
        ready: async () => ({ seconds: 0.4, shape: [0.2, 1] }),
        play: async () => 0.4,
        hush: noop,
      })}
    />,
  )
  return { ...page, calls, choose, makeSound, onMoment, user: userEvent.setup() }
}
