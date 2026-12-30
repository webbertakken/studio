import { retryTransientR2Op } from '../../../../server/storage/retryTransientR2Op'
import { AUDITION_FOLDER } from '../../../../shared/audition/auditionApi'
import { Take } from '../../../../shared/audition/take'
import { CastingWork, FAILURES_MOST, ROOM } from '../../../../shared/casting/castingWork'
import { SOUND_MODEL_ID } from '../../../../shared/types/sound'
import { enqueueGraphicsJobs } from '../../../generation/server/enqueue'
import { GameFiles } from '../gameFiles'
import { CastingJobs } from './castingJobs'
import { type Casting, CastingStore } from './castingStore'
import { type CastingWorld, waitsLong } from './castingWorld'
import type { Move } from './move'

/**
 * The takes of a pass (docs/specs/010-audition/castings.md, Sounds): what came is cut, levelled and gated, and as many
 * more are ordered as the queue has places for.
 */

/** So many sounds are finished in one step: each takes some hundredths of a second of the Worker's time. */
const FINISHED_A_STEP = 3

type JobRow = Awaited<ReturnType<typeof CastingStore.jobs>>[number]

type Came =
  | { readonly id: string; readonly file: string; readonly seconds: number }
  | { readonly id: string; readonly why: string; readonly isLost: boolean }

const madeFile = async (bucket: R2Bucket, job: JobRow): Promise<Uint8Array | null> => {
  const key = `${AUDITION_FOLDER}/sound/${job.id}/latest.${job.resultExt ?? 'wav'}`
  const made = await retryTransientR2Op(() => bucket.get(key), { label: 'read a made sound' })
  return made === null ? null : new Uint8Array(await made.arrayBuffer())
}

const finished = async (
  { env }: CastingWorld,
  { gameId, brief }: Casting,
  id: string,
  job: JobRow,
): Promise<Came> => {
  const made = await madeFile(env.STUDIO_ASSETS, job)
  if (made === null) return { id, why: 'its file is gone', isLost: true }
  const { strikesWithin, ...cue } = brief.cue
  const ready = Take.ready(made, {
    ...cue,
    ...(strikesWithin === undefined ? {} : { strikesWithin }),
  })
  if (ready === null) return { id, why: 'what came is no sound', isLost: true }
  if (ready.faults.length > 0) return { id, why: ready.faults.join(', '), isLost: false }
  const file = await GameFiles.keep(env.STUDIO_ASSETS, gameId, {
    data: ready.wav.buffer,
    ext: 'wav',
  })
  return { id, file, seconds: ready.seconds }
}

/** Whether a sound will not come any more: failed for good, or so often that the casting gives it up. */
const isLost = ({ status, attempts }: JobRow): boolean =>
  status === 'failed' || (status === 'queued' && attempts >= FAILURES_MOST)

const order = async (
  { env }: CastingWorld,
  { id, work, brief, startedBy }: Pick<Casting, 'id' | 'work' | 'brief' | 'startedBy'>,
  takes: readonly string[],
): Promise<void> => {
  await enqueueGraphicsJobs(
    env,
    takes.flatMap((take) => {
      const ordered = CastingWork.takeOf(work, id, take)
      if (ordered === null) return []
      const { prompt, seed } = ordered
      return [
        {
          jobId: CastingJobs.ofTake(id, take),
          gameId: AUDITION_FOLDER,
          model: SOUND_MODEL_ID,
          prompt,
          task: {
            kind: 'sound' as const,
            ext: 'wav' as const,
            prompt,
            seed,
            loop: brief.cue.loop,
            seconds: Take.askedSeconds(brief.cue),
          },
        },
      ]
    }),
    { kind: 'member', id: startedBy },
  )
}

export const makeTakes = async (world: CastingWorld, casting: Casting): Promise<Move> => {
  const { db, now } = world
  const { id, work } = casting
  const pass = CastingWork.passOf(work)
  if (pass === null) return { state: 'writing', work, waits: null, wantsRoom: false, isMore: true }
  const jobOf = (take: string) => CastingJobs.ofTake(id, take)
  const rows = new Map(
    (await CastingStore.jobs(db, pass.making.map(jobOf))).map((row) => [row.id, row]),
  )
  const isDone = (take: string) => rows.get(jobOf(take))?.status === 'done'
  const done = pass.making.filter(isDone).slice(0, FINISHED_A_STEP)
  const lost = pass.making.filter((take) => {
    const row = rows.get(jobOf(take))
    return row !== undefined && isLost(row)
  })
  const came: Came[] = lost.map((take) => ({
    id: take,
    why: rows.get(jobOf(take))?.lastError ?? 'the machine gave no reason',
    isLost: true,
  }))
  // One after the other: together they would hold every sound in memory at once.
  for (const take of done) {
    const row = rows.get(jobOf(take))
    if (row !== undefined) came.push(await finished(world, casting, take, row))
  }
  const hasCome = new Set(came.map((one) => one.id))
  const out = pass.making.filter((take) => !hasCome.has(take))
  const all = CastingWork.takesOf(pass)
  const wanted = Math.min(ROOM.ofOne - out.length, all.length - pass.ordered)
  const places =
    wanted > 0 ? await CastingStore.reserve(db, casting, { kept: out.length, wanted }) : 0
  const ordered = all.slice(pass.ordered, pass.ordered + places)
  const making = [...out, ...ordered]
  const next = CastingWork.inPass(work, {
    making,
    ordered: pass.ordered + places,
    ready: pass.ready + came.filter((one) => 'file' in one).length,
    gated: pass.gated + came.filter((one) => 'isLost' in one && !one.isLost).length,
    lost: pass.lost + came.filter((one) => 'isLost' in one && one.isLost).length,
  })
  /** What was written down as ordered and never reached the queue: the step before this one died in between. */
  const forgotten = out.filter((take) => !rows.has(jobOf(take)))
  const isStuck =
    making.length > 0 &&
    out.length === making.length &&
    out.every((take) => {
      const row = rows.get(jobOf(take))
      return row !== undefined && waitsLong(row, now)
    })
  const isMade = making.length === 0 && pass.ordered + places === all.length
  return {
    state: isMade ? 'hearing' : 'making',
    work: next,
    wantsRoom: !isMade && places < wanted,
    waits: isStuck
      ? 'It waits for a free machine.'
      : making.length === 0 && !isMade
        ? 'It waits for its turn: other castings are at work.'
        : null,
    takes: came.map((one) =>
      'file' in one
        ? { id: one.id, file: one.file, seconds: one.seconds }
        : { id: one.id, why: one.why },
    ),
    isMore: isMade || out.some(isDone),
    takenOver: done.map(jobOf),
    cancel: lost.filter((take) => rows.get(jobOf(take))?.status === 'queued').map(jobOf),
    queue: async () => order(world, { ...casting, work: next }, [...forgotten, ...ordered]),
    queued: [...forgotten, ...ordered].map(jobOf),
  }
}
