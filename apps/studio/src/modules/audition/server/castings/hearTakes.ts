import { and, eq } from 'drizzle-orm'
import { graphicsJobs } from '../../../../server/db/graphicsSchema'
import { AUDITION_FOLDER } from '../../../../shared/audition/auditionApi'
import { CastingMatter } from '../../../../shared/casting/castingMatter'
import {
  type CastingResult,
  CastingVerdict,
  type StandingTake,
} from '../../../../shared/casting/castingVerdict'
import { type CastPass, CastingWork, FAILURES_MOST } from '../../../../shared/casting/castingWork'
import { SongGate } from '../../../../shared/casting/songGate'
import { JudgeWeights } from '../../../../shared/listening/judgeWeights'
import { telemetry } from '../../../../shared/telemetry'
import { AudioJudgeResult, type HeardTake, JudgeLimits } from '../../../../shared/types/audioJudge'
import { Hearings } from '../../../generation/server/hearings/hearings'
import { CastingJobs } from './castingJobs'
import { type Casting, CastingStore } from './castingStore'
import { type CastingWorld, waitsLong } from './castingWorld'
import type { Move } from './move'
import { shelfOf } from './shelves'
import { Steering } from './steering'
import { storedHeard } from './storedHeard'

/**
 * The hearing of a pass (docs/specs/010-audition/castings.md, Sounds; Music): one job with every take the gate let
 * through. What the judge says makes the shortlist, and tells which ideas go on. Songs are gated only then, by what was
 * measured as they were heard. Without a judge the takes stand as they were made.
 */

const TAKES = { sound: 'sounds', music: 'songs' } as const

/** The best of a hearing the judge writes notes on. */
const NOTES = 12

type TakeRow = Awaited<ReturnType<typeof CastingStore.takes>>[number]

const standingOf = (rows: readonly TakeRow[]): readonly StandingTake[] =>
  rows.flatMap(({ id, file, why, heard }) =>
    file === null || why !== null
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
const pooledOf = async ({ db }: CastingWorld, { subject, gameId, momentId }: Casting) => {
  const chosen = await shelfOf(subject).chosen(db, gameId, [momentId])
  return new Set(chosen.get(momentId)?.map(({ file }) => file))
}

/** What a new shortlist changes on the page of its game. */
const listing = (
  casting: Casting,
  work: CastingWork,
  { result, takes }: { readonly result: CastingResult; readonly takes: readonly TakeRow[] },
) => {
  const before = new Set(casting.result.shortlist.map(({ file }) => file))
  const now = new Set(result.shortlist.map(({ file }) => file))
  return {
    result,
    listed: result.shortlist.flatMap(({ take, file }, index) => {
      const made = CastingWork.takeOf(work, casting.id, take)
      if (made === null || before.has(file)) return []
      const row = takes.find(({ id }) => id === take)
      const measured = storedHeard(row?.heard ?? null)?.measured ?? null
      return [{ ...made, file, index, seconds: row?.seconds ?? null, measured }]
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
  heard?: readonly TakeRow[],
): Promise<Move> => {
  const made = work.passes.flatMap(CastingWork.takesOf)
  const rows = heard ?? (await CastingStore.takes(db, casting.id))
  const takes = standingOf(rows).toSorted(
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
    ...listing(casting, work, {
      result: CastingVerdict.unjudged(casting.subject, takes, casting.result),
      takes: rows,
    }),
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
  if (pass.ready === 0) return nothingToHear(casting, pass, await CastingStore.takes(db, id))
  const judge = await Hearings.judgeFor(env.STUDIO_DB, casting.subject)
  if (judge === null)
    return unjudged(
      world,
      casting,
      work,
      `The studio has no judge for ${TAKES[casting.subject]} yet.`,
    )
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
  casting: Casting,
  job: string,
): Promise<void> => {
  const { id, gameId, subject, work, startedBy } = casting
  const takes = standingOf(await CastingStore.takes(db, id, work.passes.length))
  if (env.STUDIO_ORIGIN === undefined) throw new Error('STUDIO_ORIGIN is not set')
  await Hearings.queue(
    env,
    env.STUDIO_ORIGIN,
    {
      id: job,
      project: AUDITION_FOLDER,
      judge: work.judge ?? '',
      subject,
      brief: CastingMatter.words(casting),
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
  { subject, work, result }: Casting,
  pass: CastPass,
  takes: readonly TakeRow[],
): Move => {
  const over = { work, waits: null, wantsRoom: false, isMore: false }
  if (result.shortlist.length > 0) return { ...over, state: 'done' }
  return {
    ...over,
    state: 'failed',
    why: `None of ${pass.gated + pass.lost} ${TAKES[subject]} could be used: ${mostCommon(takes.flatMap(({ why }) => why ?? []))}.`,
  }
}

const mostCommon = (reasons: readonly string[]): string =>
  [...Map.groupBy(reasons, (one) => one)].toSorted(
    ([, one], [, other]) => other.length - one.length,
  )[0]?.[0] ?? 'nothing came'

/** What is plainly wrong with the songs of a hearing, by take: nothing for sounds, which were gated before it. */
const gatedNow = (casting: Casting, heard: readonly HeardTake[]): ReadonlyMap<string, string> => {
  if (casting.subject !== 'music') return new Map()
  const { cue } = casting.brief
  const unmeasured = heard.filter(({ measured }) => measured === null).length
  if (unmeasured > 0)
    telemetry.degraded('audition', 'songs were not measured', { casting: casting.id, unmeasured })
  return new Map(
    heard.flatMap(({ id, measured }) => {
      const fault = measured === null ? null : SongGate.faultOf(measured, cue)
      return fault === null ? [] : [[id, fault] as const]
    }),
  )
}

/** What a hearing that was answered makes of the casting. */
const judge = async (
  world: CastingWorld,
  casting: Casting,
  pass: CastPass,
  result: AudioJudgeResult,
): Promise<Move> => {
  const said = AudioJudgeResult.heardOf(result)
  const heard = new Map(said.map((one) => [one.id, JSON.stringify(one)]))
  const faults = gatedNow(casting, said)
  const [before, pooled, refusals] = await Promise.all([
    CastingStore.takes(world.db, casting.id),
    pooledOf(world, casting),
    Steering.refusals(world.db, casting.gameId, casting.momentId),
  ])
  const refused = new Set(refusals.map(({ file }) => file))
  const now: CastPass = {
    ...pass,
    hearing: null,
    isHeard: true,
    ready: pass.ready - faults.size,
    gated: pass.gated + faults.size,
  }
  const work: CastingWork = {
    ...CastingWork.inPass(casting.work, now),
    // Of one judge and the same questions every silence answers the same.
    silence: casting.work.passes.length === 1 ? result.silence : casting.work.silence,
  }
  const rows = before.map((row) => ({
    ...row,
    heard: heard.get(row.id) ?? row.heard,
    why: faults.get(row.id) ?? row.why,
  }))
  const takes = standingOf(rows)
  if (takes.length === 0)
    return { ...nothingToHear({ ...casting, work }, now, rows), heard, turnedAway: faults }
  const { subject } = casting
  const verdict = CastingVerdict.afterHearing(
    { subject, work, takes, pooled, refused, weights: JudgeWeights.of(work.judge ?? '') },
    casting.result,
  )
  if (verdict === null)
    return {
      ...(await unjudged(
        world,
        casting,
        work,
        'The judge says yes to every question, whatever it hears.',
        rows,
      )),
      heard,
      turnedAway: faults,
    }
  const goesOn = verdict.goOn.length > 0
  return {
    state: goesOn ? 'writing' : 'done',
    work: { ...work, goOn: [...verdict.goOn] },
    waits: null,
    wantsRoom: false,
    heard,
    turnedAway: faults,
    isMore: goesOn,
    ...listing(casting, work, { result: verdict.result, takes: rows }),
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
      ...(await judge(world, casting, pass, answer.value.result)),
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
