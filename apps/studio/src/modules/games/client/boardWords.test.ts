import { describe, expect, it } from 'vitest'
import type { GameCard, Word } from '../../../shared/games/gamesApi'
import { aboutTime, atWork, became, lead, since, underStop } from './boardWords'

const NOW = new Date('2030-01-02T12:00:00.000')
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString()

const game = (change: Partial<GameCard> = {}): GameCard => ({
  id: 'g1',
  name: 'Harbour Lights',
  slug: null,
  may: 'owns',
  agents: 2,
  heardAt: minutesAgo(1),
  lines: [],
  ...change,
})

const word = (change: Partial<Word> = {}): Word => ({
  id: 'w1',
  kind: 'wish',
  stop: 'changes',
  place: null,
  take: null,
  words: 'Warmer light',
  rating: null,
  yes: null,
  reach: 'item',
  by: 'Ada',
  mine: true,
  byAgent: false,
  at: minutesAgo(5),
  state: 'said',
  heldBy: null,
  says: null,
  endedAt: null,
  ...change,
})

describe('what the page says of agents', () => {
  it('counts them over the games they are at', () => {
    expect(lead([game()], NOW)).toBe('Two agents are at work, at Harbour Lights.')
    expect(lead([game({ agents: 1 }), game({ agents: 14 })], NOW)).toBe(
      '15 agents are at work, at 2 games.',
    )
    expect(lead([game({ agents: 0 })], NOW)).toBe('Nobody is at work now.')
  })

  it('says of a game that went quiet when it was last heard, never that agents are at it', () => {
    const quiet = game({ heardAt: minutesAgo(30) })
    expect(lead([quiet], NOW)).toBe('Nobody is at work now.')
    const view = {
      id: 'views',
      stops: [],
      items: [],
      more: false,
      plays: null,
      asks: null,
      audition: null,
    }
    const says = (change: Partial<GameCard>) => atWork(game({ lines: [view], ...change }), NOW)
    expect(says({ heardAt: minutesAgo(30) })).toEqual({ isBusy: false, says: 'Last heard 11:30' })
    expect(says({ heardAt: null }).says).toBe('Nothing heard yet')
    expect(says({ agents: 0 }).says).toBe('At rest')
    expect(says({ agents: 1 })).toEqual({ isBusy: true, says: 'One agent is at it' })
  })

  it('says that sounds are being made, also of a game that tells nothing', () => {
    const sounds = (now?: { says: string; since: string }) => ({
      id: 'sound',
      stops: [],
      more: false,
      plays: null,
      asks: null,
      audition: 'a1',
      items: [
        {
          id: 'docks',
          line: 'sound',
          name: 'A boat docks',
          at: minutesAgo(1),
          said: [],
          results: [{ stop: 'takes', ...(now && { now }) }],
        },
      ],
    })
    const silent = { heardAt: null, agents: 0 }
    const running = game({
      ...silent,
      lines: [sounds({ says: 'A judge listens', since: minutesAgo(1) })],
    })
    expect(atWork(running, NOW)).toEqual({ isBusy: true, says: 'Its sounds are being made' })
    expect(lead([running], NOW)).toBe('Sounds are being made.')
    expect(atWork(game({ ...silent, lines: [sounds()] }), NOW).says).toBe('At rest')
  })
})

describe('since', () => {
  it('is an hour today and a day before that', () => {
    expect(since(minutesAgo(10), NOW)).toBe('since 11:50')
    expect(since(minutesAgo(3 * 24 * 60), NOW)).toBe('since 30 Dec')
  })
})

describe('aboutTime', () => {
  it.each([
    [undefined, 'Nobody has timed it yet.'],
    [5, 'It takes seconds.'],
    [30, 'It takes about half a minute.'],
    [60, 'It takes about a minute.'],
    [420, 'It takes about 7 minutes.'],
    [17 * 60, 'It takes about 15 minutes.'],
    [59 * 60, 'It takes about an hour.'],
    [4 * 3600, 'It takes about 4 hours.'],
    [72 * 3600, 'It takes about 3 days.'],
  ])('says of %s seconds: %s', (seconds, says) => {
    expect(aboutTime(seconds)).toBe(says)
  })
})

describe('became', () => {
  it.each([
    [{}, 'Heard 11:55. Waits for the game to take it.'],
    [
      { state: 'taken', heldBy: 'Lane 1', says: 'Two fresh eyes look' },
      'Lane 1 has it. Two fresh eyes look',
    ],
    [{ state: 'taken' }, 'Somebody has it'],
    [{ state: 'plays', says: 'On the page' }, 'On the page'],
    [{ state: 'plays' }, 'Done'],
    [{ state: 'refused', says: 'Too dark' }, 'Not done: Too dark'],
    [{ state: 'refused' }, 'Not done: no reason was given'],
  ] as const)('says of %o: %s', (change, says) => {
    expect(became(word(change), NOW)).toBe(says)
  })
})

describe('underStop', () => {
  const at = { result: undefined, isLive: true, now: NOW }
  const busy = { stop: 'changes', now: { says: 'Lane 1 is at it', since: minutesAgo(10) } }

  it('puts an open word before what an agent does, and that before a word that plays', () => {
    const live = { ...at, result: busy }
    expect(underStop({ said: [word()] }, 'changes', live)).toMatchObject({ kind: 'open-word' })
    const played = [word({ state: 'plays' })]
    expect(underStop({ said: played }, 'changes', live)).toEqual({
      kind: 'now',
      text: 'Lane 1 is at it, since 11:50',
    })
    expect(underStop({ said: played }, 'changes', at)).toMatchObject({ kind: 'word' })
  })

  it('does not say that somebody works there once the game went quiet', () => {
    expect(underStop({ said: [] }, 'changes', { ...at, result: busy, isLive: false })).toBeNull()
  })

  it('shows what was said before the studio heard it, cut to a line, else the note or the time', () => {
    const heard = { words: 'Too many main subjects, and '.repeat(4), at: minutesAgo(9) }
    const shown = underStop({ said: [] }, 'changes', { ...at, result: { stop: 'changes', heard } })
    expect(shown).toMatchObject({ kind: 'word', isYours: true })
    expect(shown?.text).toHaveLength(60)
    const note = { stop: 'changes', note: 'eighth round', at: minutesAgo(9) }
    expect(underStop({ said: [] }, 'changes', { ...at, result: note })?.text).toBe('eighth round')
    const dated = { stop: 'changes', at: minutesAgo(9) }
    expect(underStop({ said: [] }, 'changes', { ...at, result: dated })?.text).toBe('since 11:51')
  })
})
