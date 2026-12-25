// Rules: audition.md, Music: a song is heard as loud as in the game, one passage goes over into the next, and what a
// person asks for anew ends what was heard.
import { describe, expect, it, vi } from 'vitest'
import { Decibels } from '../../../../shared/audition/ear/decibels'
import { MUSIC_DB } from '../../../../shared/audition/ear/heard'
import { createSongDeck } from './songDeck'
import { SongWays } from './songWays'

const tide = { file: 'tide', seconds: 60, level: -18 }
const ferry = { file: 'ferry', seconds: 90, level: -20 }

type Fake = { at: number; url: string; loops: boolean; isOn: boolean; loud: number }

const open = ({ lost = '', isBlocked = false } = {}) => {
  const lengths: Record<string, number> = { '/tide': 60, '/ferry': 90 }
  const said: string[] = []
  const voiceOf = (name: string) => {
    const now: Fake = { at: 0, url: '', loops: false, isOn: false, loud: 1 }
    return {
      now,
      voice: {
        cue: async ({ url, at, loops }: { url: string; at: number; loops: boolean }) => {
          Object.assign(now, { url, at, loops, isOn: false })
          return url !== lost
        },
        play: async () => {
          if (isBlocked) return false
          now.isOn = true
          said.push(`${name} ${now.url} from ${now.at.toFixed(1)}`)
          return true
        },
        hold: () => {
          now.isOn = false
        },
        second: () => now.at,
        hasEnded: () => !now.loops && now.at >= (lengths[now.url] ?? 0),
        fade: (to: number, seconds: number) => {
          now.loud = to
          if (seconds > 0.1) said.push(`${name} to ${to === 0 ? 'silence' : 'loud'} in ${seconds}`)
        },
      },
    }
  }
  const [one, other] = [voiceOf('one'), voiceOf('other')]
  let waiting: (() => void)[] = []
  const wake = vi.fn()
  const deck = createSongDeck({
    voices: { pair: [one.voice, other.voice], wake, duck: vi.fn() },
    urlOf: (file) => `/${file}`,
    after: (_, then) => {
      waiting.push(then)
      return () => undefined
    },
  })
  const settle = async () => {
    for (let index = 0; index < 8; index++) await Promise.resolve()
  }
  /** Lets so many seconds of music pass. */
  const pass = async (seconds: number) => {
    await settle()
    for (let tenth = 0; tenth < Math.round(seconds * 10); tenth++) {
      for (const { now } of [one, other]) {
        if (!now.isOn) continue
        const end = lengths[now.url] ?? 0
        now.at = now.loops ? (now.at + 0.1) % end : Math.min(end, now.at + 0.1)
      }
      const due = waiting
      waiting = []
      for (const then of due) then()
      await settle()
    }
  }
  return { deck, one: one.now, other: other.now, said, pass, wake }
}

const NOTHING_LOST = { onLost: () => undefined }

describe('a song', () => {
  it('is heard as loud as in the game, however loud it was made', async () => {
    const { deck, one, pass, wake } = open()
    deck.play({ file: 'tide', way: 'whole', passages: SongWays.whole(tide), ...NOTHING_LOST })
    expect(wake).toHaveBeenCalledOnce()
    expect(deck.get().playing).toEqual({ file: 'tide', way: 'whole' })
    await pass(1)
    expect(one.loud).toBeCloseTo(Decibels.toAmplitude(MUSIC_DB + 18))
    expect(deck.second()).toBeCloseTo(1)
  })

  it('says when it was heard to its end', async () => {
    const { deck, one, pass } = open()
    const onEnd = vi.fn()
    const passages = SongWays.whole(tide, 57)
    deck.play({ file: 'tide', way: 'whole', passages, onEnd, ...NOTHING_LOST })
    await pass(2)
    expect(onEnd).not.toHaveBeenCalled()
    await pass(2)
    expect(onEnd).toHaveBeenCalledOnce()
    expect(deck.get().playing).toBeNull()
    expect(one.isOn).toBe(false)
  })

  it('goes on over its end as the game loops it, and holds a little later', async () => {
    const { deck, one, pass } = open()
    deck.play({ file: 'tide', way: 'seam', passages: SongWays.seam(tide), ...NOTHING_LOST })
    await pass(9)
    expect(one.isOn).toBe(true)
    expect(deck.second()).toBeCloseTo(3)
    await pass(4)
    expect(one.isOn).toBe(false)
  })

  it('is told in short, each place going over into the next', async () => {
    const { deck, said, pass } = open()
    deck.play({ file: 'tide', way: 'short', passages: SongWays.inShort(tide), ...NOTHING_LOST })
    await pass(33)
    const begun = said.filter((line) => line.includes('from'))
    expect(begun.map((line) => line.split(' ')[0])).toEqual([
      'one',
      'other',
      'one',
      'other',
      'one',
      'other',
    ])
    expect(begun.at(-1)).toBe('other /tide from 54.8')
    expect(deck.get().playing).toBeNull()
  })
})

describe('the song before it', () => {
  it('goes over into it, and says which one is heard', async () => {
    const { deck, one, other, said, pass } = open()
    const change = { change: 'crossfade', seconds: 2 } as const
    const passages = SongWays.coming(ferry, tide, change)
    deck.play({ file: 'tide', way: 'coming', passages, ...NOTHING_LOST })
    await pass(3)
    expect(deck.get()).toEqual({ playing: { file: 'tide', way: 'coming' }, heard: 'ferry' })
    await pass(2)
    expect(deck.get().heard).toBe('tide')
    expect([one.isOn, other.isOn]).toEqual([true, true])
    expect(said).toEqual([
      'one /ferry from 45.0',
      'one to silence in 2',
      'other /tide from 0.0',
      'other to loud in 2',
    ])
    await pass(2)
    expect([one.isOn, other.isOn]).toEqual([false, true])
  })
})

describe('what is asked for anew', () => {
  it('ends what was heard, and only the last one plays', async () => {
    const { deck, one, said, pass } = open()
    const onEnd = vi.fn()
    const passages = SongWays.whole(tide)
    deck.play({ file: 'tide', way: 'whole', passages, onEnd, ...NOTHING_LOST })
    deck.play({
      file: 'ferry',
      way: 'whole',
      passages: SongWays.whole(ferry),
      ...NOTHING_LOST,
    })
    await pass(1)
    expect(said).toEqual(['one /ferry from 0.0'])
    deck.hold()
    await pass(1)
    expect(one.isOn).toBe(false)
    expect(onEnd).not.toHaveBeenCalled()
  })

  it('lets the next one follow at its end without a silence between them', async () => {
    const { deck, pass } = open()
    const states: unknown[] = []
    const last = { file: 'ferry', way: 'whole', passages: SongWays.whole(ferry) } as const
    const onEnd = () => deck.play({ ...last, ...NOTHING_LOST })
    deck.listen(() => states.push(deck.get().playing?.file ?? 'silence'))
    deck.play({
      file: 'tide',
      way: 'whole',
      passages: SongWays.whole(tide, 58),
      onEnd,
      ...NOTHING_LOST,
    })
    await pass(3)
    expect(new Set(states)).toEqual(new Set(['tide', 'ferry']))
    expect(deck.get().heard).toBe('ferry')
  })

  it('falls silent and says so when a song cannot be had, or the browser keeps it silent', async () => {
    for (const world of [{ lost: '/tide' }, { isBlocked: true }]) {
      const { deck, pass } = open(world)
      const onLost = vi.fn()
      deck.play({ file: 'tide', way: 'whole', passages: SongWays.whole(tide), onLost })
      await pass(1)
      expect(onLost).toHaveBeenCalledOnce()
      expect(deck.get().playing).toBeNull()
    }
  })
})
