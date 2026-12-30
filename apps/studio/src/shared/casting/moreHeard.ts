import { z } from 'zod'
import { bentSound } from '../audition/soundChoice'
import { JudgeWeights } from '../listening/judgeWeights'
import { Weighing } from '../listening/weighing'
import type { AudioJudgeResult, AudioJudgeTask } from '../types/audioJudge'
import { AudioJudgeResult as Results } from '../types/audioJudge'

/**
 * The ten that were made from a sound in hand, heard as well (docs/specs/010-audition/castings.md, Steering): whether
 * each fits its moment, by the questions of the moment's casting. Nothing is taken away: the page only says so.
 */

export const MORE_MOST = 10

/** The sounds of one row, each as it is bent. */
export const askedMoreHeard = z.strictObject({
  sounds: z
    .array(bentSound.pick({ id: true, take: true, semitones: true, stretch: true }).strict())
    .min(1)
    .max(MORE_MOST)
    .refine((all) => new Set(all.map(({ id }) => id)).size === all.length, 'a sound stands once'),
})
export type AskedMoreHeard = z.infer<typeof askedMoreHeard>

/** The hearing that was asked for; null when the studio has no judge for sounds. */
export const begunHearing = z.object({ id: z.string().nullable() })

const heardSound = z.object({
  id: z.string(),
  /** Whether it is what the moment asks for; null when the judge could not say. */
  fits: z.boolean().nullable(),
  /** The question it meets worst, when it does not fit. */
  misses: z.object({ ask: z.string(), wants: z.enum(['yes', 'no']) }).nullable(),
  heard: z.string().nullable(),
  change: z.string().nullable(),
})

export const moreHeard = z.object({
  state: z.enum(['hearing', 'done', 'failed']),
  /** Why it failed. */
  why: z.string().nullable(),
  /** The best first; empty until they were heard. */
  sounds: z.array(heardSound),
})
export type MoreHeard = z.infer<typeof moreHeard>

/** What a judge said of the ten. */
const soundsOf = (
  judge: string,
  { questions, subject }: Pick<AudioJudgeTask, 'questions' | 'subject'>,
  result: AudioJudgeResult,
): MoreHeard['sounds'] => {
  const weighed = Weighing.weigh(result, { questions, weights: JudgeWeights.of(judge, subject) })
  const place = new Map(weighed.map((take, index) => [take.id, { ...take, index }]))
  const last = weighed.length
  const missedBy = (id: string) => {
    const take = place.get(id)
    if (take === undefined || take.isGoodEnough) return null
    const { worst } = Weighing.reasonsOf(take)
    const question = questions.find((one) => one.id === worst)
    return question === undefined ? null : { ask: question.ask, wants: question.wants }
  }
  return result.takes
    .toSorted(
      (one, other) => (place.get(one.id)?.index ?? last) - (place.get(other.id)?.index ?? last),
    )
    .map((take) => ({
      id: take.id,
      fits: place.get(take.id)?.isGoodEnough ?? null,
      misses: missedBy(take.id),
      heard: Results.isFailed(take) ? null : take.heard,
      change: Results.isFailed(take) ? null : take.change,
    }))
}

export const MoreHeard = { soundsOf } as const
