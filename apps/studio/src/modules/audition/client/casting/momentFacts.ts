import type { CastingLine, WholeCasting } from '../../../../shared/casting/castingApi'
import type { Said } from '../Pads'
import { type SoundsDesk, type StandingSound, TEN_GROUP, THIRTY_GROUP } from '../soundsDesk'
import type { CastingDesk } from './castingDesk'
import { CastingWords } from './castingWords'
import { type MomentStanding, standingOf } from './StandingMark'
import { type Fit, TheTen } from './theTen'

/** What stands at the moment on the screen, read from the desk of its sounds and that of its castings. */

type Listed = CastingLine['shortlist'][number]
type Read = { readonly desk: SoundsDesk; readonly casting: CastingDesk }

export type MomentFacts = ReturnType<typeof factsOf>

const sorted = (words: readonly string[]): string => [...words].toSorted().join('|')

/** Where each moment of the game stands, and which of them a press casts. */
const gameOf = ({ desk, casting }: Read) => {
  const { newest } = casting.get()
  const runs = (moment: string): boolean => {
    const line = newest[moment]
    return line !== undefined && !CastingWords.isOver(line)
  }
  const open = desk.moments.filter(({ id }) => !desk.choiceAt(id).settled)
  return {
    standing: (moment: string): MomentStanding =>
      standingOf({
        isSettled: desk.choiceAt(moment).settled,
        isCast: runs(moment),
        hasSounds: desk.takesAt(moment).length > 0,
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

/** The sound of a file as a judge heard it, and how it fits beside the ten it stands in; null when nobody did. */
const heardIn =
  (tens: readonly CastingLine[]) =>
  (file: string): { readonly heard: Listed; readonly fit: Fit | null } | null => {
    for (const { shortlist } of tens) {
      const heard = shortlist.find((one) => one.file === file)
      if (heard !== undefined) return { heard, fit: TheTen.fitOf(shortlist, file) }
    }
    return null
  }

export const factsOf = ({ desk, casting }: Read) => {
  const { moment, heard } = desk.get()
  const { newest, earlier, wholes, wishes, back } = casting.get()
  const line = newest[moment] ?? null
  const isRunning = line !== null && !CastingWords.isOver(line)
  const whole: WholeCasting | null = line === null ? null : (wholes[line.id] ?? null)
  const before = earlier[moment] ?? []
  const groups = desk.groups()
  const ten = groups.find(({ id }) => id === TEN_GROUP) ?? null
  const heardOf = heardIn(line === null ? before : [line, ...before])
  const { pool } = desk.choiceAt(moment)
  const isKept = (file: string): boolean => pool.some(({ take }) => take === file)
  const isRefused = (file: string): boolean => casting.refusalOf(moment, file) !== null
  const standing = wishes.filter((one) => one.moment === null || one.moment === moment)
  const keptOfTen = ten?.sounds.filter(({ file }) => isKept(file)).length ?? 0
  return {
    ...gameOf({ desk, casting }),
    moment,
    line,
    isRunning,
    whole,
    earlier: before,
    groups,
    ten,
    /** No casting found anything here: the thirty from before stand alone. */
    isAlone: groups[0]?.id === THIRTY_GROUP,
    heardOf,
    saidOf: ({ file }: StandingSound): Said => ({
      fit: heardOf(file)?.fit ?? null,
      refused: casting.refusalOf(moment, file),
    }),
    wishes: standing,
    /** Whether the ten were cast before something was asked, or was taken back. */
    isBehind:
      line !== null &&
      !isRunning &&
      sorted(line.wishes) !== sorted(standing.map(({ words }) => words)),
    back: back[moment] ?? [],
    keptOfTen,
    /** What he heard and left, though it fits best. */
    passedBy:
      line === null || keptOfTen === 0
        ? null
        : TheTen.passedBy(
            line.shortlist,
            ({ file }) => heard.has(`${moment}/${file}`) && !isKept(file) && !isRefused(file),
          ),
  }
}
