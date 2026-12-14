// The song being composed on Make: Music (information-architecture.md, Make: Music): every option has a default, the
// composer shows only what the maker opens, and a song in the list fills it again (its settings, or a cover of it).
import type { SongRecord } from '../../../shared/music/songs'
import {
  MUSIC_STAGES,
  type MusicSampler,
  type MusicStage,
  MusicLimits,
  musicTextRefusal,
  type SongSettings,
  type StageSampling,
} from '../../../shared/types/music'

/** A number field as typed: empty means the model's default. */
type Typed = string

export type StageDraft = Readonly<Record<keyof Required<StageSampling>, Typed>>

export type SongDraft = {
  /** The maker's title; empty, the studio names the song in three words. */
  readonly title: string
  readonly caption: string
  readonly lyrics: string
  readonly instrumental: boolean
  /** Its end runs into its start, so it can repeat without a seam: it needs a length of at most two minutes. */
  readonly loop: boolean
  /** Seconds, or null for the length the lyrics call for. */
  readonly seconds: number | null
  readonly variations: number
  readonly seed: Typed
  readonly bpm: Typed
  /** `D major`, or '' for the plan's. */
  readonly keyscale: string
  /** Beats per bar, or '' for the plan's. */
  readonly timesignature: Typed
  /** Write a score before the music. */
  readonly abc: boolean
  /** A score to follow, or '' to write its own. */
  readonly score: string
  /** The song a cover follows, said above the description. */
  readonly coverOf: string | null
  readonly sampling: Readonly<Record<MusicStage, StageDraft>>
  readonly sampler: MusicSampler | ''
  readonly steps: Typed
  readonly cfgScale: Typed
}

/** A number as the composer types it: empty for none. */
const typed = (value: number | undefined): Typed => (value === undefined ? '' : String(value))

const emptyStage: StageDraft = { temperature: '', topK: '', topP: '', penalty: '', window: '' }

const emptySampling = (): Record<MusicStage, StageDraft> => ({
  plan: emptyStage,
  abc: emptyStage,
  music: emptyStage,
})

/** The lengths offered, in seconds; null is the length the lyrics call for. */
export const SONG_LENGTHS: ReadonlyArray<number | null> = [
  null,
  30,
  60,
  90,
  120,
  180,
  240,
  300,
  600,
]

/** The lengths the composer offers a draft: a loop's are set and at most two minutes, a song's fit the model. */
export const songLengths = (draft: SongDraft, maxSeconds: number): ReadonlyArray<number | null> =>
  SONG_LENGTHS.filter((seconds) =>
    draft.loop
      ? seconds !== null && seconds <= Math.min(maxSeconds, MusicLimits.maxLoopSeconds)
      : seconds === null || seconds <= maxSeconds,
  )

/** The length a loop starts with when its draft has none it can loop. */
const LOOP_FIRST_SECONDS = 30

/** `1:30`, or `Auto` for the length the lyrics call for. */
export const lengthWords = (seconds: number | null): string => {
  if (seconds === null) return 'Auto'
  const whole = Math.round(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/** The keys a song can be set in, as the model spells them. */
export const SONG_KEYS: ReadonlyArray<string> = [
  'C',
  'C#',
  'D',
  'E♭',
  'E',
  'F',
  'F#',
  'G',
  'A♭',
  'A',
  'B♭',
  'B',
].flatMap((note) => [`${note} major`, `${note} minor`])

/** The section tags the lyrics editor offers, in the order a song usually runs. */
export const SECTION_TAGS = [
  'Intro',
  'Verse',
  'Pre-Chorus',
  'Chorus',
  'Bridge',
  'Instrumental Break',
  'Guitar Solo',
  'Outro',
] as const

/** Songs to start from, each a description and, for a sung one, its lyrics (PROMPTING.md's forms). */
export const SONG_EXAMPLES: ReadonlyArray<{
  readonly name: string
  readonly caption: string
  readonly lyrics: string
}> = [
  {
    name: 'Lo-fi study beat',
    caption:
      'Lo-fi hip hop, dusty piano chords, soft vinyl crackle, relaxed boom bap drums, warm bass, instrumental',
    lyrics: '',
  },
  {
    name: 'Synth-pop anthem',
    caption:
      'Synth-pop, bright female vocal, punchy drums, shimmering analog synths, big chorus, 118 BPM',
    lyrics:
      '[Verse 1 - Female Vocal, Pulsing Synth Bass]\nNeon on the water\nCity breathing slow\n\n[Chorus - Full Band, Stacked Harmonies]\nStay a little longer\nDance until the glow\n\n[Verse 2]\nEvery light is calling\nEvery street we know\n\n[Chorus - Full Band, Stacked Harmonies]\nStay a little longer\nDance until the glow\n\n[Outro - Synths Fade]',
  },
  {
    name: 'Acoustic folk ballad',
    caption:
      'Acoustic folk, fingerpicked guitar, soft male vocal, upright bass, gentle brushed drums, warm and intimate',
    lyrics:
      '[Verse 1 - Male Vocal, Guitar Only]\nThe river keeps the morning\nThe hills hold up the sky\n\n[Chorus - Bass and Drums Join]\nAnd I will walk you home tonight\nUnder the falling light\n\n[Bridge]\nNothing stays the same\nBut you stay\n\n[Chorus]\nAnd I will walk you home tonight\nUnder the falling light',
  },
  {
    name: 'Epic orchestral trailer',
    caption:
      'Cinematic orchestral trailer, epic brass, taiko drums, rising strings, choir swells, builds to a huge finale, instrumental',
    lyrics: '',
  },
  {
    name: 'Chiptune boss fight',
    caption:
      'Chiptune, fast 8-bit arpeggios, square wave lead, driving noise drums, tense and heroic, video game boss battle, instrumental',
    lyrics: '',
  },
]

export const SongDraft = {
  empty: (): SongDraft => ({
    title: '',
    caption: '',
    lyrics: '',
    instrumental: false,
    loop: false,
    seconds: null,
    variations: 1,
    seed: '',
    bpm: '',
    keyscale: '',
    timesignature: '',
    abc: false,
    score: '',
    coverOf: null,
    sampling: emptySampling(),
    sampler: '',
    steps: '',
    cfgScale: '',
  }),

  /** A song's description and settings in the composer, to make it again. */
  fromSong: (song: SongRecord): SongDraft => {
    const settings: SongSettings = song.settings ?? {}
    const sampling = emptySampling()
    for (const stage of MUSIC_STAGES) {
      const asked = settings.sampling?.[stage]
      if (asked === undefined) continue
      sampling[stage] = {
        temperature: typed(asked.temperature),
        topK: typed(asked.topK),
        topP: typed(asked.topP),
        penalty: typed(asked.penalty),
        window: typed(asked.window),
      }
    }
    return {
      ...SongDraft.empty(),
      title: song.title,
      caption: song.prompt,
      lyrics: settings.lyrics ?? '',
      instrumental: (settings.lyrics ?? '') === '',
      loop: settings.loop ?? false,
      seconds: settings.duration ?? null,
      seed: typed(song.seed ?? undefined),
      bpm: typed(settings.bpm),
      keyscale: settings.keyscale ?? '',
      timesignature: typed(settings.timesignature),
      abc: settings.abc ?? false,
      score: settings.score ?? '',
      sampling,
      sampler: settings.sampler ?? '',
      steps: typed(settings.steps),
      cfgScale: typed(settings.cfgScale),
    }
  },

  /**
   * A cover of a song: its melody and chords through its score, its lyrics and length, and a description of the new
   * style left to the maker. The plan's tempo, key and metre come from the score.
   */
  coverOf: (song: SongRecord): SongDraft | null => {
    const score = song.plan?.score ?? song.settings?.score
    if (!score) return null
    const lyrics = song.settings?.lyrics ?? ''
    return {
      ...SongDraft.empty(),
      lyrics,
      instrumental: lyrics === '',
      seconds: song.plan?.seconds ?? song.settings?.duration ?? null,
      score,
      coverOf: song.title,
    }
  },

  /** How many of the options behind Options differ from their default. */
  optionsSet: (draft: SongDraft): number =>
    [
      draft.seed,
      draft.bpm,
      draft.keyscale,
      draft.timesignature,
      draft.sampler,
      draft.steps,
      draft.cfgScale,
    ].filter((value) => value !== '').length +
    (draft.abc ? 1 : 0) +
    MUSIC_STAGES.filter((stage) =>
      Object.values(draft.sampling[stage]).some((value) => value !== ''),
    ).length,

  /** The options back to their defaults, the words and length kept. */
  resetOptions: (draft: SongDraft): SongDraft => ({
    ...SongDraft.empty(),
    title: draft.title,
    caption: draft.caption,
    lyrics: draft.lyrics,
    instrumental: draft.instrumental,
    loop: draft.loop,
    seconds: draft.seconds,
    variations: draft.variations,
    score: draft.score,
    coverOf: draft.coverOf,
  }),

  /** The draft made a loop, or a song again: a loop keeps a length it can loop, else starts at 30 seconds. */
  withLoop: (draft: SongDraft, loop: boolean): SongDraft => {
    if (!loop) return { ...draft, loop }
    const fits = draft.seconds !== null && draft.seconds <= MusicLimits.maxLoopSeconds
    return { ...draft, loop, seconds: fits ? draft.seconds : LOOP_FIRST_SECONDS }
  },

  /** About how long the song takes on a warm machine, said before the press. */
  waitWords: (draft: SongDraft): string => {
    const minutes = Math.max(1, Math.round(((draft.seconds ?? 120) * 0.5 * draft.variations) / 60))
    return `free · about ${minutes} min`
  },

  /** The `POST /music/generate` body for `model`, or why the draft cannot be made. */
  request: (
    draft: SongDraft,
    model: { readonly id: string; readonly maxSeconds: number },
  ):
    | { readonly ok: true; readonly body: Record<string, unknown> }
    | { readonly ok: false; readonly message: string } => {
    const caption = draft.caption.trim()
    if (caption === '')
      return { ok: false, message: 'Describe the song first: its style, voice and instruments.' }
    const lyrics = draft.instrumental ? '' : draft.lyrics.trim()
    const tooLong = musicTextRefusal(caption, lyrics)
    if (tooLong !== null) return { ok: false, message: `The ${tooLong}.` }
    const unloopable = loopRefusal(draft)
    if (unloopable !== null) return { ok: false, message: unloopable }
    if (draft.seconds !== null && draft.seconds > model.maxSeconds) {
      return {
        ok: false,
        message: `This model makes songs of at most ${lengthWords(model.maxSeconds)}.`,
      }
    }
    const numbers: Array<[string, Typed, { readonly min: number; readonly max: number }, boolean]> =
      [
        ['seed', draft.seed, { min: 0, max: MusicLimits.maxSeed }, true],
        ['tempo', draft.bpm, MusicLimits.bpm, true],
        ['beats per bar', draft.timesignature, MusicLimits.timesignature, true],
        ['steps', draft.steps, MusicLimits.steps, true],
        ['guidance', draft.cfgScale, MusicLimits.cfgScale, false],
      ]
    for (const [name, text, bound, whole] of numbers) {
      const refusal = numberRefusal(name, text, bound, whole)
      if (refusal !== null) return { ok: false, message: refusal }
    }
    const sampling: Partial<Record<MusicStage, StageSampling>> = {}
    for (const stage of MUSIC_STAGES) {
      const fields = draft.sampling[stage]
      const stageNumbers: Array<
        [keyof StageSampling, { readonly min: number; readonly max: number }, boolean]
      > = [
        ['temperature', MusicLimits.temperature, false],
        ['topK', MusicLimits.topK, true],
        ['topP', MusicLimits.topP, false],
        ['penalty', MusicLimits.penalty, false],
        ['window', MusicLimits.window, true],
      ]
      const asked: Record<string, number> = {}
      for (const [field, bound, whole] of stageNumbers) {
        const refusal = numberRefusal(
          `${STAGE_WORDS[stage]} ${FIELD_WORDS[field]}`,
          fields[field],
          bound,
          whole,
        )
        if (refusal !== null) return { ok: false, message: refusal }
        if (fields[field].trim() !== '') asked[field] = Number(fields[field])
      }
      if (Object.keys(asked).length > 0) sampling[stage] = asked
    }
    const body: Record<string, unknown> = { prompt: caption, model: model.id }
    const put = (key: string, value: unknown) => {
      if (value !== undefined && value !== '' && value !== false) body[key] = value
    }
    put('title', draft.title.trim().replaceAll(/\s+/gu, ' '))
    put('lyrics', lyrics)
    put('duration', draft.seconds ?? undefined)
    put('loop', draft.loop)
    put('variations', draft.variations > 1 ? draft.variations : undefined)
    put('seed', numberOf(draft.seed))
    put('bpm', numberOf(draft.bpm))
    put('keyscale', draft.keyscale)
    put('timesignature', numberOf(draft.timesignature))
    put('abc', draft.abc)
    put('score', draft.score.trim())
    put('sampling', Object.keys(sampling).length > 0 ? sampling : undefined)
    put('sampler', draft.sampler)
    put('steps', numberOf(draft.steps))
    put('cfgScale', numberOf(draft.cfgScale))
    return { ok: true, body }
  },
} as const

/** The words for each stage of a song, as the options say them. */
export const STAGE_WORDS: Readonly<Record<MusicStage, string>> = {
  plan: 'Plan',
  abc: 'Score',
  music: 'Music',
}

/** The words for each sampling field. */
export const FIELD_WORDS: Readonly<Record<keyof StageSampling, string>> = {
  temperature: 'temperature',
  topK: 'top k',
  topP: 'top p',
  penalty: 'repetition penalty',
  window: 'penalty window',
}

/** Why a loop cannot be made as drafted (it needs a length of at most two minutes), or null. */
const loopRefusal = (draft: SongDraft): string | null => {
  if (!draft.loop) return null
  if (draft.seconds === null) return 'A loop needs a length: pick one under Length.'
  return draft.seconds > MusicLimits.maxLoopSeconds
    ? `A loop lasts at most ${lengthWords(MusicLimits.maxLoopSeconds)}.`
    : null
}

const numberOf = (text: Typed): number | undefined =>
  text.trim() === '' ? undefined : Number(text)

function numberRefusal(
  name: string,
  text: Typed,
  bound: { readonly min: number; readonly max: number },
  whole: boolean,
): string | null {
  if (text.trim() === '') return null
  const value = Number(text)
  const fits =
    Number.isFinite(value) &&
    value >= bound.min &&
    value <= bound.max &&
    (!whole || Number.isInteger(value))
  return fits
    ? null
    : `The ${name} is ${whole ? 'a whole number ' : ''}from ${bound.min} to ${bound.max}; leave it empty for the default.`
}

/** The lyrics with `[tag]` put on a line of its own at `at`, and where the caret goes after it. */
export const withSectionTag = (
  lyrics: string,
  at: number,
  tag: string,
): { readonly lyrics: string; readonly caret: number } => {
  const before = lyrics.slice(0, at)
  const after = lyrics.slice(at)
  const lead =
    before === '' ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'
  const inserted = `${lead}[${tag}]\n`
  return { lyrics: `${before}${inserted}${after}`, caret: before.length + inserted.length }
}
