import type { ApiResult } from '../../../../client/api'
import type { SoundIdea } from '../../../../shared/audition/auditionApi'
import type { CastingLine, CastTake, WholeCasting } from '../../../../shared/casting/castingApi'
import { CASTING_PLANS } from '../../../../shared/casting/castingPlan'
import type { Refusal, RefusedFor, Wish } from '../../../../shared/casting/steering'
import type { JudgeSubject } from '../../../../shared/types/audioJudge'
import type { CastingCalls } from './castingClient'
import { CastingWords } from './castingWords'

/**
 * The castings of a game as its page follows them, and all that steers them (docs/specs/010-audition/audition.md, A
 * casting on the page; Saying what is wanted). It knows nothing of the page: what a person should know it says, and what
 * can be taken back it hands to the steps of the page.
 */

type ByMoment<Value> = Readonly<Record<string, Value>>

/** What is asked of the studio now, so that a second press asks nothing. */
export type Asking = 'cast' | 'open' | 'stop' | 'wish' | 'words' | 'rescue'

export type CastingState = {
  readonly moment: string
  /** The newest casting of each moment. */
  readonly newest: ByMoment<CastingLine>
  /** Those before it that found something, the newest first; only of moments that were opened. */
  readonly earlier: ByMoment<readonly CastingLine[]>
  /** All of a casting, once somebody looked where its ten came from. */
  readonly wholes: ByMoment<WholeCasting>
  readonly wishes: readonly Wish[]
  readonly refusals: readonly Refusal[]
  /** The takes that were left out and brought back, by moment. */
  readonly back: ByMoment<readonly string[]>
  readonly asking: Asking | null
  /** Whether anybody judges what a casting makes that begins now. */
  readonly hasJudge: boolean
  /** The studio does not answer: what runs goes on there, and the page looks again by itself. */
  readonly isCut: boolean
}

export type CastingDeskWorld = {
  readonly calls: CastingCalls
  readonly say: (notice: string) => void
  /** A step the person can take back. */
  readonly did: (moment: string, back: () => void) => void
  readonly nameOf: (moment: string) => string
  readonly now: () => number
  readonly clock: () => Date
  /** Calls back after so many milliseconds; answers how to call it off. */
  readonly after: (milliseconds: number, then: () => void) => () => void
  /** Whether anybody can see the page; `told` is called when that changes, or when a connection is there again. */
  readonly isSeen: () => boolean
  readonly onSeen: (told: () => void) => () => void
}

/** Between two looks: at the moment on the screen, at one that waits or stands elsewhere, and at most without an answer. */
const LOOK_MS = { here: 1000, elsewhere: 3000, most: 15_000 } as const
/** Every so many looks one goes to a moment that is not on the screen. */
const ELSEWHERE_EVERY = 4

const isRunning = (line: CastingLine): boolean => !CastingWords.isOver(line)

const without = <Value>(all: ByMoment<Value>, key: string): ByMoment<Value> =>
  Object.fromEntries(Object.entries(all).filter(([one]) => one !== key))

export type CastingDesk = ReturnType<typeof createCastingDesk>

export const createCastingDesk = (
  first: {
    /** Of the sounds or of the songs: the page of the one knows nothing of the other. */
    readonly subject: JudgeSubject
    readonly moment: string
    readonly lines: readonly CastingLine[]
    readonly hasJudge: boolean
  },
  world: CastingDeskWorld,
) => {
  const { calls } = world
  const { subject } = first
  const isOfThese = (one: Pick<Wish, 'subject'>): boolean => one.subject === subject
  let state: CastingState = {
    moment: first.moment,
    newest: Object.fromEntries(first.lines.map((line) => [line.moment, line])),
    earlier: {},
    wholes: {},
    wishes: [],
    refusals: [],
    back: {},
    asking: null,
    hasJudge: first.hasJudge,
    isCut: false,
  }
  const listeners = new Set<() => void>()
  const lookedAt = new Map<string, number>()
  let looks = 0
  let failures = 0
  let isOpen = false
  let isLooking = false
  let callOff: (() => void) | null = null

  const set = (change: Partial<CastingState>) => {
    state = { ...state, ...change }
    for (const told of listeners) told()
  }

  /** The answer to what a person asked for; null, and said, when it was refused or never came. */
  const answered = <Value>(answer: ApiResult<Value>, failed: string): Value | null => {
    if (answer.ok) return answer.value
    world.say(`${failed}: ${answer.error.error}. Press it again.`)
    return null
  }

  /** Asks once, whatever is pressed meanwhile; null when something is asked already. */
  const once = async <Value>(
    asking: Asking,
    ask: () => Promise<Value | null>,
  ): Promise<Value | null> => {
    if (state.asking !== null) return null
    set({ asking })
    try {
      return await ask()
    } finally {
      set({ asking: null })
    }
  }

  const running = (): readonly CastingLine[] => Object.values(state.newest).filter(isRunning)

  const put = (line: CastingLine) => {
    const before = state.newest[line.moment]
    set({ newest: { ...state.newest, [line.moment]: line } })
    const hasEnded = before?.id === line.id && isRunning(before) && !isRunning(line)
    if (hasEnded && line.state === 'done' && line.moment !== state.moment)
      world.say(`“${world.nameOf(line.moment)}” is cast: ${line.says.toLowerCase()}.`)
  }

  /** Which casting to look at next: the one on the screen, and now and then the one nobody looked at for longest. */
  const nextToLookAt = (): CastingLine | null => {
    const all = running()
    const here = all.find((one) => one.moment === state.moment)
    const [other] = all
      .filter((one) => one !== here)
      .toSorted((one, two) => (lookedAt.get(one.id) ?? 0) - (lookedAt.get(two.id) ?? 0))
    if (here === undefined) return other ?? null
    return looks % ELSEWHERE_EVERY === 0 && other !== undefined ? other : here
  }

  const pause = (): number => {
    if (failures > 0) return Math.min(LOOK_MS.most, LOOK_MS.here * 2 ** failures)
    const here = state.newest[state.moment]
    return here !== undefined && isRunning(here) && here.waits === null
      ? LOOK_MS.here
      : LOOK_MS.elsewhere
  }

  /** Looks again after a while, as long as something runs and somebody can see it. */
  const lookLater = (milliseconds = pause()) => {
    callOff?.()
    callOff = null
    if (isOpen && !isLooking && world.isSeen() && running().length > 0)
      callOff = world.after(milliseconds, () => void look())
  }

  const look = async (): Promise<void> => {
    looks += 1
    const line = nextToLookAt()
    if (line === null || isLooking) return
    isLooking = true
    lookedAt.set(line.id, world.now())
    const answer = await calls.progress(line.id)
    isLooking = false
    // One that was replaced meanwhile says nothing any more.
    if (answer.ok && state.newest[line.moment]?.id === line.id) put(answer.value)
    if (!answer.ok && answer.status === 404) set({ newest: without(state.newest, line.moment) })
    failures = answer.ok || answer.status === 404 ? 0 : failures + 1
    set({ isCut: failures > 0 })
    lookLater()
  }

  const lookNow = () => {
    if (failures > 0) failures = 1
    lookLater(0)
  }

  /** Takes in what else a moment has: its castings before the newest. */
  const learnEarlier = async (moment: string): Promise<void> => {
    if (state.newest[moment] === undefined || state.earlier[moment] !== undefined) return
    const answer = await calls.of(moment)
    if (!answer.ok) return
    const newest = state.newest[moment]?.id
    const earlier = answer.value.items.filter(
      (one) => one.id !== newest && one.shortlist.length > 0,
    )
    set({
      earlier: { ...state.earlier, [moment]: earlier },
      hasJudge: answer.value.judges[subject],
    })
  }

  const steering = async (): Promise<void> => {
    const [wishes, refusals] = await Promise.all([calls.wishes(), calls.refusals()])
    set({
      ...(wishes.ok ? { wishes: wishes.value.items.filter(isOfThese) } : {}),
      ...(refusals.ok ? { refusals: refusals.value.items.filter(isOfThese) } : {}),
    })
  }

  /** A casting as it stands the moment it began, until the studio is asked how far it is. */
  const begunLine = (id: string, moment: string): CastingLine => ({
    id,
    moment,
    subject,
    inFront: CASTING_PLANS[subject].inFront,
    state: 'writing',
    says: 'Writing what to listen for',
    waits: null,
    why: null,
    wishes: state.wishes
      .filter((one) => one.moment === null || one.moment === moment)
      .map(({ words }) => words),
    secondsLeft: CastingWords.secondsWhole(subject),
    made: 0,
    good: null,
    shortlist: [],
    suggests: [],
    startedAt: world.clock().toISOString(),
    endedAt: null,
  })

  type Cast = { readonly from?: SoundIdea; readonly anew?: boolean }

  /** Begins castings; what stood there before moves behind them. Answers how many began, null when none was asked. */
  const begin = async (moments: readonly string[], how: Cast): Promise<number | null> => {
    const answer = await calls.begin({ moments: [...moments], ...how })
    const begun = answered(answer, 'Not cast')
    if (begun === null) return null
    const old = begun.begun.flatMap(({ moment }) => state.newest[moment] ?? [])
    set({
      newest: {
        ...state.newest,
        ...Object.fromEntries(begun.begun.map(({ id, moment }) => [moment, begunLine(id, moment)])),
      },
      earlier: {
        ...state.earlier,
        ...Object.fromEntries(
          old.map((line) => [
            line.moment,
            [...(line.shortlist.length > 0 ? [line] : []), ...(state.earlier[line.moment] ?? [])],
          ]),
        ),
      },
    })
    // Somebody else cast there first: what they began is the newest.
    if (begun.running.some((moment) => state.newest[moment] === undefined)) {
      const lines = await calls.newest()
      if (lines.ok)
        set({
          newest: Object.fromEntries(lines.value.items.map((line) => [line.moment, line])),
        })
    }
    lookLater()
    return begun.begun.length
  }

  const addWish = async (words: string, moment: string | null): Promise<Wish | null> => {
    const wish = answered(await calls.wish(words, moment), 'Not asked')
    if (wish !== null) set({ wishes: [...state.wishes, wish] })
    return wish
  }

  const setRefusal = async (
    moment: string,
    { file, name }: Pick<Refusal, 'file' | 'name'>,
    why: RefusedFor | null | undefined,
  ): Promise<void> => {
    const before = state.refusals
    const others = before.filter((one) => one.moment !== moment || one.file !== file)
    set({
      refusals: why === undefined ? others : [...others, { moment, file, name, why, subject }],
    })
    const answer =
      why === undefined ? await calls.forgive(moment, file) : await calls.refuse(moment, file, why)
    if (answered(answer, 'Not kept') === null && !answer.ok) set({ refusals: before })
  }

  const refusalOf = (moment: string, file: string): Refusal | null =>
    state.refusals.find((one) => one.moment === moment && one.file === file) ?? null

  const lookWhole = async (id: string): Promise<WholeCasting | null> => {
    const answer = await calls.whole(id)
    if (!answer.ok) return null
    set({ wholes: { ...state.wholes, [id]: answer.value } })
    return answer.value
  }

  return {
    listen: (told: () => void) => {
      listeners.add(told)
      return () => {
        listeners.delete(told)
      }
    },
    get: () => state,
    /** Begins to follow what runs; answers how to leave. What was asked goes on in the studio. */
    start: () => {
      isOpen = true
      void steering()
      void learnEarlier(state.moment)
      lookLater()
      const deafen = world.onSeen(lookNow)
      return () => {
        isOpen = false
        deafen()
        callOff?.()
        callOff = null
      }
    },
    open: (moment: string) => {
      if (moment === state.moment) return
      set({ moment })
      void learnEarlier(moment)
      lookLater()
    },
    running,
    refusalOf,
    lookWhole,
    cast: (moment: string, how: Cast = {}) => once('cast', () => begin([moment], how)),
    castAll: (moments: readonly string[]) => once('open', () => begin(moments, {})),
    /** Ends one; what it found stays. */
    stop: (moment: string) =>
      once('stop', async () => {
        const line = state.newest[moment]
        if (line === undefined) return null
        const stopped = answered(await calls.stop(line.id), 'Not stopped')
        if (stopped !== null) put(stopped)
        return stopped
      }),
    /** Ends all that run, one after the other; says how many would not end. */
    stopAll: () =>
      once('stop', async () => {
        const all = running()
        let ended = 0
        for (const { id } of all) {
          const answer = await calls.stop(id)
          if (!answer.ok) continue
          put(answer.value)
          ended += 1
        }
        world.say(
          ended === all.length
            ? `${CastingWords.count(ended, 'casting')} stopped. What they found stays.`
            : `${ended} of ${all.length} castings stopped. Press it again for the others.`,
        )
        return ended
      }),
    /**
     * Keeps a wish for a moment, and casts it anew from there: from the sound in hand, or from nothing. Answers whether
     * the wish was kept, whatever became of the casting.
     */
    wish: async (moment: string, words: string, from?: SoundIdea): Promise<boolean> => {
      const kept = await once('wish', async () => {
        const wish = await addWish(words, moment)
        if (wish !== null)
          await begin([moment], { ...(from === undefined ? {} : { from }), anew: true })
        return wish
      })
      return kept !== null
    },
    /** Keeps a wish for every moment that is open, and casts these anew. */
    wishForGame: (words: string, moments: readonly string[]) =>
      once('wish', async () => {
        const wish = await addWish(words, null)
        if (wish === null) return null
        return moments.length === 0 ? 0 : begin(moments, { anew: true })
      }),
    takeBack: async (wish: Wish): Promise<void> => {
      const answer = await calls.takeBack(wish.id)
      // One that somebody else took back is gone as well.
      if (!answer.ok && answer.status !== 404) {
        answered(answer, 'Not taken back')
        return
      }
      set({ wishes: state.wishes.filter((one) => one.id !== wish.id) })
      world.did(state.moment, () => void addWish(wish.words, wish.moment))
      world.say('Taken back. What is cast from now on does not know of it.')
    },
    /** Turns a sound down, or changes why; null says no reason. */
    refuse: (moment: string, sound: Pick<Refusal, 'file' | 'name'>, why: RefusedFor | null) => {
      const before = refusalOf(moment, sound.file)
      if (before?.why === why) return
      world.did(
        moment,
        () => void setRefusal(moment, sound, before === null ? undefined : before.why),
      )
      void setRefusal(moment, sound, why)
    },
    /** Takes a refusal back; nothing happens to a sound that was not turned down. */
    forgive: (moment: string, file: string) => {
      const before = refusalOf(moment, file)
      if (before === null) return
      world.did(moment, () => void setRefusal(moment, before, before.why))
      void setRefusal(moment, before, undefined)
    },
    /** Brings back a take that was left out; answers whether it stands there now. */
    rescue: (casting: WholeCasting, take: Pick<CastTake, 'id' | 'file'>) =>
      once('rescue', async () => {
        const answer = answered(await calls.rescue(casting.id, take.id), 'Not brought back')
        if (answer === null) return null
        const { moment } = casting
        const back = state.back[moment] ?? []
        if (!back.includes(answer.file))
          set({ back: { ...state.back, [moment]: [...back, answer.file] } })
        return answer.file
      }),
    /** The words of a sound changed by a wish; nothing is made of them yet. */
    changeWords: (moment: string, from: SoundIdea, wish: string) =>
      once('words', async () => answered(await calls.words(moment, from, wish), 'Not changed')),
    /** What was brought back before the page was opened. */
    putBack: (moment: string, files: readonly string[]) =>
      set({ back: { ...state.back, [moment]: files } }),
  } as const
}
