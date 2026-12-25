import { DUCKED } from '../../../../shared/audition/ear/heard'
import type { SongVoice, SongVoices } from './songDeck'

/**
 * The two voices a song is heard with: a media element each, as the game plays its music, behind a gain of its own, so
 * that a telephone obeys its loudness too.
 */

/** A song that has not come by then is played as it is: a telephone may load nothing before it is played. */
const PATIENCE_MS = 2500
/** The music gives way to the narrator, and comes back, over about this long. */
const DUCK_SECONDS = 0.12
/** The state of a media element that can go on from where it stands. */
const HAVE_FUTURE_DATA = 3

type Element = HTMLAudioElement

/** Waits until an element stands ready at its second; false when it never will. */
const isReady = (audio: Element): Promise<boolean> =>
  new Promise((resolve) => {
    const events = ['canplay', 'seeked', 'error'] as const
    const end = (answer: boolean) => {
      clearTimeout(patience)
      for (const event of events) audio.removeEventListener(event, look)
      resolve(answer)
    }
    const look = () => {
      if (audio.error !== null) end(false)
      else if (audio.readyState >= HAVE_FUTURE_DATA && !audio.seeking) end(true)
    }
    const patience = setTimeout(() => end(audio.error === null), PATIENCE_MS)
    for (const event of events) audio.addEventListener(event, look)
    look()
  })

type Voice = SongVoice & { readonly unlock: () => void }

const createVoice = (context: AudioContext, to: AudioNode): Voice => {
  const audio = new Audio()
  const gain = context.createGain()
  audio.preload = 'auto'
  context.createMediaElementSource(audio).connect(gain).connect(to)
  let url = ''
  let ramp = { from: 0, to: 0, begins: 0, ends: 0 }
  /** Told by hand, as not every browser says how loud it is in the midst of a ramp. */
  const loudAt = (now: number): number => {
    const { from, to: goal, begins, ends } = ramp
    return now >= ends ? goal : from + ((goal - from) * (now - begins)) / (ends - begins)
  }
  return {
    // Loading within a press lets a telephone play it later, outside of one.
    unlock: () => {
      if (url === '') audio.load()
    },
    cue: (song) => {
      audio.pause()
      audio.loop = song.loops
      if (url !== song.url || audio.error !== null) {
        url = song.url
        audio.src = url
        audio.load()
      }
      audio.currentTime = song.at
      return isReady(audio)
    },
    play: () =>
      audio.play().then(
        () => true,
        () => false,
      ),
    hold: () => audio.pause(),
    second: () => audio.currentTime,
    hasEnded: () => audio.ended,
    fade: (loud, seconds) => {
      const now = context.currentTime
      ramp = { from: loudAt(now), to: loud, begins: now, ends: now + seconds }
      gain.gain.cancelScheduledValues(now)
      gain.gain.setValueAtTime(ramp.from, now)
      gain.gain.linearRampToValueAtTime(loud, ramp.ends)
    },
  }
}

export const createSongVoices = (context: () => AudioContext): SongVoices => {
  let opened: { readonly pair: readonly [Voice, Voice]; readonly under: GainNode } | null = null
  const open = () => {
    if (opened !== null) return opened
    const own = context()
    const under = own.createGain()
    under.connect(own.destination)
    opened = { pair: [createVoice(own, under), createVoice(own, under)], under }
    return opened
  }
  /** A voice that is there once it is asked for something: a browser opens no sound before a press. */
  const later = (index: 0 | 1): SongVoice => ({
    cue: (song) => open().pair[index].cue(song),
    play: () => open().pair[index].play(),
    hold: () => opened?.pair[index].hold(),
    second: () => opened?.pair[index].second() ?? 0,
    hasEnded: () => opened?.pair[index].hasEnded() ?? false,
    fade: (loud, seconds) => open().pair[index].fade(loud, seconds),
  })
  return {
    pair: [later(0), later(1)],
    wake: () => {
      for (const voice of open().pair) voice.unlock()
      if (context().state !== 'running') void context().resume()
    },
    duck: (isOn) => {
      if (opened === null) return
      opened.under.gain.setTargetAtTime(isOn ? DUCKED : 1, context().currentTime, DUCK_SECONDS)
    },
  }
}
