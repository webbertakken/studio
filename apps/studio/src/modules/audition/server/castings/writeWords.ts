import { CastingMatter } from '../../../../shared/casting/castingMatter'
import { CastingWork, FAILURES_MOST } from '../../../../shared/casting/castingWork'
import type { Asked } from '../../../../shared/casting/castingWriter'
import { DAY_MS, MINUTE_MS, PlayerUid, type Result } from '../../../../shared/kernel'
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

/** What a casting does when the writer gave nothing: it waits, or it ends. */
const refused = (
  { now }: CastingWorld,
  casting: Casting,
  { code, message }: WordsRefusal,
): Move => {
  const { work, result } = casting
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
  // What was heard before stands, though nobody writes on.
  return {
    ...stays,
    state: result.shortlist.length > 0 ? 'done' : 'failed',
    waits: null,
    why: message,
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
  const making = { state: 'making' as const, waits: null, wantsRoom: false, isMore: true }
  if (work.goOn.length === 0) {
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
  const asked = writer.rewriting(work.goOn)
  const written = await askWriter(world, casting, 'casting rewrites', asked)
  if (!written.ok) return refused(world, casting, written.violation)
  return {
    ...making,
    work: CastingWork.begin(
      work,
      subject,
      [...written.value].map(([from, one]) => ({ ...one, from })),
    ),
  }
}
