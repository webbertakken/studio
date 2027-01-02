// Rules: information-architecture.md (Make: Music).
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createNowPlaying } from '../../../design/audio/nowPlaying'
import { musicParameters } from '../../../test/musicParameters'
import type { Song } from './audioApi'
import { MusicMode } from './MusicMode'
import { planWords } from './songRows'

// jsdom lays nothing out, so it cannot scroll; every browser can.
beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn()
})

const now = new Date('2026-12-13T12:00:00Z')
const ok = <Value,>(value: Value) => ({ ok: true as const, value })
const models = [
  {
    id: 'ace-music-v1-flash',
    displayName: 'ACE Music V1 Flash',
    maxSeconds: 600,
    parameters: musicParameters({ team: { cfg_scale: 3 } }),
  },
]

const song = (overrides: Partial<Song> = {}): Song => ({
  id: 'song-1',
  prompt: 'Synth pop, bright vocal',
  status: 'done',
  audioUrl: null,
  assetKey: 'p/music/song-1/v1.mp3',
  error: null,
  createdAt: '2026-12-13T11:58:00Z',
  model: 'ace-music-v1-flash',
  seed: 41,
  settings: { lyrics: '[Verse]\nneon', duration: 60 },
  plan: {
    seed: 41,
    seconds: 59.2,
    plan: { bpm: 118, keyscale: 'A major', timesignature: '4', language: 'en' },
    score: 'X:1\nK:A\nABc|',
  },
  version: 1,
  take: null,
  coverPath: null,
  coverWaiting: false,
  ...overrides,
  title: overrides.title ?? overrides.prompt ?? 'Synth pop, bright vocal',
})

const api = () => ({
  makeSound: vi.fn(),
  makeSong: vi.fn(async () => ok({ status: 'pending' })),
  composeSongs: vi.fn(async () => ok({ id: 'n', ids: ['n'], status: 'pending' })),
  pollSong: vi.fn(async () => ok({ status: 'pending' })),
  keepSong: vi.fn(async () => ok({ assetKey: 'k' })),
  setParameterDefault: vi.fn(async () => ok({})),
  drawPicture: vi.fn(async () => ok({})),
})

const renderMusic = (songs: Song[], calls = api(), withModels = models) => {
  const onStarted = vi.fn(async () => {})
  render(
    <MusicMode songs={songs} models={withModels} api={calls} onStarted={onStarted} now={now} />,
  )
  return { calls, onStarted }
}

describe('Music with a music model', () => {
  it('makes a song from a description, lyrics with section tags, a length and two takes', async () => {
    const { calls, onStarted } = renderMusic([])
    expect(screen.getByText(/^Nothing yet\. Describe its/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'ACE Music' }).getAttribute('href')).toBe(
      'https://acemusic.ai',
    )
    await userEvent.type(screen.getByLabelText('Description'), 'Indie pop, bright vocal')
    await userEvent.click(screen.getByRole('button', { name: 'Lyrics' }))
    await userEvent.click(screen.getByRole('button', { name: '[Chorus]' }))
    // The tag puts the caret on the line after it.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Lyrics')))
    await userEvent.keyboard('We are running')
    await userEvent.selectOptions(screen.getByLabelText('Length'), '60')
    await userEvent.selectOptions(screen.getByLabelText('Takes'), '2')
    await userEvent.click(screen.getByRole('button', { name: /Make 2 songs/ }))
    expect(calls.composeSongs).toHaveBeenCalledWith({
      prompt: 'Indie pop, bright vocal',
      model: 'ace-music-v1-flash',
      lyrics: '[Chorus]\nWe are running',
      duration: 60,
      variations: 2,
    })
    expect(onStarted).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /Make 2 songs/ }).textContent).toContain(
      'free · about 1 min',
    )
  })

  it('discloses the options, each with its default, and counts the ones set', async () => {
    const { calls } = renderMusic([])
    await userEvent.type(screen.getByLabelText('Description'), 'jazz trio')
    await userEvent.click(screen.getByRole('button', { name: 'Options' }))
    expect(screen.getByLabelText('Tempo').getAttribute('placeholder')).toBe('Auto BPM')
    expect(screen.getByLabelText('Seed').getAttribute('placeholder')).toBe('Random')
    await userEvent.type(screen.getByLabelText('Tempo'), '96')
    await userEvent.selectOptions(screen.getByLabelText('Key'), 'B♭ minor')
    await userEvent.click(screen.getByRole('switch', { name: 'Write a score first' }))
    expect(screen.getByRole('button', { name: 'Options · 3' })).toBeTruthy()
    await userEvent.click(screen.getByText('Model settings'))
    const plan = screen.getByRole('group', { name: 'Plan' })
    expect(within(plan).getByLabelText('Temperature').getAttribute('placeholder')).toBe('1')
    await userEvent.type(within(plan).getByLabelText('Temperature'), '0.8')
    expect(screen.getByText('Model settings · 1')).toBeTruthy()
    // The team's guidance, 3, is the default; the model's own, 1, is said beside it.
    expect(screen.getByLabelText('Guidance').getAttribute('placeholder')).toBe('3')
    expect(screen.getByText("Default 3, the team's; the model's is 1")).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: /Make a song/ }))
    expect(calls.composeSongs).toHaveBeenCalledWith({
      prompt: 'jazz trio',
      model: 'ace-music-v1-flash',
      bpm: 96,
      keyscale: 'B♭ minor',
      parameters: { abc: false, 'sampling.plan.temperature': 0.8 },
    })
  })

  it('keeps a value as the team’s default, and resets the team’s to the model’s', async () => {
    const { calls, onStarted } = renderMusic([])
    await userEvent.click(screen.getByRole('button', { name: 'Options' }))
    await userEvent.click(screen.getByText('Model settings'))
    await userEvent.selectOptions(screen.getByLabelText('Sampler'), 'euler50')
    await userEvent.click(
      screen.getByRole('button', { name: 'For the team, make default: euler50 for Sampler' }),
    )
    expect(calls.setParameterDefault).toHaveBeenCalledWith(
      'ace-music-v1-flash',
      'sampler',
      'euler50',
      'team',
    )
    expect(onStarted).toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: "Reset the team's Guidance to 1" }))
    expect(calls.setParameterDefault).toHaveBeenCalledWith(
      'ace-music-v1-flash',
      'cfg_scale',
      null,
      'team',
    )
  })

  it('says why a draft cannot be made, in the composer', async () => {
    const { calls } = renderMusic([])
    await userEvent.type(screen.getByLabelText('Description'), 'jazz')
    await userEvent.click(screen.getByRole('button', { name: 'Options' }))
    await userEvent.type(screen.getByLabelText('Tempo'), '900')
    await userEvent.click(screen.getByRole('button', { name: /Make a song/ }))
    expect(screen.getByText(/The tempo is a whole number from 30 to 300/)).toBeTruthy()
    expect(calls.composeSongs).not.toHaveBeenCalled()
  })

  it('starts from an example', async () => {
    renderMusic([])
    await userEvent.click(screen.getByRole('button', { name: 'Synth-pop anthem' }))
    expect(screen.getByLabelText<HTMLTextAreaElement>('Description').value).toContain('Synth-pop')
    expect(screen.getByLabelText<HTMLTextAreaElement>('Lyrics').value).toContain('[Chorus')
  })

  it('lists a landed song with Play, its plan and what can be made from it', async () => {
    const { calls } = renderMusic([song()])
    expect(screen.getByRole('button', { name: /Play Synth pop, bright vocal/ })).toBeTruthy()
    expect(screen.getByRole('list', { name: 'Plan' }).textContent).toBe(
      '118 BPMA major4/40:59Englishseed 41',
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Details of Synth pop, bright vocal' }),
    )
    expect(screen.getByLabelText('Score of Synth pop, bright vocal').textContent).toBe(
      'X:1\nK:A\nABc|',
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'New seed for Synth pop, bright vocal' }),
    )
    expect(calls.composeSongs).toHaveBeenCalledWith({
      prompt: 'Synth pop, bright vocal',
      model: 'ace-music-v1-flash',
      title: 'Synth pop, bright vocal',
      lyrics: '[Verse]\nneon',
      duration: 60,
    })
  })

  it('fills the composer with a song’s settings, or as a cover of it', async () => {
    renderMusic([song()])
    await userEvent.click(
      screen.getByRole('button', { name: 'Use the settings of Synth pop, bright vocal' }),
    )
    expect(screen.getByLabelText<HTMLTextAreaElement>('Description').value).toBe(
      'Synth pop, bright vocal',
    )
    expect(screen.getByLabelText<HTMLInputElement>('Seed').value).toBe('41')
    await userEvent.click(
      screen.getByRole('button', { name: 'Make a cover of Synth pop, bright vocal' }),
    )
    expect(screen.getByText(/Cover of/).textContent).toContain('Synth pop, bright vocal')
    expect(screen.getByLabelText<HTMLTextAreaElement>('Description').value).toBe('')
    expect(screen.getByLabelText<HTMLTextAreaElement>(/Follow a score/).value).toBe(
      'X:1\nK:A\nABc|',
    )
  })

  it('says a worker song waits for a machine, then is made, or why it failed', () => {
    renderMusic([
      song({ id: 'a', status: 'pending', assetKey: null, plan: null }),
      song({ id: 'b', status: 'processing', assetKey: null, plan: null, prompt: 'b' }),
      song({
        id: 'c',
        status: 'failed',
        assetKey: null,
        plan: null,
        error: 'out of memory',
        prompt: 'c',
      }),
    ])
    expect(screen.getByText('Waiting for a machine')).toBeTruthy()
    expect(screen.getByText('Making')).toBeTruthy()
    expect(screen.getByText(/out of memory/)).toBeTruthy()
  })
})

describe('Music without a music model', () => {
  it('asks Suno with words and Instrumental', async () => {
    const { calls } = renderMusic([], api(), [])
    expect(screen.queryByRole('link', { name: 'ACE Music' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Instrumental' }))
    await userEvent.type(screen.getByLabelText('Prompt'), 'calm harbour')
    await userEvent.click(screen.getByRole('button', { name: /Make a song/ }))
    expect(calls.makeSong).toHaveBeenCalledWith('calm harbour', true)
  })
})

describe('a song’s plan', () => {
  it('reads as short labels, an unknown language left out', () => {
    expect(
      planWords({
        seed: 1,
        seconds: 30,
        plan: { bpm: 79.4, keyscale: 'B minor', timesignature: '6', language: 'unknown' },
        score: null,
      }),
    ).toEqual(['79 BPM', 'B minor', '6/8', '0:30'])
    expect(planWords(null)).toEqual([])
  })
})

describe('Music and the player at the bottom', () => {
  it('plays a song in the player at the bottom, the landed songs following in their order', async () => {
    const player = createNowPlaying(null)
    const songs = [
      song({ id: 'a', prompt: 'First' }),
      song({ id: 'b', prompt: 'Waiting', status: 'pending', assetKey: null }),
      song({ id: 'c', prompt: 'Third' }),
    ]
    render(
      <MusicMode
        songs={songs}
        models={models}
        api={api()}
        onStarted={vi.fn(async () => {})}
        now={now}
        player={player}
      />,
    )
    expect(document.querySelector('audio')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Play First' }))
    expect(player.read()).toMatchObject({ playing: true, hasNext: true })
    expect(player.read().current).toMatchObject({ id: 'a', title: 'First' })
    expect(player.read().current?.detail).toContain('118 BPM')
    expect(screen.getByRole('button', { name: 'Pause First' })).toBeTruthy()
    act(() => player.next())
    expect(player.read().current?.id).toBe('c')
    await userEvent.click(screen.getByRole('button', { name: 'Pause Third' }))
    expect(player.read().playing).toBe(false)
  })
})

describe('a song by its title', () => {
  it('lists a song by its title and take with its cover, its description folded into Details', async () => {
    renderMusic([
      song({
        prompt: 'A long description of a cinematic adventure, strings and brass',
        title: 'Brass Over Mountains',
        take: 2,
        coverPath: '/api/v1/music/jobs/song-1/cover',
      }),
    ])
    expect(
      screen.getByText('Brass Over Mountains · take 2', { selector: '.song-title' }),
    ).toBeTruthy()
    expect(screen.queryByText(/A long description/)).toBeNull()
    expect(document.querySelector('img.song-cover-art')?.getAttribute('src')).toBe(
      '/api/v1/music/jobs/song-1/cover',
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Details of Brass Over Mountains · take 2' }),
    )
    expect(screen.getByText(/A long description/)).toBeTruthy()
  })

  it('draws a picture for a song that has none, and only for such a song', async () => {
    const { calls, onStarted } = renderMusic([
      song({ id: 'bare', title: 'Low Tide' }),
      song({ id: 'drawn', title: 'High Tide', coverPath: '/c' }),
      song({ id: 'waiting', title: 'Slack Water', coverWaiting: true }),
    ])
    const draws = screen.getAllByRole('button', { name: /^Draw a picture for/ })
    expect(draws.map((button) => button.textContent)).toEqual(['Draw a picture for Low Tide'])
    await userEvent.click(screen.getByRole('button', { name: 'Draw a picture for Low Tide' }))
    expect(calls.drawPicture).toHaveBeenCalledWith('bare')
    expect(onStarted).toHaveBeenCalled()
  })

  it('asks a song with the title given, first in the composer', async () => {
    const { calls } = renderMusic([])
    const fields = screen.getAllByRole('textbox')
    expect(fields[0]).toBe(screen.getByLabelText('Title'))
    await userEvent.type(screen.getByLabelText('Title'), '  Harbour   Lights ')
    await userEvent.type(screen.getByLabelText('Description'), 'calm piano')
    await userEvent.click(screen.getByRole('button', { name: /Make a song/ }))
    expect(calls.composeSongs).toHaveBeenCalledWith({
      prompt: 'calm piano',
      model: 'ace-music-v1-flash',
      title: 'Harbour Lights',
    })
  })
})
