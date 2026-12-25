/**
 * The sound contract (docs/specs/015-studio/music-and-sfx.md, "Sound effects"): a `sound` job makes a
 * sound effect from words as a WAV on a studio worker. The SFX route that queues one, the offer that
 * ships it and the verification job all read through this decoder, so the three never drift.
 */
import { Codec, type Decoder } from '../kernel'

/** The registry's seeded sound model, Stable Audio 3 Small SFX (migration 0086). */
export const SOUND_MODEL_ID = 'stable-audio-3-small-sfx'

/** The only format a sound take has: 16-bit PCM WAV, stored as `audio/wav`. */
export const SOUND_EXTENSION = 'wav'

/**
 * Bounds of a sound task. Provenance: the worker's sa3 engine (studio-worker#299);
 * a model's longest sound is its `cliDefaults.maxSeconds`, checked where the model is known.
 */
export const SoundLimits = {
  /** A take's length when none is asked; safe range 1 to a model's `maxSeconds`. */
  defaultSeconds: 5,
  /** The longest sound any model makes: a worker refuses a longer one, whatever its model says. */
  maxSeconds: 120,
  /** The largest seed: the worker reads it as a whole number, and 2^31 - 1 fits every reader. */
  maxSeed: 2_147_483_647,
  /** The largest sound that may come with a request to be varied: 20 seconds of 48 kHz stereo 16-bit WAV fit. */
  maxStartBytes: 4_000_000,
} as const

/** How a sound that comes with a request is written: this, and then its WAV in base64. */
export const INLINE_SOUND = 'data:audio/wav;base64,'

/** Text-to-sound task: the words, and optionally its length, seed, loop and format. */
export type WorkerSoundTaskPayload = {
  readonly kind: 'sound'
  readonly prompt: string
  /** Above 0 and at most the model's `maxSeconds`; the worker makes 5 when absent. */
  readonly seconds?: number
  /** Same seed and words give the same bytes; the worker draws one when absent. */
  readonly seed?: number
  /** The end runs into the start; the take is still exactly `seconds` long. */
  readonly loop?: boolean
  readonly ext?: typeof SOUND_EXTENSION
  /** A sound to vary instead of starting from noise: the absolute address of a WAV. */
  readonly initAudioUrl?: string
  /** How far from it: above 0, nearly the same, to 1; the worker goes halfway when absent. */
  readonly denoise?: number
}

const words = Codec.parsed(
  (value) => (typeof value === 'string' && value.trim().length > 0 ? value : null),
  'words that are not blank',
)

const positiveSeconds = Codec.parsed(
  (value) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null),
  'a number of seconds above 0',
)

const seed = Codec.wholeNumber(
  `an integer from 0 to ${SoundLimits.maxSeed}`,
  0,
  SoundLimits.maxSeed,
)

/** Whether a varied sound can go this far from its start. */
export const isSoundDenoise = (value: number): boolean => value > 0 && value <= 1

const denoise = Codec.parsed(
  (value) => (typeof value === 'number' && isSoundDenoise(value) ? value : null),
  'a number above 0 and at most 1',
)

/** A sound task, as it is queued and offered. */
export const decodeSoundTask: Decoder<WorkerSoundTaskPayload> = Codec.object({
  kind: Codec.literal('sound'),
  prompt: words,
  seconds: Codec.optional(positiveSeconds),
  seed: Codec.optional(seed),
  loop: Codec.optional(Codec.boolean),
  ext: Codec.optional(Codec.literal(SOUND_EXTENSION)),
  initAudioUrl: Codec.optional(words),
  denoise: Codec.optional(denoise),
})

/** Why a sound of `seconds` is refused for a model of `maxSeconds`, or null when it fits. */
export const soundSecondsRefusal = (seconds: number, maxSeconds: number): string | null =>
  Number.isFinite(seconds) && seconds > 0 && seconds <= maxSeconds
    ? null
    : `duration must be above 0 and at most ${maxSeconds} seconds for this model, not ${seconds}`

/** A random seed for a take, so every take is reproducible from its row. */
export const randomSoundSeed = (random: () => number = Math.random): number =>
  Math.floor(random() * (SoundLimits.maxSeed + 1))
