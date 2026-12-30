import type { SoundIdea } from '../../../../shared/audition/auditionApi'
import { CastingMatter } from '../../../../shared/casting/castingMatter'
import { CastingWork, FAILURES_MOST } from '../../../../shared/casting/castingWork'
import type { Asked, HeardIdea, Listening } from '../../../../shared/casting/castingWriter'
import { MINUTE_MS, Result } from '../../../../shared/kernel'
import { telemetry } from '../../../../shared/telemetry'
import { AskWords, type WordsRefusal } from '../../../words/server/askWords'
import { CastingJobs } from './castingJobs'
import type { Casting } from './castingStore'
import type { CastingWorld } from './castingWorld'
import type { Move } from './move'

/**
 * The words of a casting (docs/specs/010-audition/castings.md, Sounds; Music): its questions and its first ideas, and
 * the ideas that are written anew after a hearing. All that a pass wants is ordered at once, so that Claude writes it in
 * one go; the casting is stepped again when an answer is brought.
 */

/** So long the words may take before the page says what they wait for. */
const SOON_MS = 3 * MINUTE_MS

type Read<Answer> = Result<Answer, { readonly message: string }>

/** What came of all that was asked, by its place; or since when some of it is out. */
type Came<Answer> =
  | { readonly answers: ReadonlyMap<string, Read<Answer>> }
  | { readonly outSince: Date }

/** Orders questions, each by its place in the pass, and reads what was answered so far. */
const askAll = async <Answer>(
  { env, words }: CastingWorld,
  casting: Casting,
  call: string,
  asked: ReadonlyMap<string, Asked<Answer>>,
): Promise<Result<Came<Answer>, WordsRefusal>> => {
  if (words.writer === null) {
    const answers = new Map<string, Read<Answer>>()
    for (const [place, one] of asked) {
      const written = AskWords.byNobody(words.mode, one.fixed)
      if (!written.ok) return written
      answers.set(place, written)
    }
    return Result.ok({ answers })
  }
  const { passes, unread } = casting.work
  const idOf = (place: string) =>
    CastingJobs.ofWords(casting.id, passes.length + 1, place, unread + 1)
  const about = CastingMatter.about(casting)
  const came = await AskWords.order(
    env,
    casting.startedBy,
    [...asked].map(([place, { messages, maxCharacters }]) => ({
      id: idOf(place),
      call,
      about,
      messages,
      maxCharacters,
    })),
  )
  if (!came.ok) return came
  const out = came.value.filter(({ state }) => state === 'waiting')
  if (out.length > 0)
    return Result.ok({
      outSince: new Date(Math.min(...out.map(({ askedAt }) => askedAt.getTime()))),
    })
  const byId = new Map(came.value.map((task) => [task.id, task]))
  const readOf = (place: string, { read }: Asked<Answer>): Read<Answer> => {
    const task = byId.get(idOf(place))
    return task?.state === 'answered'
      ? read(task.answer)
      : Result.fail({ message: task?.answer ?? 'nobody wrote it' })
  }
  return Result.ok({
    answers: new Map([...asked].map(([place, one]) => [place, readOf(place, one)])),
  })
}

/** Nobody writes on: what was heard before stands. */
const noFurther = ({ work, result }: Casting, why: string): Move => ({
  state: result.shortlist.length > 0 ? 'done' : 'failed',
  work: { ...work, goOn: [], written: [] },
  waits: null,
  wantsRoom: false,
  isMore: false,
  why,
})

/** Its words are out: it is stepped when they are brought. */
const stillOut = ({ now }: CastingWorld, { work }: Casting, since: Date): Move => ({
  state: 'writing',
  work,
  waits:
    now.getTime() - since.getTime() > SOON_MS
      ? 'It waits for Claude, who writes once Runa’s computer is on.'
      : null,
  wantsRoom: false,
  isMore: false,
})

const UNREADABLE = 'The words could not be read three times in a row.'

const report = (casting: Casting, place: string, why: string): void =>
  telemetry.degraded('audition', 'words of a casting did not read', {
    casting: casting.id,
    place,
    why,
  })

/** Asks once more for what did not read, until it did not so often in a row; null then. */
const onceMore = (casting: Casting, work: CastingWork): Move | null => {
  const unread = casting.work.unread + 1
  if (unread >= FAILURES_MOST) return null
  return {
    state: 'writing',
    work: { ...work, unread },
    waits: null,
    wantsRoom: false,
    isMore: true,
  }
}

/** The songs it begins with lie there already: they are heard at once. */
const hearFiled = (work: CastingWork): Move => {
  const next = CastingWork.beginFiled(work)
  const takes = next.passes.flatMap(CastingWork.takesOf)
  return {
    state: 'hearing',
    work: next,
    waits: null,
    wantsRoom: false,
    isMore: true,
    takes: work.filed.map(({ file, seconds }, index) => ({
      id: takes[index] ?? '',
      file,
      seconds,
      why: null,
      heard: null,
    })),
  }
}

/** The questions and the ideas a casting begins with; one that begins with filed songs needs no ideas. */
const writeFirst = async (world: CastingWorld, casting: Casting): Promise<Move> => {
  const { subject, work } = casting
  const writer = CastingMatter.writer(casting)
  type First = { readonly listening: Listening } | { readonly ideas: readonly SoundIdea[] }
  const wanted = new Map<string, Asked<First>>()
  if (work.questions.length === 0) {
    const asked = writer.questions()
    wanted.set('questions', {
      ...asked,
      read: (answer) => Result.map(asked.read(answer), (listening) => ({ listening })),
      fixed: () => ({ listening: asked.fixed() }),
    })
  }
  const isFiled = work.filed.length > 0
  if (!isFiled) {
    const asked = writer.ideas()
    wanted.set('ideas', {
      ...asked,
      read: (answer) => Result.map(asked.read(answer), (ideas) => ({ ideas })),
      fixed: () => ({ ideas: asked.fixed() }),
    })
  }

  const came = await askAll(world, casting, 'casting begins', wanted)
  if (!came.ok) return noFurther(casting, came.violation.message)
  if ('outSince' in came.value) return stillOut(world, casting, came.value.outSince)

  let known = work
  let ideas: readonly SoundIdea[] | null = null
  for (const [place, one] of came.value.answers) {
    if (!one.ok) report(casting, place, one.violation.message)
    else if ('ideas' in one.value) ideas = one.value.ideas
    else {
      const { questions, captions } = one.value.listening
      known = { ...known, questions: [...questions], captions: [...captions] }
    }
  }
  if (isFiled && known.questions.length > 0) return hearFiled(known)
  if (ideas === null || known.questions.length === 0)
    return onceMore(casting, known) ?? noFurther(casting, UNREADABLE)
  return {
    state: 'making',
    work: CastingWork.begin(
      known,
      subject,
      ideas.map((one) => ({ ...one, from: null })),
    ),
    waits: null,
    wantsRoom: false,
    isMore: true,
  }
}

/**
 * Writes the ideas that go on anew, each by itself and all in one go. One whose answer never reads is left out, and the
 * pass begins with the others.
 */
const writeAnew = async (
  world: CastingWorld,
  casting: Casting,
  goOn: readonly HeardIdea[],
): Promise<Move> => {
  const { subject, work } = casting
  const writer = CastingMatter.writer(casting)
  const came = await askAll(
    world,
    casting,
    'casting rewrites',
    new Map(goOn.map((heard) => [heard.id, writer.rewriting(heard)])),
  )
  if (!came.ok) return noFurther(casting, came.violation.message)
  if ('outSince' in came.value) return stillOut(world, casting, came.value.outSince)

  const written = [...work.written]
  const unwritten: HeardIdea[] = []
  for (const heard of goOn) {
    const one = came.value.answers.get(heard.id)
    if (one?.ok) written.push({ ...one.value, from: heard.id })
    else {
      unwritten.push(heard)
      report(casting, heard.id, one?.violation.message ?? 'it was never asked')
    }
  }
  if (unwritten.length > 0) {
    const again = onceMore(casting, { ...work, goOn: unwritten, written })
    if (again !== null) return again
  }
  if (written.length === 0) return noFurther(casting, UNREADABLE)
  return {
    state: 'making',
    work: CastingWork.begin(work, subject, written),
    waits: null,
    wantsRoom: false,
    isMore: true,
  }
}

export const writeWords = (world: CastingWorld, casting: Casting): Promise<Move> =>
  casting.work.goOn.length === 0
    ? writeFirst(world, casting)
    : writeAnew(world, casting, casting.work.goOn)
