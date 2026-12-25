import type { StudioEnv } from '../../../server/env'
import { isDevelopment } from '../../../server/env'
import type { VoiceStanding } from '../../../shared/audition/auditionApi'
import { Wav } from '../../../shared/audition/ear/wav'
import { messageOf } from '../../../shared/kernel'
import { telemetry } from '../../../shared/telemetry'

/**
 * The hosted voice that says a line (docs/specs/010-audition/audition.md, Money): one call a line, and a question that
 * costs nothing, whether the studio's key may ask for one.
 */

export type Asked = { readonly voice: string; readonly model: string; readonly text: string }

export type Spoken =
  | {
      readonly ok: true
      readonly data: ArrayBuffer
      readonly ext: 'mp3' | 'wav'
      /** What the voice's maker counted; null when it did not say. */
      readonly characters: number | null
    }
  | {
      readonly ok: false
      readonly why: string
      /** Whether the characters may have been counted all the same. */
      readonly mayBeCounted: boolean
    }

export type Speaker = {
  readonly standing: () => Promise<VoiceStanding>
  readonly say: (asked: Asked) => Promise<Spoken>
}

const API = 'https://api.elevenlabs.io/v1/text-to-speech'
/** A voice nobody has: its maker looks at the key's rights before it looks for the voice. */
const NO_VOICE = '0'.repeat(20)

const post = (key: string, { voice, model, text }: Asked): Promise<Response> =>
  fetch(`${API}/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'xi-api-key': key },
    body: JSON.stringify({ text, model_id: model }),
  })

const countOf = (header: string | null): number | null => {
  const count = Number(header ?? Number.NaN)
  return Number.isInteger(count) && count >= 0 ? count : null
}

const USED_UP = 'The voice’s account has no characters left'

/** What a person can do about it, by how the voice's maker refused. */
const REASONS: Readonly<Record<number, string>> = {
  401: 'The studio’s key may not ask for a voice',
  402: USED_UP,
  404: 'This voice is not known to its maker',
  429: 'The voice is busy. Try again in a minute',
}

const elevenLabs = (key: string): Speaker => ({
  standing: async () => {
    try {
      const { status } = await post(key, { voice: NO_VOICE, model: 'eleven_v4', text: 'a' })
      if (status === 404) return 'ready'
      if (status === 401 || status === 403) return 'not_allowed'
      telemetry.incident('audition', 'the voice did not say whether it may be asked', { status })
      return 'unreachable'
    } catch (error) {
      telemetry.transient('audition', 'the voice was not reached', { message: messageOf(error) })
      return 'unreachable'
    }
  },
  say: async (asked) => {
    let answer: Response
    try {
      answer = await post(key, asked)
    } catch (error) {
      telemetry.transient('audition', 'the voice was not reached', { message: messageOf(error) })
      return { ok: false, why: 'The voice was not reached', mayBeCounted: true }
    }
    if (!answer.ok) {
      const { status } = answer
      const detail = (await answer.text().catch(() => '')).slice(0, 300)
      telemetry.incident('audition', 'the voice refused a line', { status, detail })
      const why = detail.includes('quota_exceeded')
        ? USED_UP
        : (REASONS[status] ?? `The voice refused this line (${status})`)
      return { ok: false, why, mayBeCounted: false }
    }
    return {
      ok: true,
      data: await answer.arrayBuffer(),
      ext: 'mp3',
      characters: countOf(answer.headers.get('character-cost')),
    }
  },
})

const HUM_RATE = 16_000
/** Letters a second of a lively voice. */
const PACE = 15

/** Development without a key: a hum as long as the line would be, so that nothing is ever paid for there. */
const hum: Speaker = {
  standing: async () => 'ready',
  say: async ({ text }) => {
    const length = Math.ceil((text.length / PACE) * HUM_RATE)
    const samples = Float32Array.from({ length }, (_, at) => {
      const seconds = at / HUM_RATE
      const syllable = Math.sin(Math.PI * ((seconds * 4) % 1))
      return Math.sin(2 * Math.PI * 140 * seconds) * syllable * 0.4
    })
    return {
      ok: true,
      data: Wav.write({ rate: HUM_RATE, samples }).buffer,
      ext: 'wav',
      characters: null,
    }
  },
}

const mute: Speaker = {
  standing: async () => 'no_key',
  say: async () => ({ ok: false, why: 'The studio has no voice', mayBeCounted: false }),
}

export const speakerOf = (env: Pick<StudioEnv, 'ELEVENLABS_API_KEY' | 'MODE'>): Speaker => {
  const key = env.ELEVENLABS_API_KEY?.trim() ?? ''
  if (key !== '') return elevenLabs(key)
  return isDevelopment(env) ? hum : mute
}
