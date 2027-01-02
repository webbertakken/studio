// Rules: audition.md, Narration: a line is heard with a press and written where it stands, what lacks is marked, and who
// may only listen changes nothing.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type {
  AskedVoice,
  OpenGame,
  Standing,
  StudioVoice,
} from '../../../../shared/audition/auditionApi'
import { docks, lamp, readSheet } from '../../../../shared/audition/harbourLights.fixture'
import type { AuditionClient } from '../auditionClient'
import { NarrationPage } from './NarrationPage'

const [home, quay] = docks.narration.lines
const spoken = {
  ...docks,
  narration: {
    room: 4,
    lines: [
      {
        ...home,
        words: { en: 'Home, and dry. Mostly dry.', nl: 'Thuis, en droog. Bijna droog.' },
        now: { en: 'said/a.mp3' },
      },
      quay,
    ],
  },
}
const farewell = {
  id: 'boat.leaves',
  name: 'A boat casts off',
  group: 'night',
  when: 'A ferry lets go of the quay',
  narration: { lines: [{ id: 'leaves.a', words: { en: 'Off you go!' } }] },
}
const keeper = {
  id: 'keeper',
  name: 'The keeper',
  maker: 'elevenlabs',
  voice: 'keeper-1',
  model: 'eleven_v4',
  manner: 'An old man to the sea.',
  speaks: ['en'],
}
const evening = {
  id: 'evening',
  name: 'An evening',
  seconds: 40,
  film: 'scenes/evening.mp4',
  hits: [{ at: 3, moment: 'boat.docks', line: 'docks.a' }],
}

type Asked = {
  readonly may?: Standing
  readonly scenes?: readonly object[]
  readonly standing?: StudioVoice['standing']
}

const open = ({ may = 'chooses', scenes = [evening], standing = 'ready' }: Asked = {}) => {
  const game: OpenGame = {
    game: { id: 'g', name: 'Harbour Lights', may, pushedAt: '2026-12-25T03:00:00.000Z' },
    sheet: readSheet({
      languages: ['en', 'nl'],
      voices: [keeper],
      moments: [spoken, farewell, lamp],
      scenes,
    }),
    files: { 'said/a.mp3': 'a.mp3', 'scenes/evening.mp4': 'f.mp4' },
    takes: {},
    sounds: {},
    scripts: {},
    recordings: [],
    songs: {},
    music: {},
  }
  const write = vi.fn(async () => ({ ok: true as const, value: { revision: 1 } }))
  const say = vi.fn(async (_game: string, _moment: string, line: string, asked: AskedVoice) => ({
    ok: true as const,
    value: { recording: { ...asked, line, file: SAID }, left: 3_900 },
  }))
  const onMoment = vi.fn()
  const onRound = vi.fn()
  const onTab = vi.fn()
  const play = vi.fn(async () => 2)
  render(
    <NarrationPage
      game={game}
      sheet={game.sheet ?? readSheet()}
      moment="boat.docks"
      client={
        {
          fileUrl: (_: string, name: string) => `/files/${name}`,
          write,
          voice: async () => ({ ok: true, value: { standing, left: 4_000, most: 5_000 } }),
          say,
        } as unknown as AuditionClient
      }
      tabs={[
        { tab: 'sounds', settled: 0, of: 2 },
        { tab: 'narration', settled: 0, of: 2 },
      ]}
      onTab={onTab}
      onMoment={onMoment}
      onRound={onRound}
      onGames={vi.fn()}
      access={null}
      openEars={() => ({ play, hush: vi.fn(), ready: async () => null })}
    />,
  )
  return { user: userEvent.setup(), write, say, onMoment, onRound, onTab, play }
}

const SAID = `${'5'.repeat(64)}.mp3`

const field = (line: number, language = 'English') =>
  screen.getByRole<HTMLTextAreaElement>('textbox', { name: `Line ${line}, in ${language}` })
const notice = () => document.querySelector('.aud-notice')?.textContent

describe('the voice', () => {
  it('is named with how it speaks, and with what is only read', () => {
    open()
    const bar = screen.getByRole('region', { name: 'The narrator' })
    expect(bar.textContent).toContain('The keeper')
    expect(bar.textContent).toContain(
      'An old man to the sea. Speaks English; the other languages are read.',
    )
  })
})

describe('a line', () => {
  it('is heard by its number', async () => {
    const { user, play } = open()
    await user.keyboard('1')
    expect(play).toHaveBeenCalledWith(expect.objectContaining({ url: '/files/a.mp3' }))
    expect(notice()).toBe('')
  })

  it('that was written anew says that its voice still says the old words', async () => {
    const { user } = open()
    await user.type(field(1), ' Ish.')
    await user.keyboard('{Enter}1')
    expect(notice()).toBe('These are the old words. The new ones have no voice yet.')
  })

  it('marks each language that still tells the old line', async () => {
    const { user } = open()
    await user.type(field(1), ' Ish.')
    await user.keyboard('{Enter}')
    const dutch = field(1, 'Dutch').closest('.line-other')
    expect(dutch?.textContent).toContain('still the old line')
  })

  it('says where a language has no words yet', async () => {
    const { user } = open()
    await user.click(field(2))
    expect(field(2, 'Dutch').placeholder).toBe('Not written yet')
  })
})

describe('a line that is added', () => {
  it('is ready to be written in, and is saved with its words', async () => {
    const { user, write } = open()
    await user.click(screen.getByRole('button', { name: 'Another line for this moment' }))
    expect(document.activeElement).toBe(field(3))
    expect(field(3).placeholder).toBe('What is said')
    await user.keyboard('Mind the step!{Enter}')
    expect(write).toHaveBeenLastCalledWith(
      'g',
      'boat.docks',
      expect.objectContaining({
        lines: [expect.objectContaining({ isAdded: true, words: { en: 'Mind the step!' } })],
      }),
      0,
    )
  })
})

describe('the moments that speak', () => {
  it('follow one another as each is settled', async () => {
    const { user, onMoment } = open()
    await user.keyboard('{Enter}')
    expect(onMoment).toHaveBeenCalledWith('boat.leaves')
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Narration 1 / 2')
  })

  it('lead to the round, where the game has sounds in one', async () => {
    const { user, onRound } = open({
      scenes: [{ ...evening, hits: [...evening.hits, { at: 9, moment: 'lamp.lit' }] }],
    })
    await user.keyboard('b')
    expect(onRound).toHaveBeenCalledWith('boat.docks', 'evening')
  })

  it('show no way to a round that has no sound in it', async () => {
    const { user, onRound } = open()
    await user.keyboard('b')
    expect(onRound).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'An evening' })).toBeNull()
  })
})

describe('saying a line again', () => {
  const button = (name: RegExp) => screen.findByRole('button', { name })

  it('says what it takes first, and lays the new one above the old', async () => {
    const { user, say, play } = open()
    await user.type(field(1), ' Ish.')
    const words = 'Home, and dry. Mostly dry. Ish.'
    const again = await button(/^Say it again/)
    expect(again.textContent).toContain(`${words.length} characters`)
    await user.click(again)
    expect(say).toHaveBeenCalledWith(
      'g',
      'boat.docks',
      'docks.a',
      expect.objectContaining({ words }),
    )
    expect(play).toHaveBeenLastCalledWith(expect.objectContaining({ url: `/files/${SAID}` }))
    const said = within(await screen.findByRole('list', { name: 'How it was said' }))
    expect(said.getAllByRole('listitem').map((one) => one.textContent)).toEqual([
      `New${words}`,
      'OldHome, and dry. Mostly dry.Take this',
    ])
    expect(screen.getByText('new voice')).toBeTruthy()
    await user.click(said.getByRole('button', { name: /^Take this: old, / }))
    expect(field(1).value).toBe('Home, and dry. Mostly dry.')
  })

  it('keeps a keyboard where it is, so that the next Enter settles nothing by mistake', async () => {
    const { user, onMoment, say } = open()
    await user.type(field(1), ' Ish.')
    const again = await button(/^Say it again/)
    again.focus()
    await user.keyboard('{Enter}')
    await screen.findByText('new voice')
    expect(document.activeElement).toBe(again)
    expect(say).toHaveBeenCalledTimes(1)

    const old = await button(/^Take this: old, /)
    old.focus()
    await user.keyboard('{Enter}')
    expect(document.activeElement).toBe(await button(/^Hear old/))
    expect(onMoment).not.toHaveBeenCalled()
  })

  it('has every line said that waits, from the bar', async () => {
    const { user, say } = open()
    const waiting = await button(/^Say 2 new lines/)
    expect(waiting.textContent).toContain(
      `${(quay?.words.en ?? '').length + 'Off you go!'.length} characters`,
    )
    expect(screen.getByText('4,000')).toBeTruthy()
    await user.click(waiting)
    const done = await button(/^Every line is said/)
    expect(done.getAttribute('aria-disabled')).toBe('true')
    await user.click(done)
    expect(say).toHaveBeenCalledTimes(2)
    expect(screen.getByText('3,900')).toBeTruthy()
  })

  it('says why there is no voice, and offers none', async () => {
    const { user } = open({ standing: 'not_allowed' })
    await user.click(field(1))
    expect(await screen.findByText('The studio’s key may not ask for a voice yet.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Say it/ })).toBeNull()
  })
})

describe('the tabs', () => {
  it('take every press, so that the last one wins while another page is still on its way', async () => {
    const { user, onTab } = open()
    await user.click(screen.getByRole('tab', { name: /^Sounds/ }))
    await user.click(screen.getByRole('tab', { name: /^Narration/ }))
    expect(onTab.mock.calls).toEqual([['sounds'], ['narration']])
  })
})

describe('who may only listen', () => {
  it('hears every line and changes none', async () => {
    const { user, write, onMoment, play } = open({ may: 'listens' })
    await user.click(field(1))
    expect(field(1).readOnly).toBe(true)
    expect(screen.queryByRole('button', { name: 'Never say this' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Another line for this moment' })).toBeNull()
    const bar = within(screen.getByRole('region', { name: 'The narrator' }))
    expect(bar.queryByRole('button', { name: /Next moment/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Say line 1' }))
    expect(play).toHaveBeenCalled()
    field(1).blur()
    await user.keyboard('{Enter}')
    expect(write).not.toHaveBeenCalled()
    expect(onMoment).not.toHaveBeenCalled()
  })
})
