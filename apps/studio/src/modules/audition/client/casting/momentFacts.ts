import type { Said } from '../Pads'
import { type SoundsDesk, type StandingSound, TEN_GROUP, THIRTY_GROUP } from '../soundsDesk'
import type { CastingDesk } from './castingDesk'
import { CastingFacts, type Said as SaidOfSound } from './castingFacts'
import type { MoreHearings } from './moreHearings'
import { TheTen } from './theTen'

/** What stands at the moment on the screen, read from the desk of its sounds and that of its castings. */

type Read = {
  readonly desk: SoundsDesk
  readonly casting: CastingDesk
  readonly hearings: MoreHearings
}

export type MomentFacts = ReturnType<typeof factsOf>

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
  const at = CastingFacts.momentOf(casting, moment)
  const { line } = at
  const groups = desk.groups()
  const ten = groups.find(({ id }) => id === TEN_GROUP) ?? null
  const inRows = heardInRows(hearings)
  const heardOf = ({ id, kind, file }: Pick<StandingSound, 'id' | 'kind' | 'file'>) =>
    kind === 'more' ? inRows(id) : at.heardOf(file)
  const { pool } = desk.choiceAt(moment)
  const isKept = (file: string): boolean => pool.some(({ take }) => take === file)
  const isRefused = (file: string): boolean => casting.refusalOf(moment, file) !== null
  const keptOfTen = ten?.sounds.filter(({ file }) => isKept(file)).length ?? 0
  return {
    ...CastingFacts.gameOf({
      casting,
      moments: desk.moments,
      isSettled: (id) => desk.choiceAt(id).settled,
      hasAny: (id) => desk.takesAt(id).length > 0,
    }),
    ...at,
    moment,
    sourceName: desk.source()?.name ?? null,
    groups,
    ten,
    /** No casting found anything here: the thirty from before stand alone. */
    isAlone: groups[0]?.id === THIRTY_GROUP,
    heardOf,
    saidOf: (sound: StandingSound): Said => ({
      fit: heardOf(sound)?.fit ?? null,
      refused: casting.refusalOf(moment, sound.file),
    }),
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
