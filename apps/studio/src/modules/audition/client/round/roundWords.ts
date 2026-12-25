import type { ChosenSound } from '../../../../shared/audition/auditionApi'
import { LINE_LANGUAGE, type Round, type Said } from './roundPlan'

/** What the page says of a round (docs/specs/010-audition/audition.md, The round). */

const many = (count: number, one: string, more: string): string =>
  `${count} ${count === 1 ? one : more}`

const metaOf = ({ seconds, sounds }: Round): string => {
  const places = sounds.reduce((sum, { hits }) => sum + hits.length, 0)
  const moments = many(sounds.length, 'moment', 'moments')
  return `${Math.round(seconds)} s as it was played · ${moments}, heard ${many(places, 'time', 'times')}`
}

/** Whose sounds are heard: the choice, the game's own of today, or some of both. */
const sidesOf = (chosen: number, moments: number, isToday: boolean): string => {
  if (isToday) return 'as the game sounds today'
  if (chosen === 0) return 'all of them today’s'
  return chosen === moments
    ? 'all of them chosen'
    : `${chosen} of ${moments} chosen, the rest today’s`
}

/** What is heard at one moment of the round. */
const heardAt = (
  { pool }: Pick<ChosenSound, 'pool'>,
  hasToday: boolean,
  isToday: boolean,
): string => {
  const today = hasToday ? 'Today’s sound' : 'No sound in the game yet'
  if (pool.length === 0) return `${today}, nothing chosen yet`
  return isToday ? today : pool.map((one) => one.name).join(', ')
}

const lineOf = ({ line }: Said): string =>
  line.words[LINE_LANGUAGE] ?? Object.values(line.words)[0] ?? ''

const secondOf = (second: number, { seconds }: Round): string =>
  `${second.toFixed(1)} s of ${Math.round(seconds)} s`

export const RoundWords = { metaOf, sidesOf, heardAt, lineOf, secondOf, many } as const
