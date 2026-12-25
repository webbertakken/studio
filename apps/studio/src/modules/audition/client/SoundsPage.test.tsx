// Rules: audition.md, The face; Sounds: one moment on the screen, a listener chooses nothing, three ways to more, the
// moment close by or in the round, and the strip as one stop for the keyboard.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AnotherTry } from '../../../shared/audition/anotherTry'
import type { OpenGame, Standing } from '../../../shared/audition/auditionApi'
import { Wav } from '../../../shared/audition/ear/wav'
import { docks, readSheet } from '../../../shared/audition/harbourLights.fixture'
import type { SoundChoice } from '../../../shared/audition/soundChoice'
import { base64Of } from '../../../shared/kernel'
import type { AuditionClient, SoundTask } from './auditionClient'
import { SoundsPage } from './SoundsPage'

const file = (index: number) => `${String(index).padStart(64, '0')}.wav`
const ok = <Value,>(value: Value) => ({ ok: true as const, value })

const struck = Wav.write({
  rate: 8000,
  samples: Float32Array.from(
    { length: 8000 },
    (_, index) => Math.exp(-index / 300) * Math.sin(index / 3) * 0.5,
  ),
})

/** The same sound as a program writes it that does not know its length beforehand: many a take is filed so. */
const unmeasured = struck.slice()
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
const chosen = {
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

const open = (may: Standing = 'owns', sounds: OpenGame['sounds'] = {}) => {
  let revision = 0
  let filed = 100
  const choose = vi.fn(
    async (_game: string, _moment: string, _choice: SoundChoice, _revision: number) =>
      ok({ revision: (revision += 1) }),
  )
  const makeSound = vi.fn(async (_model: string, _task: SoundTask) => ok({ id: 'job' }))
  const onMoment = vi.fn()
  const client = {
    choose,
    makeSound,
    ideas: vi.fn(async () => ok({ ideas: [] })),
    soundJob: vi.fn(async () => ok({ status: 'done' })),
    soundJobUrl: (job: string) => `/jobs/${job}`,
    cancelSound: vi.fn(async () => ok(null)),
    fileTake: vi.fn(async () => ok({ file: file((filed += 1)) })),
    fileUrl: (_game: string, name: string) => `/files/${name}`,
  } satisfies Partial<AuditionClient>
  const game = gameFor(may, sounds)
  if (game.sheet === null) throw new Error('no sheet')
  const page = render(
    <SoundsPage
      game={game}
      sheet={game.sheet}
      moment="boat.docks"
      client={client as unknown as AuditionClient}
      onMoment={onMoment}
      onRound={vi.fn()}
      onLeaveRound={vi.fn()}
      tabs={[{ tab: 'sounds', settled: 0, of: 2 }]}
      onTab={vi.fn()}
      onGames={vi.fn()}
      access={null}
      openEars={() => ({
        ready: async () => ({ seconds: 0.4, shape: [0.2, 1] }),
        play: async () => 0.4,
        hush: vi.fn(),
      })}
    />,
  )
  return { ...page, choose, makeSound, onMoment, user: userEvent.setup() }
}

const pool = () => [...document.querySelectorAll('.pool-sound')].map((one) => one.textContent)
const film = () => document.querySelector('video')

beforeAll(() => {
  HTMLMediaElement.prototype.play = vi.fn(async () => undefined)
  HTMLMediaElement.prototype.pause = vi.fn()
  Element.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal('fetch', vi.fn())
})

beforeEach(() => {
  localStorage.clear()
  vi.mocked(fetch).mockImplementation(async () => new Response(struck))
})

describe('one moment on the screen', () => {
  it('puts what a key played into the pool, and takes it back', async () => {
    const { user, choose } = open()
    await user.keyboard('3v')
    expect(pool()).toEqual(['Rope 2'])
    expect(await screen.findByRole('button', { name: 'Take Rope 2 out' })).toBeTruthy()
    await user.keyboard('{Backspace}')
    expect(pool()).toEqual([])
    await waitFor(() => expect(choose).toHaveBeenCalledTimes(2))
  })

  it('lets a listener hear everything and change nothing', async () => {
    const { user, choose, onMoment } = open('listens', { 'boat.docks': chosen })
    await user.keyboard('3v')
    expect(await screen.findByText('A rope, 2.')).toBeTruthy()
    await user.keyboard('{Enter}{Backspace}')
    expect(pool()).toEqual(['Rope 7'])
    expect(choose).not.toHaveBeenCalled()
    expect(onMoment).not.toHaveBeenCalled()
    for (const name of [/Ten more/, /Next moment/, /Undo/, /^Put/, /^Take .* out/])
      expect(screen.queryByRole('button', { name })).toBeNull()
  })
})

describe('three ways to more', () => {
  it('opens once a sound is in hand, and bends it at once', async () => {
    const { user } = open()
    const more = () => screen.getByRole('button', { name: /Ten more/ })
    expect(more()).toHaveProperty('disabled', true)
    await user.keyboard('1')
    await user.click(more())
    expect(await screen.findByRole('button', { name: /^Rope 0, higher, not heard/ })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Clear the row of Rope 0, bent a little' }))
    expect(screen.queryByRole('button', { name: /^Rope 0, higher, not heard/ })).toBeNull()
  })

  it('puts the latest ten first, behind the sound they came from and how they were asked for', async () => {
    const { user } = open()
    const rows = () => [...document.querySelectorAll<HTMLElement>('.more-row')]
    const more = screen.getByRole('button', { name: /Ten more/ })
    await user.keyboard('1')
    for (let step = 0; step < 5; step += 1) {
      await user.click(more)
      expect(rows()).toHaveLength(step + 1)
      const [latest] = rows()
      const [source, , , lower] = within(latest!).getAllByRole('button')
      expect(source?.getAttribute('aria-label')).toBe(step === 0 ? 'Rope 0' : 'Rope 0, lower')
      await user.click(lower!)
    }
    const [latest] = rows()
    expect(latest?.textContent).toContain('Bent a little, 20 %')
    expect(latest?.textContent).toContain('From pitch −8')
    expect(rows().at(-1)?.textContent).not.toContain('From pitch')
  })

  it('makes the same words again from the sound in hand, and says beforehand how long that takes', async () => {
    const { user, makeSound } = open()
    await user.keyboard('1')
    await user.click(screen.getByRole('button', { name: 'Same words, another try' }))
    vi.mocked(fetch).mockImplementation(async () => new Response(unmeasured))
    await user.click(screen.getByRole('button', { name: /Ten more.*about 1 min/ }))
    expect(await screen.findByRole('button', { name: /^Rope 0, try 10/ })).toBeTruthy()
    expect(makeSound).toHaveBeenCalledTimes(10)
    const [, task] = makeSound.mock.lastCall ?? []
    expect(task?.initAudioUrl).toBe(`data:audio/wav;base64,${base64Of(struck)}`)
    expect(task?.denoise).toBe(AnotherTry.placeOf(0).denoise)
    expect(document.querySelectorAll('.pad-making')).toHaveLength(0)
    const row = document.querySelector('.more-row')?.textContent
    expect(row).toContain('Nearly the same')
    expect(row).not.toContain('%')
  })

  it('gives the same words three places by name, and keeps the distance of the other ways', async () => {
    const { user } = open()
    await user.keyboard('1')
    const slider = screen.getByRole<HTMLInputElement>('slider', { name: 'How far from it' })
    const dial = () => slider.closest('.dial')?.textContent
    fireEvent.change(slider, { target: { value: '40' } })
    expect(dial()).toBe('A littleA lot40 %')
    await user.click(screen.getByRole('button', { name: 'Same words, another try' }))
    expect(dial()).toBe('A near relative')
    expect(slider.value).toBe('50')
    await user.click(screen.getByRole('button', { name: 'Other words' }))
    expect(dial()).toBe('A littleA lot40 %')
    expect(slider.value).toBe('40')
  })

  it('makes them from the words alone at the end of the slider, and says so', async () => {
    const { user, makeSound } = open()
    await user.keyboard('1')
    await user.click(screen.getByRole('button', { name: 'Same words, another try' }))
    const slider = screen.getByRole('slider', { name: 'How far from it' })
    fireEvent.change(slider, { target: { value: '100' } })
    expect(slider.getAttribute('aria-valuetext')).toBe('New tries of the same words')
    await user.click(screen.getByRole('button', { name: /Ten more/ }))
    expect(await screen.findByRole('button', { name: /^Rope 0, try 10/ })).toBeTruthy()
    const [, task] = makeSound.mock.lastCall ?? []
    expect(task?.prompt).toBeTruthy()
    expect(task).not.toHaveProperty('initAudioUrl')
    expect(task).not.toHaveProperty('denoise')
  })

  it('makes none when the sound they begin from cannot be loaded, and says why', async () => {
    const { user, makeSound } = open()
    await user.keyboard('1')
    await user.click(screen.getByRole('button', { name: 'Same words, another try' }))
    vi.mocked(fetch).mockImplementation(async () => new Response(null, { status: 503 }))
    await user.click(screen.getByRole('button', { name: /Ten more/ }))
    expect(await screen.findByText('The sound to begin from could not be loaded.')).toBeTruthy()
    expect(makeSound).not.toHaveBeenCalled()
  })

  it('says in words how far off the other words will be', async () => {
    const { user } = open()
    await user.keyboard('1')
    await user.click(screen.getByRole('button', { name: 'Other words' }))
    expect(
      screen.getByRole('slider', { name: 'How far from it' }).getAttribute('aria-valuetext'),
    ).toBe('20 %: The same thing, another way')
  })
})

describe('the moment itself', () => {
  it('is shown close by, or in the round at each place it has there in turn', async () => {
    const { user } = open()
    expect(film()?.getAttribute('src')).toContain('eeee')
    await user.click(screen.getByRole('button', { name: 'In the round' }))
    expect(film()?.getAttribute('src')).toContain('ffff')
    const places = []
    for (const key of ['1', '2', '3']) {
      await user.keyboard(key)
      await waitFor(() => expect(document.querySelector('.ring')).not.toBeNull())
      places.push(film()?.currentTime)
    }
    expect(places).toEqual([3, 9, 3])
  })

  it('keeps the place it is heard at in sight, under its ring, where the picture is cut to the row', async () => {
    const { user } = open()
    await user.click(screen.getByRole('button', { name: 'In the round' }))
    await user.keyboard('1')
    await waitFor(() => expect(document.querySelector('.ring')).not.toBeNull())
    const { left, top } = document.querySelector<HTMLElement>('.ring')!.style
    expect(film()?.style.objectPosition).toBe(`${left} ${top}`)
  })
})

describe('the strip', () => {
  it('is one stop for the keyboard, and the arrows go from moment to moment', async () => {
    const { user, onMoment } = open()
    const strip = screen.getByRole('toolbar', { name: 'Moments' })
    const [round, first, second] = within(strip).getAllByRole('button')
    expect([round, first, second].map((one) => one?.tabIndex)).toEqual([-1, 0, -1])
    first?.focus()
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(second)
    await user.keyboard('{Enter}')
    expect(onMoment).toHaveBeenCalledWith('lamp.lit')
  })
})
