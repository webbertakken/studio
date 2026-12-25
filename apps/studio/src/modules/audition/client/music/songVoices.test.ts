// Rules: audition.md, Music: a song is streamed as the game streams it, it waits until it stands at its second, and a
// telephone obeys its loudness too.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSongVoices } from './songVoices'

class FakeAudio extends EventTarget {
  static made: FakeAudio[] = []
  src = ''
  preload = ''
  loop = false
  error: object | null = null
  readyState = 0
  seeking = false
  ended = false
  currentTime = 0
  loads = 0
  isOn = false
  isBlocked = false
  constructor() {
    super()
    FakeAudio.made.push(this)
  }
  load() {
    this.loads += 1
  }
  play() {
    if (this.isBlocked) return Promise.reject(new Error('blocked'))
    this.isOn = true
    return Promise.resolve()
  }
  pause() {
    this.isOn = false
  }
  /** Says that something came of what was asked. */
  comes(event: string, change: Partial<FakeAudio> = {}) {
    Object.assign(this, change)
    this.dispatchEvent(new Event(event))
  }
}

const openContext = () => {
  const ramps: string[] = []
  const ducks: number[] = []
  const context = {
    currentTime: 10,
    state: 'suspended',
    destination: {},
    resume: vi.fn(async () => undefined),
    createMediaElementSource: () => ({ connect: (to: unknown) => to }),
    createGain: () => ({
      gain: {
        cancelScheduledValues: () => undefined,
        setValueAtTime: (from: number, at: number) => ramps.push(`${from.toFixed(2)} at ${at}`),
        linearRampToValueAtTime: (to: number, at: number) => ramps.push(`${to} at ${at}`),
        setTargetAtTime: (to: number) => ducks.push(to),
      },
      connect: (to: unknown) => to,
    }),
  }
  return { context, ramps, ducks }
}

const open = () => {
  const world = openContext()
  const voices = createSongVoices(() => world.context as unknown as AudioContext)
  return { ...world, voices, voice: voices.pair[0] }
}
const audio = () => {
  const [first] = FakeAudio.made
  if (first === undefined) throw new Error('no element was made')
  return first
}

beforeEach(() => {
  FakeAudio.made = []
  vi.stubGlobal('Audio', FakeAudio)
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const tide = { url: '/tide', at: 30, loops: false }

describe('the voices of a song', () => {
  it('open with the press, both of them, so that a telephone lets the second one follow', () => {
    const { voices, context } = open()
    expect(FakeAudio.made).toHaveLength(0)
    voices.wake()
    expect(FakeAudio.made.map((one) => one.loads)).toEqual([1, 1])
    expect(context.resume).toHaveBeenCalledOnce()
  })

  it('wait until the song stands at its second', async () => {
    const { voice } = open()
    const cued = voice.cue(tide)
    const told = vi.fn()
    void cued.then(told)
    audio().comes('canplay', { readyState: 4, seeking: true })
    await Promise.resolve()
    expect(told).not.toHaveBeenCalled()
    audio().comes('seeked', { seeking: false })
    expect(await cued).toBe(true)
    expect(audio()).toMatchObject({ src: '/tide', currentTime: 30, loads: 1 })
  })

  it('load a song once, wherever in it they go', async () => {
    const { voice } = open()
    void voice.cue(tide)
    audio().comes('canplay', { readyState: 4 })
    expect(await voice.cue({ ...tide, at: 70 })).toBe(true)
    expect(audio()).toMatchObject({ currentTime: 70, loads: 1 })
  })

  it('say that a song cannot be had, and load it anew the next time', async () => {
    const { voice } = open()
    const cued = voice.cue(tide)
    audio().comes('error', { error: {} })
    expect(await cued).toBe(false)
    void voice.cue(tide)
    expect(audio().loads).toBe(2)
  })

  it('play what a telephone does not load by itself', async () => {
    const { voice } = open()
    const cued = voice.cue(tide)
    vi.advanceTimersByTime(3000)
    expect(await cued).toBe(true)
    expect(await voice.play()).toBe(true)
    audio().isBlocked = true
    expect(await voice.play()).toBe(false)
  })

  it('go from where their loudness is to where it should be', () => {
    const { voice, context, ramps } = open()
    voice.fade(0.5, 2)
    context.currentTime = 11
    voice.fade(0, 1)
    expect(ramps).toEqual(['0.00 at 10', '0.5 at 12', '0.25 at 11', '0 at 12'])
  })

  it('give way to the narrator', () => {
    const { voices, ducks } = open()
    voices.duck(true)
    expect(ducks).toEqual([])
    voices.wake()
    voices.duck(true)
    voices.duck(false)
    expect(ducks).toEqual([0.3, 1])
  })
})
