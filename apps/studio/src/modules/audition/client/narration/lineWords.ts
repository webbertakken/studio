import type { CueSheet, Moment } from '../../../../shared/audition/cueSheet'
import type { StandingLine } from '../../../../shared/audition/scriptChoice'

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

/** What stands beside a line that is not as the game has it. */
const stateOf = ({ isOut, isAdded, written, alsoTheirs }: StandingLine): string | null => {
  if (isOut) return 'never said'
  if (alsoTheirs.length > 0) return 'the game changed it too'
  if (isAdded) return 'new, no voice yet'
  return written.length > 0 ? 'written anew' : null
}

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

export const LineWords = { metaOf, paceOf, lasts, stateOf, languageOf, voiceOf } as const
