/**
 * A song's title and its cover's prompt (information-architecture.md, Make: Music): the maker gives a title, or the
 * studio names the song in three words; either way a language model writes the prompt the default picture model draws
 * its cover from. The model's answer is untrusted text: read strictly, shown as text. Without a model the description
 * names the song and makes the prompt.
 */
import { firstJsonObject, textOf } from '../brainstorm/wordsAnswer'
import { isPlainObject } from '../kernel'

/**
 * The models a song's words are asked of, in turn: Llama 3.3 70B, then Mistral Small 3.1 (Brainstorming's second and
 * first models). Neither thinks: Gemma 4 thinks by default and spent the whole 8 s timeout doing it.
 */
export const SONG_WORDS_MODELS = [
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
] as const
export type SongWordsModelId = (typeof SONG_WORDS_MODELS)[number]

/** The longest title kept, in characters. */
export const SONG_TITLE_MAX = 80

/** The longest cover prompt kept, in characters. */
const PROMPT_MAX = 600

/** Words a title of the description's own words leaves out. */
const SMALL_WORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'of',
  'with',
  'in',
  'on',
  'for',
  'to',
  'by',
  'at',
])

const capitalise = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

const words = (text: string) =>
  text
    .split(/[\s,;:!?.()"'\u201c\u201d]+/u)
    .map((word) => word.replace(/^[-]+|[-]+$/gu, ''))
    .filter((word) => word.length > 0)

/** The first three words of a title that was written, or null when it has fewer. */
const threeWordsOf = (title: unknown): string | null => {
  const named = typeof title === 'string' ? words(title).slice(0, 3) : []
  return named.length < 3 ? null : named.join(' ')
}

export type SongNaming = {
  /** The maker's title, or null to have the studio name the song. */
  readonly title: string | null
  readonly caption: string
  readonly lyrics: string
}

/** A title, and a prompt for the picture of each take. */
export type SongWordsAnswer = {
  readonly title: string
  readonly imagePrompts: ReadonlyArray<string>
}

/** How the picture of a later take differs from the first's when no scene of its own was written for it. */
const OTHER_VIEWS = [
  'Seen from far away, small in a wide and open landscape.',
  'A close view of one small detail, filling the picture.',
  'At another hour, in another light and weather.',
] as const

/** `prompt` for the take at `index`: the first as it is, each later one another view of it. */
const viewOf = (prompt: string, index: number): string =>
  index === 0
    ? prompt
    : `${OTHER_VIEWS[(index - 1) % OTHER_VIEWS.length] ?? OTHER_VIEWS[0]} ${prompt}`

const PROMPT_LENGTHS = { one: '40 to 80 words', each: '30 to 50 words' } as const

/** What the picture prompts must hold, for one picture or for one of each take. */
const pictureRules = (pictures: number): string[] => {
  const one = pictures === 1
  return [
    one
      ? `imagePrompt: ${PROMPT_LENGTHS.one} describing one square painting that evokes the song: its subject, setting, style,`
      : `imagePrompts: ${pictures} prompts of ${PROMPT_LENGTHS.each}, one for each version of the song, each a square painting that evokes it:`,
    one ? 'palette and mood.' : 'its subject, setting, style, palette and mood.',
    ...(one
      ? []
      : [
          'They belong to one world, yet each shows a different subject, place or hour, so nobody mistakes one for',
          'another at the size of a thumbnail.',
        ]),
    'Describe the scene itself, never a record, sleeve, cover, poster or frame, and never name',
    `the song. ${one ? 'The picture holds' : 'The pictures hold'} no text, no letters, no words, no logos.`,
  ]
}

export const SongWords = {
  /** The maker's title as typed, spaces folded, or null for none. */
  givenTitle: (typed: string | undefined): string | null => {
    const title = (typed ?? '').trim().replaceAll(/\s+/gu, ' ').slice(0, SONG_TITLE_MAX)
    return title === '' ? null : title
  },

  /** What the model is asked: one JSON object with a three-word title and a prompt for each of `pictures`. */
  messages: (song: SongNaming, pictures: number) => {
    const asked =
      pictures === 1
        ? '"imagePrompt": "..."'
        : `"imagePrompts": [${Array.from({ length: pictures }, () => '"..."').join(', ')}]`
    const system = [
      'You name songs and write the prompt for their cover art.',
      `Answer with one JSON object only: {"title": "...", ${asked}}.`,
      song.title === null
        ? 'title: exactly three words, evocative, in title case, no quotes and no punctuation.'
        : 'title: keep the title you are given, as it is.',
      ...pictureRules(pictures),
      'An example of a title and a prompt: "Velvet Midnight Rain", "A rain-soaked city street at midnight, neon',
      'reflections in puddles, a lone saxophonist under a streetlamp, deep blues and amber, moody oil painting"',
    ].join('\n')
    const lyrics = song.lyrics.trim().slice(0, 600)
    const user = [
      song.title === null ? null : `Title: ${song.title}`,
      `Description: ${song.caption.trim()}`,
      lyrics === '' ? 'An instrumental.' : `Lyrics (opening):\n${lyrics}`,
    ]
      .filter((line) => line !== null)
      .join('\n\n')
    return [
      { role: 'system' as const, content: system },
      { role: 'user' as const, content: user },
    ]
  },

  /**
   * The title and a prompt for each of `pictures` of an answer, or null for one that does not read. The title is the
   * one the maker `given`, whatever the answer calls the song, else the answer's first three words. A take the answer
   * wrote no scene for gets another view of the first.
   */
  read: (
    answer: unknown,
    pictures: number,
    given: string | null = null,
  ): SongWordsAnswer | null => {
    const value = firstJsonObject(textOf(answer))
    if (!isPlainObject(value)) return null
    const written = value.imagePrompts ?? value.imagePrompt ?? value.image_prompt ?? value.prompt
    const scenes = [written]
      .flat()
      .filter((scene) => typeof scene === 'string')
      .map((scene) => scene.trim().slice(0, PROMPT_MAX))
      .filter((scene) => scene !== '')
    const [first] = scenes
    const title = given ?? threeWordsOf(value.title)
    if (title === null || first === undefined) return null
    return {
      title,
      imagePrompts: Array.from(
        { length: pictures },
        (_, take) => scenes[take] ?? viewOf(first, take),
      ),
    }
  },

  /** Three words of the description in title case, the small words left out; "Untitled Song" from none. */
  fallbackTitle: (caption: string): string => {
    const kept = words(caption).filter((word) => !SMALL_WORDS.has(word.toLowerCase()))
    return kept.length === 0 ? 'Untitled Song' : kept.slice(0, 3).map(capitalise).join(' ')
  },

  /** A cover prompt of the description for each of `pictures`, for when no model writes them. */
  fallbackPrompts: (caption: string, pictures: number): ReadonlyArray<string> => {
    const prompt = `A square painting of the scene and mood this music evokes: ${caption.trim().slice(0, 400)}. Evocative, painterly, rich colour. No text, no letters, no words, no logos; not a record, sleeve or poster.`
    return Array.from({ length: pictures }, (_, take) => viewOf(prompt, take))
  },

  /** `prompt` as the picture of take `take` (from 1) of several: a view of its own. */
  forTake: (prompt: string, take: number): string => viewOf(prompt, take - 1),
} as const

/** The start of an answer that did not read, for the log: what the model said, as text. */
export const answerExcerpt = (answer: unknown): string =>
  textOf(answer).replaceAll(/\s+/gu, ' ').trim().slice(0, 240)
