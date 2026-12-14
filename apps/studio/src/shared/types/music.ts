/**
 * The music contract (docs/specs/009-generation/models-and-profiles.md, "Music model"): a `music` job makes a song
 * from a description and lyrics on a studio worker. The Music route that queues one, the offer that ships it, the
 * verification job and the page all read through these decoders, so they never drift.
 */
import { Codec, type Decoder } from '../kernel'
import { decodeParameterValues, type ParameterValues } from './modelParameters'

/** The registry's seeded music model, ACE Music V1 Flash (migration 0010). */
export const MUSIC_MODEL_ID = 'ace-music-v1-flash'

/**
 * The format a song is stored in: mp3, about 2.4 MB a minute, so ten minutes stay under the upload cap; flac and wav
 * are the worker's too, but a long song in either is past it.
 */
export const MUSIC_EXTENSION = 'mp3'

/**
 * The format a loop is stored in: 16-bit wav, since mp3 pads its ends and its seam would click, and game engines loop
 * wav natively (studio-worker `docs/engines/acemusic.md`, Loop). Two minutes are 23 MB, under the upload cap.
 */
export const LOOP_EXTENSION = 'wav'

/** The formats a song is asked in. */
export const SONG_EXTENSIONS = [MUSIC_EXTENSION, LOOP_EXTENSION] as const
export type SongExtension = (typeof SONG_EXTENSIONS)[number]

/** The format a take with `settings` is asked and stored in. */
export const songExtensionOf = (settings: { readonly loop?: boolean }): SongExtension =>
  settings.loop === true ? LOOP_EXTENSION : MUSIC_EXTENSION

/** Where the model comes from, linked wherever its music is made or played (its licence asks it). */
export const ACE_MUSIC_ATTRIBUTION = { name: 'ACE Music', url: 'https://acemusic.ai' } as const

/**
 * Bounds of a music task. Provenance: ACE Music's HTTP API (studio-worker `docs/engines/acemusic.md`); a model's
 * longest song is its `cliDefaults.maxSeconds`, checked where the model is known. How the model runs (its score,
 * sampling and audio solver) is its parameters' (`modelParameters.ts`), ranged as its service ranges them.
 */
export const MusicLimits = {
  /** The longest song the service makes. */
  maxSeconds: 600,
  /** The longest loop: the worker cuts it to whole bars and writes it as 16-bit wav. */
  maxLoopSeconds: 120,
  /** The shortest song worth asking for. */
  minSeconds: 10,
  /** Description and lyrics together. */
  maxTextChars: 4096,
  /** The largest seed: 2^31 - 1 fits every reader. */
  maxSeed: 2_147_483_647,
  /** Songs one request may make at once, each with the next seed. */
  maxVariations: 4,
  /** A tempo the plan can hold, in beats per minute. */
  bpm: { min: 30, max: 300 },
  /** Beats per bar. */
  timesignature: { min: 1, max: 12 },
  /** A score to follow. */
  maxScoreChars: 64_000,
} as const

/** Text-to-song task: everything but the caption has a default the service picks. */
export type WorkerMusicTaskPayload = {
  readonly kind: 'music'
  readonly caption: string
  readonly lyrics?: string
  /** Seconds; the plan picks one from the lyrics when absent. */
  readonly duration?: number
  readonly seed?: number
  /** An ABC score to follow: a cover of the song it came from. */
  readonly score?: string
  readonly bpm?: number
  /** `B♭ major`, `F# minor`. */
  readonly keyscale?: string
  /** Beats per bar. */
  readonly timesignature?: number
  /** Its end runs into its start: made longer, crossfaded and cut to whole bars by the worker. */
  readonly loop?: boolean
  readonly ext?: SongExtension
  /** The model's parameters, passed to it untouched (`ModelParameters.options`). */
  readonly options?: Readonly<Record<string, unknown>>
}

const words = Codec.parsed(
  (value) => (typeof value === 'string' && value.trim().length > 0 ? value : null),
  'words that are not blank',
)

const whole = (bound: { readonly min: number; readonly max: number }, what: string) =>
  Codec.wholeNumber(
    `${what}: a whole number from ${bound.min} to ${bound.max}`,
    bound.min,
    bound.max,
  )

const positiveSeconds = Codec.parsed(
  (value) =>
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= MusicLimits.maxSeconds
      ? value
      : null,
  `seconds above 0 and at most ${MusicLimits.maxSeconds}`,
)

const shortText = (max: number, what: string) =>
  Codec.parsed(
    (value) => (typeof value === 'string' && value.length <= max ? value : null),
    `${what} of at most ${max} characters`,
  )

/** Every option of a take but its description and seed: what a song is made again with. */
export const songSettingsFields = {
  lyrics: Codec.optional(shortText(MusicLimits.maxTextChars, 'lyrics')),
  duration: Codec.optional(positiveSeconds),
  score: Codec.optional(words),
  bpm: Codec.optional(whole(MusicLimits.bpm, 'a tempo')),
  keyscale: Codec.optional(words),
  timesignature: Codec.optional(whole(MusicLimits.timesignature, 'beats per bar')),
  loop: Codec.optional(Codec.boolean),
  /** The model's parameters as asked, checked against its schema where the model is known. */
  parameters: Codec.optional(decodeParameterValues),
}

/** A take's settings, as a request names them and a row keeps them. */
export const decodeSongSettings = Codec.object(songSettingsFields)
export type SongSettings = Omit<
  WorkerMusicTaskPayload,
  'kind' | 'caption' | 'seed' | 'ext' | 'options'
> & {
  /** The parameters the take was made with: the owner's overrides, the asked values over them. */
  readonly parameters?: ParameterValues
}

/** A music task, as it is queued and offered. */
export const decodeMusicTask: Decoder<WorkerMusicTaskPayload> = Codec.object({
  kind: Codec.literal('music'),
  caption: words,
  seed: Codec.optional(whole({ min: 0, max: MusicLimits.maxSeed }, 'a seed')),
  ext: Codec.optional(Codec.oneOf(SONG_EXTENSIONS)),
  lyrics: songSettingsFields.lyrics,
  duration: songSettingsFields.duration,
  score: songSettingsFields.score,
  bpm: songSettingsFields.bpm,
  keyscale: songSettingsFields.keyscale,
  timesignature: songSettingsFields.timesignature,
  loop: songSettingsFields.loop,
  options: Codec.optional(Codec.record(Codec.unknown)),
})

/** Why description and lyrics together are refused, or null when they fit. */
export const musicTextRefusal = (caption: string, lyrics: string): string | null => {
  const used = Array.from(caption).length + Array.from(lyrics).length
  return used <= MusicLimits.maxTextChars
    ? null
    : `description and lyrics hold ${used} characters; at most ${MusicLimits.maxTextChars} fit`
}

/** Why a song of `seconds` is refused for a model of `maxSeconds`, or null when it fits. */
export const musicSecondsRefusal = (seconds: number, maxSeconds: number): string | null =>
  Number.isFinite(seconds) && seconds > 0 && seconds <= maxSeconds
    ? null
    : `duration must be above 0 and at most ${maxSeconds} seconds for this model, not ${seconds}`

/** Why a loop of `seconds` is refused (it needs a length, of at most two minutes), or null when it fits. */
export const loopSecondsRefusal = (seconds: number | undefined): string | null =>
  seconds === undefined
    ? 'a loop needs a length: set its duration'
    : seconds <= MusicLimits.maxLoopSeconds
      ? null
      : `a loop lasts at most ${MusicLimits.maxLoopSeconds} seconds, not ${seconds}`

/** A random seed for a song, so every song is reproducible from its row. */
export const randomMusicSeed = (random: () => number = Math.random): number =>
  Math.floor(random() * (MusicLimits.maxSeed + 1))

/** What the model planned for a song, as the worker reports it (`generationMeta`). */
export type SongPlan = {
  readonly bpm?: number
  readonly keyscale?: string
  readonly timesignature?: string
  readonly duration?: number
  readonly language?: string
  readonly caption?: string
}

export type SongMeta = {
  readonly seed: number | null
  readonly seconds: number | null
  readonly plan: SongPlan | null
  readonly score: string | null
}

const looseNumber = Codec.parsed(
  (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null),
  'a number',
)

const numberOrText = Codec.parsed(
  (value) => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : null),
  'a number or text',
)

const decodeSongPlan: Decoder<SongPlan> = Codec.object({
  bpm: Codec.optional(looseNumber),
  keyscale: Codec.optional(Codec.string),
  timesignature: Codec.optional(numberOrText),
  duration: Codec.optional(looseNumber),
  language: Codec.optional(Codec.string),
  caption: Codec.optional(Codec.string),
})

/** A song's `generationMeta`: its seed, length, plan and score. */
export const decodeSongMeta: Decoder<SongMeta> = Codec.object({
  seed: Codec.withDefault(Codec.nullable(looseNumber), () => null),
  seconds: Codec.withDefault(Codec.nullable(looseNumber), () => null),
  plan: Codec.withDefault(Codec.nullable(decodeSongPlan), () => null),
  score: Codec.withDefault(Codec.nullable(Codec.string), () => null),
})
