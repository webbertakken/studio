// Rules: audition.md, Music: a song is heard with a press and from any second, its maker is named where it plays, the
// choice is saved, and who may only listen changes nothing.
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { ChosenMusic, OpenGame, Song, Standing } from '../../../../shared/audition/auditionApi'
import { docks, harbour, readSheet, storm } from '../../../../shared/audition/harbourLights.fixture'
import type { AuditionClient } from '../auditionClient'
import { MusicPage } from './MusicPage'
import type { SongVoice } from './songDeck'

const songOf = (title: string, change: Partial<Song> = {}): Song => ({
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
const [tide, ferry, squall] = [
  songOf('Low Tide'),
  songOf('The Last Ferry'),
  songOf('Black Water', { about: null, model: 'an-old-organ', shape: [50, 50, 50, 50] }),
]
const quiet = { ...harbour, id: 'quiet', name: 'The quiet hour' }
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
}

const open = ({ may = 'chooses', moment = 'harbour', music = {} }: Asked = {}) => {
  const game: OpenGame = {
    game: { id: 'g', name: 'Harbour Lights', may, pushedAt: '2026-12-25T03:00:00.000Z' },
    sheet: readSheet({ moments: [docks, harbour, quiet, storm], scenes: [evening] }),
    files: { 'scenes/evening.mp4': 'f.mp4' },
    takes: {},
    sounds: {},
    scripts: {},
    recordings: [],
    songs: { harbour: [tide, ferry], storm: [squall] },
    music,
  }
  const voiceOf = () => {
    let at = 0
    return {
      cue: vi.fn(async (song: Parameters<SongVoice['cue']>[0]) => {
        at = song.at
        return true
      }),
      play: vi.fn(async () => true),
      hold: vi.fn(),
      second: () => at,
      hasEnded: () => false,
      fade: vi.fn(),
    }
  }
  const pair = [voiceOf(), voiceOf()] as const
  const chooseMusic = vi.fn(async () => ({ ok: true as const, value: { revision: 1 } }))
  const onMoment = vi.fn()
  const onRound = vi.fn()
  const onTab = vi.fn()
  const { unmount } = render(
    <MusicPage
      game={game}
      sheet={game.sheet ?? readSheet()}
      moment={moment}
      client={
        {
          fileUrl: (_: string, name: string) => `/files/${name}`,
          chooseMusic,
        } as unknown as AuditionClient
      }
      tabs={[
        { tab: 'sounds', settled: 0, of: 1 },
        { tab: 'music', settled: 0, of: 3 },
      ]}
      onTab={onTab}
      onMoment={onMoment}
      onRound={onRound}
      onGames={vi.fn()}
      access={null}
      openVoices={() => ({ pair, wake: vi.fn(), duck: vi.fn() })}
    />,
  )
  return { user: userEvent.setup(), pair, chooseMusic, onMoment, onRound, onTab, unmount }
}

const rows = () => screen.getAllByRole('listitem').filter((one) => one.matches('.song'))
const row = (title: string) => {
  const found = rows().find((one) => within(one).queryByRole('heading', { name: title }))
  if (found === undefined) throw new Error(`no song ${title}`)
  return within(found)
}
const bar = () => screen.getByRole('region', { name: 'The song in hand' })
const notice = () => document.querySelector('.aud-notice')?.textContent

/** Ears that are never spoken to: the round's own sounds do not matter here. */
class DeafContext {
  currentTime = 0
  state = 'running'
  destination = {}
  createGain = () => ({ gain: { setTargetAtTime: () => undefined }, connect: () => undefined })
}

beforeAll(() => {
  HTMLMediaElement.prototype.play = vi.fn(async () => undefined)
  HTMLMediaElement.prototype.pause = vi.fn()
  vi.stubGlobal('AudioContext', DeafContext)
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 404 })),
  )
})

describe('a place with music', () => {
  it('says how long it is heard, and how many songs it would like', () => {
    open()
    expect(document.querySelector('.row-head')?.textContent).toBe(
      'The harbour at nightabout 4 minutes on end · the game would like 3 songs here',
    )
    expect(rows()).toHaveLength(2)
  })

  it('says that no song was made yet, and offers nothing to press', () => {
    open({ moment: 'quiet' })
    expect(screen.getByText('No song has been made for this place yet.')).toBeTruthy()
    expect(within(bar()).getByRole<HTMLButtonElement>('button', { name: 'Play' }).disabled).toBe(
      true,
    )
  })

  it('says why its songs are heard alone when no round of it was filmed', () => {
    open({ moment: 'storm' })
    expect(screen.queryByRole('group', { name: 'How a song is heard' })).toBeNull()
    expect(document.querySelector('.song-under')?.textContent).toMatch(/^No round of this place/)
  })
})

describe('a song', () => {
  it('names its maker with a link where it is played, and its model when there is no such maker', () => {
    const { unmount } = open()
    const maker = row('Low Tide').getByRole<HTMLAnchorElement>('link', { name: 'ACE Music' })
    expect(maker.href).toBe('https://acemusic.ai/')
    unmount()
    open({ moment: 'storm' })
    expect(row('Black Water').getByText('an-old-organ')).toBeTruthy()
  })

  it('is heard with a press or its number, and is then in hand', async () => {
    const { user, pair } = open()
    await user.click(row('Low Tide').getByRole('button', { name: 'Play Low Tide' }))
    expect(pair[0].cue).toHaveBeenLastCalledWith({
      url: '/files/low-tide.mp3',
      at: 0,
      loops: false,
    })
    expect(row('Low Tide').getByRole('button', { name: 'Hold Low Tide' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Hold the song' })).toBeTruthy()
    await user.keyboard('2')
    expect(bar().textContent).toContain('The Last Ferry96 beats a minute · 2:44')
    expect(row('The Last Ferry').getByText('The Last Ferry, for a quiet night')).toBeTruthy()
    await user.keyboard(' ')
    expect(screen.getByRole('button', { name: 'Play the song' })).toBeTruthy()
  })

  it('plays from the second that is pressed', () => {
    const { pair } = open()
    const slider = row('Low Tide').getByRole('slider', { name: 'Low Tide, from any second' })
    fireEvent.change(slider, { target: { value: '90' } })
    expect(pair[0].cue).toHaveBeenLastCalledWith({
      url: '/files/low-tide.mp3',
      at: 90,
      loops: false,
    })
  })

  it('is heard from its loudest part and in short by a key, and the next one so as well', async () => {
    const { user, pair } = open()
    await user.keyboard('l')
    const loudest = row('Low Tide').getByRole('button', { name: 'Loudest part' })
    expect(loudest.getAttribute('aria-pressed')).toBe('true')
    expect(pair[0].cue).toHaveBeenLastCalledWith({
      url: '/files/low-tide.mp3',
      at: 82,
      loops: false,
    })
    await user.keyboard('x')
    expect(pair[0].cue).toHaveBeenLastCalledWith({
      url: '/files/the-last-ferry.mp3',
      at: 82,
      loops: false,
    })
    await user.keyboard('k')
    const short = row('The Last Ferry').getByRole('button', { name: 'All of it in 30 seconds' })
    expect(short.getAttribute('aria-pressed')).toBe('true')
  })

  it('offers no loudest part where none stands out', async () => {
    const { user } = open({ moment: 'storm' })
    await user.keyboard('1')
    expect(screen.queryByRole('button', { name: 'Loudest part' })).toBeNull()
  })

  it('is heard over its loop, and coming from the place before', async () => {
    const { user, pair, unmount } = open()
    await user.keyboard('1')
    const loop = row('Low Tide').getByRole('button', { name: 'Where the loop closes' })
    await user.click(loop)
    expect(loop.getAttribute('aria-pressed')).toBe('true')
    expect(pair[0].cue).toHaveBeenLastCalledWith({
      url: '/files/low-tide.mp3',
      at: 158,
      loops: true,
    })
    unmount()
    const later = open({ moment: 'storm' })
    await later.user.keyboard('1')
    await later.user.click(screen.getByRole('button', { name: 'Coming from the harbour at night' }))
    expect(later.pair[0].cue).toHaveBeenLastCalledWith({
      url: '/files/low-tide.mp3',
      at: 82,
      loops: false,
    })
  })

  it('opens what was asked for by keyboard, and settles nothing with that press', async () => {
    const { user, onMoment } = open()
    await user.keyboard('1v')
    const asked = row('Low Tide').getByText('What was asked for')
    for (const code of ['Enter', 'Space']) expect(fireEvent.keyDown(asked, { code })).toBe(true)
    expect(onMoment).not.toHaveBeenCalled()
  })

  it('is heard under the game, or alone', async () => {
    const { user } = open()
    const how = within(screen.getByRole('group', { name: 'How a song is heard' }))
    await user.keyboard('c')
    expect(how.getByRole('button', { name: 'The song alone' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
    await user.click(how.getByRole('button', { name: /^Under the game/ }))
    expect(how.getByRole('button', { name: 'Under the game' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
  })
})

describe('the choice', () => {
  it('is put in, said in its order, and saved', async () => {
    const { user, chooseMusic } = open()
    await user.click(row('The Last Ferry').getByRole('button', { name: /^Put The Last Ferry in/ }))
    await user.keyboard('1v')
    const pool = [ferry.file, tide.file]
    expect(row('Low Tide').getByRole('button', { name: /^Put Low Tide in/ }).textContent).toBe(
      'In the game2nd',
    )
    expect(chooseMusic).toHaveBeenLastCalledWith('g', 'harbour', { pool, settled: false }, 1)
    await user.keyboard('{Backspace}')
    expect(row('Low Tide').getByRole('button', { name: /^Put Low Tide in/ }).textContent).toBe(
      'Put it in',
    )
  })

  it('settles the place and goes to the next one that has a song', async () => {
    const { user, onMoment } = open()
    await user.keyboard('{Enter}')
    expect(notice()).toBe('Put a song in first.')
    await user.keyboard('1{Enter}')
    expect(onMoment).toHaveBeenCalledWith('storm')
    expect(screen.getByText('Settled')).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Music 1 / 3' })).toBeTruthy()
  })

  it('is out of reach for who may only listen', async () => {
    const { user, chooseMusic } = open({ may: 'listens' })
    await user.keyboard('1v{Enter}')
    expect(chooseMusic).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /^Put/ })).toBeNull()
    expect(within(bar()).getAllByRole('button')).toHaveLength(3)
  })
})

describe('the way out', () => {
  it('leads to the place before and the place after', async () => {
    const { user, onMoment } = open()
    await user.keyboard('[Comma]')
    expect(onMoment).not.toHaveBeenCalled()
    await user.keyboard('[Period]')
    expect(onMoment).toHaveBeenCalledWith('quiet')
  })

  it('leads to the whole round and to the other tabs', async () => {
    const { user, onRound, onTab } = open()
    await user.keyboard('b')
    expect(onRound).toHaveBeenCalledWith('harbour', 'evening')
    await user.click(screen.getByRole('tab', { name: 'Sounds 0 / 1' }))
    expect(onTab).toHaveBeenCalledWith('sounds')
  })
})
