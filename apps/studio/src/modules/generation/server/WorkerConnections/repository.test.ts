/**
 * The repository is a thin D1 facade for the WorkerConnections DO.
 *
 * Tests assert that each method translates the call into the expected
 * drizzle expression (so the SQL stays correct as the orchestrator
 * evolves) without spinning up a real D1.
 */
import { describe, expect, it, vi } from 'vitest'
import type { GraphicsDatabase } from '../../../../server/db/graphicsClient'
import type { WorkerCapabilities, WorkerLogEntry } from '../../../../shared'
import { ANY_MODEL } from './candidateSelection'
import { createRepository } from './repository'

const AT = 1_800_000_000_000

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
    taskKinds: ['image'],
    ...overrides,
  }
}

/**
 * Hand-rolled drizzle fake that captures every chain and lets each
 * test set the terminal result.
 */
function makeFakeDatabase() {
  const calls: { table: 'jobs' | 'workers' | 'logs'; op: string; payload: unknown }[] = []
  let nextSelectResult: unknown = null
  let nextUpdateChanges = 1
  let nextInsertChanges = 1

  const chain = (table: 'jobs' | 'workers' | 'logs', op: string) => ({
    set: (values: unknown) => {
      calls.push({ table, op: `${op}.set`, payload: values })
      return {
        where: (whereExpression: unknown) => {
          calls.push({ table, op: `${op}.where`, payload: whereExpression })
          return {
            run: async () => ({ meta: { changes: nextUpdateChanges } }),
          }
        },
      }
    },
    values: (values: unknown) => {
      calls.push({ table, op: `${op}.values`, payload: values })
      return { run: async () => ({ meta: { changes: nextInsertChanges } }) }
    },
    from: () => ({
      where: (whereExpression: unknown) => ({
        orderBy: () => ({
          limit: () => ({
            get: async () => {
              calls.push({ table, op: `${op}.select.get`, payload: whereExpression })
              return nextSelectResult
            },
          }),
        }),
        get: async () => {
          calls.push({ table, op: `${op}.select.get`, payload: whereExpression })
          return nextSelectResult
        },
      }),
    }),
  })

  const database = {
    select: vi.fn((cols?: unknown) => {
      // `select()` (no args) → query graphicsJobs; `select({...})` → workers.
      const table = cols === undefined ? 'jobs' : 'workers'
      return chain(table, 'select')
    }),
    update: vi.fn((table: unknown) => {
      // The drizzle `update(table)` call receives the schema object;
      // we don't introspect it, just label by the order of operations.
      const label = inferTable(table)
      return chain(label, 'update')
    }),
    insert: vi.fn((table: unknown) => {
      const label = inferTable(table)
      return {
        ...chain(label, 'insert'),
        // The contribution count (worker-pool.md#contribution).
        select: () => ({
          onConflictDoUpdate: () => {
            calls.push({ table: label, op: 'insert.select', payload: table })
            return { run: async () => ({ meta: { changes: 1 } }) }
          },
        }),
      }
    }),
    batch: vi.fn(async (queries: { run: () => Promise<unknown> }[]) => {
      const results: unknown[] = []
      for (const query of queries) results.push(await query.run())
      return results
    }),
  }

  return {
    database: database as unknown as GraphicsDatabase,
    calls,
    setNextSelectResult: (v: unknown) => {
      nextSelectResult = v
    },
    setNextUpdateChanges: (n: number) => {
      nextUpdateChanges = n
    },
    setNextInsertChanges: (n: number) => {
      nextInsertChanges = n
    },
  }
}

/**
 * Map the drizzle table reference back to a label.  Reads the
 * `_.name` field (drizzle-internal) when available; otherwise falls
 * back to inspecting the column names in `_.columns`.
 */
function inferTable(table: unknown): 'jobs' | 'workers' | 'logs' {
  const t = table as { _?: { name?: string } }
  const name = t._?.name
  if (name === 'graphicsJobs') return 'jobs'
  if (name === 'studioWorkers') return 'workers'
  if (name === 'workerLogs') return 'logs'
  return 'jobs'
}

describe('createRepository', () => {
  it('loadWorkerAuth queries studioWorkers by id', async () => {
    const fake = makeFakeDatabase()
    fake.setNextSelectResult({ authTokenHash: 'h' })
    const repository = createRepository(fake.database)
    const result = await repository.loadWorkerAuth('w-1')
    expect(result?.authTokenHash).toBe('h')
    expect(fake.calls.some((c) => c.op === 'select.select.get')).toBe(true)
  })

  it('loadWorkerAuth returns null when no row matches', async () => {
    const fake = makeFakeDatabase()
    fake.setNextSelectResult(undefined)
    const repository = createRepository(fake.database)
    expect(await repository.loadWorkerAuth('w-x')).toBeNull()
  })

  it('loadWorkerAuth reports the studio-side hold with the token', async () => {
    const fake = makeFakeDatabase()
    fake.setNextSelectResult({ authTokenHash: 'h', paused: 1 })
    const repository = createRepository(fake.database)
    expect(await repository.loadWorkerAuth('w-1')).toEqual({ authTokenHash: 'h', paused: true })
    fake.setNextSelectResult({ authTokenHash: 'h', paused: 0 })
    expect(await repository.loadWorkerAuth('w-1')).toEqual({ authTokenHash: 'h', paused: false })
  })

  it('persistHeartbeat sets capabilities + currentJobId on studioWorkers', async () => {
    const fake = makeFakeDatabase()
    const repository = createRepository(fake.database)
    await repository.persistHeartbeat('w-1', capabilities({ vramThresholdGb: 8 }), 'job-1', AT)
    const setCall = fake.calls.find((c) => c.op === 'update.set')
    expect(setCall).toBeTruthy()
    const set = setCall?.payload as Record<string, unknown>
    expect(set.vramThresholdGb).toBe(8)
    expect(set.currentJobId).toBe('job-1')
    expect(set.engine).toBe('synthetic')
    expect(set.supportedModels).toBe('["synthetic"]')
    expect(set.lastHeartbeatAt).toBe(new Date(AT).toISOString())
  })

  it('persistHeartbeat encodes null currentJobId', async () => {
    const fake = makeFakeDatabase()
    const repository = createRepository(fake.database)
    await repository.persistHeartbeat('w-1', capabilities(), null, AT)
    const setCall = fake.calls.find((c) => c.op === 'update.set')
    const set = setCall?.payload as Record<string, unknown>
    expect(set.currentJobId).toBeNull()
  })

  it('persistHeartbeat encodes autoEnabled=false + autoStart=true as 0/1', async () => {
    const fake = makeFakeDatabase()
    const repository = createRepository(fake.database)
    await repository.persistHeartbeat(
      'w-1',
      capabilities({ autoEnabled: false, autoStart: true }),
      null,
      AT,
    )
    const setCall = fake.calls.find((c) => c.op === 'update.set')
    const set = setCall?.payload as Record<string, unknown>
    expect(set.autoEnabled).toBe(0)
    expect(set.autoStart).toBe(1)
  })

  it('persistLastSeen writes only lastHeartbeatAt, at the given time', async () => {
    const fake = makeFakeDatabase()
    const repository = createRepository(fake.database)
    await repository.persistLastSeen('w-1', AT)
    const set = fake.calls.find((c) => c.op === 'update.set')?.payload
    expect(set).toEqual({ lastHeartbeatAt: new Date(AT).toISOString() })
  })

  it('setWorkerCurrentJob updates studioWorkers.currentJobId', async () => {
    const fake = makeFakeDatabase()
    const repository = createRepository(fake.database)
    await repository.setWorkerCurrentJob('w-1', 'job-1')
    const setCall = fake.calls.find((c) => c.op === 'update.set')
    const set = (setCall?.payload ?? {}) as Record<string, unknown>
    expect(set.currentJobId).toBe('job-1')
  })

  it('setWorkerCurrentJob accepts null', async () => {
    const fake = makeFakeDatabase()
    const repository = createRepository(fake.database)
    await repository.setWorkerCurrentJob('w-1', null)
    const setCall = fake.calls.find((c) => c.op === 'update.set')
    const set = (setCall?.payload ?? {}) as Record<string, unknown>
    expect(set.currentJobId).toBeNull()
  })

  it('findQueuedJobForWorker returns null when capabilities have no taskKinds', async () => {
    const fake = makeFakeDatabase()
    const repository = createRepository(fake.database)
    const result = await repository.findQueuedJobForWorker(
      capabilities({ taskKinds: [] }),
      ANY_MODEL,
      () => false,
    )
    expect(result).toBeNull()
    expect(fake.calls.length).toBe(0)
  })

  it('claimJobForWorker returns true when UPDATE matches one row', async () => {
    const fake = makeFakeDatabase()
    fake.setNextUpdateChanges(1)
    const repository = createRepository(fake.database)
    const ok = await repository.claimJobForWorker({
      jobId: 'j',
      gameId: 'g',
      workerId: 'w',
    })
    expect(ok).toBe(true)
  })

  it('claimJobForWorker returns false on lost race', async () => {
    const fake = makeFakeDatabase()
    fake.setNextUpdateChanges(0)
    const repository = createRepository(fake.database)
    const ok = await repository.claimJobForWorker({
      jobId: 'j',
      gameId: 'g',
      workerId: 'w',
    })
    expect(ok).toBe(false)
  })

  it('releaseClaim flips status back to queued when attempts < max', async () => {
    const fake = makeFakeDatabase()
    const repository = createRepository(fake.database)
    await repository.releaseClaim({
      jobId: 'j',
      gameId: 'g',
      workerId: 'w',
      previousAttempts: 0,
      maxAttempts: 3,
      reason: 'dropped',
      isLost: false,
    })
    const setCall = fake.calls.find((c) => c.op === 'update.set')
    const set = setCall?.payload as Record<string, unknown>
    expect(set.status).toBe('queued')
    expect(set.attempts).toBe(1)
  })

  it('markJobDoneJson sets status=done and resultJson', async () => {
    const fake = makeFakeDatabase()
    const repository = createRepository(fake.database)
    await repository.markJobDoneJson({
      workerId: 'w',
      jobId: 'j',
      gameId: 'g',
      resultJson: '{}',
      prompt: 'p',
    })
    const setCall = fake.calls.find((c) => c.op === 'update.set')
    const set = setCall?.payload as Record<string, unknown>
    expect(set.status).toBe('done')
    expect(set.resultJson).toBe('{}')
    // Counted in the same batch, before the job is marked done.
    expect(fake.calls[0]?.op).toBe('insert.select')
    expect(set.prompt).toBe('p')
  })

  it('markJobDoneJson without prompt leaves prompt unset', async () => {
    const fake = makeFakeDatabase()
    const repository = createRepository(fake.database)
    await repository.markJobDoneJson({
      workerId: 'w',
      jobId: 'j',
      gameId: 'g',
      resultJson: '{}',
      prompt: null,
    })
    const setCall = fake.calls.find((c) => c.op === 'update.set')
    const set = setCall?.payload as Record<string, unknown>
    expect(set.prompt).toBeUndefined()
  })

  it('failJob bumps attempts and queues retry when below cap', async () => {
    const fake = makeFakeDatabase()
    const repository = createRepository(fake.database)
    await repository.failJob({
      jobId: 'j',
      gameId: 'g',
      error: 'boom',
      previousAttempts: 0,
      maxAttempts: 3,
      retryable: true,
    })
    const setCall = fake.calls.find((c) => c.op === 'update.set')
    const set = setCall?.payload as Record<string, unknown>
    expect(set.status).toBe('queued')
    expect(set.attempts).toBe(1)
  })

  it('failJob marks failed when retryable=false', async () => {
    const fake = makeFakeDatabase()
    const repository = createRepository(fake.database)
    await repository.failJob({
      jobId: 'j',
      gameId: 'g',
      error: 'boom',
      previousAttempts: 0,
      maxAttempts: 3,
      retryable: false,
    })
    const setCall = fake.calls.find((c) => c.op === 'update.set')
    const set = setCall?.payload as Record<string, unknown>
    expect(set.status).toBe('failed')
  })

  it('failJob keeps a retryable job for a later try once attempts in a row run out', async () => {
    const fake = makeFakeDatabase()
    const repository = createRepository(fake.database)
    await repository.failJob({
      jobId: 'j',
      gameId: 'g',
      error: 'boom',
      previousAttempts: 2,
      maxAttempts: 3,
      retryable: true,
    })
    const setCall = fake.calls.find((c) => c.op === 'update.set')
    const set = setCall?.payload as Record<string, unknown>
    expect(set.status).toBe('queued')
    expect(set.retryAt).not.toBeNull()
    expect(set.attempts).toBe(3)
  })

  it('loadJobForOffer reads everything the orchestrator needs', async () => {
    const fake = makeFakeDatabase()
    fake.setNextSelectResult({
      id: 'j',
      gameId: 'g',
      model: 'm',
      vramGbEstimate: 1.5,
      attempts: 2,
      prompt: 'p',
      task: '{"kind":"image","prompt":"p"}',
      modelSource: null,
    })
    const repository = createRepository(fake.database)
    const job = await repository.loadJobForOffer('j')
    expect(job?.id).toBe('j')
    expect(job?.gameId).toBe('g')
    expect(job?.model).toBe('m')
    expect(job?.vramGbEstimate).toBe(1.5)
    expect(job?.attempts).toBe(2)
    expect(job?.prompt).toBe('p')
    expect(job?.task).toBe('{"kind":"image","prompt":"p"}')
    expect(job?.modelSource).toBeNull()
  })

  it('loadJobForOffer returns null when no row matches', async () => {
    const fake = makeFakeDatabase()
    fake.setNextSelectResult(null)
    const repository = createRepository(fake.database)
    expect(await repository.loadJobForOffer('j')).toBeNull()
  })

  it('ingestLogs no-ops on empty input', async () => {
    const fake = makeFakeDatabase()
    const repository = createRepository(fake.database)
    await repository.ingestLogs('w-1', [])
    expect(fake.calls.length).toBe(0)
  })

  it('ingestLogs delegates to workerLogStore', async () => {
    const fake = makeFakeDatabase()
    const repository = createRepository(fake.database)
    const entries: WorkerLogEntry[] = [{ ts: 't', level: 'info', category: 'c', message: 'm' }]
    await repository.ingestLogs('w-1', entries)
    // workerLogStore inserts via `database.insert(workerLogs).values(...)`.
    const insert = fake.calls.find((c) => c.op === 'insert.values')
    expect(insert).toBeTruthy()
  })
})

describe('persistHeartbeat worker settings', () => {
  it('stores the worker settings and presence, and unknown as null', async () => {
    const fake = makeFakeDatabase()
    const repository = createRepository(fake.database)
    await repository.persistHeartbeat(
      'w-1',
      capabilities({
        autoUpdate: true,
        startMinimised: false,
        userPresence: 'idle',
        onlyWhenIdle: true,
      }),
      null,
      AT,
    )
    await repository.persistHeartbeat('w-2', capabilities(), null, AT)
    const [known, unknown] = fake.calls
      .filter((c) => c.op === 'update.set')
      .map((c) => c.payload as Record<string, unknown>)
    expect(known).toMatchObject({
      autoUpdate: 1,
      startMinimised: 0,
      userPresence: 'idle',
      onlyWhenIdle: 1,
    })
    expect(unknown).toMatchObject({
      autoUpdate: null,
      startMinimised: null,
      userPresence: null,
      onlyWhenIdle: null,
    })
  })
})
