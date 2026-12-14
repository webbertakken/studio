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

export type SongNaming = {
  /** The maker's title, or null to have the studio name the song. */
  readonly title: string | null
  readonly caption: string
  readonly lyrics: string
}

export type SongWordsAnswer = { readonly title: string; readonly imagePrompt: string }

export const SongWords = {
  /** The maker's title as typed, spaces folded, or null for none. */
  givenTitle: (typed: string | undefined): string | null => {
    const title = (typed ?? '').trim().replaceAll(/\s+/gu, ' ').slice(0, SONG_TITLE_MAX)
    return title === '' ? null : title
  },

  /** What the model is asked: one JSON object with a three-word title and a cover prompt. */
  messages: (song: SongNaming) => {
    const system = [
      'You name songs and write the prompt for their cover art.',
      'Answer with one JSON object only: {"title": "...", "imagePrompt": "..."}.',
      song.title === null
        ? 'title: exactly three words, evocative, in title case, no quotes and no punctuation.'
        : 'title: keep the title you are given, as it is.',
      'imagePrompt: 40 to 80 words describing one square painting that evokes the song: its subject, setting, style,',
      'palette and mood. Describe the scene itself, never a record, sleeve, cover, poster or frame, and never name',
      'the song. The picture holds no text, no letters, no words, no logos.',
      'Example: {"title": "Velvet Midnight Rain", "imagePrompt": "A rain-soaked city street at midnight, neon',
      'reflections in puddles, a lone saxophonist under a streetlamp, deep blues and amber, moody oil painting"}',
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

  /** The title (its first three words) and prompt of an answer, or null for one that does not read. */
  read: (answer: unknown): SongWordsAnswer | null => {
    const value = firstJsonObject(textOf(answer))
    if (!isPlainObject(value)) return null
    const title = value.title
    const imagePrompt = value.imagePrompt ?? value.image_prompt ?? value.prompt
    if (typeof title !== 'string' || typeof imagePrompt !== 'string') return null
    const named = words(title).slice(0, 3)
    const prompt = imagePrompt.trim().slice(0, PROMPT_MAX)
    if (named.length < 3 || prompt === '') return null
    return { title: named.join(' '), imagePrompt: prompt }
  },

  /** Three words of the description in title case, the small words left out; "Untitled Song" from none. */
  fallbackTitle: (caption: string): string => {
    const kept = words(caption).filter((word) => !SMALL_WORDS.has(word.toLowerCase()))
    return kept.length === 0 ? 'Untitled Song' : kept.slice(0, 3).map(capitalise).join(' ')
  },

  /** A cover prompt of the title and the description, for when no model writes one. */
  fallbackPrompt: (caption: string): string =>
    `A square painting of the scene and mood this music evokes: ${caption.trim().slice(0, 400)}. Evocative, painterly, rich colour. No text, no letters, no words, no logos; not a record, sleeve or poster.`,
} as const

/** The start of an answer that did not read, for the log: what the model said, as text. */
export const answerExcerpt = (answer: unknown): string =>
  textOf(answer).replaceAll(/\s+/gu, ' ').trim().slice(0, 240)
