import type { GameCard, Item, Rating, Reach, Result, Word } from '../../../shared/games/gamesApi'
import { isOfNow } from './playing'

/** What the page of the games says in words (docs/specs/011-games/games.md). */

const MINUTE = 60_000

/** A game that said nothing for so long is no longer said to be at work (default). */
export const SILENT_AFTER_MS = 10 * MINUTE

const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })

/** "since 21:50", or the day once it was not today. */
export const since = (instant: string, now: Date): string => {
  const then = new Date(instant)
  return then.toDateString() === now.toDateString()
    ? `since ${clock.format(then)}`
    : `since ${day.format(then)}`
}

/** Whether something is made for its sounds or its music now: the studio knows that itself, whoever is quiet. */
const isSounding = ({ lines }: Pick<GameCard, 'lines'>): boolean =>
  lines.some(
    (line) =>
      line.audition !== null &&
      line.items.some((item) => item.results.some((one) => one.now !== undefined)),
  )

export const isHeard = ({ heardAt }: Pick<GameCard, 'heardAt'>, now: Date): boolean =>
  heardAt !== null && now.getTime() - Date.parse(heardAt) < SILENT_AFTER_MS

const NUMBERS = 'No One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve'.split(' ')

const agents = (count: number): string =>
  `${NUMBERS[count] ?? count} ${count === 1 ? 'agent is' : 'agents are'}`

/** What the head of a game says, and whether anything is made there now. */
export const atWork = (
  game: GameCard,
  now: Date,
): { readonly isBusy: boolean; readonly says: string } => {
  if (isHeard(game, now) && game.agents > 0)
    return { isBusy: true, says: `${agents(game.agents)} at it` }
  if (isSounding(game)) return { isBusy: true, says: 'Its sounds are being made' }
  const tellsNothing = game.lines.every((line) => line.audition !== null)
  if (tellsNothing || isHeard(game, now)) return { isBusy: false, says: 'At rest' }
  const says =
    game.heardAt === null ? 'Nothing heard yet' : `Last heard ${since(game.heardAt, now).slice(6)}`
  return { isBusy: false, says }
}

/** The sentence at the top of the page. */
export const lead = (games: readonly GameCard[], now: Date): string => {
  const busy = games.filter((one) => isHeard(one, now) && one.agents > 0)
  const count = busy.reduce((sum, one) => sum + one.agents, 0)
  if (count === 0)
    return games.some(isSounding) ? 'Sounds are being made.' : 'Nobody is at work now.'
  const at = busy.length === 1 ? `at ${busy[0]?.name}` : `at ${busy.length} games`
  return `${agents(count)} at work, ${at}.`
}

/** "About half a minute", from what a line measured of itself. */
export const aboutTime = (seconds: number | undefined): string => {
  if (seconds === undefined) return 'Nobody has timed it yet.'
  if (seconds < 20) return 'It takes seconds.'
  if (seconds < 45) return 'It takes about half a minute.'
  if (seconds < 90) return 'It takes about a minute.'
  const exact = Math.round(seconds / 60)
  const minutes = exact > 10 ? Math.round(exact / 5) * 5 : exact
  if (minutes >= 50 && minutes < 75) return 'It takes about an hour.'
  if (minutes < 90) return `It takes about ${minutes} minutes.`
  const hours = Math.round(minutes / 60)
  return hours < 36
    ? `It takes about ${hours} hours.`
    : `It takes about ${Math.round(hours / 24)} days.`
}

/** How far a wish reaches, as the press beside it says it. */
export const REACH_WORDS = {
  item: 'For this one',
  line: 'For all, old and new',
} as const satisfies Record<Reach, string>

export const RATING_WORDS = {
  good: 'Good',
  'so-so': 'So-so',
  bad: 'Bad',
} as const satisfies Record<Rating, string>

/** What a person said, as one line: the rating first, then their words. */
export const wordsOf = ({
  kind,
  rating,
  words,
}: Pick<Word, 'kind' | 'rating' | 'words'>): string => {
  if (kind !== 'verdict') return words
  const rated = rating === null ? '' : RATING_WORDS[rating]
  return [rated, words].filter(Boolean).join('. ') || 'Marked what looked wrong'
}

const isOpen = ({ state }: Word): boolean => state === 'said' || state === 'taken'

/** What became of a word, for whoever said it. */
export const became = (word: Word, now: Date): string => {
  if (word.state === 'plays') return word.says ?? 'Done'
  if (word.state === 'refused') return `Not done: ${word.says ?? 'no reason was given'}`
  if (word.state === 'taken')
    return [`${word.heldBy ?? 'Somebody'} has it`, word.says].filter(Boolean).join('. ')
  return `Heard ${since(word.at, now).slice(6)}. Waits for the game to take it.`
}

/** What became of a word, behind how far it reaches where that is further than its item. */
export const reachedAndBecame = (word: Word, now: Date): string =>
  `${word.reach === 'line' ? `${REACH_WORDS.line}. ` : ''}${became(word, now)}`

export const mayTakeBack = isOpen

/** What stands under a stop of an item. */
export type Under =
  | { readonly kind: 'now'; readonly text: string }
  | {
      /** An open word is one that does not play yet. */
      readonly kind: 'open-word' | 'word'
      readonly text: string
      readonly isYours: boolean
    }
  | { readonly kind: 'note'; readonly text: string }
  | null

const quoted = (text: string): string =>
  text.length > 60 ? `${text.slice(0, 57).trimEnd()}…` : text

/** What agents do there now comes first, then a person's word, then the game's own note. */
export const underStop = (
  item: Pick<Item, 'said'>,
  stop: string,
  { result, isLive, now }: { result: Result | undefined; isLive: boolean; now: Date },
): Under => {
  const word = item.said.findLast(
    (one) => one.stop === stop && one.state !== 'refused' && isOfNow(one, result?.play),
  )
  if (word && isOpen(word))
    return { kind: 'open-word', text: quoted(wordsOf(word)), isYours: word.mine }
  if (result?.now && isLive)
    return { kind: 'now', text: `${result.now.says}, ${since(result.now.since, now)}` }
  if (word) return { kind: 'word', text: quoted(wordsOf(word)), isYours: word.mine }
  if (result?.heard) return { kind: 'word', text: `“${quoted(result.heard.words)}”`, isYours: true }
  const note =
    result?.asks?.words ?? result?.note ?? (result?.at ? since(result.at, now) : undefined)
  return note === undefined ? null : { kind: 'note', text: note }
}
