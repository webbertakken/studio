// Rules: audition.md, The round: a place of its own, today's sounds against the choice in one press, and a step into
// the moment that bothers a person.
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { OpenGame, Standing } from '../../../../shared/audition/auditionApi'
import { docks, lamp, readSheet } from '../../../../shared/audition/harbourLights.fixture'
import type { AuditionClient } from '../auditionClient'
import { castingCallsOf } from '../casting/castingCalls.fixture'
import { SoundsPage } from '../SoundsPage'

const evening = {
  id: 'evening',
  name: 'An evening',
  seconds: 40,
  film: 'scenes/evening.mp4',
  hits: [
    { at: 3, moment: 'boat.docks', where: { x: 0.25, y: 0.5 } },
    { at: 9, moment: 'boat.docks', where: { x: 0.75, y: 0.8 } },
    { at: 10, moment: 'boat.docks', line: 'docks.a' },
    { at: 12, moment: 'lamp.lit' },
  ],
}
const sheet = readSheet({
  moments: [docks, lamp],
  scenes: [evening, { ...evening, id: 'lost', film: 'scenes/lost.mp4' }],
})
const file = (digit: string, kind: string) => `${digit.repeat(64)}.${kind}`

const chosen = {
  pool: [
    { id: 'one', take: file('1', 'wav'), name: 'Rope', semitones: 0, stretch: 1, gain: 1 },
    { id: 'two', take: file('2', 'wav'), name: 'Fender', semitones: 0, stretch: 1, gain: 1 },
  ],
  more: [],
  settled: true,
  revision: 1,
}

const open = (sounds: OpenGame['sounds'] = {}, may: Standing = 'owns', round?: string) => {
  const onMoment = vi.fn()
  const onRound = vi.fn()
  const onLeaveRound = vi.fn()
  const game: OpenGame = {
    game: { id: 'g', name: 'Harbour Lights', may, pushedAt: '2026-12-25T03:00:00.000Z' },
    sheet,
    files: { 'scenes/evening.mp4': file('f', 'mp4') },
    takes: {},
    sounds,
    scripts: {},
    recordings: [],
    songs: {},
    music: {},
  }
  const pageAt = (at?: string) => (
    <SoundsPage
      game={game}
      sheet={sheet}
      moment="lamp.lit"
      castings={[]}
      hasJudge
      round={at}
      client={
        {
          fileUrl: (_: string, name: string) => `/files/${name}`,
          castings: () => castingCallsOf(),
        } as unknown as AuditionClient
      }
      onMoment={onMoment}
      onRound={onRound}
      onLeaveRound={onLeaveRound}
      tabs={[{ tab: 'sounds', settled: 0, of: 2 }]}
      onTab={vi.fn()}
      onGames={vi.fn()}
      access={null}
    />
  )
  const { rerender } = render(pageAt(round))
  const show = (at?: string) => rerender(pageAt(at))
  return { onMoment, onRound, onLeaveRound, user: userEvent.setup(), show }
}

const video = () => {
  const found = document.querySelector('video')
  if (found === null) throw new Error('no film')
  return found
}
const bar = () => within(screen.getByRole('region', { name: 'What is played' }))
const hand = () => document.querySelector('.round-hand')?.textContent

/** Ears that are never spoken to: no sound of these games ever arrives. */
class DeafContext {
  currentTime = 0
  state = 'running'
  destination = {}
  createGain = () => ({ gain: { setTargetAtTime: () => undefined }, connect: () => undefined })
}

/** Lets the page draw so many frames. */
const frames = (count: number) =>
  act(async () => {
    for (let frame = 0; frame < count; frame += 1)
      await new Promise((resolve) => requestAnimationFrame(resolve))
  })

beforeAll(() => {
  HTMLMediaElement.prototype.play = vi.fn(async () => undefined)
  HTMLMediaElement.prototype.pause = vi.fn()
  vi.stubGlobal('AudioContext', DeafContext)
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 404 })),
  )
})

describe('the way into a round', () => {
  it('is the first place of the strip, for a round whose film is there', async () => {
    const { user, onRound } = open()
    const strip = within(screen.getByRole('toolbar', { name: 'Moments' }))
    const [first] = strip.getAllByRole('button')
    expect(first).toBe(strip.getByRole('button', { name: 'An evening' }))
    expect(strip.getAllByRole('button')).toHaveLength(3)
    if (first !== undefined) await user.click(first)
    await user.keyboard('b')
    expect(onRound.mock.calls).toEqual([
      ['lamp.lit', 'evening'],
      ['lamp.lit', 'evening'],
    ])
  })

  it('leads back to where it was opened from', async () => {
    const { user, onMoment, onLeaveRound } = open({}, 'owns', 'evening')
    await user.keyboard('b')
    expect(onLeaveRound).toHaveBeenCalledTimes(1)
    expect(onMoment).not.toHaveBeenCalled()
  })
})

describe('a whole round', () => {
  it('shows a ring and a name where a sound is heard, and lights its row', async () => {
    open({}, 'owns', 'evening')
    expect(hand()).toContain('Nothing heard yet')
    await userEvent.keyboard(' ')
    await frames(2)
    video().currentTime = 9.01
    await frames(2)
    expect(document.querySelector<HTMLElement>('.round-film .ring')).not.toBeNull()
    expect(document.querySelector('.ring-name')?.textContent).toBe('A boat docks')
    expect(document.querySelector('.lane[data-here]')?.textContent).toContain('A boat docks')
    expect(hand()).toContain('No sound in the game yet, nothing chosen yet')
  })

  it('changes sides with one press, and says whose sounds they are', async () => {
    const { user } = open({ 'boat.docks': chosen }, 'owns', 'evening')
    const sounds = screen.getByRole('button', { name: /^Sounds/ })
    expect(sounds.textContent).toContain('1 of 2 chosen, the rest today’s')
    await user.click(screen.getByRole('button', { name: 'A boat docks, settled', pressed: false }))
    expect(hand()).toContain('Rope, Fender')
    await user.keyboard('c')
    expect(sounds.textContent).toContain('as the game sounds today')
    expect(bar().getByRole('button', { name: 'Today’s', pressed: true })).toBeTruthy()
    expect(hand()).toContain('No sound in the game yet')
  })

  it('has nothing to change while nothing is chosen', () => {
    open({}, 'owns', 'evening')
    expect(bar().getByRole<HTMLButtonElement>('button', { name: 'Today’s' }).disabled).toBe(true)
  })

  it('steps into the moment in hand, and stands at its second when it is come back to', async () => {
    const { user, onMoment, show } = open({}, 'listens', 'evening')
    await user.keyboard('xx')
    expect(video().currentTime).toBeCloseTo(8.88)
    await user.click(screen.getByRole('button', { name: /Hear its sounds/ }))
    expect(onMoment).toHaveBeenCalledWith('boat.docks')
    show()
    expect(screen.queryByRole('region', { name: 'An evening' })).toBeNull()
    show('evening')
    expect(video().currentTime).toBeCloseTo(8.88)
    expect(hand()).toContain('A boat docks')
  })

  it('goes to a second by its slider and shuts a voice', async () => {
    const { user } = open({}, 'owns', 'evening')
    const slider = screen.getByRole('slider', { name: 'The second of the round' })
    slider.focus()
    expect(slider.getAttribute('aria-valuetext')).toBe('0.0 s of 40 s')
    const narrator = screen.getByRole('button', { name: /^Narrator/ })
    await user.click(narrator)
    expect(narrator.getAttribute('aria-pressed')).toBe('false')
  })
})
