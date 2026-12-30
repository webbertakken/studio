import type { MadeSound } from '../../../../shared/audition/soundChoice'
import type { MoreHeard } from '../../../../shared/casting/moreHeard'
import type { CastingCalls } from './castingClient'

/**
 * The rows of ten that were made here, heard by a judge as well (docs/specs/010-audition/castings.md, Steering). A row is
 * heard once, when it stands whole; where its hearing is found is kept in the browser, as the row itself outlives a page.
 */

/** null while the studio has no answer yet; a row that nobody judges is not there at all. */
export type RowHearings = Readonly<Record<string, MoreHeard | null>>

type Kept = Readonly<Record<string, string>>

type World = {
  readonly calls: Pick<CastingCalls, 'hearMore' | 'moreHeard'>
  readonly kept: { readonly read: () => Kept; readonly write: (kept: Kept) => void }
  readonly after: (milliseconds: number, then: () => void) => () => void
  readonly isSeen: () => boolean
}

const LOOK_MS = 4000
/** A browser remembers so many hearings: rows are without end. */
const KEPT_MOST = 100

export type MoreHearings = ReturnType<typeof createMoreHearings>

export const createMoreHearings = (world: World) => {
  let rows: RowHearings = {}
  const followed = new Set<string>()
  const listeners = new Set<() => void>()
  let isOpen = true

  const set = (row: string, heard: MoreHeard | null) => {
    rows = { ...rows, [row]: heard }
    for (const told of listeners) told()
  }
  const forget = (row: string) => {
    rows = Object.fromEntries(Object.entries(rows).filter(([one]) => one !== row))
    for (const told of listeners) told()
  }

  /** Looks until the judge has said it; a page that nobody sees asks nothing. */
  const follow = (moment: string, row: string, id: string) => {
    const look = async () => {
      if (!isOpen) return
      if (!world.isSeen()) {
        world.after(LOOK_MS, () => void look())
        return
      }
      const answer = await world.calls.moreHeard(moment, id)
      if (!answer.ok && answer.status === 404) forget(row)
      else if (answer.ok && answer.value.state !== 'hearing') set(row, answer.value)
      else world.after(LOOK_MS, () => void look())
    }
    set(row, null)
    void look()
  }

  return {
    listen: (told: () => void) => {
      listeners.add(told)
      return () => {
        listeners.delete(told)
      }
    },
    get: () => rows,
    /** Goes on with a hearing that was asked for before; asks for one when the row `isNew`. */
    hear: async (moment: string, sounds: readonly MadeSound[], isNew: boolean): Promise<void> => {
      const row = sounds[0]?.row.id
      if (row === undefined || followed.has(row)) return
      const before = world.kept.read()[row]
      if (before === undefined && !isNew) return
      followed.add(row)
      if (before !== undefined) {
        follow(moment, row, before)
        return
      }
      const asked = await world.calls.hearMore(
        moment,
        sounds.map(({ id, take, semitones, stretch }) => ({ id, take, semitones, stretch })),
      )
      if (!asked.ok) {
        // The row stays as it is; the next look at the page asks once more.
        followed.delete(row)
        return
      }
      const { id } = asked.value
      if (id === null) return
      const kept = Object.entries({ ...world.kept.read(), [row]: id })
      world.kept.write(Object.fromEntries(kept.slice(-KEPT_MOST)))
      follow(moment, row, id)
    },
    open: () => {
      isOpen = true
    },
    leave: () => {
      isOpen = false
    },
  } as const
}
