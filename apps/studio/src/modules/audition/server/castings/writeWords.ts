import { CastingMatter } from '../../../../shared/casting/castingMatter'
import { CastingWork, FAILURES_MOST } from '../../../../shared/casting/castingWork'
import type { Asked, HeardIdea } from '../../../../shared/casting/castingWriter'
import { DAY_MS, MINUTE_MS, PlayerUid, type Result } from '../../../../shared/kernel'
import { telemetry } from '../../../../shared/telemetry'
import { AskWords, type WordsRefusal } from '../../../brainstorm/server/askWords'
import type { Casting } from './castingStore'
import type { CastingWorld } from './castingWorld'
import type { Move } from './move'

/**
 * The words of a casting (docs/specs/010-audition/castings.md, Sounds; Music): its questions, its first ideas, and the ideas
 * that are written anew after a hearing. One question to the words model a step, on the budget it shares with
 * Brainstorm.
 */

const askWriter = async <Answer>(
  { words }: CastingWorld,
  { startedBy }: Casting,
  call: string,
  asked: Asked<Answer>,
): Promise<Result<Answer, WordsRefusal>> => {
  const uid = PlayerUid.parse(startedBy)
  if (!uid.ok) throw new Error('a casting was begun by nobody')
  return AskWords.ask(words, uid.value, { call, ...asked })
}

/** The writer's budget is counted by the day in UTC; a little after, so that no clock is too early. */
const tomorrow = (now: Date): Date =>
  new Date((Math.floor(now.getTime() / DAY_MS) + 1) * DAY_MS + MINUTE_MS)

/** Nobody writes on: what was heard before stands. */
const noFurther = (
  { work, result }: Casting,
  { message }: Pick<WordsRefusal, 'message'>,
): Move => ({
  state: result.shortlist.length > 0 ? 'done' : 'failed',
  work: { ...work, goOn: [], written: [] },
  waits: null,
  wantsRoom: false,
  isMore: false,
  why: message,
})

/** What a casting does when the writer gave nothing: it waits, or it ends. */
const refused = (
  { now }: CastingWorld,
  casting: Casting,
  { code, message }: WordsRefusal,
): Move => {
  const { work } = casting
  const stays = { state: 'writing' as const, work, wantsRoom: false, isMore: false }
  if (code === 'wordsBudgetSpent')
    return {
      ...stays,
      waits: "Today's words are spent. It goes on after midnight UTC.",
      wakeAt: tomorrow(now),
    }
  if (code === 'wordsTooFast')
    return { ...stays, waits: 'The writer is busy.', wakeAt: new Date(now.getTime() + MINUTE_MS) }
  const unread = work.unread + 1
  if (code === 'wordsUnreadable' && unread < FAILURES_MOST)
    return {
      ...stays,
      work: { ...work, unread },
      waits: 'The writer is asked once more.',
      wakeAt: new Date(now.getTime() + MINUTE_MS),
    }
  return noFurther(casting, { message })
}

/**
 * Writes the next idea that goes on anew. Each is asked for once, so a pass asks as often as ideas go on and no more; one
 * whose answer does not read is left out, and the pass begins with the others.
 */
const writeAnew = async (
  world: CastingWorld,
  casting: Casting,
  [heard, ...waiting]: readonly [HeardIdea, ...HeardIdea[]],
): Promise<Move> => {
  const { subject, work } = casting
  const asked = CastingMatter.writer(casting).rewriting(heard)
  const anew = await askWriter(world, casting, 'casting rewrites', asked)
  if (!anew.ok && anew.violation.code !== 'wordsUnreadable')
    return refused(world, casting, anew.violation)
  if (!anew.ok)
    telemetry.degraded('audition', 'an idea was not written anew', {
      casting: casting.id,
      idea: heard.id,
      why: anew.violation.message,
    })
  const written = anew.ok ? [...work.written, { ...anew.value, from: heard.id }] : work.written
  const going = { waits: null, wantsRoom: false, isMore: true }
  if (waiting.length > 0)
    return { ...going, state: 'writing', work: { ...work, goOn: waiting, written } }
  if (written.length === 0 && !anew.ok) return noFurther(casting, anew.violation)
  return { ...going, state: 'making', work: CastingWork.begin(work, subject, written) }
}

/** The songs it begins with lie there already: they are heard at once. */
const hearFiled = ({ work }: Casting): Move => {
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

export const writeWords = async (world: CastingWorld, casting: Casting): Promise<Move> => {
  const { subject, work } = casting
  const writer = CastingMatter.writer(casting)
  if (work.questions.length === 0) {
    const listening = await askWriter(world, casting, 'casting questions', writer.questions())
    if (!listening.ok) return refused(world, casting, listening.violation)
    const { questions, captions } = listening.value
    const next = { ...work, questions: [...questions], captions: [...captions], unread: 0 }
    return { state: 'writing', work: next, waits: null, wantsRoom: false, isMore: true }
  }
  if (work.filed.length > 0 && work.passes.length === 0) return hearFiled(casting)
  const making = { state: 'making' as const, waits: null, wantsRoom: false, isMore: true }
  const [next] = work.goOn
  if (next === undefined) {
    const ideas = await askWriter(world, casting, 'casting ideas', writer.ideas())
    if (!ideas.ok) return refused(world, casting, ideas.violation)
    return {
      ...making,
      work: CastingWork.begin(
        work,
        subject,
        ideas.value.map((one) => ({ ...one, from: null })),
      ),
    }
  }
  return writeAnew(world, casting, [next, ...work.goOn.slice(1)])
}
