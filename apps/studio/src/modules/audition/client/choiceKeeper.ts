import { Backoff } from '../../../shared/kernel/domain/patterns/retry'
import { telemetry } from '../../../shared/telemetry'

/**
 * Keeps what a person chooses at the moments of a game: each change is saved at once and in turn, one that did not get
 * through goes again by itself, a step can be taken back, and a choice that somebody else made first is never written
 * over (docs/specs/010-audition/audition.md, Saving).
 */

/** A choice with the count of its changes, so that one made on an older one is refused. */
export type Kept<Choice> = Choice & { readonly revision: number }

export type SaveAnswer =
  | { readonly ok: true; readonly revision: number }
  | { readonly ok: false; readonly status: number; readonly why: string }

/** A choice does not stand in the studio: why, and whether it goes again by itself. */
export type NotSaved = { readonly why: string; readonly isTriedAgain: boolean }

type Refused = Extract<SaveAnswer, { readonly ok: false }>

type Choices<Choice> = Readonly<Record<string, Kept<Choice>>>

type KeeperWorld<Choice> = {
  readonly get: () => Choices<Choice>
  readonly set: (change: {
    readonly choices: Choices<Choice>
    readonly notice?: string | null
  }) => void
  /** Tells that a choice does not stand in the studio; null once every one does. */
  readonly unsaved: (now: NotSaved | null) => void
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
  /** Calls back after so many milliseconds; answers how to call it off. */
  readonly after: (milliseconds: number, then: () => void) => () => void
}

const STEPS_BACK = 60

/** Between two tries to save a choice that did not get through. */
const TRY_AGAIN: Backoff = { baseMs: 1000, maxMs: 15_000, jitter: 'none' }

/** Whether an answer says nothing of the choice itself: there was none, or the studio was busy or at fault. */
const isPassing = ({ status }: { readonly status: number }): boolean =>
  status === 0 || status === 408 || status === 429 || status >= 500

/** A choice that does not stand in the studio, and why. */
type Unsaved<Choice> = {
  readonly why: string
  /** How often it did not get through; 0 once the studio refused it, which another try would not change. */
  readonly tries: number
  /** What was sent and never answered. It may stand there, so it goes again as it was before anything newer. */
  readonly sent: Kept<Choice> | null
  /** Calls off the try to come; null while none is to come: it is under way, or was refused. */
  readonly callOff: (() => void) | null
}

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
  const unsaved = new Map<string, Unsaved<Choice>>()

  const at = (moment: string): Kept<Choice> => world.get()[moment] ?? world.none

  const choiceAt = (moment: string): Choice => world.bare(at(moment))

  const put = (moment: string, kept: Kept<Choice>, notice?: string | null) =>
    world.set({
      choices: { ...world.get(), [moment]: kept },
      ...(notice === undefined ? {} : { notice }),
    })

  /** Notes whether a choice stands in the studio, null when it does, and says what does not. */
  const note = (moment: string, now: Unsaved<Choice> | null) => {
    unsaved.get(moment)?.callOff?.()
    if (now === null) unsaved.delete(moment)
    else unsaved.set(moment, now)
    const all = [...unsaved.values()]
    // One that was refused is told first: only the person can do something about it.
    const told = all.find(({ tries }) => tries === 0) ?? all[0]
    world.unsaved(told === undefined ? null : { why: told.why, isTriedAgain: told.tries > 0 })
  }

  const refuse = (moment: string, { status, why }: Refused) => {
    telemetry.degraded('audition', 'a choice was refused', { status })
    note(moment, { why, tries: 0, sent: null, callOff: null })
  }

  const goAgain = (moment: string, { status, why }: Refused, sent: Kept<Choice> | null) => {
    const tries = (unsaved.get(moment)?.tries ?? 0) + 1
    if (tries === 1) telemetry.degraded('audition', 'a choice waits to be saved', { status })
    const wait = Backoff.delayMs(TRY_AGAIN, tries - 1)
    note(moment, { why, tries, sent, callOff: world.after(wait, () => save(moment)) })
  }

  /** The studio answers, so what waits for its next try goes now. */
  const sendWaiting = () => {
    for (const [moment, { callOff }] of unsaved) if (callOff !== null) save(moment)
  }

  const send = async (moment: string): Promise<void> => {
    const waited = unsaved.get(moment)
    const unanswered = waited?.sent ?? null
    const sent = unanswered ?? at(moment)
    const answer = await world.save(moment, world.bare(sent), sent.revision)
    if (answer.ok) {
      const isNewer = at(moment) !== sent
      if (waited !== undefined)
        telemetry.trace('audition', 'a choice got through', { tries: waited.tries })
      put(moment, { ...at(moment), revision: answer.revision })
      note(moment, null)
      if (unanswered !== null && isNewer) await send(moment)
      else sendWaiting()
    } else if (isPassing(answer)) goAgain(moment, answer, sent)
    else if (answer.status === 409) await giveWay(moment, answer)
    else refuse(moment, answer)
  }

  /** Somebody else chose here first: their choice stands, and the steps back to what was before it go. */
  const giveWay = async (moment: string, answer: Refused) => {
    const theirs = await world.meanwhile(moment)
    if (theirs === null) {
      goAgain(moment, answer, null)
      return
    }
    past = past.filter((step) => step.moment !== moment || step.back !== undefined)
    put(moment, theirs.kept, world.clash)
    note(moment, null)
    if (theirs.isToSave) save(moment)
  }

  /** Saves the moment as it stands once what was sent before it has come back. */
  const save = (moment: string) => {
    const waiting = unsaved.get(moment)
    waiting?.callOff?.()
    if (waiting !== undefined) unsaved.set(moment, { ...waiting, callOff: null })
    const before = saving.get(moment) ?? Promise.resolve()
    saving.set(
      moment,
      before.then(() => send(moment)),
    )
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
