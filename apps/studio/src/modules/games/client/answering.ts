import type { Answered, Item, Result } from '../../../shared/games/gamesApi'

/** What a game asks of a person at an item (docs/specs/011-games/games.md, Questions). */

type Asking = { readonly result: Result; readonly asks: NonNullable<Result['asks']> }

/** What an item asks, and at which stop. */
export const askedAt = ({ results }: Pick<Item, 'results'>): Asking | null =>
  results.flatMap((result) => (result.asks ? [{ result, asks: result.asks }] : []))[0] ?? null

/** The answer that stands at an item; null while nobody gave one. */
export const answerOf = ({ said }: Pick<Item, 'said'>): boolean | null =>
  said.findLast(({ kind, state }) => kind === 'answer' && state !== 'withdrawn')?.yes ?? null

/** What a person looks through, in the words of its count. */
export const ANSWERED_WORDS = {
  not: 'To answer',
  yes: 'Answered yes',
  no: 'Answered no',
} as const satisfies Record<Answered, string>
