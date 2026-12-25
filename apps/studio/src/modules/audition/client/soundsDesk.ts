import type { ChosenSound, OpenGame, Take } from '../../../shared/audition/auditionApi'
import type { Moment } from '../../../shared/audition/cueSheet'
import {
  type MadeSound,
  type PooledSound,
  SoundChoice,
  type SoundRow,
  THIRTY,
  type Way,
} from '../../../shared/audition/soundChoice'
import { SoundPrompt } from '../../../shared/audition/soundPrompt'
import type { Ears, Voice } from './ears'
import { type HeldSound, MomentChoice } from './momentChoice'
import { SoundRows } from './soundRows'

/**
 * What a person does at the sounds of a game (docs/specs/010-audition/audition.md, Sounds): one moment is open, one
 * sound is in hand, and every choice is saved as it is made. The page draws what it says; it knows nothing of the page.
 */

/** A sound as it stands before the person: one of the thirty, one made from another, or what the game plays today. */
export type StandingSound = {
  readonly id: string
  readonly kind: 'take' | 'more' | 'today'
  /** The hash of its take, or the path of today's sound. */
  readonly file: string
  readonly name: string
  readonly words: string
  readonly semitones: number
  readonly stretch: number
}

export type Bend = Pick<HeldSound, 'semitones' | 'stretch' | 'gain'>

type Sounding = {
  readonly id: string
  readonly seconds: number
  readonly since: number
  /** Counts what was heard here, so that each sound may meet the next place its moment has in a round. */
  readonly turn: number
}

export type DeskState = {
  readonly moment: string
  readonly hand: (StandingSound & Bend) | null
  readonly heard: ReadonlySet<string>
  readonly choices: Readonly<Record<string, ChosenSound>>
  readonly sounding: Sounding | null
  readonly isPlayingAll: boolean
  /** What the person should know: a refusal, or a choice that was not saved. */
  readonly notice: string | null
}

export type SaveAnswer =
  | { readonly ok: true; readonly revision: number }
  | { readonly ok: false; readonly status: number; readonly why: string }

export type DeskWorld = {
  readonly ears: Pick<Ears, 'play' | 'hush'>
  readonly urlOf: (file: string) => string
  readonly save: (moment: string, choice: SoundChoice, revision: number) => Promise<SaveAnswer>
  /** The game as the studio holds it now: asked for when somebody else chose first. */
  readonly look: () => Promise<OpenGame | null>
  readonly now: () => number
  /** The time of day, in milliseconds since 1970. */
  readonly clock: () => number
  readonly newId: () => string
  /** Calls back after so many milliseconds; answers how to call it off. */
  readonly after: (milliseconds: number, then: () => void) => () => void
}

/** Between two sounds of "play all", and the least time each has the stage. */
const GAP_MS = 320
const LEAST_MS = 620
/** A key that comes this soon after a sound began means the one before it. */
const REACTION_MS = 260
const STEPS_BACK = 60

const AS_MADE: Bend = { semitones: 0, stretch: 1, gain: 1 }
const NOTHING_CHOSEN: ChosenSound = { ...SoundChoice.none, revision: 0 }

const soundOfTake = ({ file, name, prompt }: Take): StandingSound => ({
  id: file,
  kind: 'take',
  file,
  name,
  words: SoundPrompt.bare(prompt),
  semitones: 0,
  stretch: 1,
})

const heldOf = (hand: StandingSound & Bend): HeldSound => ({
  take: hand.file,
  name: hand.name,
  semitones: hand.semitones,
  stretch: hand.stretch,
  gain: hand.gain,
})

/** The id under which the sound that a row was made from stands before its ten. */
const sourceId = (row: string): string => `${row}.from`

/** The takes of both, each file once. */
const joined = (
  some: readonly Take[] | undefined = [],
  others: readonly Take[] | undefined = [],
): Take[] => [...some, ...others.filter(({ file }) => some.every((one) => one.file !== file))]

/** Answers the same object for the same thing each time, so that what did not change is not drawn anew. */
const onceEach = <Thing extends object, Rest extends readonly unknown[], Made>(
  make: (thing: Thing, ...rest: Rest) => Made,
): ((thing: Thing, ...rest: Rest) => Made) => {
  const made = new WeakMap<Thing, Made>()
  return (thing, ...rest) => {
    const known = made.get(thing) ?? make(thing, ...rest)
    made.set(thing, known)
    return known
  }
}

export type SoundsDesk = ReturnType<typeof createSoundsDesk>

export const createSoundsDesk = (game: OpenGame, first: string, world: DeskWorld) => {
  let state: DeskState = {
    moment: first,
    hand: null,
    heard: new Set(),
    choices: game.sounds,
    sounding: null,
    isPlayingAll: false,
    notice: null,
  }
  let takes = game.takes
  /** What was made here, by moment: it stands beside a choice that somebody else made meanwhile. */
  const made = new Map<string, readonly MadeSound[]>()
  let past: readonly { readonly moment: string; readonly choice: SoundChoice }[] = []
  let turn = -1
  let callOff: (() => void) | null = null
  let before: DeskState['hand'] = null
  const listeners = new Set<() => void>()
  const saving = new Map<string, Promise<void>>()

  const set = (change: Partial<DeskState>) => {
    state = { ...state, ...change }
    for (const told of listeners) told()
  }

  const moments: readonly Moment[] = game.sheet?.moments.filter((one) => one.sound) ?? []
  const choiceAt = (moment: string): ChosenSound => state.choices[moment] ?? NOTHING_CHOSEN

  const takeOf = (moment: string, file: string): Take | undefined =>
    takes[moment]?.find((one) => one.file === file)

  const standingTake = onceEach(soundOfTake)
  const thirty = (moment = state.moment): readonly StandingSound[] =>
    (takes[moment] ?? []).filter(({ place }) => place < THIRTY).map(standingTake)

  const wordsOf = (moment: string, take: string): string =>
    SoundPrompt.bare(takeOf(moment, take)?.prompt ?? '')

  const standingMade = onceEach(
    ({ id, take, name, semitones, stretch }: MadeSound, moment: string): StandingSound => ({
      id,
      kind: 'more',
      file: take,
      name,
      words: wordsOf(moment, take),
      semitones,
      stretch,
    }),
  )
  const more = (moment = state.moment): readonly StandingSound[] =>
    choiceAt(moment).more.map((one) => standingMade(one, moment))

  const standingSource = onceEach(
    (held: NonNullable<SoundRow['source']>, id: string, name: string): StandingSound => ({
      id: sourceId(id),
      kind: 'more',
      file: held.take,
      name,
      words: wordsOf(state.moment, held.take),
      semitones: held.semitones,
      stretch: held.stretch,
    }),
  )

  const today = (moment = state.moment): StandingSound | null => {
    const [now] = moments.find((one) => one.id === moment)?.sound?.now ?? []
    const file = now === undefined ? undefined : game.files[now.src]
    return now === undefined || file === undefined
      ? null
      : {
          id: 'today',
          kind: 'today',
          file,
          name: 'Today’s sound',
          words: 'What the game plays now, as loud as the others here.',
          semitones: now.semitones ?? 0,
          stretch: 1,
        }
  }

  const voiceOf = ({ file, semitones, stretch, gain }: StandingSound & Bend): Voice => ({
    url: world.urlOf(file),
    semitones,
    stretch,
    gain,
  })

  const hold = () => {
    callOff?.()
    callOff = null
    if (state.isPlayingAll) set({ isPlayingAll: false })
  }

  const sound = async (hand: StandingSound & Bend): Promise<number> => {
    before = state.hand
    turn += 1
    const began = { id: hand.id, turn }
    set({
      hand,
      notice: null,
      heard: new Set([...state.heard, `${state.moment}/${hand.id}`]),
      sounding: { ...began, seconds: 0, since: world.now() },
    })
    const seconds = await world.ears.play(voiceOf(hand))
    if (state.hand === hand)
      set(
        seconds === 0
          ? { sounding: null, notice: 'This sound could not be loaded. Press it again.' }
          : { sounding: { ...began, seconds, since: world.now() } },
      )
    return seconds
  }

  /** Saves the moment as it stands once what was sent before it has come back. */
  const save = (moment: string) => {
    const send = async () => {
      const { revision, ...choice } = choiceAt(moment)
      const answer = await world.save(moment, choice, revision)
      if (answer.ok) {
        set({
          choices: {
            ...state.choices,
            [moment]: { ...choiceAt(moment), revision: answer.revision },
          },
        })
        return
      }
      const theirs = answer.status === 409 ? await world.look() : null
      if (theirs === null) {
        set({ notice: `Not saved: ${answer.why}` })
        return
      }
      past = past.filter((step) => step.moment !== moment)
      takes = { ...theirs.takes, [moment]: joined(theirs.takes[moment], takes[moment]) }
      const chosen = theirs.sounds[moment] ?? NOTHING_CHOSEN
      const withMine = (made.get(moment) ?? []).reduce<SoundChoice>(MomentChoice.add, chosen)
      set({
        choices: { ...state.choices, [moment]: { ...withMine, revision: chosen.revision } },
        notice: 'Somebody else chose here meanwhile. This is their choice.',
      })
      if (withMine !== chosen) save(moment)
    }
    saving.set(moment, (saving.get(moment) ?? Promise.resolve()).then(send))
  }

  const choose = (moment: string, choice: SoundChoice) => {
    set({
      notice: null,
      choices: {
        ...state.choices,
        [moment]: { ...choice, revision: choiceAt(moment).revision },
      },
    })
    save(moment)
  }

  /** Changes the moment that is open, so that the step can be taken back. */
  const step = (change: { readonly choice: SoundChoice; readonly refusal: string | null }) => {
    const { revision: _, ...was } = choiceAt(state.moment)
    if (change.refusal !== null) {
      set({ notice: change.refusal })
      return
    }
    past = [...past.slice(-STEPS_BACK), { moment: state.moment, choice: was }]
    choose(state.moment, change.choice)
  }

  const withoutRevision = (): SoundChoice => {
    const { revision: _, ...choice } = choiceAt(state.moment)
    return choice
  }

  /** The sound a key means: the one before, when this one only just began by itself. */
  const meant = (): DeskState['hand'] =>
    state.isPlayingAll &&
    before !== null &&
    state.sounding !== null &&
    world.now() - state.sounding.since < REACTION_MS
      ? before
      : state.hand

  /** The rows of the moment, the latest first. */
  const rows = (): readonly SoundRow[] =>
    SoundRows.latestFirst(choiceAt(state.moment).more.map((one) => one.row))

  /** The sounds as they stand on the page: the thirty, then the ten of each row. */
  const inOrder = (): readonly StandingSound[] => {
    const kept = choiceAt(state.moment).more
    const byRow = Map.groupBy(more(), (_, index) => kept[index]?.row.id)
    return [...thirty(), ...rows().flatMap(({ id }) => byRow.get(id) ?? [])]
  }

  /** The sounds before and after the one in hand; a row's source stands between the row before it and its ten. */
  const beside = (): { readonly back?: StandingSound; readonly on?: StandingSound } => {
    const order = inOrder()
    const { hand } = state
    const here = order.findIndex((one) => one.id === hand?.id)
    const begun = rows().find(({ id }) => sourceId(id) === hand?.id)
    const firstOfTen = order.findIndex((one) => one.id === `${begun?.id}.0`)
    const [back, on] =
      begun === undefined || firstOfTen === -1
        ? [here === -1 ? order.length - 1 : here - 1, here + 1]
        : [firstOfTen - 1, firstOfTen]
    return {
      ...(order[back] ? { back: order[back] } : {}),
      ...(order[on] ? { on: order[on] } : {}),
    }
  }

  const goOn = async (): Promise<void> => {
    const { on: next } = beside()
    if (next === undefined) {
      hold()
      return
    }
    const seconds = await sound({ ...next, gain: 1 })
    if (state.isPlayingAll)
      callOff = world.after(Math.max(LEAST_MS, seconds * 1000 + GAP_MS), () => void goOn())
  }

  const open = (moment: string) => {
    hold()
    world.ears.hush()
    before = null
    set({ moment, hand: null, sounding: null, notice: null })
  }

  const press = (one: StandingSound | null | undefined) => {
    if (!one) return
    hold()
    void sound({ ...one, ...AS_MADE, semitones: one.semitones, stretch: one.stretch })
  }

  const source = (): Take | null =>
    state.hand === null ? null : (takeOf(state.moment, state.hand.file) ?? null)

  /** A row that is asked for from the sound in hand, as it is bent now; null when nothing can be made from it. */
  const begin = <Asked extends Way>(
    way: Asked,
    far: number,
  ): (SoundRow & { readonly way: Asked }) | null => {
    const { hand } = state
    if (hand === null || hand.kind === 'today' || source() === null) return null
    return {
      id: world.newId(),
      way,
      from: hand.name,
      source: { take: hand.file, semitones: hand.semitones, stretch: hand.stretch },
      ...(way === 'again' ? {} : { far }),
      at: world.clock(),
    }
  }

  const isIn = (one: Pick<HeldSound, 'take' | 'semitones' | 'stretch'>): boolean =>
    choiceAt(state.moment).pool.some((member) => member.id === MomentChoice.idOf(one))

  return {
    listen: (told: () => void) => {
      listeners.add(told)
      return () => {
        listeners.delete(told)
      }
    },
    get: () => state,
    moments,
    thirty,
    more,
    today,
    choiceAt,
    isIn,
    open,
    press,
    /** Plays a sound of the pool as it is in the game: bent, and as loud as it was put in. */
    hear: ({ take, name, semitones, stretch, gain }: PooledSound) => {
      const from = takeOf(state.moment, take)
      if (from === undefined) return
      hold()
      void sound({ ...soundOfTake(from), name, semitones, stretch, gain })
    },
    /** Plays all from the one in hand on, or holds. */
    all: () => {
      if (state.isPlayingAll) {
        hold()
        world.ears.hush()
        return
      }
      if (inOrder().at(-1)?.id === state.hand?.id) set({ hand: null })
      set({ isPlayingAll: true })
      void goOn()
    },
    walk: (by: 1 | -1) => press(by === 1 ? beside().on : beside().back),
    bend: (change: Partial<Bend>) => {
      if (state.hand === null) return
      hold()
      void sound({ ...state.hand, ...change })
    },
    pool: () => {
      const hand = meant()
      if (hand === null || hand.kind === 'today') return
      step(MomentChoice.press(withoutRevision(), heldOf(hand)))
    },
    takeOut: (id: string) =>
      step({ choice: MomentChoice.takeOut(withoutRevision(), id), refusal: null }),
    /** Ten bends of the sound in hand, in a row of their own. */
    bendTen: (far: number) => {
      const row = begin('bend', far)
      const take = source()
      if (row === null || take === null) return
      step({ choice: MomentChoice.bend(withoutRevision(), row, take.name), refusal: null })
    },
    begin,
    rows,
    /** The sound a row was made from, as it was in hand; null for a row that does not say. */
    sourceOf: ({ id, from, source: held }: SoundRow): StandingSound | null =>
      held === undefined ? null : standingSource(held, id, from),
    /** What the takes of the moment are called, by their files. */
    takeNames: (): ReadonlyMap<string, string> =>
      new Map((takes[state.moment] ?? []).map(({ file, name }) => [file, name])),
    /** What the sound in hand was asked for with, to make others from; null for today's sound. */
    source,
    /** Puts a sound that has just been made under the thirty: no step of the person's, so `undo` leaves it there. */
    arrive: (moment: string, one: MadeSound, take: Take) => {
      takes = { ...takes, [moment]: joined(takes[moment], [take]) }
      made.set(moment, [...(made.get(moment) ?? []), one])
      past = past.map((was) =>
        was.moment === moment ? { ...was, choice: MomentChoice.add(was.choice, one) } : was,
      )
      const { revision: _, ...choice } = choiceAt(moment)
      set({
        choices: {
          ...state.choices,
          [moment]: { ...MomentChoice.add(choice, one), revision: choiceAt(moment).revision },
        },
      })
      save(moment)
    },
    clearRow: (row: string) => {
      const { moment } = state
      made.set(
        moment,
        (made.get(moment) ?? []).filter((one) => one.row.id !== row),
      )
      step({ choice: MomentChoice.clearRow(withoutRevision(), row), refusal: null })
    },
    say: (notice: string) => set({ notice }),
    /** Settles the moment and answers the next that is open, or null when it holds nothing or none is left. */
    settle: (): string | null => {
      const { hand } = state
      const held = hand === null || hand.kind === 'today' ? null : heldOf(hand)
      const choice = MomentChoice.settle(withoutRevision(), held)
      if (!choice.settled) {
        set({ notice: 'Put a sound in first.' })
        return null
      }
      if (!choiceAt(state.moment).settled) step({ choice, refusal: null })
      const here = moments.findIndex((one) => one.id === state.moment)
      const rest = [...moments.slice(here + 1), ...moments.slice(0, here)]
      return rest.find((one) => !choiceAt(one.id).settled && takes[one.id])?.id ?? null
    },
    /** Takes the last step back, in the moment it was made in; answers that moment. */
    undo: (): string | null => {
      const last = past.at(-1)
      if (last === undefined) return null
      past = past.slice(0, -1)
      choose(last.moment, last.choice)
      return last.moment
    },
    canUndo: () => past.length > 0,
    leave: () => {
      hold()
      world.ears.hush()
    },
  }
}
