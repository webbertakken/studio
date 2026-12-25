import type { StudioVoice } from '../../../../shared/audition/auditionApi'
import type { CueSheet, Moment } from '../../../../shared/audition/cueSheet'
import { Script, type StandingLine } from '../../../../shared/audition/scriptChoice'

/** What the page says of the narrator's lines (docs/specs/010-audition/audition.md, Narration). */

/** Letters a second of a lively voice, until this voice's own pace is known. */
const PACE = 15

/** How often a moment speaks, and how long it has. */
const metaOf = ({ narration }: Moment): string => {
  if (narration === undefined) return ''
  const { says, room, lines } = narration
  const spoken =
    lines.length === 1
      ? 'one line'
      : says === 'all'
        ? `all ${lines.length} are said in turn`
        : `one of ${lines.length} is said each time`
  return room === undefined ? spoken : `${spoken} · ${room} s until the moment is past`
}

/** The letters a second this voice says, by its recordings that were heard. */
const paceOf = (heard: readonly { readonly words: string; readonly seconds: number }[]): number => {
  const seconds = heard.reduce((sum, one) => sum + one.seconds, 0)
  const letters = heard.reduce((sum, one) => sum + one.words.length, 0)
  return seconds === 0 ? PACE : letters / seconds
}

const lasts = (seconds: number, room: number | undefined, isGuess: boolean): string => {
  const said = `${isGuess ? 'about ' : ''}${seconds.toFixed(1)} s`
  return room !== undefined && seconds > room
    ? `${said}, ${(seconds - room).toFixed(1)} s too long`
    : said
}

type LineState = { readonly says: string; readonly kind?: 'waiting' | 'new' }

/** What stands beside a line that is not as the game has it; `language` is the one it is said in. */
const stateOf = (line: StandingLine, language: string): LineState | null => {
  if (line.isOut) return { says: 'never said' }
  if (line.alsoTheirs.length > 0) return { says: 'the game changed it too', kind: 'waiting' }
  const voice = Script.voiceOf(line, language)
  if (voice !== null && !voice.isToday) return { says: 'new voice', kind: 'new' }
  if (line.isAdded) return { says: 'new, no voice yet', kind: 'waiting' }
  return line.written.length > 0 ? { says: 'written anew', kind: 'waiting' } : null
}

const NUMBERS = new Intl.NumberFormat('en-GB')
const characters = (count: number): string =>
  `${NUMBERS.format(count)} ${count === 1 ? 'character' : 'characters'}`

const LANGUAGES = new Intl.DisplayNames(['en'], { type: 'language' })
const languageOf = (code: string): string => LANGUAGES.of(code) ?? code

/** How the voice speaks, and which languages it says when the game has more. */
const voiceOf = (
  voice: CueSheet['voices'][number] | undefined,
  languages: readonly string[],
): string => {
  if (voice === undefined)
    return 'A press on a line says it. Its words are written where they stand.'
  const { manner, speaks } = voice
  const isOnlyRead = languages.some((language) => !speaks.includes(language))
  const spoken = isOnlyRead
    ? `Speaks ${speaks.map(languageOf).join(', ')}; the other languages are read`
    : undefined
  return [manner, spoken]
    .filter((one) => one !== undefined)
    .map((one) => `${one.replace(/\.$/, '')}.`)
    .join(' ')
}

/** Why no line can be said now. */
const SILENT: Readonly<Record<Exclude<StudioVoice['standing'], 'ready'>, string>> = {
  no_key: 'The studio has no voice yet.',
  not_allowed: 'The studio’s key may not ask for a voice yet.',
  unreachable: 'The voice does not answer now.',
}

export const LineWords = {
  SILENT,
  metaOf,
  paceOf,
  lasts,
  stateOf,
  characters,
  languageOf,
  voiceOf,
} as const
