// Rules: audition.md, The round: many sounds at once, each from its second and as loud as the game plays it, and three
// voices that fall silent by themselves.
import { describe, expect, it } from 'vitest'
import type { Decoded } from '../soundShelf'
import { createRoundEars } from './roundEars'
import type { Laid } from './roundPlayer'

const RATE = 100

const buffer = (seconds: number) => {
  const samples = new Float32Array(seconds * RATE)
  return {
    duration: seconds,
    length: samples.length,
    sampleRate: RATE,
    numberOfChannels: 1,
    getChannelData: () => samples,
  }
}

const openContext = () => {
  const started: { at: number; from: number; loops: boolean; lasts: number | undefined }[] = []
  const stopped: number[] = []
  const gains: { value: number; faded: [to: number, at: number][] }[] = []
  let made = 0
  const context = {
    currentTime: 10,
    state: 'suspended',
    destination: {},
    resume: async () => {
      context.state = 'running'
    },
    createBuffer: (_channels: number, length: number) => {
      made += 1
      return buffer(length / RATE)
    },
    createGain: () => {
      const gain = { value: 1, faded: [] as [number, number][] }
      gains.push(gain)
      return {
        gain: Object.assign(gain, {
          setTargetAtTime: (to: number, at: number) => gain.faded.push([to, at]),
        }),
        connect: (to: unknown) => to,
      }
    },
    createBufferSource: () => {
      const source = {
        loop: false,
        start: (at: number, from: number, lasts?: number) =>
          started.push({ at, from, loops: source.loop, lasts }),
        stop: (at: number) => stopped.push(at),
        connect: (to: unknown) => to,
        addEventListener: () => undefined,
      }
      return source
    },
  }
  return { context, started, stopped, gains, made: () => made }
}

const open = async () => {
  const world = openContext()
  const decoded = (seconds: number) =>
    ({ buffer: buffer(seconds), seconds, shape: [], level: -20, peak: 0.5 }) as unknown as Decoded
  const ears = createRoundEars({
    context: () => world.context as unknown as AudioContext,
    at: async (url) => (url === '/lost' ? null : decoded(url === '/horn' ? 2 : 1)),
  })
  await Promise.all(['/rope', '/horn', '/lost'].map(ears.ready))
  return { ears, ...world }
}

const rope: Laid = {
  url: '/rope',
  channel: 'sounds',
  semitones: 0,
  stretch: 1,
  gain: 0.5,
  after: 0.1,
  from: 0,
  loops: false,
}

describe('the ears of a round', () => {
  it('begin a sound so many seconds from now, at its own gain', async () => {
    const { ears, started, gains } = await open()
    ears.lay(rope)
    expect(started).toEqual([{ at: 10.1, from: 0, loops: false, lasts: undefined }])
    expect(gains.map((one) => one.value)).toContain(0.5)
  })

  it('go on with a held sound where it is in its loop, until it ends', async () => {
    const { ears, started, gains } = await open()
    ears.lay({ ...rope, url: '/horn', after: 0, from: 5, lasts: 3, loops: true })
    expect(started).toEqual([{ at: 10, from: 1, loops: true, lasts: 3 }])
    expect(gains[0]?.faded[0]?.[0]).toBe(0)
    expect(gains[0]?.faded[0]?.[1]).toBeCloseTo(12.97)
  })

  it('leave out a sound that is over, or that never came', async () => {
    const { ears, started } = await open()
    ears.lay({ ...rope, from: 4 })
    ears.lay({ ...rope, url: '/lost' })
    expect(started).toEqual([])
  })

  it('bend a sound once, however often it is heard', async () => {
    const { ears, started, made } = await open()
    for (const after of [0, 0.1, 0.2]) ears.lay({ ...rope, after, semitones: 3 })
    expect([started.length, made()]).toEqual([3, 1])
  })

  it('hush one voice, or all of them', async () => {
    const { ears, stopped } = await open()
    ears.lay(rope)
    ears.lay({ ...rope, channel: 'music' })
    ears.hush('sounds')
    expect(stopped).toHaveLength(1)
    ears.hush()
    expect(stopped).toHaveLength(2)
  })

  it('open and shut a voice while it is heard', async () => {
    const { ears, gains } = await open()
    ears.open('narrator', false)
    ears.open('narrator', true)
    expect(gains.flatMap((one) => one.faded.map(([to]) => to))).toEqual([0, 1])
  })

  it('play the music lower while the narrator speaks, and leave it shut when it is', async () => {
    const { ears, gains } = await open()
    const heard = () => gains.flatMap((one) => one.faded.map(([to]) => to))
    ears.duck(true)
    ears.duck(true)
    ears.duck(false)
    expect(heard()).toEqual([0.3, 1])
    ears.open('music', false)
    ears.duck(true)
    expect(heard().slice(2)).toEqual([0, 0])
    ears.open('music', true)
    expect(heard().at(-1)).toBe(0.3)
  })

  it('wake within the press that asks for sound', async () => {
    const { ears, context } = await open()
    ears.wake()
    expect(context.state).toBe('running')
  })
})
