import { bentSamples } from '../../../shared/audition/ear/bend'
import { Decibels } from '../../../shared/audition/ear/decibels'
import { Level } from '../../../shared/audition/ear/level'
import { Shape } from '../../../shared/audition/ear/shape'
import { Sound } from '../../../shared/audition/ear/sound'
import type { BentSound } from '../../../shared/audition/soundChoice'

/**
 * Plays a sound the moment it is asked for (docs/specs/010-audition/audition.md, Sounds; Loudness): what a moment holds
 * lies decoded before it is wanted, a new sound takes the place of the one before it, and all stand at one loudness.
 */

/** What is played: a file, how it is bent, and how loud beside the others. */
export type Voice = Pick<BentSound, 'semitones' | 'stretch'> & {
  readonly url: string
  readonly gain: number
}

/** What is known of a sound once it is here: how long it lasts and its outline, 0 to 1. */
export type Known = { readonly seconds: number; readonly shape: readonly number[] }

export type Ears = {
  /** Fetches and decodes a sound; null when it cannot be had. */
  readonly ready: (url: string) => Promise<Known | null>
  /** Plays a sound over the one before it; answers how many seconds it is heard, 0 when it cannot be had. */
  readonly play: (voice: Voice) => Promise<number>
  readonly hush: () => void
}

type Decoded = Known & {
  readonly buffer: AudioBuffer
  readonly level: number
  readonly peak: number
}

const LOUDNESS_DB = -26.6
const OUTLINE_STEPS = 24
const FADE_SECONDS = 0.008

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

/** What lays a sound at the one loudness, times its own gain, and never past what a speaker can say. */
const gainOf = ({ level, peak }: Decoded, gain: number): number =>
  Math.min(Decibels.toAmplitude(LOUDNESS_DB - level) * gain, 1 / Math.max(peak, 1e-6))

const bentBuffer = (context: AudioContext, from: AudioBuffer, voice: Voice): AudioBuffer => {
  if (voice.semitones === 0 && voice.stretch === 1) return from
  const channels = Array.from({ length: from.numberOfChannels }, (_, channel) =>
    bentSamples(from.getChannelData(channel), from.sampleRate, voice),
  )
  const length = channels[0]?.length ?? 1
  const buffer = context.createBuffer(from.numberOfChannels, length, from.sampleRate)
  channels.forEach((samples, channel) => buffer.getChannelData(channel).set(samples))
  return buffer
}

export const createEars = (
  fetchBytes: (url: string) => Promise<ArrayBuffer>,
  openContext: () => AudioContext = () => new AudioContext({ latencyHint: 'interactive' }),
): Ears => {
  const sounds = new Map<string, Promise<Decoded | null>>()
  let opened: AudioContext | null = null
  let playing: { readonly source: AudioBufferSourceNode; readonly gain: GainNode } | null = null
  /** Counts the presses, so that a sound that arrives late never plays over a newer one. */
  let press = 0

  const contextOf = () => (opened ??= openContext())

  const soundAt = (url: string): Promise<Decoded | null> => {
    const known = sounds.get(url)
    if (known !== undefined) return known
    const loading = fetchBytes(url)
      .then((bytes) => contextOf().decodeAudioData(bytes))
      .then(read)
      .catch(() => {
        // The next press asks for it again.
        sounds.delete(url)
        return null
      })
    sounds.set(url, loading)
    return loading
  }

  const silence = () => {
    if (playing === null) return
    const { source, gain } = playing
    const now = contextOf().currentTime
    gain.gain.setTargetAtTime(0, now, FADE_SECONDS / 3)
    source.stop(now + FADE_SECONDS)
    playing = null
  }

  return {
    ready: soundAt,
    play: async (voice) => {
      const mine = ++press
      const context = contextOf()
      if (context.state !== 'running') void context.resume()
      const sound = await soundAt(voice.url)
      if (sound === null || mine !== press) return 0
      silence()
      const source = context.createBufferSource()
      const gain = context.createGain()
      source.buffer = bentBuffer(context, sound.buffer, voice)
      gain.gain.value = gainOf(sound, voice.gain)
      source.connect(gain).connect(context.destination)
      source.start()
      playing = { source, gain }
      return source.buffer.duration
    },
    hush: () => {
      press += 1
      silence()
    },
  }
}
