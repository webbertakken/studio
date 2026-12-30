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
import { createChoiceKeeper, nextOpen, type NotSaved, type SaveAnswer } from './choiceKeeper'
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

/** What a casting put on the page at a moment, by files; the rows of ten that were made here stand between. */
export type Board = {
  readonly ten: readonly string[]
  /** The tens of the castings before it, the newest first. */
  readonly earlier: readonly { readonly id: string; readonly files: readonly string[] }[]
  /** What a casting left out and the person brought back. */
  readonly back: readonly string[]
  /** Whether the thirty from before are out as well. */
  readonly hasThirty: boolean
}

/** Sounds that stand together, and are played in turn together. */
export type SoundGroup = { readonly id: string; readonly sounds: readonly StandingSound[] }

export type DeskState = {
  readonly moment: string
  readonly hand: (StandingSound & Bend) | null
  readonly heard: ReadonlySet<string>
  readonly choices: Readonly<Record<string, ChosenSound>>
  readonly sounding: Sounding | null
  readonly isPlayingAll: boolean
  /** The ten were played to their end, and nothing else was heard since. */
  readonly isThrough: boolean
  /** What the person should know once: a refusal, or that something is missing. */
  readonly notice: string | null
  /** Why a choice does not stand in the studio; null once every one does. */
  readonly unsaved: NotSaved | null
}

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
  /** What castings put there; null at a moment that has none, where the thirty stand alone. */
  readonly board?: (moment: string) => Board | null
  /** Calls back after so many milliseconds; answers how to call it off. */
  readonly after: (milliseconds: number, then: () => void) => () => void
}

/** Between two sounds of "play all", and the least time each has the stage. */
const GAP_MS = 320
const LEAST_MS = 620
/** A key that comes this soon after a sound began means the one before it. */
const REACTION_MS = 260

/** The groups that are no row and no casting. */
export const TEN_GROUP = 'ten'
export const BACK_GROUP = 'back'
export const THIRTY_GROUP = 'thirty'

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
    isThrough: false,
    notice: null,
    unsaved: null,
  }
  let takes = game.takes
  /** What was made here, by moment: it stands beside a choice that somebody else made meanwhile. */
  const made = new Map<string, readonly MadeSound[]>()
  let turn = -1
  let callOff: (() => void) | null = null
  let before: DeskState['hand'] = null
  const listeners = new Set<() => void>()

  const set = (change: Partial<DeskState>) => {
    state = { ...state, ...change }
    for (const told of listeners) told()
  }

  const moments: readonly Moment[] = game.sheet?.moments.filter((one) => one.sound) ?? []

  const keeper = createChoiceKeeper<SoundChoice>({
    get: () => state.choices,
    set: (change) => set(change),
    unsaved: (unsaved) => set({ unsaved }),
    after: world.after,
    none: NOTHING_CHOSEN,
    bare: (kept) => {
      const { revision: _, ...choice } = kept
      return choice
    },
    save: world.save,
    meanwhile: async (moment) => {
      const theirs = await world.look()
      if (theirs === null) return null
      takes = { ...theirs.takes, [moment]: joined(theirs.takes[moment], takes[moment]) }
      const chosen = theirs.sounds[moment] ?? NOTHING_CHOSEN
      const withMine = (made.get(moment) ?? []).reduce<SoundChoice>(MomentChoice.add, chosen)
      return {
        kept: { ...withMine, revision: chosen.revision },
        isToSave: withMine !== chosen,
      }
    },
    clash: 'Somebody else chose here meanwhile. This is their choice.',
  })
  const choiceAt = keeper.at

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
      isThrough: false,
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

  /** Changes the moment that is open, so that the step can be taken back. */
  const step = (
    change: { readonly choice: SoundChoice; readonly refusal: string | null },
    joins = false,
  ) => {
    if (change.refusal !== null) {
      set({ notice: change.refusal })
      return
    }
    keeper.step(state.moment, change.choice, joins)
  }

  const withoutRevision = (): SoundChoice => keeper.choiceAt(state.moment)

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

  const standing = (files: readonly string[]): readonly StandingSound[] =>
    files.flatMap((file) => {
      const take = takeOf(state.moment, file)
      return take === undefined ? [] : [standingTake(take)]
    })

  /** The sounds as they stand on the page: the ten or the thirty, the rows made here, then what was there before. */
  const groups = (): readonly SoundGroup[] => {
    const kept = choiceAt(state.moment).more
    const byRow = Map.groupBy(more(), (_, index) => kept[index]?.row.id)
    const madeRows = rows().map(({ id }) => ({ id, sounds: byRow.get(id) ?? [] }))
    const board = world.board?.(state.moment) ?? null
    const oldest = { id: THIRTY_GROUP, sounds: thirty() }
    return board === null
      ? [oldest, ...madeRows]
      : [
          { id: TEN_GROUP, sounds: standing(board.ten) },
          ...madeRows,
          { id: BACK_GROUP, sounds: standing(board.back) },
          ...board.earlier.map(({ id, files }) => ({ id, sounds: standing(files) })),
          ...(board.hasThirty ? [oldest] : []),
        ].filter(({ id, sounds }) => id === TEN_GROUP || sounds.length > 0)
  }

  const inOrder = (): readonly StandingSound[] => groups().flatMap(({ sounds }) => sounds)

  /** What is played in turn with the one in hand: its group beside a casting, else all there is. */
  const inTurn = (): SoundGroup => {
    const all = groups()
    const [front] = all
    if (front?.id !== TEN_GROUP) return { id: THIRTY_GROUP, sounds: inOrder() }
    const { hand } = state
    const begun = rows().find(({ id }) => sourceId(id) === hand?.id)
    return (
      all.find(({ id, sounds }) => id === begun?.id || sounds.some((one) => one.id === hand?.id)) ??
      all.find(({ sounds }) => sounds.length > 0) ??
      front
    )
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

  /** Plays what is left of a turn, one after the other. */
  const goOn = async ({ id, sounds }: SoundGroup): Promise<void> => {
    const [next, ...rest] = sounds
    if (next === undefined) {
      hold()
      set({ isThrough: id === TEN_GROUP })
      return
    }
    const seconds = await sound({ ...next, gain: 1 })
    if (state.isPlayingAll)
      callOff = world.after(
        Math.max(LEAST_MS, seconds * 1000 + GAP_MS),
        () => void goOn({ id, sounds: rest }),
      )
  }

  const open = (moment: string) => {
    hold()
    world.ears.hush()
    before = null
    set({ moment, hand: null, sounding: null, isThrough: false, notice: null })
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
      far,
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
    groups,
    /** Learns takes that came since the page was opened, so that they can be heard and kept. */
    know: (moment: string, come: readonly Take[]) => {
      if (come.every(({ file }) => takeOf(moment, file) !== undefined)) return
      takes = { ...takes, [moment]: joined(takes[moment], come) }
    },
    /** Every take of a moment that is held, however it came. */
    takesAt: (moment: string): readonly Take[] => takes[moment] ?? [],
    today,
    choiceAt,
    isIn,
    open,
    press,
    /** Plays a take of the moment as it was made. */
    pressFile: (file: string) => press(standing([file])[0]),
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
      const { id, sounds } = inTurn()
      const { on } = beside()
      const from = sounds.findIndex((one) => one.id === on?.id)
      if (sounds.length === 0) return
      set({ isPlayingAll: true, isThrough: false })
      void goOn({ id, sounds: from === -1 ? sounds : sounds.slice(from) })
    },
    walk: (by: 1 | -1) => press(by === 1 ? beside().on : beside().back),
    bend: (change: Partial<Bend>) => {
      if (state.hand === null) return
      hold()
      void sound({ ...state.hand, ...change })
    },
    /** The sound a key means now. */
    meant,
    /** Puts the sound in hand in, or takes it out; as one step with the one before when it `joins`. */
    pool: (joins = false) => {
      const hand = meant()
      if (hand === null || hand.kind === 'today') return
      step(MomentChoice.press(withoutRevision(), heldOf(hand)), joins)
    },
    /** Takes every sound of a file out, as one step with its refusal. */
    dropFile: (file: string) => {
      const choice = withoutRevision()
      const pool = choice.pool.filter(({ take }) => take !== file)
      if (pool.length < choice.pool.length)
        step({ choice: { ...choice, pool, settled: false }, refusal: null }, true)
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
      keeper.amend(moment, (choice) => MomentChoice.add(choice, one))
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
    /**
     * Settles a moment that holds a sound, and answers the next that waits for the person; null when none does. An empty
     * pool is passed by: what was heard last is no choice.
     */
    settle: (
      isWaiting: (moment: string) => boolean = (id) => takes[id] !== undefined,
    ): string | null => {
      const choice = withoutRevision()
      if (choice.pool.length > 0 && !choice.settled)
        step({ choice: MomentChoice.settle(choice), refusal: null })
      return nextOpen(moments, state.moment, ({ id }) => !choiceAt(id).settled && isWaiting(id))
    },
    /** The moment before or after this one, in the order of the game; null past its ends. */
    neighbour: (by: 1 | -1): string | null =>
      moments[moments.findIndex(({ id }) => id === state.moment) + by]?.id ?? null,
    did: keeper.did,
    undo: keeper.undo,
    canUndo: keeper.canUndo,
    leave: () => {
      hold()
      world.ears.hush()
    },
  }
}
