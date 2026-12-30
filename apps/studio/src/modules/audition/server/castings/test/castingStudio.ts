import { createHash } from 'node:crypto'
import type { StudioEnv } from '../../../../../server/env'
import { Wav } from '../../../../../shared/audition/ear/wav'
import {
  docks,
  harbour as harbourAtNight,
} from '../../../../../shared/audition/harbourLights.fixture'
import type {
  BegunCastings,
  CastingLine,
  WholeCasting,
} from '../../../../../shared/casting/castingApi'
import { castingWork, CastingWork } from '../../../../../shared/casting/castingWork'
import type {
  AudioJudgeTask,
  HeardTake,
  JudgeSubject,
  MeasuredTake,
} from '../../../../../shared/types/audioJudge'
import { heardTake, printOf } from '../../../../../shared/types/hearing.fixture'
import type { WorkerMusicTaskPayload } from '../../../../../shared/types/music'
import type { WorkerSoundTaskPayload } from '../../../../../shared/types/sound'
import {
  OWNER_EMAIL,
  startMemoryStudio,
  type startStudioWorker,
} from '../../../../../test/worker/studioWorker'
import { auditionOf } from '../../auditionGame.fixture'
import { CastingJobs } from '../castingJobs'
import { Castings } from '../castings'

/** A studio with Harbour Lights in it, a judge, and machines that do what a test says: castings run there whole. */

const JUDGE = 'harbour-judge'
/** Low, so that a casting of ninety sounds takes a test no time. */
const RATE = 8_000

/** After so long nothing of a strike is heard. */
const STRUCK_SECONDS = 0.35

/** A short strike whose tone is its seed's: no two sound alike. */
const strike = (seed: number, seconds = 1) => {
  const samples = new Float32Array(RATE * seconds)
  const turn = (2 * Math.PI * (300 + (seed % 2_000))) / RATE
  for (let at = 0; at < Math.min(samples.length, RATE * STRUCK_SECONDS); at += 1)
    samples[at] = 0.5 * Math.exp(-at / RATE / 0.04) * Math.sin(turn * at)
  return Wav.write({ rate: RATE, samples })
}
/** An MP3 that no other words and no other seed give. */
const song = ({ caption, seed }: WorkerMusicTaskPayload) =>
  new Uint8Array([0xff, 0xfb, 0x90, 0x00, ...new TextEncoder().encode(`${seed} ${caption}`)])
export const silence = () => Wav.write({ rate: RATE, samples: new Float32Array(RATE) })

/** What a worker measures of a song that is as it should be: it ends as it began. */
const measuredSong = (change: Partial<MeasuredTake> = {}): MeasuredTake => ({
  seconds: 180,
  loudness: -16,
  peak: -0.5,
  clipped: 0,
  startsAt: 0,
  endsUnder: 9,
  highUnder: 30,
  music: {
    bpm: 84,
    key: 'E minor',
    loudest: -13,
    softest: -20,
    seam: 2,
    shape: Array.from({ length: 200 }, (_, part) => part % 101),
  },
  ...change,
})

type Job = { readonly id: string; readonly kind: string; readonly task: string }

/** How a test has a machine answer. */
type Machine = {
  /** The sound of a job; null for one the machine fails for good. */
  readonly sound?: (job: string, task: WorkerSoundTaskPayload) => Uint8Array<ArrayBuffer> | null
  /** How far a take meets the questions that want yes. */
  readonly fit?: (take: string) => number
  /** What is measured of a song, where it is not as it should be; null from a machine that does not measure. */
  readonly measured?: (take: string) => Partial<MeasuredTake> | null
}

const hub = {
  idFromName: () => 'global',
  get: () => ({ fetch: async () => Response.json({ workers: [] }) }),
} as unknown as DurableObjectNamespace

const hash = (text: string) =>
  [...new TextEncoder().encode(text)].reduce((sum, one) => (sum * 31 + one) % 100_003, 7)

const answerTo = (
  { subject, questions, takes }: AudioJudgeTask,
  fit: (take: string) => number,
  measured: NonNullable<Machine['measured']> = () => ({}),
) => ({
  judge: 'harbour_judge',
  silence: Object.fromEntries(questions.map((one) => [one.id, 0])),
  takes: takes.map(({ id }): HeardTake => {
    const answers = questions.map(({ id: question, wants }): [string, number] => [
      question,
      wants === 'yes' ? fit(id) : 1 - fit(id),
    ])
    return {
      ...heardTake(id, Object.fromEntries<number>(answers)),
      likeness: 0.35,
      print: printOf((index) => Math.round(127 * Math.sin((index + 1) * (hash(id) + 1) * 12.9898))),
      heard: 'A knock on wood.',
      change: 'Make it drier.',
      measured: subject === 'sound' ? null : songAs(measured(id)),
    }
  }),
  seconds: 3,
})

const songAs = (change: Partial<MeasuredTake> | null) =>
  change === null ? null : measuredSong(change)

/** A whole casting asks its database five hundred times, so it lies in memory, but for `start: startStudioWorker`. */
export const castingStudio = async (
  overrides: Partial<StudioEnv> = {},
  { start = startMemoryStudio }: { readonly start?: typeof startStudioWorker } = {},
) => {
  const studio = await start({ WORKER_CONNECTIONS: hub, ...overrides })
  const { STUDIO_DB: db, STUDIO_ASSETS: bucket } = studio.env
  const owner = { cookie: await studio.signIn(OWNER_EMAIL) }
  const audition = auditionOf(studio)

  const call = (method: string, path: string, body: unknown) =>
    studio.request(`/api/v1/generation${path}`, { method, ...owner, body: JSON.stringify(body) })

  const setJudge = async (isThere: boolean, subject: JudgeSubject = 'sound') => {
    await db.prepare(`DELETE FROM studioModels WHERE id = ?`).bind(JUDGE).run()
    if (!isThere) return
    await call('POST', '/models', {
      id: JUDGE,
      displayName: 'A judge',
      kind: 'audio_judge',
      engine: 'torch',
      vramGbEstimate: 1,
      files: [],
      cliDefaults: { pipeline: 'harbour_judge', maxVramGib: 1 },
      supportedFields: ['brief', 'questions', 'captions', 'takes', 'notes'],
      exposedFields: [],
    })
    await call('PUT', `/model-roles/defaults/judge_${subject}`, {
      modelId: JUDGE,
      reason: 'a test',
    })
  }

  /** A game with these moments that have a sound. */
  const game = async (moments: readonly string[] = ['boat.docks']) => {
    const { game: added, key } = await audition.add(owner.cookie)
    const sheet = moments.map((id) => ({ ...docks, id, narration: undefined }))
    await audition.push(key, { moments: sheet })
    return {
      id: added.id,
      key,
      push: (change: object) => audition.push(key, change),
      moment: (id: string) => ({ ...docks, id, narration: undefined }),
    }
  }

  /** A game with these places that have music. */
  const musicGame = async (places: readonly string[] = ['harbour']) => {
    const { game: added, key } = await audition.add(owner.cookie)
    const sheetOf = (ids: readonly string[]) => ids.map((id) => ({ ...harbourAtNight, id }))
    await audition.push(key, { moments: sheetOf(places) })
    return {
      id: added.id,
      key,
      push: (ids: readonly string[]) => audition.push(key, { moments: sheetOf(ids) }),
    }
  }

  const answer = async <Answer>(path: string, init: object = {}): Promise<Answer> => {
    const response = await audition.call(path, { ...owner, ...init })
    if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`)
    return response.json<Answer>()
  }

  const cast = (id: string, body: object = { moments: ['boat.docks'] }) =>
    answer<BegunCastings>(`/games/${id}/castings`, { method: 'POST', body: JSON.stringify(body) })
  const lines = (id: string) => answer<unknown>(`/games/${id}/castings`)
  const whole = (id: string, casting: string) =>
    answer<WholeCasting>(`/games/${id}/castings/${casting}`)
  const progress = (id: string, casting: string) =>
    answer<CastingLine>(`/games/${id}/castings/${casting}/progress`)
  const stop = (id: string, casting: string) =>
    answer<CastingLine>(`/games/${id}/castings/${casting}/stop`, { method: 'POST' })

  const jobs = async (status = 'queued'): Promise<readonly Job[]> =>
    (
      await db
        .prepare(
          `SELECT id, kind, task FROM graphicsJobs WHERE gameId = 'audition' AND status = ? ORDER BY queuedAt, id`,
        )
        .bind(status)
        .all<Job>()
    ).results

  const setJob = (
    id: string,
    change: { status: string; ext?: string; result?: unknown; error?: string; attempts?: number },
  ) =>
    db
      .prepare(
        `UPDATE graphicsJobs SET status = ?, resultExt = ?, resultJson = ?, lastError = ?, attempts = coalesce(?, attempts) WHERE id = ?`,
      )
      .bind(
        change.status,
        change.ext ?? null,
        change.result === undefined ? null : JSON.stringify(change.result),
        change.error ?? null,
        change.attempts ?? null,
        id,
      )
      .run()

  /** A machine does one job. */
  const doOnly = async (
    job: Job,
    { sound = (_, task) => strike(task.seed ?? 0), fit = () => 0.9, measured }: Machine = {},
  ) => {
    if (job.kind === 'music') {
      const task = JSON.parse(job.task) as WorkerMusicTaskPayload
      await bucket.put(`audition/music/${job.id}/latest.mp3`, song(task))
      await setJob(job.id, { status: 'done', ext: 'mp3' })
      return
    }
    if (job.kind === 'sound') {
      const made = sound(job.id, JSON.parse(job.task) as WorkerSoundTaskPayload)
      if (made === null) await setJob(job.id, { status: 'failed', error: 'the model fell over' })
      else {
        await bucket.put(`audition/sound/${job.id}/latest.wav`, made)
        await setJob(job.id, { status: 'done', ext: 'wav' })
      }
    } else
      await setJob(job.id, {
        status: 'done',
        result: answerTo(JSON.parse(job.task) as AudioJudgeTask, fit, measured),
      })
  }

  /** A machine does one job, and the studio hears of it as its routes would tell. */
  const doJob = async (job: Job, machine: Machine = {}) => {
    await doOnly(job, machine)
    await Castings.jobEnded(studio.env, job.id)
  }

  /** As if a pass had been at work for a while: every take of it but the last has come, or was turned away. */
  const hurry = async (id: string, { isSilent = false } = {}) => {
    const row = await db
      .prepare('SELECT subject, work FROM auditionCasting WHERE id = ?')
      .bind(id)
      .first<{ subject: string; work: string }>()
    const work = castingWork.parse(JSON.parse(row?.work ?? '{}'))
    const pass = CastingWork.passOf(work)
    if (pass === null) throw new Error('it has no pass yet')
    const come = CastingWork.takesOf(pass).slice(0, -1)
    const next = CastingWork.inPass(work, {
      making: [],
      ordered: come.length,
      ready: isSilent ? 0 : come.length,
      gated: isSilent ? come.length : 0,
    })
    const fileOf = (take: string) =>
      `${createHash('sha256').update(`${id} ${take}`).digest('hex')}.${row?.subject === 'music' ? 'mp3' : 'wav'}`
    await db.batch([
      db
        .prepare("DELETE FROM graphicsJobs WHERE status = 'queued' AND id LIKE ?")
        .bind(`cast-${id}-%`),
      db
        .prepare(`INSERT OR IGNORE INTO auditionCastingTake (castingId, id, file, seconds, why)
          SELECT ?1, value ->> 0, value ->> 1, value ->> 3, value ->> 2 FROM json_each(?2)`)
        .bind(
          id,
          JSON.stringify(
            come.map((take) =>
              isSilent
                ? [take, null, 'silent', null]
                : [take, fileOf(take), null, row?.subject === 'music' ? 180 : 0.4],
            ),
          ),
        ),
      db
        .prepare('UPDATE auditionCasting SET work = ?, inFlight = 0, busyUntil = 0 WHERE id = ?')
        .bind(JSON.stringify(next), id),
    ])
    await Castings.step(studio.env, id)
  }

  const jobsOf = async (id: string) =>
    (await jobs()).filter((job) => CastingJobs.castingOf(job.id) === id)

  /** Hurries a casting to its next hearing, and answers the job of it. */
  const toHearing = async (id: string): Promise<Job> => {
    await hurry(id)
    for (const job of await jobsOf(id)) await doJob(job)
    const [hearing] = await jobsOf(id)
    if (hearing?.kind !== 'audio_judge') throw new Error('nobody is to hear it')
    return hearing
  }

  /** Hurries a casting through all its hearings to its end. */
  const finish = async (id: string, machine: Machine = {}) => {
    for (let passes = 0; passes < 3; passes += 1) {
      const [waiting] = await jobsOf(id)
      if (waiting === undefined) return
      await doJob(waiting.kind === 'audio_judge' ? waiting : await toHearing(id), machine)
    }
  }

  /** Machines work until the queue is empty; answers how many jobs waited at most. */
  const workOff = async (machine: Machine = {}): Promise<number> => {
    let most = 0
    for (let turns = 0; turns < 600; turns += 1) {
      const waiting = await jobs()
      most = Math.max(most, waiting.length)
      if (waiting.length === 0) return most
      await Promise.all(waiting.map((job) => doOnly(job, machine)))
      // They end together, and each casting is told once.
      const ended = new Map(waiting.map((job) => [CastingJobs.castingOf(job.id), job.id]))
      for (const id of ended.values()) await Castings.jobEnded(studio.env, id)
    }
    throw new Error('the queue never emptied')
  }

  /** As if a step had died: it lets go at once, and nobody stepped it for an hour. */
  const letGo = () =>
    db
      .prepare(
        'UPDATE auditionCasting SET busyUntil = 0, steppedAt = steppedAt - 3600000 WHERE endedAt IS NULL',
      )
      .run()

  await setJudge(true)
  return {
    strike,
    answerTo: (hearing: Job) => answerTo(JSON.parse(hearing.task) as AudioJudgeTask, () => 0.9),
    studio,
    db,
    owner,
    audition,
    setJudge,
    game,
    musicGame,
    answer,
    cast,
    lines,
    whole,
    progress,
    stop,
    jobs,
    setJob,
    doJob,
    hurry,
    toHearing,
    finish,
    workOff,
    letGo,
    dispose: () => studio.dispose(),
  }
}
