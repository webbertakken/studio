import { DUCKED } from '../../../../shared/audition/ear/heard'
import { bentBuffer, type Decoded, type SoundShelf } from '../soundShelf'
import type { Channel, Laid, RoundEars } from './roundPlayer'

/** Plays many sounds at once, each at its own second and its own loudness, in three voices that can be shut. */

const FADE_SECONDS = 0.008
/** A held sound and a song go away over this long, so that their end is no click. */
const ENDING_SECONDS = 0.03
/** The music gives way to the narrator, and comes back, over about this long. */
const DUCK_SECONDS = 0.12

type Playing = {
  readonly channel: Channel
  readonly source: AudioBufferSourceNode
  readonly gain: GainNode
}

export const createRoundEars = (shelf: SoundShelf): RoundEars => {
  const sounds = new Map<string, Decoded>()
  const bent = new Map<string, AudioBuffer>()
  const voices = new Map<Channel, GainNode>()
  const playing = new Set<Playing>()
  const shut = new Set<Channel>()
  let isDucked = false

  const voiceOf = (channel: Channel): GainNode => {
    const known = voices.get(channel)
    if (known !== undefined) return known
    const context = shelf.context()
    const voice = context.createGain()
    voice.connect(context.destination)
    voices.set(channel, voice)
    return voice
  }

  const bufferOf = (sound: Decoded, { url, semitones, stretch }: Laid): AudioBuffer => {
    const name = `${url} ${semitones} ${stretch}`
    const known = bent.get(name)
    if (known !== undefined) return known
    const buffer = bentBuffer(shelf.context(), sound.buffer, { semitones, stretch })
    bent.set(name, buffer)
    return buffer
  }

  /** Brings a voice to where it stands: shut, under the narrator, or as it is. */
  const bring = (channel: Channel, seconds: number) => {
    const open = channel === 'music' && isDucked ? DUCKED : 1
    voiceOf(channel).gain.setTargetAtTime(
      shut.has(channel) ? 0 : open,
      shelf.context().currentTime,
      seconds,
    )
  }

  return {
    ready: async (url) => {
      const sound = await shelf.at(url)
      if (sound !== null) sounds.set(url, sound)
      return sound
    },
    wake: () => {
      const context = shelf.context()
      if (context.state !== 'running') void context.resume()
    },
    lay: (laid) => {
      const sound = sounds.get(laid.url)
      if (sound === undefined) return
      const buffer = bufferOf(sound, laid)
      if (!laid.loops && laid.from >= buffer.duration) return
      const context = shelf.context()
      const at = context.currentTime + laid.after
      const source = context.createBufferSource()
      const gain = context.createGain()
      source.buffer = buffer
      source.loop = laid.loops
      gain.gain.value = laid.gain
      if (laid.lasts !== undefined)
        gain.gain.setTargetAtTime(0, at + laid.lasts - ENDING_SECONDS, ENDING_SECONDS / 3)
      source.connect(gain).connect(voiceOf(laid.channel))
      const one = { channel: laid.channel, source, gain }
      playing.add(one)
      source.addEventListener('ended', () => playing.delete(one))
      source.start(at, laid.from % buffer.duration, laid.lasts)
    },
    hush: (channel) => {
      const now = shelf.context().currentTime
      for (const one of playing) {
        if (channel !== undefined && one.channel !== channel) continue
        one.gain.gain.setTargetAtTime(0, now, FADE_SECONDS / 3)
        one.source.stop(now + FADE_SECONDS)
        playing.delete(one)
      }
    },
    open: (channel, isOpen) => {
      if (isOpen) shut.delete(channel)
      else shut.add(channel)
      bring(channel, FADE_SECONDS)
    },
    duck: (isOn) => {
      if (isOn === isDucked) return
      isDucked = isOn
      bring('music', DUCK_SECONDS)
    },
  }
}
