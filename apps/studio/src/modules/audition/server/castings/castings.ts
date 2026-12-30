import type { StudioEnv } from '../../../../server/env'
import {
  buildLatestKey,
  buildMetaKey,
  buildVersionedKey,
} from '../../../../server/storage/assetPath'
import { AUDITION_FOLDER } from '../../../../shared/audition/auditionApi'
import { CastingWork } from '../../../../shared/casting/castingWork'
import { messageOf, MINUTE_MS } from '../../../../shared/kernel'
import { telemetry } from '../../../../shared/telemetry'
import { JUDGE_SUBJECTS, type JudgeSubject } from '../../../../shared/types/audioJudge'
import { CastingJobs } from './castingJobs'
import { type Casting, CastingStore } from './castingStore'
import { type CastingWorld, castingWorldOf } from './castingWorld'
import { hearTakes } from './hearTakes'
import { makerOf } from './makers'
import { makeTakes } from './makeTakes'
import type { Move } from './move'
import { writeWords } from './writeWords'

/**
 * A casting goes on by itself (docs/specs/010-audition/castings.md, Going on by itself): it is stepped when one of its
 * jobs ends, when somebody looks at it, and by the clock. A step can be taken again without harm. Nothing lives in
 * memory, so a deploy in between changes nothing.
 */

/** Turns of one step: from the writer over the first orders, and what came in meanwhile. */
const TURNS_MOST = 12
/** A casting whose steps began so often in a row and never ended has failed. */
const STUMBLES_MOST = 10
/** How many of those that wait for a place one step brings on its way. */
const NEXT_MOST = 2

const moveOf = (world: CastingWorld, casting: Casting): Promise<Move> => {
  switch (casting.state) {
    case 'writing':
      return writeWords(world, casting)
    case 'making':
      return makeTakes(world, casting)
    case 'hearing':
      return hearTakes(world, casting)
    default:
      throw new Error(`a casting that is ${casting.state} was stepped`)
  }
}

/** The rows of jobs that were taken over, and the files they came with: a casting keeps its own of both. */
const clear = async (
  { db, env }: CastingWorld,
  subject: JudgeSubject,
  jobs: readonly string[],
): Promise<void> => {
  if (jobs.length === 0) return
  const { kind, ext } = makerOf(subject)
  await CastingStore.clearJobs(db, jobs)
  await env.STUDIO_ASSETS.delete(
    jobs.flatMap((job) => [
      buildLatestKey(AUDITION_FOLDER, kind, job, ext),
      buildVersionedKey(AUDITION_FOLDER, kind, job, 1, ext),
      buildMetaKey(AUDITION_FOLDER, kind, job),
    ]),
  )
}

/** One turn: whether there is more to do at once. */
const turn = async (world: CastingWorld, id: string): Promise<boolean> => {
  const { db, now } = world
  const casting = await CastingStore.take(db, id, now)
  if (casting === null) return false
  if (casting.stumbles > STUMBLES_MOST) {
    await stop(world, id, { state: 'failed', why: 'The studio stumbled over it too often.' })
    return false
  }
  const move = await moveOf(world, casting)
  if (!(await CastingStore.keep(db, casting, move, now))) return false
  await CastingStore.cancelJobs(db, move.cancel ?? [], 'given up by its casting', now)
  await move.queue?.()
  await clear(world, casting.subject, move.takenOver ?? [])
  if (move.state !== casting.state)
    telemetry.trace('audition', 'a casting went on', {
      casting: id,
      state: move.state,
      pass: move.work.passes.length,
      why: move.why ?? null,
    })
  if (move.state === 'done' || move.state === 'failed') return false
  const released = await CastingStore.release(db, casting)
  if (released !== null) return move.isMore || released.again
  // Stopped between its write and its jobs: nobody else knows of these.
  await CastingStore.cancelJobs(db, move.queued ?? [], 'its casting was stopped', now)
  return false
}

const steps = async (env: StudioEnv, id: string): Promise<void> => {
  try {
    for (let turns = 0; turns < TURNS_MOST; turns += 1)
      if (!(await turn(castingWorldOf(env), id))) return
  } catch (error) {
    // It lets go by itself after a while, and the clock steps it again.
    telemetry.incident('audition', 'a step of a casting failed', {
      casting: id,
      error: messageOf(error),
    })
  }
}

/** Takes a casting as far as it goes by itself, and then the next that waited for its place in the queue. */
const step = async (env: StudioEnv, id: string): Promise<void> => {
  await steps(env, id)
  await othersInLine(env)
}

/** Sounds and songs stand in lines of their own. */
const othersInLine = async (env: StudioEnv): Promise<void> => {
  for (const subject of JUDGE_SUBJECTS)
    for (let count = 0; count < NEXT_MOST; count += 1) {
      const next = await CastingStore.nextInLine(castingWorldOf(env).db, subject)
      if (next === null) break
      await steps(env, next)
    }
}

/** Ends one that runs. Its queued jobs leave the queue; one that a machine is at ends, and nobody listens to it. */
const stop = async (
  { db, now }: Pick<CastingWorld, 'db' | 'now'>,
  id: string,
  how: Parameters<typeof CastingStore.end>[2],
): Promise<boolean> => {
  const ended = await CastingStore.end(db, id, how, now)
  if (ended === null) return false
  const pass = CastingWork.passOf(ended.work)
  const out = [
    ...(pass?.making ?? []).map((take) => CastingJobs.ofTake(id, take)),
    ...(pass?.hearing ? [pass.hearing.job] : []),
  ]
  await CastingStore.cancelJobs(db, out, 'its casting was stopped', now)
  telemetry.trace('audition', 'a casting was stopped', {
    casting: id,
    state: how.state,
    why: how.why,
  })
  return true
}

/**
 * After a sheet came in: a casting whose moment is gone, or no longer has its sound or its music, is stopped, and so is the older of
 * two that a joined moment brought together. The others go on with the brief they began with.
 */
const afterPush = async (
  world: Pick<CastingWorld, 'db' | 'now'>,
  gameId: string,
  moments: Readonly<Record<JudgeSubject, ReadonlySet<string>>>,
): Promise<void> => {
  const held = new Set<string>()
  for (const { id, momentId, subject } of await CastingStore.running(world.db, gameId)) {
    const isGone = !moments[subject].has(momentId)
    const place = `${subject} ${momentId}`
    if (isGone || held.has(place))
      await stop(world, id, {
        state: 'stopped',
        why: isGone ? 'Its moment left the game.' : 'Its moment was joined with another.',
      })
    held.add(place)
  }
}

/** A job of the queue has ended, one way or the other: its casting goes on, when it is one's. */
const jobEnded = async (env: StudioEnv, job: string): Promise<void> => {
  const casting = CastingJobs.castingOf(job)
  if (casting !== null) await step(env, casting)
}

/** A look steps a casting that nobody stepped for so long; one that is at work is stepped by its jobs. */
const LOOKED_AT_MS = 10_000

const isDue = ({ endedAt, steppedAt, busyUntil, wakeAt }: Casting, now: Date): boolean =>
  endedAt === null &&
  busyUntil <= now &&
  wakeAt <= now &&
  now.getTime() - steppedAt.getTime() >= LOOKED_AT_MS

/** How many the clock steps at once, and how long nobody has stepped them. */
const LEFT_ALONE = { most: 20, forMs: 2 * MINUTE_MS } as const

/** Every five minutes: those whose jobs ended without a word, that slept, or whose step died. */
const onTheClock = async (env: StudioEnv, now: Date): Promise<void> => {
  const { db } = castingWorldOf(env, now)
  const before = new Date(now.getTime() - LEFT_ALONE.forMs)
  const left = await CastingStore.leftAlone(db, { before, now, most: LEFT_ALONE.most })
  for (const id of left) await steps(env, id)
  await othersInLine(env)
  if (left.length > 0)
    telemetry.trace('audition', 'castings stepped by the clock', { castings: left.length })
}

export const Castings = { step, stop, afterPush, jobEnded, isDue, onTheClock } as const
