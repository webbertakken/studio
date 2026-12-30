import { and, eq } from 'drizzle-orm'
import { graphicsJobs } from '../../../../server/db/graphicsSchema'
import { AUDITION_FOLDER } from '../../../../shared/audition/auditionApi'
import {
  type CastingResult,
  CastingVerdict,
  type StandingTake,
} from '../../../../shared/casting/castingVerdict'
import { type CastPass, CastingWork, FAILURES_MOST } from '../../../../shared/casting/castingWork'
import { SoundBrief } from '../../../../shared/casting/soundBrief'
import { JudgeWeights } from '../../../../shared/listening/judgeWeights'
import { telemetry } from '../../../../shared/telemetry'
import { AudioJudgeResult, JudgeLimits } from '../../../../shared/types/audioJudge'
import { SOUND_MODEL_ID } from '../../../../shared/types/sound'
import { Hearings } from '../../../generation/server/hearings/hearings'
import { auditionSound } from '../schema'
import { storedChoiceOf } from '../storedChoice'
import { CastingJobs } from './castingJobs'
import { type Casting, CastingStore, FIRST_PLACE } from './castingStore'
import { type CastingWorld, waitsLong } from './castingWorld'
import type { Move } from './move'
import { Steering } from './steering'
import { storedHeard } from './storedHeard'

/**
 * The hearing of a pass (docs/specs/010-audition/castings.md, Sounds): one job with every take the gate let through.
 * What the judge says makes the shortlist, and tells which ideas go on. Without a judge they stand as they were made.
 */

/** The best of a hearing the judge writes notes on. */
const NOTES = 12

type TakeRow = Awaited<ReturnType<typeof CastingStore.takes>>[number]

const standingOf = (rows: readonly TakeRow[]): readonly StandingTake[] =>
  rows.flatMap(({ id, file, heard }) =>
    file === null
      ? []
      : [
          {
            id,
            idea: id.split('-')[0] ?? '',
            file,
            heard: storedHeard(heard),
          },
        ],
  )

/** The files the pool of its moment holds. */
const pooledOf = async ({ db }: CastingWorld, { gameId, momentId }: Casting) => {
  const row = await db
    .select()
    .from(auditionSound)
    .where(and(eq(auditionSound.gameId, gameId), eq(auditionSound.momentId, momentId)))
    .get()
  return new Set(row === undefined ? [] : storedChoiceOf(row).pool.map((one) => one.take))
}

/** What a new shortlist changes on the page of its game. */
const listing = (casting: Casting, work: CastingWork, result: CastingResult) => {
  const before = new Set(casting.result.shortlist.map(({ file }) => file))
  const now = new Set(result.shortlist.map(({ file }) => file))
  return {
    result,
    listed: result.shortlist.flatMap(({ take, file }, index) => {
      const made = CastingWork.takeOf(work, casting.id, take)
      if (made === null || before.has(file)) return []
      const { name, prompt, seed } = made
      return [{ file, place: FIRST_PLACE + index, name, prompt, seed, model: SOUND_MODEL_ID }]
    }),
    dropped: [...before].filter((file) => !now.has(file)),
  }
}

/** It ends with what it has: nobody can judge what is left. */
const unjudged = async (
  { db }: CastingWorld,
  casting: Casting,
  work: CastingWork,
  why: string,
): Promise<Move> => {
  const made = work.passes.flatMap(CastingWork.takesOf)
  const takes = standingOf(await CastingStore.takes(db, casting.id)).toSorted(
    (one, other) => made.indexOf(one.id) - made.indexOf(other.id),
  )
  telemetry.degraded('audition', 'a casting goes on unjudged', { casting: casting.id, why })
  return {
    state: 'done',
    work,
    waits: null,
    wantsRoom: false,
    why,
    isMore: false,
    ...listing(casting, work, CastingVerdict.unjudged(takes, casting.result)),
  }
}

const ask = async (
  world: CastingWorld,
  casting: Casting,
  pass: CastPass,
  failures: number,
): Promise<Move> => {
  const { db, env } = world
  const { id, work } = casting
  if (pass.ready === 0) return nothingToHear(world, casting, pass)
  const judge = await Hearings.judgeFor(env.STUDIO_DB, 'sound')
  if (judge === null)
    return unjudged(world, casting, work, 'The studio has no judge for sounds yet.')
  // One that is asked again goes on in the place of the one that failed.
  const hasPlace =
    failures > 0 || (await CastingStore.reserve(db, casting, { kept: 0, wanted: 1 })) > 0
  if (!hasPlace)
    return {
      state: 'hearing',
      work,
      wantsRoom: true,
      waits: 'It waits for its turn: other castings are at work.',
      isMore: false,
    }
  const job = CastingJobs.ofHearing(id, work.passes.length, failures + 1)
  const next = { ...CastingWork.inPass(work, { hearing: { job, failures } }), judge }
  return {
    state: 'hearing',
    work: next,
    waits: null,
    wantsRoom: false,
    isMore: false,
    queue: () => queueHearing(world, { ...casting, work: next }, job),
    queued: [job],
  }
}

const queueHearing = async (
  { db, env }: CastingWorld,
  { id, gameId, brief, work, startedBy }: Casting,
  job: string,
): Promise<void> => {
  const takes = standingOf(await CastingStore.takes(db, id, work.passes.length))
  if (env.STUDIO_ORIGIN === undefined) throw new Error('STUDIO_ORIGIN is not set')
  await Hearings.queue(
    env,
    env.STUDIO_ORIGIN,
    {
      id: job,
      project: AUDITION_FOLDER,
      judge: work.judge ?? '',
      subject: 'sound',
      brief: SoundBrief.words(brief),
      questions: work.questions,
      captions: work.captions,
      notes: Math.min(NOTES, JudgeLimits.notes),
      takes: takes.map((take) => ({
        id: take.id,
        storageKey: `${AUDITION_FOLDER}/${gameId}/${take.file}`,
      })),
    },
    { kind: 'member', id: startedBy },
  )
}

/** The gate let nothing through: what stood before stands, and without any the casting has failed. */
const nothingToHear = (
  { db }: CastingWorld,
  casting: Casting,
  pass: CastPass,
): Promise<Move> | Move => {
  const { work, result } = casting
  const over = { work, waits: null, wantsRoom: false, isMore: false }
  if (result.shortlist.length > 0) return { ...over, state: 'done' }
  return CastingStore.takes(db, casting.id).then((rows) => ({
    ...over,
    state: 'failed' as const,
    why: `None of ${pass.gated + pass.lost} sounds could be used: ${mostCommon(rows.flatMap(({ why }) => why ?? []))}.`,
  }))
}

const mostCommon = (reasons: readonly string[]): string =>
  [...Map.groupBy(reasons, (one) => one)].toSorted(
    ([, one], [, other]) => other.length - one.length,
  )[0]?.[0] ?? 'nothing came'

/** What a hearing that was answered makes of the casting. */
const judge = async (
  world: CastingWorld,
  casting: Casting,
  result: AudioJudgeResult,
): Promise<Move> => {
  const heard = new Map(
    AudioJudgeResult.heardOf(result).map((said) => [said.id, JSON.stringify(said)]),
  )
  const [rows, pooled, refusals] = await Promise.all([
    CastingStore.takes(world.db, casting.id),
    pooledOf(world, casting),
    Steering.refusals(world.db, casting.gameId, casting.momentId),
  ])
  const refused = new Set(refusals.map(({ file }) => file))
  const work: CastingWork = {
    ...CastingWork.inPass(casting.work, { hearing: null, isHeard: true }),
    // Of one judge and the same questions every silence answers the same.
    silence: casting.work.passes.length === 1 ? result.silence : casting.work.silence,
  }
  const takes = standingOf(rows.map((row) => ({ ...row, heard: heard.get(row.id) ?? row.heard })))
  const verdict = CastingVerdict.afterHearing(
    { work, takes, pooled, refused, weights: JudgeWeights.of(work.judge ?? '') },
    casting.result,
  )
  if (verdict === null)
    return unjudged(
      world,
      casting,
      work,
      'The judge says yes to every question, whatever it hears.',
    )
  const goesOn = verdict.goOn.length > 0
  return {
    state: goesOn ? 'writing' : 'done',
    work: { ...work, goOn: [...verdict.goOn] },
    waits: null,
    wantsRoom: false,
    heard,
    isMore: goesOn,
    ...listing(casting, work, verdict.result),
  }
}

export const hearTakes = async (world: CastingWorld, casting: Casting): Promise<Move> => {
  const { db, now } = world
  const { work } = casting
  const pass = CastingWork.passOf(work)
  if (pass === null) return { state: 'writing', work, waits: null, wantsRoom: false, isMore: true }
  const { hearing } = pass
  if (hearing === null) return ask(world, casting, pass, 0)
  const row = await db
    .select()
    .from(graphicsJobs)
    .where(and(eq(graphicsJobs.gameId, AUDITION_FOLDER), eq(graphicsJobs.id, hearing.job)))
    .get()
  const stays = { state: 'hearing' as const, work, wantsRoom: false, isMore: false }
  if (row === undefined)
    return {
      ...stays,
      waits: null,
      queue: () => queueHearing(world, casting, hearing.job),
      queued: [hearing.job],
    }
  const answer = row.status === 'done' ? Hearings.answerOf(row) : null
  if (answer?.ok === true)
    return {
      ...(await judge(world, casting, answer.value.result)),
      takenOver: [hearing.job],
    }
  const failures = hearing.failures + (answer === null ? row.attempts : 1)
  const isOver = answer !== null || row.status === 'failed'
  const why = answer?.violation ?? row.lastError ?? 'the machine gave no reason'
  if (failures >= FAILURES_MOST)
    return {
      ...(await unjudged(
        world,
        casting,
        CastingWork.inPass(work, { hearing: null }),
        `The hearing failed ${FAILURES_MOST} times: ${why}`,
      )),
      cancel: [hearing.job],
    }
  if (isOver) return ask(world, casting, pass, Math.max(1, failures))
  return {
    ...stays,
    waits: waitsLong(row, now) ? 'It waits for a machine that can judge.' : null,
  }
}
