import { Heard } from '../../../shared/audition/ear/heard'
import type { BentSound } from '../../../shared/audition/soundChoice'
import { bentBuffer, type Decoded, type SoundShelf } from './soundShelf'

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
export type Known = Pick<Decoded, 'seconds' | 'shape'>

export type Ears = {
  /** Fetches and decodes a sound; null when it cannot be had. */
  readonly ready: (url: string) => Promise<Known | null>
  /** Plays a sound over the one before it; answers how many seconds it is heard, 0 when it cannot be had. */
  readonly play: (voice: Voice) => Promise<number>
  readonly hush: () => void
}

const FADE_SECONDS = 0.008

export const createEars = (shelf: SoundShelf): Ears => {
  let playing: { readonly source: AudioBufferSourceNode; readonly gain: GainNode } | null = null
  /** Counts the presses, so that a sound that arrives late never plays over a newer one. */
  let press = 0

  const silence = () => {
    if (playing === null) return
    const { source, gain } = playing
    const now = shelf.context().currentTime
    gain.gain.setTargetAtTime(0, now, FADE_SECONDS / 3)
    source.stop(now + FADE_SECONDS)
    playing = null
  }

  return {
    ready: shelf.at,
    play: async (voice) => {
      const mine = ++press
      const context = shelf.context()
      if (context.state !== 'running') void context.resume()
      const sound = await shelf.at(voice.url)
      if (sound === null || mine !== press) return 0
      silence()
      const source = context.createBufferSource()
      const gain = context.createGain()
      source.buffer = bentBuffer(context, sound.buffer, voice)
      gain.gain.value = Heard.gainOf(sound, voice.gain)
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
