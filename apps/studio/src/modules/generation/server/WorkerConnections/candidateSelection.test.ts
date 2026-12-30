/**
 * Pure helpers for matching jobs to connected workers and back.
 *
 * The D1 round-trips (`findQueuedJobForWorker`, `claimJobForWorker`,
 * `releaseClaim`) are exercised against a hand-rolled fake
 * `GraphicsDatabase` in this file so the tests stay deterministic
 * without needing the wrangler runtime.
 */
import { describe, expect, it } from 'vitest'
import type { GraphicsDatabase } from '../../../../server/db/graphicsClient'
import type { WorkerCapabilities } from '../../../../shared'
import {
  ANY_MODEL,
  claimJobForWorker,
  explainEligibility,
  findQueuedJobForWorker,
  isAvailableForWork,
  isLeftToOthers,
  pickWorkerForJob,
  releaseClaim,
  type ConnectedWorker,
  type QueuedJob,
} from './candidateSelection'
import { LEFT_TO_OTHERS_MS } from './failedOn'

// ---------------------------------------------------------------------------
// pickWorkerForJob — pure, no D1
// ---------------------------------------------------------------------------

function worker(overrides: Partial<ConnectedWorker> = {}): ConnectedWorker {
  return {
    workerId: 'w-1',
    capabilities: capabilities(),
    currentJobId: null,
    paused: false,
    connectedAt: 1000,
    ...overrides,
  }
}

function capabilities(overrides: Partial<WorkerCapabilities> = {}): WorkerCapabilities {
  return {
    machineName: 'rig',
    username: 'webber',
    agentVersion: '0.2.0',
    engine: 'synthetic',
    vramTotalGb: 24,
    vramThresholdGb: 12,
    autoEnabled: true,
    autoStart: false,
    supportedModels: ['synthetic'],
    ...overrides,
  }
}

function source(engine: string): string {
  return JSON.stringify({
    engine,
    files: [],
    cliDefaults: { cfgScale: 0, steps: 0, width: 0, height: 0 },
  })
}

const job: QueuedJob = {
  jobId: 'job-1',
  gameId: 'game-of-elements',
  model: 'synthetic',
  vramGbEstimate: 4,
  kind: 'image',
  modelSource: null,
}

describe('explainEligibility', () => {
  it('names why each worker can or cannot take the job, for the dispatch log', () => {
    const decisions = explainEligibility(
      [
        worker({ workerId: 'off', capabilities: capabilities({ autoEnabled: false }) }),
        worker({ workerId: 'busy', currentJobId: 'job-0' }),
        worker({ workerId: 'small', capabilities: capabilities({ vramThresholdGb: 10 }) }),
        worker({ workerId: 'llm', capabilities: capabilities({ taskKinds: ['llm'] }) }),
        worker({ workerId: 'ok' }),
      ],
      { ...job, vramGbEstimate: 12 },
    )
    expect(decisions).toEqual([
      { workerId: 'off', eligible: false, reason: 'not available for work' },
      { workerId: 'busy', eligible: false, reason: 'busy with job-0' },
      { workerId: 'small', eligible: false, reason: "VRAM threshold 10 GB under the job's 12 GB" },
      { workerId: 'llm', eligible: false, reason: 'does not take image jobs' },
      { workerId: 'ok', eligible: true, reason: 'eligible' },
    ])
  })

  // worker-pool.md, "Dispatch": an older worker ignores a start sound and makes another sound.
  it('names a worker that does not read the start sound of a sound job', () => {
    const takesSounds = { taskKinds: ['sound'] as const }
    const varied: QueuedJob = { ...job, kind: 'sound', taskInput: 'initAudioUrl' }
    const older = worker({ workerId: 'older', capabilities: capabilities(takesSounds) })
    const newer = worker({
      workerId: 'newer',
      capabilities: capabilities({ ...takesSounds, taskInputs: { sound: ['initAudioUrl'] } }),
    })
    expect(explainEligibility([older, newer], varied)).toEqual([
      {
        workerId: 'older',
        eligible: false,
        reason: 'does not read the initAudioUrl of a sound job',
      },
      { workerId: 'newer', eligible: true, reason: 'eligible' },
    ])
    expect(pickWorkerForJob([older], { ...varied, taskInput: null })?.workerId).toBe('older')
  })

  // worker-pool.md, "Dispatch": a worker the studio holds is never eligible, and the log says why.
  it('names a studio hold before any other reason, even on an otherwise able worker', () => {
    const decisions = explainEligibility(
      [
        worker({ workerId: 'held', paused: true }),
        worker({ workerId: 'held-busy', paused: true, currentJobId: 'job-0' }),
      ],
      job,
    )
    expect(decisions).toEqual([
      { workerId: 'held', eligible: false, reason: 'paused by the studio' },
      { workerId: 'held-busy', eligible: false, reason: 'paused by the studio' },
    ])
  })
})

describe('pickWorkerForJob', () => {
  it('returns null when there are no connected workers', () => {
    expect(pickWorkerForJob([], job)).toBeNull()
  })

  it('skips disabled workers', () => {
    const w = worker({ capabilities: capabilities({ autoEnabled: false }) })
    expect(pickWorkerForJob([w], job)).toBeNull()
  })

  it('skips busy workers (currentJobId set)', () => {
    const w = worker({ currentJobId: 'job-other' })
    expect(pickWorkerForJob([w], job)).toBeNull()
  })

  it('skips workers whose VRAM threshold is too low', () => {
    const w = worker({ capabilities: capabilities({ vramThresholdGb: 2 }) })
    expect(pickWorkerForJob([w], job)).toBeNull()
  })

  it('skips workers that do not advertise the job’s task kind', () => {
    // Model-name matching is gone — the studio attaches a `modelSource`
    // (download URLs + engine + CLI args) to every offer, so the worker
    // can fetch + serve any model for any kind it advertises.  Kind
    // filtering remains; supportedModels is informational only.
    const w = worker({ capabilities: capabilities({ taskKinds: ['llm'] }) })
    expect(pickWorkerForJob([w], job)).toBeNull()
  })

  // worker-pool.md "Dispatch": a worker takes a job only when it routes the job's model-source engine.
  it("skips a worker that cannot run the job's engine, naming why", () => {
    const convertJob: QueuedJob = { ...job, kind: 'model_convert', modelSource: source('convert') }
    const w = worker({
      capabilities: capabilities({ taskKinds: ['model_convert'], modelEngines: ['sd-cpp'] }),
    })
    expect(pickWorkerForJob([w], convertJob)).toBeNull()
    expect(explainEligibility([w], convertJob)[0]?.reason).toBe('cannot run convert models')
  })

  it('offers the job to a worker that names its engine', () => {
    const convertJob: QueuedJob = { ...job, kind: 'model_convert', modelSource: source('convert') }
    const w = worker({
      capabilities: capabilities({ taskKinds: ['model_convert'], modelEngines: ['convert'] }),
    })
    expect(pickWorkerForJob([w], convertJob)).toBe(w)
  })

  // worker-pool.md "Outcomes": a model the worker refused (`model_switched_off`) is not offered back.
  it("skips a worker that refused the job's model, naming why, for one that did not", () => {
    const soundJob: QueuedJob = {
      ...job,
      kind: 'sound',
      model: 'stable-audio-3-small-sfx',
      modelSource: source('sa3-cpp'),
    }
    const able = capabilities({ taskKinds: ['sound'], modelEngines: ['sa3-cpp'] })
    const refused = worker({ capabilities: able, refusedModels: ['stable-audio-3-small-sfx'] })
    const other = worker({ workerId: 'w-2', capabilities: able, connectedAt: 2 })

    expect(pickWorkerForJob([refused], soundJob)).toBeNull()
    expect(explainEligibility([refused], soundJob)[0]?.reason).toBe(
      'refused model stable-audio-3-small-sfx (model_switched_off)',
    )
    expect(pickWorkerForJob([refused, other], soundJob)).toBe(other)
  })

  // worker-pool.md "Outcomes": a model the worker has no memory for (`insufficient_memory`) waits.
  it('skips a worker short of memory for the model, naming why, for one that is not', () => {
    const short = worker({ shortOfMemoryFor: [job.model] })
    const other = worker({ workerId: 'w-2', connectedAt: 2000 })

    expect(pickWorkerForJob([short], job)).toBeNull()
    expect(explainEligibility([short], job)[0]?.reason).toBe(
      `short of memory for ${job.model} (insufficient_memory)`,
    )
    expect(pickWorkerForJob([short, other], job)).toBe(other)
  })

  // worker-pool.md, "A worker whose GPU is held".
  it('skips a worker whose GPU other work holds, naming why, for one that is free', () => {
    const held = worker({ capabilities: capabilities({ gpuHeldByOthers: true }) })
    const free = worker({ workerId: 'w-2', connectedAt: 2000 })

    expect(pickWorkerForJob([held], job)).toBeNull()
    expect(explainEligibility([held], job)[0]?.reason).toBe('its GPU is held by other work')
    expect(pickWorkerForJob([held, free], job)).toBe(free)
  })

  it('keeps offering to a worker that does not name its engines (older workers)', () => {
    const convertJob: QueuedJob = { ...job, kind: 'model_convert', modelSource: source('convert') }
    const w = worker({ capabilities: capabilities({ taskKinds: ['model_convert'] }) })
    expect(pickWorkerForJob([w], convertJob)).toBe(w)
  })

  it('picks an eligible worker', () => {
    const w = worker()
    expect(pickWorkerForJob([w], job)?.workerId).toBe('w-1')
  })

  it('among workers never offered a job, prefers the oldest connection', () => {
    const oldest = worker({ workerId: 'w-old', connectedAt: 100 })
    const middle = worker({ workerId: 'w-mid', connectedAt: 500 })
    const newest = worker({ workerId: 'w-new', connectedAt: 999 })
    expect(pickWorkerForJob([newest, middle, oldest], job)?.workerId).toBe('w-old')
  })

  it('takes turns: the worker offered a job least recently wins, whatever its connection age', () => {
    const oldest = worker({ workerId: 'w-old', connectedAt: 100, lastOfferedAt: 5_000 })
    const newest = worker({ workerId: 'w-new', connectedAt: 999, lastOfferedAt: 3_000 })
    const fresh = worker({ workerId: 'w-fresh', connectedAt: 2_000 })
    expect(pickWorkerForJob([oldest, newest], job)?.workerId).toBe('w-new')
    // A worker never offered a job goes first of all.
    expect(pickWorkerForJob([oldest, newest, fresh], job)?.workerId).toBe('w-fresh')
  })

  it('spreads a run of jobs one at a time across every eligible worker (round robin)', () => {
    let workers = [
      worker({ workerId: 'a', connectedAt: 1 }),
      worker({ workerId: 'b', connectedAt: 2 }),
      worker({ workerId: 'c', connectedAt: 3 }),
    ]
    const picked: string[] = []
    for (let at = 10; at < 16; at++) {
      const choice = pickWorkerForJob(workers, job)!
      picked.push(choice.workerId)
      workers = workers.map((w) =>
        w.workerId === choice.workerId ? { ...w, lastOfferedAt: at } : w,
      )
    }
    expect(picked).toEqual(['a', 'b', 'c', 'a', 'b', 'c'])
  })

  it('keeps the running best when a later iteration step is newer', () => {
    // Force the reducer's else branch by visiting oldest first.
    const oldest = worker({ workerId: 'w-old', connectedAt: 100 })
    const newest = worker({ workerId: 'w-new', connectedAt: 999 })
    expect(pickWorkerForJob([oldest, newest], job)?.workerId).toBe('w-old')
  })

  it('treats equal vram threshold and estimate as eligible', () => {
    const w = worker({ capabilities: capabilities({ vramThresholdGb: 4 }) })
    expect(pickWorkerForJob([w], job)?.workerId).toBe('w-1')
  })

  it('treats null currentJobId as idle (claim release race)', () => {
    const w = worker({ currentJobId: null })
    expect(pickWorkerForJob([w], job)?.workerId).toBe('w-1')
  })

  it('accepts any model name now that selection is kind-based', () => {
    // Concretely: an operator can queue a fresh `whatever.gguf` model
    // and a worker that advertises the matching kind picks it up
    // without the worker hardcoding model names.
    const oddJob: QueuedJob = { ...job, model: 'never-seen-before-2099.gguf' }
    expect(pickWorkerForJob([worker()], oddJob)?.workerId).toBe('w-1')
  })

  it('wildcard worker still respects VRAM threshold', () => {
    const w = worker({
      capabilities: capabilities({ supportedModels: ['*'], vramThresholdGb: 2 }),
    })
    expect(pickWorkerForJob([w], job)).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// findQueuedJobForWorker — drives drizzle through a fake D1
// ---------------------------------------------------------------------------

type FakeRow = {
  id: string
  gameId: string
  status: string
  claimedBy: string | null
  model: string | null
  vramGbEstimate: number
  queuedAt: string
  modelSource?: string | null
  kind?: string
  task?: string
}

/**
 * Build a fake GraphicsDatabase with the minimum surface
 * `findQueuedJobForWorker` and `claimJobForWorker` use.  Each call
 * captures the drizzle expressions for assertions.
 */
function makeFakeDatabase(rows: FakeRow[]) {
  let captured: { where: unknown; orderBy: unknown; limit: number } | null = null

  const select = () => ({
    from: () => ({
      where: (whereExpression: unknown) => ({
        orderBy: (orderByExpression: unknown) => ({
          limit: (n: number) => {
            // Apply a simple, manual filter that matches what the
            // real SQL would return: oldest by queuedAt.
            const candidates = () => {
              captured = { where: whereExpression, orderBy: orderByExpression, limit: n }
              return rows
                .filter((r) => r.status === 'queued' && r.claimedBy === null)
                .toSorted((a, b) => a.queuedAt.localeCompare(b.queuedAt))
                .slice(0, n)
            }
            return {
              get: async () => candidates()[0] ?? null,
              all: async () => candidates(),
            }
          },
        }),
      }),
    }),
  })

  let lastUpdate: { set: Record<string, unknown>; where: unknown } | null = null
  let updateChanges = 1

  const update = () => ({
    set: (values: Record<string, unknown>) => ({
      where: (whereExpression: unknown) => ({
        run: async () => {
          lastUpdate = { set: values, where: whereExpression }
          return { meta: { changes: updateChanges } }
        },
      }),
    }),
  })

  return {
    db: { select, update } as unknown as GraphicsDatabase,
    getCaptured: () => captured,
    getLastUpdate: () => lastUpdate,
    setUpdateChanges: (n: number) => {
      updateChanges = n
    },
  }
}

describe('findQueuedJobForWorker', () => {
  it('returns null when no queued jobs exist', async () => {
    const fake = makeFakeDatabase([])
    const result = await findQueuedJobForWorker(fake.db, capabilities())
    expect(result).toBeNull()
  })

  it('returns the oldest queued job whose model + vram fit', async () => {
    const fake = makeFakeDatabase([
      {
        id: 'job-old',
        gameId: 'g',
        status: 'queued',
        claimedBy: null,
        model: 'synthetic',
        vramGbEstimate: 4,
        queuedAt: '2026-05-25T10:00:00Z',
      },
      {
        id: 'job-new',
        gameId: 'g',
        status: 'queued',
        claimedBy: null,
        model: 'synthetic',
        vramGbEstimate: 4,
        queuedAt: '2026-05-25T12:00:00Z',
      },
    ])
    const result = await findQueuedJobForWorker(fake.db, capabilities())
    expect(result?.id).toBe('job-old')
  })

  // worker-pool.md "Dispatch": an older job for an engine the worker lacks never blocks a newer one.
  it('skips a queued job whose engine the worker cannot run, for the next one it can', async () => {
    const queued = (id: string, engine: string, queuedAt: string): FakeRow => ({
      id,
      gameId: 'g',
      status: 'queued',
      claimedBy: null,
      model: 'm',
      vramGbEstimate: 0,
      queuedAt,
      modelSource: source(engine),
    })
    const fake = makeFakeDatabase([
      queued('convert-job', 'convert', '2026-11-08T10:00:00Z'),
      queued('image-job', 'sd-cpp', '2026-11-08T11:00:00Z'),
    ])
    const result = await findQueuedJobForWorker(
      fake.db,
      capabilities({ taskKinds: ['image', 'model_convert'], modelEngines: ['sd-cpp'] }),
    )
    expect(result?.id).toBe('image-job')
  })

  it('skips a sound job with a start sound the worker does not read, for the next one', async () => {
    const queued = (id: string, task: object, queuedAt: string): FakeRow => ({
      id,
      gameId: 'g',
      status: 'queued',
      claimedBy: null,
      model: 'm',
      vramGbEstimate: 0,
      queuedAt,
      kind: 'sound',
      task: JSON.stringify({ kind: 'sound', prompt: 'a knock', ...task }),
    })
    const fake = makeFakeDatabase([
      queued('varied', { initAudioUrl: 'https://studio.example/a.wav' }, '2026-12-01T10:00:00Z'),
      queued('plain', {}, '2026-12-01T11:00:00Z'),
    ])
    const older = capabilities({ taskKinds: ['sound'] })
    expect((await findQueuedJobForWorker(fake.db, older))?.id).toBe('plain')
    const newer = { ...older, taskInputs: { sound: ['initAudioUrl'] } }
    expect((await findQueuedJobForWorker(fake.db, newer))?.id).toBe('varied')
  })

  // worker-pool.md "Dispatch": a job left to other workers never blocks the jobs behind it.
  it('skips a queued job the caller leaves to other workers, for the next one', async () => {
    const queued = (id: string, queuedAt: string): FakeRow => ({
      id,
      gameId: 'g',
      status: 'queued',
      claimedBy: null,
      model: 'm',
      vramGbEstimate: 0,
      queuedAt,
    })
    const fake = makeFakeDatabase([
      queued('failed-here', '2026-12-25T01:40:00Z'),
      queued('other-job', '2026-12-25T01:41:00Z'),
    ])
    const result = await findQueuedJobForWorker(
      fake.db,
      capabilities(),
      ANY_MODEL,
      (job) => job.id === 'failed-here',
    )
    expect(result?.id).toBe('other-job')
  })

  it('returns null when capabilities advertise no task kinds', async () => {
    const fake = makeFakeDatabase([])
    const result = await findQueuedJobForWorker(fake.db, capabilities({ taskKinds: [] }))
    expect(result).toBeNull()
    // Short-circuit — never even hits the DB.
    expect(fake.getCaptured()).toBeNull()
  })

  it('finds nothing for an onlyWhenIdle worker while its person is active', async () => {
    const fake = makeFakeDatabase([])
    const result = await findQueuedJobForWorker(
      fake.db,
      capabilities({ onlyWhenIdle: true, userPresence: 'active' }),
    )
    expect(result).toBeNull()
    expect(fake.getCaptured()).toBeNull()
  })

  it('returns null when worker is not autoEnabled', async () => {
    const fake = makeFakeDatabase([])
    const result = await findQueuedJobForWorker(fake.db, capabilities({ autoEnabled: false }))
    expect(result).toBeNull()
    expect(fake.getCaptured()).toBeNull()
  })

  it('returns a queued job regardless of model name (filter is kind-based now)', async () => {
    const fake = makeFakeDatabase([
      {
        id: 'job-odd',
        gameId: 'g',
        status: 'queued',
        claimedBy: null,
        model: 'whatever-the-operator-typed.gguf',
        vramGbEstimate: 4,
        queuedAt: '2026-05-25T10:00:00Z',
      },
    ])
    const result = await findQueuedJobForWorker(fake.db, capabilities())
    expect(result?.id).toBe('job-odd')
  })
})

// worker-pool.md, "Another try, another worker".
describe('isLeftToOthers', () => {
  const now = 1_000_000_000
  const failedOn = (...workerIds: string[]) => ({
    ...job,
    task: null,
    failedOn: JSON.stringify(Object.fromEntries(workerIds.map((id) => [id, now - 1000]))),
  })
  const first = worker()
  const second = worker({ workerId: 'w-2' })
  const third = worker({ workerId: 'w-3' })

  it('leaves a job that failed on a worker to another that could take it', () => {
    expect(isLeftToOthers([first, second], failedOn('w-1'), 'w-1', now)).toBe(true)
    expect(isLeftToOthers([first, second], failedOn('w-1'), 'w-2', now)).toBe(false)
  })

  it('leaves it to a worker that is only busy now', () => {
    const busy = worker({ workerId: 'w-2', currentJobId: 'another' })
    expect(isLeftToOthers([first, busy], failedOn('w-1'), 'w-1', now)).toBe(true)
  })

  it('leaves it to a worker that only lacks the memory now', () => {
    const short = worker({ workerId: 'w-2', shortOfMemoryFor: [job.model] })
    expect(isLeftToOthers([first, short], failedOn('w-1'), 'w-1', now)).toBe(true)
  })

  it('leaves it to a worker whose GPU is only held now', () => {
    const held = worker({
      workerId: 'w-2',
      capabilities: capabilities({ gpuHeldByOthers: true }),
    })
    expect(isLeftToOthers([first, held], failedOn('w-1'), 'w-1', now)).toBe(true)
  })

  it('leaves a job two workers failed to the third, not to each other', () => {
    const job = failedOn('w-1', 'w-2')
    expect(isLeftToOthers([first, second, third], job, 'w-1', now)).toBe(true)
    expect(isLeftToOthers([first, second], job, 'w-1', now)).toBe(false)
  })

  it('gives it back when no other worker could ever take it', () => {
    const small = worker({ workerId: 'w-2', capabilities: capabilities({ vramThresholdGb: 0.5 }) })
    const held = worker({ workerId: 'w-3', paused: true })
    expect(isLeftToOthers([first], failedOn('w-1'), 'w-1', now)).toBe(false)
    expect(isLeftToOthers([first, small, held], failedOn('w-1'), 'w-1', now)).toBe(false)
  })

  it('gives it back when the others would ignore the start sound it has', () => {
    const takesSounds = { taskKinds: ['sound'] as const }
    const varied = {
      ...failedOn('w-1'),
      kind: 'sound',
      task: JSON.stringify({ initAudioUrl: 'https://studio.test/a.wav' }),
    }
    const older = worker({ workerId: 'w-2', capabilities: capabilities(takesSounds) })
    const newer = worker({
      workerId: 'w-2',
      capabilities: capabilities({ ...takesSounds, taskInputs: { sound: ['initAudioUrl'] } }),
    })
    expect(isLeftToOthers([first, older], varied, 'w-1', now)).toBe(false)
    expect(isLeftToOthers([first, newer], varied, 'w-1', now)).toBe(true)
  })

  it('gives it back after half an hour, should the others only ever decline it', () => {
    const later = now + LEFT_TO_OTHERS_MS
    expect(isLeftToOthers([first, second], failedOn('w-1'), 'w-1', later)).toBe(false)
  })

  it.each([null, 'not json', '[]', '{"w-1":"yesterday"}'])('leaves nothing for %s', (stored) => {
    const unknown = { ...job, task: null, failedOn: stored }
    expect(isLeftToOthers([first, second], unknown, 'w-1', now)).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// claimJobForWorker — CAS, only succeeds when the row is still queued
// ---------------------------------------------------------------------------

describe('claimJobForWorker', () => {
  it('returns true when the UPDATE affected one row', async () => {
    const fake = makeFakeDatabase([])
    fake.setUpdateChanges(1)
    const ok = await claimJobForWorker(fake.db, {
      jobId: 'job-1',
      gameId: 'g',
      workerId: 'w-1',
    })
    expect(ok).toBe(true)
    const update = fake.getLastUpdate()
    expect(update?.set.status).toBe('claimed')
    expect(update?.set.claimedBy).toBe('w-1')
    expect(update?.set.lastWorkerId).toBe('w-1')
  })

  it('returns false when no row matched (race lost)', async () => {
    const fake = makeFakeDatabase([])
    fake.setUpdateChanges(0)
    const ok = await claimJobForWorker(fake.db, {
      jobId: 'job-1',
      gameId: 'g',
      workerId: 'w-1',
    })
    expect(ok).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// releaseClaim — flips the row back to queued, attempts++
// ---------------------------------------------------------------------------

describe('releaseClaim', () => {
  it('sets status back to queued and bumps attempts', async () => {
    const fake = makeFakeDatabase([])
    await releaseClaim(fake.db, {
      jobId: 'job-1',
      gameId: 'g',
      workerId: 'w-1',
      previousAttempts: 1,
      maxAttempts: 3,
      reason: 'worker disconnected',
      isLost: false,
    })
    const update = fake.getLastUpdate()
    expect(update?.set.status).toBe('queued')
    expect(update?.set.attempts).toBe(2)
    expect(update?.set.claimedBy).toBeNull()
    expect(update?.set.lastError).toBe('worker disconnected')
  })

  it('keeps the job for a later try once attempts in a row run out', async () => {
    const fake = makeFakeDatabase([])
    await releaseClaim(fake.db, {
      jobId: 'job-1',
      gameId: 'g',
      workerId: 'w-1',
      previousAttempts: 2,
      maxAttempts: 3,
      reason: 'too many failures',
      isLost: false,
    })
    const update = fake.getLastUpdate()
    expect(update?.set.status).toBe('queued')
    expect(update?.set.retryAt).not.toBeNull()
    expect(update?.set.attempts).toBe(3)
    expect(update?.set.lastError).toBe('too many failures')
  })
})

describe('isAvailableForWork', () => {
  it('takes work from an enabled worker that does not ask to wait for its person', () => {
    expect(isAvailableForWork(capabilities())).toBe(true)
    expect(isAvailableForWork(capabilities({ onlyWhenIdle: false, userPresence: 'active' }))).toBe(
      true,
    )
  })

  it('offers nothing to an onlyWhenIdle worker while its person is active or unknown', () => {
    expect(isAvailableForWork(capabilities({ onlyWhenIdle: true, userPresence: 'active' }))).toBe(
      false,
    )
    expect(isAvailableForWork(capabilities({ onlyWhenIdle: true }))).toBe(false)
  })

  it('offers work to an onlyWhenIdle worker while its person is idle', () => {
    expect(isAvailableForWork(capabilities({ onlyWhenIdle: true, userPresence: 'idle' }))).toBe(
      true,
    )
  })

  it('offers nothing to a worker while other work holds its GPU', () => {
    expect(isAvailableForWork(capabilities({ gpuHeldByOthers: true }))).toBe(false)
    expect(isAvailableForWork(capabilities({ gpuHeldByOthers: false }))).toBe(true)
  })

  it('never takes work from a worker whose own toggle is off', () => {
    expect(isAvailableForWork(capabilities({ autoEnabled: false, userPresence: 'idle' }))).toBe(
      false,
    )
  })
})

describe('pickWorkerForJob with a studio hold', () => {
  it('skips a paused worker for one the studio has not held', () => {
    const held = worker({ workerId: 'w-held', connectedAt: 1, paused: true })
    const free = worker({ workerId: 'w-free', connectedAt: 2 })
    expect(pickWorkerForJob([held, free], job)?.workerId).toBe('w-free')
  })

  it('takes nothing when every worker is held', () => {
    const held = worker({ workerId: 'w-held', connectedAt: 1, paused: true })
    expect(pickWorkerForJob([held], job)).toBeNull()
  })
})

describe('pickWorkerForJob with onlyWhenIdle', () => {
  it('skips a worker whose person is using the machine for one that is free', () => {
    const busyPerson = worker({
      workerId: 'w-busy',
      connectedAt: 1,
      capabilities: capabilities({ onlyWhenIdle: true, userPresence: 'active' }),
    })
    const free = worker({ workerId: 'w-free', connectedAt: 2 })
    expect(pickWorkerForJob([busyPerson, free], job)?.workerId).toBe('w-free')
  })
})

describe('a hearing', () => {
  const hearing: QueuedJob = { ...job, kind: 'audio_judge', modelSource: source('torch') }

  it('goes to a worker that says it hears, and never to one from before there were judges', () => {
    const old = worker({
      workerId: 'old',
      capabilities: capabilities({ taskKinds: ['image', 'sound'], modelEngines: ['torch'] }),
    })
    const hears = worker({
      workerId: 'hears',
      connectedAt: 2000,
      capabilities: capabilities({ taskKinds: ['image', 'audio_judge'], modelEngines: ['torch'] }),
    })

    expect(pickWorkerForJob([old], hearing)).toBeNull()
    expect(pickWorkerForJob([old, hears], hearing)?.workerId).toBe('hears')
    expect(pickWorkerForJob([old], { ...job, kind: 'sound' })?.workerId).toBe('old')
  })
})
