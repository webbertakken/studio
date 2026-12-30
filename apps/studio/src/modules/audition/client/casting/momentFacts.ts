import type { CastingLine, WholeCasting } from '../../../../shared/casting/castingApi'
import type { Said } from '../Pads'
import { type SoundsDesk, type StandingSound, TEN_GROUP, THIRTY_GROUP } from '../soundsDesk'
import type { CastingDesk } from './castingDesk'
import { CastingWords } from './castingWords'
import type { MoreHearings } from './moreHearings'
import { type MomentStanding, standingOf } from './StandingMark'
import { type Fit, TheTen } from './theTen'

/** What stands at the moment on the screen, read from the desk of its sounds and that of its castings. */

type Listed = CastingLine['shortlist'][number]
type Read = {
  readonly desk: SoundsDesk
  readonly casting: CastingDesk
  readonly hearings: MoreHearings
}

export type MomentFacts = ReturnType<typeof factsOf>

const sorted = (words: readonly string[]): string => [...words].toSorted().join('|')

/** Where each moment of the game stands, and which of them a press casts. */
const gameOf = ({ desk, casting }: Pick<Read, 'desk' | 'casting'>) => {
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
  (file: string): SaidOfSound | null => {
    for (const { shortlist } of tens) {
      const heard = shortlist.find((one) => one.file === file)
      if (heard !== undefined && heard.rank !== null)
        return { heard, fit: TheTen.fitOf(shortlist, file) }
    }
    return null
  }

/** What a judge said of a sound, wherever that was: among a ten, or in a row that was made here. */
export type SaidOfSound = {
  readonly heard: Pick<Listed, 'best' | 'worst' | 'heard' | 'change'>
  readonly fit: Fit | null
}

/** A sound of a row that was made here, by its own id: a bend is not the take it was bent from. */
const heardInRows =
  (hearings: MoreHearings) =>
  (id: string): SaidOfSound | null => {
    const said = Object.values(hearings.get())
      .flatMap((row) => row?.sounds ?? [])
      .find((one) => one.id === id)
    if (said === undefined || said.fits === null) return null
    const { fits, misses, heard, change } = said
    return { heard: { best: [], worst: misses, heard, change }, fit: fits ? 'fits' : 'misses' }
  }

export const factsOf = ({ desk, casting, hearings }: Read) => {
  const { moment, heard } = desk.get()
  const { newest, earlier, wholes, wishes, back } = casting.get()
  const line = newest[moment] ?? null
  const isRunning = line !== null && !CastingWords.isOver(line)
  const whole: WholeCasting | null = line === null ? null : (wholes[line.id] ?? null)
  const before = earlier[moment] ?? []
  const groups = desk.groups()
  const ten = groups.find(({ id }) => id === TEN_GROUP) ?? null
  const inTens = heardIn(line === null ? before : [line, ...before])
  const inRows = heardInRows(hearings)
  const heardOf = ({ id, kind, file }: Pick<StandingSound, 'id' | 'kind' | 'file'>) =>
    kind === 'more' ? inRows(id) : inTens(file)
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
    saidOf: (sound: StandingSound): Said => ({
      fit: heardOf(sound)?.fit ?? null,
      refused: casting.refusalOf(moment, sound.file),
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
