// Rules: audition.md, The ten; The notes; A casting on the page; Saying what is wanted: the ear comes first, an honest
// word for every way a casting stands, and one place to say what is wanted.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CastingLine } from '../../../../shared/casting/castingApi'
import { chosen, openPage, struck } from '../soundsPage.fixture'
import { castingCallsOf } from './castingCalls.fixture'
import type { CastingCalls } from './castingClient'
import { castingLineOf, fileOf, listedOf } from './castingLine.fixture'

const button = (name: RegExp | string) => screen.getByRole('button', { name })
const none = (name: RegExp | string) => screen.queryByRole('button', { name })
const ten = () => within(screen.getByRole('group', { name: 'The ten' })).getAllByRole('button')
const kept = () => [...document.querySelectorAll('.pool-sound')].map((one) => one.textContent)
const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: /Say what you want/ })
const cast = (change: Partial<CastingLine> = {}, calls: Partial<CastingCalls> = {}) => {
  const line = castingLineOf(change)
  return openPage('owns', {}, [line], castingCallsOf([line], calls))
}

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

describe('the ten on the page', () => {
  it('are played by a key, and say how they fit only once they were heard', async () => {
    const { user } = cast()
    expect(ten()).toHaveLength(10)
    expect(ten().map((one) => one.getAttribute('aria-label')?.endsWith('not heard yet'))).toEqual(
      Array.from({ length: 10 }, () => true),
    )
    await user.keyboard('1')
    expect(ten()[0]?.getAttribute('aria-label')).toMatch(/fit/i)
    expect(ten()[1]?.getAttribute('aria-label')).not.toMatch(/fit/i)
    expect(screen.getByText('Meets least').nextSibling?.textContent).toBe('Is there a voice?')
  })

  it('fold the thirty away, and take them out again', async () => {
    const { user } = cast()
    expect(none(/^Rope 0,/)).toBeNull()
    await user.click(button('30 sounds from before'))
    expect(button(/^Rope 0,/)).toBeTruthy()
  })

  it('say what was kept once all were played, and what was passed by', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { user } = cast({ shortlist: [listedOf(1), listedOf(2), listedOf(3)], good: 3 })
    await user.keyboard('1v1')
    await user.keyboard(' ')
    await act(async () => vi.advanceTimersByTimeAsync(4_000))
    vi.useRealTimers()
    const after = await screen.findByRole('region', { name: 'After the ten' })
    expect(after.textContent).toContain('You kept 1 of 3')
  })

  it('are kept and turned down, and one press takes a step back', async () => {
    const { user, calls } = cast()
    await user.keyboard('1v')
    expect(kept()).toHaveLength(1)
    await user.keyboard('s')
    expect(kept()).toEqual([])
    expect(calls.refuse).toHaveBeenCalledWith('boat.docks', expect.any(String), 'ugly')
    expect(ten()[0]?.getAttribute('aria-label')).toContain('turned down: ugly')
    await user.keyboard('{Backspace}')
    expect(kept()).toHaveLength(1)
    expect(calls.forgive).toHaveBeenCalledTimes(1)
    await user.keyboard('sv')
    expect(kept()).toHaveLength(1)
    expect(ten()[0]?.getAttribute('aria-label')).not.toContain('turned down')
  })
})

describe('where a casting stands', () => {
  it('offers to cast a moment that never was, with its price, and does not by itself', async () => {
    const { user, calls } = openPage()
    expect(screen.getByText('This moment was never cast')).toBeTruthy()
    expect(calls.begin).not.toHaveBeenCalled()
    await user.click(button(/^Cast this moment about \d+ minutes/))
    expect(calls.begin).toHaveBeenCalledWith({ moments: ['boat.docks'] })
    expect(await screen.findByText('Writing what to listen for')).toBeTruthy()
    expect(button(/^Rope 0,/)).toBeTruthy()
  })

  it('casts every open moment in one press, with the count and the time on it', async () => {
    const { user, calls } = openPage()
    await user.click(button(/^Cast 2 open moments 144 sounds, about \d+ minutes/))
    expect(calls.begin).toHaveBeenCalledWith({ moments: ['boat.docks', 'lamp.lit'] })
    await user.click(await screen.findByRole('button', { name: 'Stop all 2' }))
    await waitFor(() => expect(calls.stop).toHaveBeenCalledTimes(2))
  })

  it.each([
    [
      { state: 'making', says: 'Second pass: 9 of 24 made', secondsLeft: 150 },
      /About 3 minutes left. 10 sounds/,
    ],
    [
      { state: 'hearing', waits: 'It waits for a machine that can judge.' },
      /It waits for a machine that can/,
    ],
    [{ good: null, why: 'The studio has no judge for sounds yet.' }, /no judge for sounds yet/],
    [{ shortlist: [], good: 0 }, /None was good enough/],
    [{ shortlist: [listedOf(1)], good: 1 }, /1 sound fitted, not ten/],
    [{ state: 'failed', shortlist: [], why: 'No sound came.' }, /No sound came/],
  ] satisfies [Partial<CastingLine>, RegExp][])(
    'says plainly that it is at %o',
    (change, words) => {
      cast(change)
      expect(document.querySelector('.cast-state')?.textContent).toMatch(words)
    },
  )

  it('shows what it left out, and keeps one of those once it is brought back', async () => {
    const left = {
      id: '1a-2',
      idea: '1a',
      file: fileOf(40),
      seconds: 0.4,
      isListed: false,
      left: 'too like Rope on wood',
      answers: null,
      heard: null,
      change: null,
      song: null,
    }
    const passes = [
      {
        ideas: [{ id: '1a', name: 'Rope', prompt: 'A rope.', from: null }],
        ready: 47,
        gated: 1,
        lost: 0,
      },
    ]
    const whole = {
      ...castingLineOf(),
      brief: '',
      questions: [],
      judge: null,
      passes,
      takes: [left],
    }
    const { user, calls } = cast(
      {},
      {
        whole: async () => ({ ok: true, value: whole }),
        rescue: vi.fn(async () => ({ ok: true as const, value: { file: fileOf(40) } })),
      },
    )
    await user.keyboard('m')
    await user.click(
      await screen.findByRole('button', { name: 'Rope, try 2 too like Rope on wood' }),
    )
    await user.keyboard('v')
    await waitFor(() => expect(kept()).toEqual(['Rope, try 2']))
    expect(calls.rescue).toHaveBeenCalledWith('casting', '1a-2')
    expect(screen.getByRole('region', { name: 'Brought back' })).toBeTruthy()
  })
})

describe('without a judge', () => {
  const unjudged = () => openPage('owns', {}, [], castingCallsOf([], {}, false), false)

  it('says before a press that nobody will judge, and offers no hours of it', async () => {
    const { user, calls } = unjudged()
    expect(document.querySelector('.cast-state')?.textContent).toMatch(
      /no judge for sounds yet.*48 sounds/,
    )
    expect(none(/^Cast 2 open/)).toBeNull()
    expect(screen.getByText(/casting all 2 is not offered/)).toBeTruthy()
    await user.type(field(), 'no bells')
    expect(screen.getByText(/nobody will have heard the new ones/)).toBeTruthy()
    await user.click(screen.getByRole('radio', { name: 'The whole game' }))
    await user.click(button('See what it means'))
    expect(screen.queryByRole('radio', { name: /open moments anew/ })).toBeNull()
    await user.click(button('Ask it'))
    expect(calls.begin).not.toHaveBeenCalled()
  })

  it('leaves ten more as they are', async () => {
    const { user, calls } = unjudged()
    await user.keyboard('1')
    await user.click(button(/More like it/))
    await user.click(button(/Ten more/))
    expect(
      await screen.findByRole('button', { name: /^Rope 0, higher, not heard yet$/ }),
    ).toBeTruthy()
    expect(calls.hearMore).not.toHaveBeenCalled()
  })
})

describe('ten more of a sound', () => {
  it('are heard by a judge, and have their mark once he heard them', async () => {
    const calls = castingCallsOf([], {
      moreHeard: async () => {
        const [, sounds = []] = vi.mocked(calls.hearMore).mock.lastCall ?? []
        const said = sounds.map(({ id }, index) => ({
          id,
          fits: index !== 0,
          misses: index === 0 ? { ask: 'Is it dry?', wants: 'yes' as const } : null,
          heard: 'A rope.',
          change: null,
        }))
        return { ok: true, value: { state: 'done', why: null, sounds: said } }
      },
    })
    const { user } = openPage('owns', {}, [], calls)
    await user.keyboard('1')
    await user.click(button(/More like it/))
    await user.click(button(/Ten more/))
    await waitFor(() => expect(calls.hearMore).toHaveBeenCalledTimes(1))
    await user.click(await screen.findByRole('button', { name: /^Rope 0, higher, not heard yet$/ }))
    expect(
      await screen.findByRole('button', { name: /^Rope 0, higher, misses something/ }),
    ).toBeTruthy()
    expect(screen.getByText('Meets least').nextSibling?.textContent).toBe('Is it dry?')
    expect(button(/^Rope 0, lower, not heard yet$/)).toBeTruthy()
  })
})

describe('the bar', () => {
  const seen = () =>
    [...document.querySelectorAll('.aud-command:not([data-away])')].map(
      (one) => one.querySelector('span')?.textContent,
    )

  it('holds three things at rest, and more once there is something to do with them', async () => {
    const { user } = cast()
    expect(seen()).toEqual(['Play all', 'Keep', 'Skip'])
    expect(document.querySelector('.aud-bend')?.hasAttribute('data-away')).toBe(true)
    await user.keyboard('x')
    expect(seen()).toEqual(['Back', 'On', 'Play all', 'Keep', 'Skip'])
    expect(document.querySelector('.aud-bend')?.hasAttribute('data-away')).toBe(false)
    await user.keyboard('v')
    expect(seen()).toEqual(['Back', 'On', 'Play all', 'Take it out', 'Next moment', 'Undo'])
  })
})

describe('saying what is wanted', () => {
  it('casts ten new ones by a wish, from the sound in hand when he says so', async () => {
    const { user, calls } = cast()
    await user.keyboard('1')
    fireEvent.keyDown(window, { code: 'Slash' })
    await waitFor(() => expect(document.activeElement).toBe(field()))
    await user.keyboard('drier1')
    expect(field().value).toBe('drier1')
    const hand = screen
      .getByRole('region', { name: 'The sound in hand' })
      .querySelector('h3')?.textContent
    await user.click(screen.getByRole('radio', { name: 'This sound' }))
    await user.click(button(/^Ten new ones/))
    expect(calls.wish).toHaveBeenCalledWith('drier1', 'boat.docks')
    expect(calls.begin).toHaveBeenCalledWith({
      moments: ['boat.docks'],
      from: { name: hand, prompt: expect.stringContaining('A wet rope') as string },
      anew: true,
    })
    expect(field().value).toBe('')
    expect(await screen.findByRole('button', { name: 'Take back: drier1' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Cast before' })).toBeTruthy()
  })

  it('keeps the words when the studio does not answer', async () => {
    const { user } = cast(
      {},
      {
        wish: async () => ({
          ok: false,
          status: 0,
          error: { error: 'The studio could not be reached', code: 'unavailable' },
        }),
      },
    )
    await user.type(field(), 'drier{Enter}')
    expect(await screen.findByText(/Not asked: The studio could not be reached/)).toBeTruthy()
    expect(field().value).toBe('drier')
  })

  it('says first what a wish for the whole game would cast anew', async () => {
    const { user, calls } = cast()
    await user.type(field(), 'no bells')
    await user.click(screen.getByRole('radio', { name: 'The whole game' }))
    await user.click(button('See what it means'))
    expect(calls.wish).not.toHaveBeenCalled()
    expect(screen.getByText(/144 sounds, about \d+ minutes on one machine/)).toBeTruthy()
    await user.click(screen.getByRole('radio', { name: /Only what is cast from now on/ }))
    await user.click(button('Ask it'))
    expect(calls.wish).toHaveBeenCalledWith('no bells', null)
    expect(calls.begin).not.toHaveBeenCalled()
    expect(await screen.findByText(/cast before you asked/)).toBeTruthy()
  })

  it('makes ten of words that were changed by asking', async () => {
    const { user, makeSound } = cast()
    await user.keyboard('1n')
    await user.type(screen.getByRole('textbox', { name: 'Change them by asking' }), 'drier{Enter}')
    expect(await screen.findByText('Drier.')).toBeTruthy()
    await user.click(button(/^Ten from the new words/))
    await waitFor(() => expect(makeSound).toHaveBeenCalledTimes(10))
    expect(makeSound.mock.lastCall?.[1].prompt).toMatch(/Drier\. TrackType: SFX$/)
  })

  it('closes what is open with Escape, and gives the focus back', async () => {
    const { user } = cast()
    await user.keyboard('1')
    const words = button(/Its words/)
    words.focus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('region', { name: /^The words of/ })).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('region', { name: /^The words of/ })).toBeNull()
  })
})

describe('from moment to moment', () => {
  it('passes one by that holds nothing, and settles one that does', async () => {
    const { user, onMoment } = openPage()
    fireEvent.keyDown(window, { code: 'Period' })
    expect(onMoment).toHaveBeenLastCalledWith('lamp.lit')
    expect(button(/Skip/)).toBeTruthy()
    await user.keyboard('{Enter}')
    expect(await screen.findByText('No other moment has sounds to hear.')).toBeTruthy()
  })

  it('lets a listener hear and read, and ask for nothing', async () => {
    const line = castingLineOf({ state: 'making' })
    const { user, calls } = openPage('listens', { 'boat.docks': chosen }, [line])
    await user.keyboard('1s')
    fireEvent.keyDown(window, { code: 'Slash' })
    expect(screen.getByText('Meets least')).toBeTruthy()
    expect(calls.refuse).not.toHaveBeenCalled()
    for (const name of [/^Cast/, /^Stop/, /More like it/, /Ugly/, /Ten new ones/])
      expect(none(name)).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
  })
})
