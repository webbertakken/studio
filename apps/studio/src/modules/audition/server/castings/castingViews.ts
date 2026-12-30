import type { CastingLine, CastTake, WholeCasting } from '../../../../shared/casting/castingApi'
import { CastingWords } from '../../../../shared/casting/castingApi'
import { CastingWork } from '../../../../shared/casting/castingWork'
import { SoundBrief } from '../../../../shared/casting/soundBrief'
import type { Casting, CastingStore } from './castingStore'
import { storedHeard } from './storedHeard'

/** A casting as the routes answer it (docs/specs/010-audition/castings.md, The API and the command). */

type TakeRow = Awaited<ReturnType<typeof CastingStore.takes>>[number]

const ideaOf = (take: string): string => take.split('-')[0] ?? ''

/** From the casting's one row, so that a page may look each second. */
export const lineOf = (casting: Casting): CastingLine => {
  const { id, momentId, state, waits, why, brief, work, result, startedAt, endedAt } = casting
  return {
    id,
    moment: momentId,
    state,
    says: CastingWords.says(casting),
    waits,
    why,
    wishes: brief.wishes,
    secondsLeft: waits === null ? CastingWords.secondsLeft(casting) : null,
    made: work.passes.reduce((sum, pass) => sum + pass.ready + pass.gated, 0),
    good: result.good,
    shortlist: result.shortlist.flatMap((one) => {
      const made = CastingWork.takeOf(work, id, one.take)
      return made === null
        ? []
        : [{ ...one, name: made.name, prompt: made.prompt, idea: ideaOf(one.take) }]
    }),
    suggests: result.suggests.filter((one) => !brief.wishes.includes(one)),
    startedAt: startedAt.toISOString(),
    endedAt: endedAt?.toISOString() ?? null,
  }
}

const takeOf = ({ result }: Casting, row: TakeRow): CastTake => {
  const heard = storedHeard(row.heard)
  return {
    id: row.id,
    idea: ideaOf(row.id),
    file: row.file,
    seconds: row.seconds,
    isListed: result.shortlist.some((one) => one.take === row.id),
    left: row.why ?? result.left[row.id] ?? null,
    answers: heard?.answers ?? null,
    heard: heard?.heard ?? null,
    change: heard?.change ?? null,
  }
}

export const wholeOf = (casting: Casting, rows: readonly TakeRow[]): WholeCasting => ({
  ...lineOf(casting),
  brief: SoundBrief.words(casting.brief),
  questions: casting.work.questions,
  judge: casting.work.judge,
  passes: casting.work.passes.map(({ ideas, ready, gated, lost }) => ({
    ideas,
    ready,
    gated,
    lost,
  })),
  takes: rows.map((row) => takeOf(casting, row)),
})
