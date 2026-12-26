import { bentSamples } from '../../../shared/audition/ear/bend'
import { Level } from '../../../shared/audition/ear/level'
import { Shape } from '../../../shared/audition/ear/shape'
import { Sound } from '../../../shared/audition/ear/sound'
import type { BentSound } from '../../../shared/audition/soundChoice'

/** The sounds of a game as they arrive: decoded and measured once, and at hand from then on. */

export type Decoded = {
  readonly buffer: AudioBuffer
  readonly seconds: number
  /** Its outline, 0 to 1. */
  readonly shape: readonly number[]
  /** Its loudest tenth of a second, in K-weighted dB. */
  readonly level: number
  readonly peak: number
}

export type SoundShelf = {
  readonly context: () => AudioContext
  /** Fetches and decodes a sound; null when it cannot be had. */
  readonly at: (url: string) => Promise<Decoded | null>
}

const OUTLINE_STEPS = 24

const read = (buffer: AudioBuffer): Decoded => {
  const sound: Sound = { rate: buffer.sampleRate, samples: buffer.getChannelData(0) }
  return {
    buffer,
    seconds: buffer.duration,
    shape: Shape.of(sound, OUTLINE_STEPS),
    level: Level.loudest(sound),
    peak: Sound.peak(sound),
  }
}

/** A sound at another pitch or length. */
export const bentBuffer = (
  context: AudioContext,
  from: AudioBuffer,
  bend: Pick<BentSound, 'semitones' | 'stretch'>,
): AudioBuffer => {
  if (bend.semitones === 0 && bend.stretch === 1) return from
  const channels = Array.from({ length: from.numberOfChannels }, (_, channel) =>
    bentSamples(from.getChannelData(channel), from.sampleRate, bend),
  )
  const length = channels[0]?.length ?? 1
  const buffer = context.createBuffer(from.numberOfChannels, length, from.sampleRate)
  channels.forEach((samples, channel) => buffer.getChannelData(channel).set(samples))
  return buffer
}

export const createSoundShelf = (
  fetchBytes: (url: string) => Promise<ArrayBuffer>,
  openContext: () => AudioContext = () => new AudioContext({ latencyHint: 'interactive' }),
): SoundShelf => {
  const sounds = new Map<string, Promise<Decoded | null>>()
  let opened: AudioContext | null = null
  const context = () => (opened ??= openContext())

  return {
    context,
    at: (url) => {
      const known = sounds.get(url)
      if (known !== undefined) return known
      const loading = fetchBytes(url)
        .then((bytes) => context().decodeAudioData(bytes))
        .then(read)
        .catch(() => {
          // The next press asks for it again.
          sounds.delete(url)
          return null
        })
      sounds.set(url, loading)
      return loading
    },
  }
}
