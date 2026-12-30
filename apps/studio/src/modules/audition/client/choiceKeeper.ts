/**
 * Keeps what a person chooses at the moments of a game: each change is saved at once and in turn, a step can be taken
 * back, and a choice that somebody else made first is never written over (docs/specs/010-audition/audition.md, The face).
 */

/** A choice with the count of its changes, so that one made on an older one is refused. */
export type Kept<Choice> = Choice & { readonly revision: number }

export type SaveAnswer =
  | { readonly ok: true; readonly revision: number }
  | { readonly ok: false; readonly status: number; readonly why: string }

type Choices<Choice> = Readonly<Record<string, Kept<Choice>>>

type KeeperWorld<Choice> = {
  readonly get: () => Choices<Choice>
  readonly set: (change: {
    readonly choices: Choices<Choice>
    readonly notice?: string | null
  }) => void
  readonly say: (notice: string) => void
  /** What stands at a moment where nobody chose. */
  readonly none: Kept<Choice>
  /** A choice as it is saved: its count goes beside it. */
  readonly bare: (kept: Kept<Choice>) => Choice
  readonly save: (moment: string, choice: Choice, revision: number) => Promise<SaveAnswer>
  /** What stands there now that somebody else chose first, and whether it must be saved again; null when it is unknown. */
  readonly meanwhile: (
    moment: string,
  ) => Promise<{ readonly kept: Kept<Choice>; readonly isToSave: boolean } | null>
  /** What the person reads when their choice made way for that one. */
  readonly clash: string
}

const STEPS_BACK = 60

export type ChoiceKeeper<Choice> = ReturnType<typeof createChoiceKeeper<Choice>>

/** A step that can be taken back: to the choice that stood there, by what undoes something else, or both. */
type Step<Choice> = {
  readonly moment: string
  readonly choice?: Choice
  readonly back?: () => void
}

export const createChoiceKeeper = <Choice>(world: KeeperWorld<Choice>) => {
  let past: readonly Step<Choice>[] = []
  const saving = new Map<string, Promise<void>>()

  const at = (moment: string): Kept<Choice> => world.get()[moment] ?? world.none

  const choiceAt = (moment: string): Choice => world.bare(at(moment))

  const put = (moment: string, kept: Kept<Choice>, notice?: string | null) =>
    world.set({
      choices: { ...world.get(), [moment]: kept },
      ...(notice === undefined ? {} : { notice }),
    })

  /** Saves the moment as it stands once what was sent before it has come back. */
  const save = (moment: string) => {
    const send = async () => {
      const answer = await world.save(moment, choiceAt(moment), at(moment).revision)
      if (answer.ok) {
        put(moment, { ...at(moment), revision: answer.revision })
        return
      }
      const theirs = answer.status === 409 ? await world.meanwhile(moment) : null
      if (theirs === null) {
        world.say(`Not saved: ${answer.why}`)
        return
      }
      past = past.filter((step) => step.moment !== moment || step.back !== undefined)
      put(moment, theirs.kept, world.clash)
      if (theirs.isToSave) save(moment)
    }
    saving.set(moment, (saving.get(moment) ?? Promise.resolve()).then(send))
  }

  const add = (step: Step<Choice>) => {
    past = [...past, step].slice(-STEPS_BACK)
  }

  /** Puts a choice in the place of the one that stands, and saves it; no step to take back, and no old notice stays. */
  const choose = (moment: string, choice: Choice) => {
    put(moment, { ...choice, revision: at(moment).revision }, null)
    save(moment)
  }

  return {
    at,
    choiceAt,
    choose,
    /** Chooses, so that the step can be taken back; one that `joins` is taken back together with the step before it. */
    step: (moment: string, choice: Choice, joins = false) => {
      const last = past.at(-1)
      if (joins && last?.moment === moment && last.choice === undefined) {
        past = past.slice(0, -1)
        add({ ...last, choice: choiceAt(moment) })
      } else add({ moment, choice: choiceAt(moment) })
      choose(moment, choice)
    },
    /** Remembers a step that is no choice, so that it is taken back in its turn. */
    did: (moment: string, back: () => void) => {
      add({ moment, back })
    },
    /** Changes what stands and every step behind it, so that taking a step back leaves this as it is. */
    amend: (moment: string, change: (choice: Choice) => Choice) => {
      past = past.map((was) =>
        was.moment === moment && was.choice !== undefined
          ? { ...was, choice: change(was.choice) }
          : was,
      )
      put(moment, { ...change(choiceAt(moment)), revision: at(moment).revision })
      save(moment)
    },
    /** Takes the last step back, in the moment it was made in; answers that moment. */
    undo: (): string | null => {
      const last = past.at(-1)
      if (last === undefined) return null
      past = past.slice(0, -1)
      last.back?.()
      if (last.choice !== undefined) choose(last.moment, last.choice)
      return last.moment
    },
    canUndo: () => past.length > 0,
  } as const
}

/** The next entry that is open after this one, round to those before it; null when none is left. */
export const nextOpen = <Entry extends { readonly id: string }>(
  entries: readonly Entry[],
  from: string,
  isOpen: (entry: Entry) => boolean,
): string | null => {
  const here = entries.findIndex((one) => one.id === from)
  return [...entries.slice(here + 1), ...entries.slice(0, here)].find(isOpen)?.id ?? null
}
