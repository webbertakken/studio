// A case of the benchmark in plain words: what it is about, what is true of each take, and what a judge made of it.
import type { BenchCase, BenchCases, BenchTruth } from '../../../../shared/listening/judgeBenchmark'

const sentencesOf = (text: string): readonly string[] => text.split(/(?<=[.!?])\s+/)

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

/** Each brief by the sentences that set it apart: what a whole game shares is told once a case is open. */
export const titlesOf = (briefs: BenchCases['briefs']): ReadonlyMap<string, string> => {
  const all = Object.entries(briefs)
  const shared = new Map<string, number>()
  for (const [, { brief }] of all)
    for (const one of new Set(sentencesOf(brief))) shared.set(one, (shared.get(one) ?? 0) + 1)
  const most = Math.max(2, all.length / 8)
  return new Map(
    all.map(([key, { brief }]) => {
      const own = sentencesOf(brief).filter((one) => (shared.get(one) ?? 0) <= most)
      const title = own.length > 0 ? own.join(' ') : brief
      return [key, capital(title.replace(/^The (?:moment|place): /, ''))]
    }),
  )
}

export type TakeTruth = { readonly isRight: boolean; readonly words: string }

const ofPair = (
  test: string,
  { better, fault }: Extract<BenchTruth, { kind: 'pair' }>,
  take: string,
): TakeTruth => {
  const isRight = take === better
  if (test === 'planted-faults')
    return { isRight, words: isRight ? 'Whole' : `Spoiled: ${fault ?? 'a fault'}` }
  if (test === 'wrong-words')
    return { isRight, words: isRight ? 'Its own words' : 'Words of another' }
  return { isRight, words: isRight ? 'Chosen' : 'Left' }
}

/** What is true of a take; null where nobody said. */
export const truthOf = (truth: BenchTruth, take: string, test: string): TakeTruth | null => {
  switch (truth.kind) {
    case 'order': {
      const isRight = truth.groups[0]?.includes(take) === true
      return { isRight, words: isRight ? 'The owner took it' : 'Left' }
    }
    case 'labels': {
      const isRight = truth.labels[take] === 1
      return { isRight, words: isRight ? 'Made for this' : 'Made for another' }
    }
    case 'pair':
      return ofPair(test, truth, take)
    case 'ratings': {
      const fit = truth.ratings[take]?.fit
      return fit == null ? null : { isRight: false, words: `${fit.toFixed(1)} of 5` }
    }
    case 'held-out':
      return null
    default:
      return truth satisfies never
  }
}

/** Each take's place by a judge's scores, 1 for the best. */
export const placesOf = (scores: readonly number[]): readonly number[] =>
  scores.map((score) => 1 + scores.filter((other) => other > score).length)

const ORDINALS = new Intl.PluralRules('en-GB', { type: 'ordinal' })
const ENDINGS: Partial<Record<Intl.LDMLPluralRule, string>> = { one: 'st', two: 'nd', few: 'rd' }
export const ordinal = (place: number): string =>
  `${place}${ENDINGS[ORDINALS.select(place)] ?? 'th'}`

export type Outcome = { readonly isRight: boolean; readonly words: string }

/** What a judge made of a case; null when it did not hear it. */
export const outcomeOf = ({ truth, takes, said }: BenchCase, judge: string): Outcome | null => {
  const own = said.find(({ by }) => by === judge)
  if (own === undefined || own.right === null) return null
  const { right } = own
  const places = placesOf(own.scores)
  switch (truth.kind) {
    case 'pair':
      return { isRight: right === 1, words: right === 1 ? 'Right' : 'Wrong' }
    case 'order': {
      const best = takes.findIndex(({ take }) => truth.groups[0]?.includes(take))
      return {
        isRight: right > 0.5,
        words: `The owner’s came ${ordinal(places[best] ?? 0)} of ${takes.length}`,
      }
    }
    case 'labels': {
      const made = takes.map(({ take }) => truth.labels[take] === 1)
      const many = made.filter(Boolean).length
      const front = made.filter((is, at) => is && (places[at] ?? Infinity) <= many).length
      return { isRight: front > many / 2, words: `${front} of its ${many} in front` }
    }
    case 'ratings':
      return {
        isRight: right > 0.3,
        words:
          right > 0.3
            ? 'Much as they said'
            : right > -0.3
              ? 'Unlike what they said'
              : 'The other way round',
      }
    case 'held-out':
      return null
    default:
      return truth satisfies never
  }
}
