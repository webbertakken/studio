import { z } from 'zod'

/**
 * What a game publishes to be auditioned: its moments in its own order, a picture of each, and what is heard there: a
 * sound, the narrator's lines, music (docs/specs/010-audition/audition.md, The sheet). A field it does not know is
 * refused by name: a game that needs one more gets a named field, never a pair of its own.
 */

/** The most sounds a game plays in turn at one moment. */
export const POOL_MOST = 8

const id = z
  .string()
  .regex(
    /^[A-Za-z][A-Za-z0-9.-]{0,63}$/,
    'must start with a letter and hold letters, digits, . and -',
  )
const line = z.string().trim().min(1).max(90)
const words = z.string().trim().min(1).max(1200)
const gain = z.number().min(0).max(4)
const semitones = z.number().min(-36).max(36).default(0)
const seconds = z.number().positive().max(60)
const language = z.string().regex(/^[a-z]{2,3}(-[A-Z]{2}|-\d{3})?$/, 'must be a language, as en')

/** A file beside the sheet: never an address elsewhere, nor a way out of its folder. */
const file = z
  .string()
  .max(200)
  .refine(
    (path) =>
      /^[\w][\w./ -]*$/.test(path) && path.split('/').every((part) => part !== '..' && part !== ''),
    'must be a path beside the sheet',
  )

/** A place in a picture, as parts of its width and its height, so that it holds at every size. */
const spot = z.strictObject({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) })

const picture = z.strictObject({
  src: file,
  alt: line,
  /** The same moment moving, silent, a few seconds at most. */
  film: file.optional(),
  /** When in the film it is heard, in seconds. */
  at: z.number().min(0).max(10).optional(),
  /** Where in it: a ring stands there as it is heard. */
  where: spot.optional(),
})

/** A sound that plays today, as the game bends it. */
const playing = z.strictObject({
  src: file,
  gain: gain.default(1),
  semitones,
  /** How many times as long as its file it lasts. */
  stretch: z.number().min(0.25).max(4).default(1),
})

/** What is heard as the moment happens. */
const sound = z.strictObject({
  /** What a player should hear, in the game's own words: "a low horn, far off, that sinks". */
  heard: words.optional(),
  /** The longest it may be heard. */
  seconds: seconds.default(1),
  /** The latest its loudest instant may come, in seconds. */
  strikesWithin: z.number().positive().max(10).optional(),
  plays: z
    .strictObject({ usual: z.number().min(0), most: z.number().min(0).optional(), per: line })
    .optional(),
  loop: z.boolean().default(false),
  /**
   * How loud the game plays it, in K-weighted dB over its loudest tenth of a second. Without it a chosen sound stands in
   * a round as loud as today's does, so a game names it where today's sound is too loud, too soft or missing.
   */
  level: z.number().min(-60).max(0).optional(),
  /** Sounds of one family are heard close together and must be told apart by ear. */
  family: line.optional(),
  /** How many sounds the game would like to play in turn, so that a repeat is no machine. */
  pool: z.number().int().min(1).max(POOL_MOST).default(1),
  /** How the game bends it, in words: "climbs half a tone with each boat". */
  bends: words.optional(),
  /** What plays today, in turn. */
  now: z.array(playing).min(1).max(POOL_MOST).optional(),
  /** What is already known to be wanted or refused, in the words of who chooses. */
  hint: words.optional(),
})

const spokenLine = z.strictObject({
  id,
  /** What it was called before, so that its recordings stay with it. */
  was: z.array(id).min(1).optional(),
  /** The line in every language the game has it in; the voice says it in the languages it speaks. */
  words: z.record(language, words),
  /** Today's recordings, by language. */
  now: z.record(language, file).optional(),
})

const narration = z.strictObject({
  /** `one` of the lines is said each time, or `all` of them in turn. */
  says: z.enum(['one', 'all']).default('one'),
  /** How long there is before the moment is past. */
  room: seconds.optional(),
  /** Who says it; the first voice of the sheet when it names none. */
  voice: id.optional(),
  hint: words.optional(),
  /** How its lines are said, in the words the voice's model knows, as "[whispers]"; nobody is shown it. */
  direction: z
    .string()
    .regex(/^\[[a-z ]{1,40}\]$/, 'must be a word or two between brackets, as [whispers]')
    .optional(),
  lines: z.array(spokenLine).min(1).max(40),
})

const music = z.strictObject({
  /** How long a player hears it on end, in seconds. */
  lasts: z.strictObject({ usual: z.number().positive(), most: z.number().positive().optional() }),
  loop: z.boolean().default(true),
  /** How many songs the game plays in turn here. */
  songs: z.number().int().min(1).max(40).default(1),
  /** What plays before it, and how the one becomes the other. */
  after: z
    .array(
      z.strictObject({
        moment: id,
        change: z.enum(['cut', 'fade', 'crossfade']),
        seconds: z.number().min(0).max(20),
      }),
    )
    .default([]),
  now: z.array(z.strictObject({ src: file, title: line })).optional(),
  /** What its songs are of: "a small harbour at night, brass and rain". */
  theme: words.optional(),
  /** What goes on while it plays: "boats come in, and a narrator speaks over it". */
  setting: words.optional(),
  hint: words.optional(),
})

const moment = z
  .strictObject({
    /** What everything that is chosen hangs on. */
    id,
    /** What it was called before; two moments that name one were one before. */
    was: z.array(id).min(1).optional(),
    name: line,
    group: id,
    /** When it comes and what happens then, in a sentence. */
    when: words,
    /** What the game waits for before it can play this moment; none for one it plays today. */
    waits: words.optional(),
    /** The moment itself, from the real game; a game that has none yet leaves it out. */
    picture: picture.optional(),
    sound: sound.optional(),
    narration: narration.optional(),
    music: music.optional(),
  })
  .refine(
    (one) => [one.sound, one.narration, one.music].some((matter) => matter !== undefined),
    'needs a sound, narration or music',
  )

const voice = z.strictObject({
  id,
  name: line,
  maker: z.enum(['elevenlabs']),
  /** What its maker calls the voice and the model that speaks it. */
  voice: line,
  model: line,
  /** How it speaks: "as to a crowd, never to one player". */
  manner: words.optional(),
  speaks: z.array(language).min(1),
})

const hit = z.strictObject({
  /** Seconds from the start of the scene. */
  at: z.number().min(0),
  /** When a held sound ends; none for one that ends by itself. */
  until: z.number().min(0).optional(),
  moment: id,
  /** Where in the film it happens; none for what has no place, as music. */
  where: spot.optional(),
  /** The line that is said; none for a sound or music. */
  line: id.optional(),
  semitones,
  gain: gain.default(1),
})

const scene = z.strictObject({
  id,
  name: line,
  seconds: z.number().positive().max(180),
  film: file.optional(),
  hits: z.array(hit).max(2000),
})

const shape = z.strictObject({
  cueSheetVersion: z.literal(1),
  id,
  name: line,
  /** What the game is and what its world is made of. */
  about: words,
  /** How it should sound, and what it never should. */
  sound: words,
  /** The headings its moments stand under, in the game's own order; one may stand under another, one deep. */
  groups: z
    .array(z.strictObject({ id, name: line, under: id.optional() }))
    .min(1)
    .max(200),
  /** The languages of its lines; the first is the one they are written in. */
  languages: z.array(language).min(1).default(['en']),
  voices: z.array(voice).max(20).default([]),
  moments: z.array(moment).min(1).max(2000),
  scenes: z.array(scene).max(40).default([]),
})

export type CueSheet = z.infer<typeof shape>
export type Moment = z.infer<typeof moment>
export type MomentSound = z.infer<typeof sound>
export type MomentMusic = z.infer<typeof music>
export type SpokenLine = z.infer<typeof spokenLine>
export type Scene = z.infer<typeof scene>

export type CueSheetReading =
  | { readonly ok: true; readonly sheet: CueSheet }
  | { readonly ok: false; readonly faults: readonly string[] }

const linesOf = (sheet: CueSheet): readonly SpokenLine[] =>
  sheet.moments.flatMap((one) => one.narration?.lines ?? [])

const twinFaults = (list: string, ids: readonly string[]): readonly string[] => {
  const twins = [...new Set(ids.filter((one, index) => ids.indexOf(one) !== index))]
  return twins.length === 0 ? [] : [`${list}: ids must be unique (${twins.join(', ')})`]
}

const headingFaults = ({ groups }: CueSheet): readonly string[] =>
  groups.flatMap(({ under }, index) => {
    if (under === undefined) return []
    const above = groups.find((one) => one.id === under)
    if (above === undefined) return [`groups.${index}.under: no group ${under}`]
    return above.under === undefined
      ? []
      : [`groups.${index}.under: ${under} stands under another itself`]
  })

const unknownFaults = (sheet: CueSheet): readonly string[] => {
  const groups = new Set(sheet.groups.map((one) => one.id))
  const moments = new Set(sheet.moments.map((one) => one.id))
  const voices = new Set(sheet.voices.map((one) => one.id))
  const lines = new Set(linesOf(sheet).map((one) => one.id))
  const ofMoments = sheet.moments.flatMap(({ group, narration: said, music: played }, index) => [
    ...(groups.has(group) ? [] : [`moments.${index}.group: no group ${group}`]),
    ...(said?.voice === undefined || voices.has(said.voice)
      ? []
      : [`moments.${index}.narration.voice: no voice ${said.voice}`]),
    ...(played?.after ?? [])
      .filter((before) => !moments.has(before.moment))
      .map((before) => `moments.${index}.music.after: no moment ${before.moment}`),
    ...(said?.lines ?? []).flatMap((one, place) =>
      Object.keys(one.words)
        .filter((spoken) => !sheet.languages.includes(spoken))
        .map((spoken) => `moments.${index}.narration.lines.${place}.words: no language ${spoken}`),
    ),
  ])
  const ofScenes = sheet.scenes.flatMap(({ hits, seconds: length }, index) =>
    hits.flatMap((one, place) => [
      ...(moments.has(one.moment)
        ? []
        : [`scenes.${index}.hits.${place}.moment: no moment ${one.moment}`]),
      ...(one.line === undefined || lines.has(one.line)
        ? []
        : [`scenes.${index}.hits.${place}.line: no line ${one.line}`]),
      ...(one.at <= length ? [] : [`scenes.${index}.hits.${place}.at: after the scene ends`]),
      ...((one.until ?? 0) <= length
        ? []
        : [`scenes.${index}.hits.${place}.until: after the scene ends`]),
      ...((one.until ?? one.at) >= one.at
        ? []
        : [`scenes.${index}.hits.${place}.until: before it begins`]),
    ]),
  )
  return [...ofMoments, ...ofScenes]
}

/** An id that stands on the sheet is no former name as well: what hangs on it could go either way. */
const formerFaults = (
  list: string,
  entries: readonly { id: string; was?: string[] | undefined }[],
) => {
  const ids = new Set(entries.map((one) => one.id))
  return entries.flatMap(({ id: own, was = [] }) =>
    was
      .filter((one) => ids.has(one))
      .map((one) => `${list}: ${own} was ${one}, which still stands`),
  )
}

const faultsOf = (sheet: CueSheet): readonly string[] => [
  ...twinFaults(
    'groups',
    sheet.groups.map((one) => one.id),
  ),
  ...twinFaults(
    'moments',
    sheet.moments.map((one) => one.id),
  ),
  ...twinFaults(
    'lines',
    linesOf(sheet).map((one) => one.id),
  ),
  ...twinFaults(
    'scenes',
    sheet.scenes.map((one) => one.id),
  ),
  ...headingFaults(sheet),
  ...formerFaults('moments', sheet.moments),
  ...formerFaults('lines', linesOf(sheet)),
  ...unknownFaults(sheet),
]

/** Reads a cue sheet; one that does not read answers every fault it has. */
const read = (value: unknown): CueSheetReading => {
  const parsed = shape.safeParse(value)
  const faults = parsed.success
    ? faultsOf(parsed.data)
    : parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`)
  return parsed.success && faults.length === 0
    ? { ok: true, sheet: parsed.data }
    : { ok: false, faults }
}

/** Every file the sheet names, once, in its order. */
const files = (sheet: CueSheet): readonly string[] => [
  ...new Set(
    [
      ...sheet.moments.flatMap((one) => [
        one.picture?.src,
        one.picture?.film,
        ...(one.sound?.now ?? []).map((playingNow) => playingNow.src),
        ...(one.narration?.lines ?? []).flatMap((spoken) => Object.values(spoken.now ?? {})),
        ...(one.music?.now ?? []).map((song) => song.src),
      ]),
      ...sheet.scenes.map((one) => one.film),
    ].filter((one) => one !== undefined),
  ),
]

/** The parts of a sheet that are kept beside it as well, read by the same rules. */
export const SheetFields = { id, language, words } as const

export const CueSheet = { shape, read, files, linesOf } as const
