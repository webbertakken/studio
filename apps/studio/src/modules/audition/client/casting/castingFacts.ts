import type { Moment } from '../../../../shared/audition/cueSheet'
import type { CastingLine } from '../../../../shared/casting/castingApi'
import type { CastingDesk } from './castingDesk'
import { CastingWords } from './castingWords'
import type { JudgeSaid } from './JudgeNotes'
import { type MomentStanding, standingOf } from './StandingMark'
import { type Fit, TheTen } from './theTen'

/** What the castings of a game say of its moments, for its sounds and for its songs alike. */

type Game = {
  readonly casting: CastingDesk
  readonly moments: readonly Moment[]
  readonly isSettled: (moment: string) => boolean
  /** Whether there is anything to hear at a moment. */
  readonly hasAny: (moment: string) => boolean
}

/** Where each moment of the game stands, and which of them a press casts. */
const gameOf = ({ casting, moments, isSettled, hasAny }: Game) => {
  const { newest } = casting.get()
  const runs = (moment: string): boolean => {
    const line = newest[moment]
    return line !== undefined && !CastingWords.isOver(line)
  }
  const open = moments.filter(({ id }) => !isSettled(id))
  return {
    standing: (moment: string): MomentStanding =>
      standingOf({
        isSettled: isSettled(moment),
        isCast: runs(moment),
        hasSounds: hasAny(moment),
      }),
    open: open.map(({ id }) => id),
    /** Open moments that no casting found anything for, and that the game can play. */
    uncast: open
      .filter(
        ({ id, waits }) =>
          waits === undefined && !runs(id) && (newest[id]?.shortlist.length ?? 0) === 0,
      )
      .map(({ id }) => id),
  }
}

/** What a judge said of a sound or a song, wherever that was. */
export type Said = { readonly heard: JudgeSaid; readonly fit: Fit | null }

/** What was said of a file, and how it fits beside those it was found with; null when nobody judged it. */
const heardIn =
  (lines: readonly CastingLine[]) =>
  (file: string): Said | null => {
    for (const { shortlist } of lines) {
      const heard = shortlist.find((one) => one.file === file)
      if (heard !== undefined && heard.rank !== null)
        return { heard, fit: TheTen.fitOf(shortlist, file) }
    }
    return null
  }

const sorted = (words: readonly string[]): string => [...words].toSorted().join('|')

/** What stands at one moment: its castings, and what was asked for there. */
const momentOf = (casting: CastingDesk, moment: string) => {
  const { newest, earlier, wholes, wishes, back } = casting.get()
  const line = newest[moment] ?? null
  const isRunning = line !== null && !CastingWords.isOver(line)
  const before = earlier[moment] ?? []
  const standing = wishes.filter((one) => one.moment === null || one.moment === moment)
  return {
    line,
    isRunning,
    whole: line === null ? null : (wholes[line.id] ?? null),
    earlier: before,
    heardOf: heardIn(line === null ? before : [line, ...before]),
    wishes: standing,
    /** Whether the newest was cast before something was asked, or was taken back. */
    isBehind:
      line !== null &&
      !isRunning &&
      sorted(line.wishes) !== sorted(standing.map(({ words }) => words)),
    back: back[moment] ?? [],
  }
}

export const CastingFacts = { gameOf, momentOf } as const
