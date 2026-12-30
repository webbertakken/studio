import type { CastingLine } from '../../../../shared/casting/castingApi'

/**
 * Which songs of a casting stand on the page, and in which order (docs/specs/010-audition/audition.md, Music). The judge's
 * order changes with every pass; while a person has a song in hand the rows stay as they are until he asks for the new one.
 */

type Shown = { readonly casting: string; readonly files: readonly string[] }

export type OrderState = {
  readonly shown: Readonly<Record<string, Shown>>
  /** How many songs the judge's order has that do not stand there yet, by place; a new order alone counts none. */
  readonly waiting: Readonly<Record<string, number>>
}

const filesOf = ({ shortlist }: CastingLine): readonly string[] => shortlist.map(({ file }) => file)

const without = <Value>(all: Readonly<Record<string, Value>>, key: string) =>
  Object.fromEntries(Object.entries(all).filter(([one]) => one !== key))

export type SongOrder = ReturnType<typeof createSongOrder>

export const createSongOrder = () => {
  let state: OrderState = { shown: {}, waiting: {} }
  const listeners = new Set<() => void>()

  const set = (change: OrderState) => {
    state = change
    for (const told of listeners) told()
  }

  /** Has the songs of a casting stand as the judge has them now. */
  const show = (line: CastingLine) =>
    set({
      shown: { ...state.shown, [line.moment]: { casting: line.id, files: filesOf(line) } },
      waiting: without(state.waiting, line.moment),
    })

  return {
    listen: (told: () => void) => {
      listeners.add(told)
      return () => {
        listeners.delete(told)
      }
    },
    get: () => state,
    show,
    /** Takes in where a casting stands; what is new waits while the rows must not move. */
    learn: (line: CastingLine, isStill: boolean) => {
      const was = state.shown[line.moment]
      const files = filesOf(line)
      if (was?.casting !== line.id) {
        show(line)
        return
      }
      if (was.files.join() === files.join()) {
        if (state.waiting[line.moment] !== undefined)
          set({ ...state, waiting: without(state.waiting, line.moment) })
        return
      }
      if (!isStill) {
        show(line)
        return
      }
      const more = files.filter((file) => !was.files.includes(file)).length
      if (state.waiting[line.moment] !== more)
        set({ ...state, waiting: { ...state.waiting, [line.moment]: more } })
    },
    filesAt: (place: string): readonly string[] => state.shown[place]?.files ?? [],
  } as const
}
