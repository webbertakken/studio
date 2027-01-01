/**
 * Behaviour-level tests for the WorkerConnections orchestrator.
 *
 * Each test drives the orchestrator through one or two real message
 * roundtrips with a fake `WebSocket` + fake `WorkerConnectionsRepository`
 * + fake `DurableObjectState`.  We assert observable behaviour:
 *
 *   - frames written back to the socket
 *   - close codes
 *   - repository calls (incl. CAS outcomes)
 *   - alarm scheduling
 *
 * The orchestrator's internal session map is exercised indirectly via
 * the WS attachment serde and subsequent messages.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkerCapabilities } from '../../../../shared'
import { sha256Hex } from '../../../../shared/kernel'
import {
  objectContaining,
  stringContaining,
  stringMatching,
} from '../../../../shared/kernel/testing'
import { installTelemetrySink } from '../../../../test/telemetrySink'
import { isAvailableForWork, type QueuedJob } from './candidateSelection'
import { WorkerConnectionsOrchestrator } from './orchestrator'
import {
  acceptFrame,
  capabilities,
  completeJsonFrame,
  currentJobOf,
  failFrame,
  helloFrame,
  heartbeatFrame,
  logBatchFrame,
  makeFakeDoState,
  makeFakeRepository,
  makeFakeWs,
  makeStubJob,
  parseFrames,
  progressFrame,
  readyForMoreFrame,
  rejectFrame,
} from './test/testHarness'

const VALID_TOKEN = '0123456789abcdef'

function makeOrchestrator(options?: { now?: () => number; canonicalUrl?: string }) {
  const state = makeFakeDoState()
  const fakeRepository = makeFakeRepository()
  const env = {} as never // not used by the orchestrator
  const now = options?.now ?? (() => 1_000_000)
  const jobEnded = vi.fn<(jobId: string) => void>()
  const orchestrator = new WorkerConnectionsOrchestrator({
    state: state.state,
    env,
    repository: fakeRepository.repo,
    clock: now,
    staleHeartbeatMs: 30_000,
    maxAttempts: 3,
    jobEnded,
    ...(options?.canonicalUrl === undefined ? {} : { canonicalUrl: options.canonicalUrl }),
  })
  return { orchestrator, state, fake: fakeRepository, now, jobEnded }
}

describe('hello + welcome', () => {
  it('rejects a hello whose token does not match the stored hash', async () => {
    const { orchestrator, fake } = makeOrchestrator()
    fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: 'totally-different' })
    const ws = makeFakeWs()
    await orchestrator.connect(ws.ws, 'w-1')
    await orchestrator.handleWebSocketMessage(ws.ws, helloFrame('wrong-token'))
    const frames = parseFrames(ws.sent)
    expect(frames[0]?.type).toBe('error')
    expect(frames[0]?.code).toBe('auth_failed')
    expect(ws.closes[0]?.code).toBe(4001)
  })

  it('rejects a hello when the worker row is missing from D1', async () => {
    const { orchestrator, fake } = makeOrchestrator()
    fake.loadWorkerAuth.mockResolvedValue(null)
    const ws = makeFakeWs()
    await orchestrator.connect(ws.ws, 'w-ghost')
    await orchestrator.handleWebSocketMessage(ws.ws, helloFrame('any'))
    expect(ws.closes[0]?.code).toBe(4001)
  })

  it('accepts a hello with the right token, sends welcome and persists heartbeat', async () => {
    const { orchestrator, fake } = makeOrchestrator()
    const tokenHash = await sha256Hex(VALID_TOKEN)
    fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: tokenHash })
    fake.findQueuedJobForWorker.mockResolvedValue(null)
    const ws = makeFakeWs()

    await orchestrator.connect(ws.ws, 'w-1')
    await orchestrator.handleWebSocketMessage(ws.ws, helloFrame(VALID_TOKEN))

    const frames = parseFrames(ws.sent)
    expect(frames[0]?.type).toBe('welcome')
    expect(frames[0]?.workerId).toBe('w-1')
    // worker-pool.md, "Stage progress": a worker sends `progress` only to a studio that lists it.
    expect(frames[0]?.accepts).toEqual(['progress', 'lentRuns'])
    expect(fake.persistHeartbeat).toHaveBeenCalled()
    // The store also persists an attachment so hibernation works.
    expect(ws.getAttachment()?.authenticated).toBe(true)
  })

  // DECISIONS.md, the split: the studio announces where workers should connect.
  it('announces its canonical URL in the welcome, and nothing without one', async () => {
    const tokenHash = await sha256Hex(VALID_TOKEN)
    const welcomeOf = async (canonicalUrl?: string) => {
      const { orchestrator, fake } = makeOrchestrator(
        canonicalUrl === undefined ? {} : { canonicalUrl },
      )
      fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: tokenHash })
      fake.findQueuedJobForWorker.mockResolvedValue(null)
      const ws = makeFakeWs()
      await orchestrator.connect(ws.ws, 'w-1')
      await orchestrator.handleWebSocketMessage(ws.ws, helloFrame(VALID_TOKEN))
      return parseFrames(ws.sent)[0]
    }
    expect(await welcomeOf('https://studio.takken.io')).toMatchObject({
      type: 'welcome',
      canonicalUrl: 'https://studio.takken.io',
    })
    expect(await welcomeOf()).not.toHaveProperty('canonicalUrl')
  })

  // worker-pool.md#contribution: welcome carries the contribution, with the machine's rows tagged first.
  it('welcomes a worker with its contribution, its machine tagged first', async () => {
    const { orchestrator, fake } = makeOrchestrator()
    fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: await sha256Hex(VALID_TOKEN) })
    fake.findQueuedJobForWorker.mockResolvedValue(null)
    fake.tagContributions.mockResolvedValue(2)
    fake.readContribution.mockResolvedValue({
      total: { image: 7 },
      since: '2026-05-01',
      days: { '2026-05-01': { image: 7 } },
    })
    const ws = makeFakeWs()
    const machineId = '0123456789abcdef0123456789abcdef'

    await orchestrator.connect(ws.ws, 'w-1')
    await orchestrator.handleWebSocketMessage(
      ws.ws,
      helloFrame(VALID_TOKEN, { ...capabilities(), machineId }),
    )

    expect(fake.tagContributions).toHaveBeenCalledWith('w-1', machineId)
    expect(fake.readContribution).toHaveBeenCalledWith('w-1', machineId)
    expect(parseFrames(ws.sent)[0]?.contribution).toEqual({
      total: { image: 7 },
      since: '2026-05-01',
      days: { '2026-05-01': { image: 7 } },
    })
  })

  it('welcomes a worker without a machine id by its own contribution, tagging nothing', async () => {
    const { orchestrator, fake } = makeOrchestrator()
    fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: await sha256Hex(VALID_TOKEN) })
    fake.findQueuedJobForWorker.mockResolvedValue(null)
    const ws = makeFakeWs()

    await orchestrator.connect(ws.ws, 'w-1')
    await orchestrator.handleWebSocketMessage(ws.ws, helloFrame(VALID_TOKEN))

    expect(fake.tagContributions).not.toHaveBeenCalled()
    expect(fake.readContribution).toHaveBeenCalledWith('w-1', undefined)
  })

  it('welcomes a worker without a contribution when D1 cannot read it', async () => {
    const sink = installTelemetrySink()
    const { orchestrator, fake } = makeOrchestrator()
    fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: await sha256Hex(VALID_TOKEN) })
    fake.findQueuedJobForWorker.mockResolvedValue(null)
    fake.readContribution.mockRejectedValue(new Error('D1 overloaded'))
    const ws = makeFakeWs()

    await orchestrator.connect(ws.ws, 'w-1')
    await orchestrator.handleWebSocketMessage(ws.ws, helloFrame(VALID_TOKEN))

    const welcome = parseFrames(ws.sent)[0]
    expect(welcome?.type).toBe('welcome')
    expect(welcome).not.toHaveProperty('contribution')
    sink.expectTelemetry({ channel: 'degraded', scope: 'workerConnections' })
    sink.uninstall()
  })

  // The socket closed under the offer (a worker gone mid-dispatch, a replaced connection): the claim
  // goes straight back on the queue, logged as an expected blip, never an unhandled throw.
  it('releases the claim of an offer the closed socket cannot carry', async () => {
    const sink = installTelemetrySink()
    const { orchestrator, fake } = makeOrchestrator()
    fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: await sha256Hex(VALID_TOKEN) })
    const job = makeStubJob()
    fake.findQueuedJobForWorker.mockResolvedValue(job)
    fake.claimJobForWorker.mockResolvedValue(true)
    const ws = makeFakeWs()
    ws.ws.send = vi.fn((data: string | ArrayBuffer) => {
      if (typeof data === 'string' && data.includes('"offer"'))
        throw new TypeError("Can't call WebSocket send() after close().")
      ws.sent.push(typeof data === 'string' ? data : '<binary>')
    })

    await orchestrator.connect(ws.ws, 'w-1')
    await expect(
      orchestrator.handleWebSocketMessage(ws.ws, helloFrame(VALID_TOKEN)),
    ).resolves.not.toThrow()

    expect(fake.releaseClaim).toHaveBeenCalledWith(
      objectContaining({ jobId: 'job-1', workerId: 'w-1', isLost: false }),
    )
    expect(fake.setWorkerCurrentJob).toHaveBeenLastCalledWith('w-1', null)
    sink.expectTelemetry({ channel: 'transient', scope: 'workerConnections' })
    sink.uninstall()
  })

  it('sends an immediate offer after welcome when work is available', async () => {
    const { orchestrator, fake } = makeOrchestrator()
    const tokenHash = await sha256Hex(VALID_TOKEN)
    fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: tokenHash })
    const job = makeStubJob()
    fake.findQueuedJobForWorker.mockResolvedValue(job)
    fake.claimJobForWorker.mockResolvedValue(true)
    const ws = makeFakeWs()

    await orchestrator.connect(ws.ws, 'w-1')
    await orchestrator.handleWebSocketMessage(ws.ws, helloFrame(VALID_TOKEN))

    const frames = parseFrames(ws.sent)
    expect(frames.map((f) => f.type)).toEqual(['welcome', 'offer'])
    const offer = frames[1] as { claim: { jobId: string } }
    expect(offer.claim.jobId).toBe('job-1')
    expect(fake.setWorkerCurrentJob).toHaveBeenCalledWith('w-1', 'job-1')
  })

  it('retries when the CAS race is lost (claim returns false)', async () => {
    const { orchestrator, fake } = makeOrchestrator()
    const tokenHash = await sha256Hex(VALID_TOKEN)
    fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: tokenHash })
    fake.findQueuedJobForWorker
      .mockResolvedValueOnce(makeStubJob({ id: 'lost' }))
      .mockResolvedValueOnce(makeStubJob({ id: 'won' }))
      .mockResolvedValue(null)
    fake.claimJobForWorker.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    const ws = makeFakeWs()

    await orchestrator.connect(ws.ws, 'w-1')
    await orchestrator.handleWebSocketMessage(ws.ws, helloFrame(VALID_TOKEN))

    const frames = parseFrames(ws.sent)
    expect(frames.find((f) => f.type === 'offer')).toBeTruthy()
    const offer = frames.find((f) => f.type === 'offer') as { claim: { jobId: string } }
    expect(offer.claim.jobId).toBe('won')
  })

  it('rejects a hello whose ws was never registered via connect()', async () => {
    const { orchestrator } = makeOrchestrator()
    const ws = makeFakeWs()
    await orchestrator.handleWebSocketMessage(ws.ws, helloFrame('any'))
    expect(ws.closes[0]?.code).toBe(4002)
  })

  it('treats a second hello from the same workerId as a takeover and closes the old socket', async () => {
    const { orchestrator, fake } = makeOrchestrator()
    const tokenHash = await sha256Hex(VALID_TOKEN)
    fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: tokenHash })
    fake.findQueuedJobForWorker.mockResolvedValue(null)

    const wsA = makeFakeWs()
    await orchestrator.connect(wsA.ws, 'w-1')
    await orchestrator.handleWebSocketMessage(wsA.ws, helloFrame(VALID_TOKEN))

    const wsB = makeFakeWs()
    await orchestrator.connect(wsB.ws, 'w-1')
    await orchestrator.handleWebSocketMessage(wsB.ws, helloFrame(VALID_TOKEN))

    expect(wsA.closes[0]?.code).toBe(4003)
    expect(parseFrames(wsB.sent)[0]?.type).toBe('welcome')
  })
})

describe('heartbeat', () => {
  it('writes changed capabilities with the heartbeat time', async () => {
    const { orchestrator, fake } = await connected()
    await orchestrator.handleWebSocketMessage(
      activeWs(),
      heartbeatFrame(capabilities({ vramThresholdGb: 8 }), null),
    )
    expect(fake.persistHeartbeat).toHaveBeenLastCalledWith(
      'w-1',
      objectContaining({ vramThresholdGb: 8 }),
      null,
      1_000_000,
    )
  })

  it('writes nothing to D1 for a heartbeat that says what the last one said', async () => {
    const { orchestrator, fake } = await connected()
    fake.persistHeartbeat.mockClear()

    await orchestrator.handleWebSocketMessage(activeWs(), heartbeatFrame(capabilities(), null))
    await orchestrator.handleWebSocketMessage(activeWs(), heartbeatFrame(capabilities(), null))

    expect(fake.persistHeartbeat).not.toHaveBeenCalled()
  })

  it('emits a heartbeatAck after every heartbeat', async () => {
    const { orchestrator } = await connected()
    const before = parseFrames(activeWsFake().sent).length
    await orchestrator.handleWebSocketMessage(activeWs(), heartbeatFrame())
    const last = parseFrames(activeWsFake().sent).slice(before)
    expect(last.some((f) => f.type === 'heartbeatAck')).toBe(true)
  })

  it('rejects a heartbeat from an unauthenticated session', async () => {
    const { orchestrator } = makeOrchestrator()
    const ws = makeFakeWs()
    await orchestrator.connect(ws.ws, 'w-1')
    await orchestrator.handleWebSocketMessage(ws.ws, heartbeatFrame())
    expect(ws.closes[0]?.code).toBe(4002)
  })

  it('self-heals: offers a queued job when an idle worker heartbeats', async () => {
    // Simulates a job that was queued while the worker was busy but never offered (missed notify /
    // create-vs-complete race). The next idle heartbeat must pull it rather than stall forever.
    const { orchestrator, fake } = await connected()
    fake.findQueuedJobForWorker.mockResolvedValueOnce(makeStubJob({ id: 'late' }))
    fake.claimJobForWorker.mockResolvedValueOnce(true)
    const before = parseFrames(activeWsFake().sent).length
    await orchestrator.handleWebSocketMessage(activeWs(), heartbeatFrame(capabilities(), null))
    const after = parseFrames(activeWsFake().sent).slice(before)
    const offer = after.find((f) => f.type === 'offer') as { claim: { jobId: string } } | undefined
    expect(offer?.claim.jobId).toBe('late')
  })

  it('does not self-heal when the worker reports it is busy', async () => {
    const { orchestrator, fake } = await connected()
    fake.findQueuedJobForWorker.mockResolvedValue(makeStubJob({ id: 'x' }))
    fake.claimJobForWorker.mockResolvedValue(true)
    const before = parseFrames(activeWsFake().sent).length
    await orchestrator.handleWebSocketMessage(
      activeWs(),
      heartbeatFrame(capabilities(), 'busy-job'),
    )
    const offers = parseFrames(activeWsFake().sent)
      .slice(before)
      .filter((f) => f.type === 'offer')
    expect(offers).toEqual([])
  })
})

// worker-pool.md, "Stale claims": a studio restart drops sockets without a close, so the claims a
// session held stay in D1. The worker's first idle heartbeat of a session settles them.
describe('stale claims', () => {
  // A settle spares the claims of the last minute: one that was young at the first is settled later.
  it("settles the worker's stale claims while idle until every older session's is past the grace", async () => {
    let now = 1_000_000
    const { orchestrator, fake } = await connected({ now: () => now })
    const idleAt = async (after: number) => {
      now = 1_000_000 + after
      await orchestrator.handleWebSocketMessage(activeWs(), heartbeatFrame(capabilities(), null))
    }

    await idleAt(5_000)
    await idleAt(60_000)
    await idleAt(60_001)
    await idleAt(65_000)
    await idleAt(3_600_000)

    expect(fake.settleStaleClaims.mock.calls).toEqual([
      ['w-1', 1_005_000],
      ['w-1', 1_060_000],
      ['w-1', 1_060_001],
    ])
  })

  it('offers the worker a job its settle put back on the queue', async () => {
    const { orchestrator, fake } = await connected()
    fake.settleStaleClaims.mockResolvedValueOnce({
      requeued: [
        {
          jobId: 'lost',
          gameId: 'wordGames',
          model: 'qwen3-32b',
          vramGbEstimate: 0,
          kind: 'llm',
          modelSource: null,
        },
      ],
      failed: [],
    })
    fake.findQueuedJobForWorker.mockResolvedValueOnce(makeStubJob({ id: 'lost' }))
    fake.claimJobForWorker.mockResolvedValueOnce(true)
    const before = parseFrames(activeWsFake().sent).length

    await orchestrator.handleWebSocketMessage(activeWs(), heartbeatFrame(capabilities(), null))

    const offer = parseFrames(activeWsFake().sent)
      .slice(before)
      .find((frame) => frame.type === 'offer') as { claim: { jobId: string } } | undefined
    expect(offer?.claim.jobId).toBe('lost')
  })

  it('settles nothing while the worker reports a job', async () => {
    const { orchestrator, fake } = await connected()

    await orchestrator.handleWebSocketMessage(activeWs(), heartbeatFrame(capabilities(), 'busy'))

    expect(fake.settleStaleClaims).not.toHaveBeenCalled()
  })

  it('settles nothing while the session holds an offer', async () => {
    const ctx = await offered()

    await ctx.orchestrator.handleWebSocketMessage(ctx.ws.ws, heartbeatFrame(capabilities(), null))

    expect(ctx.fake.settleStaleClaims).not.toHaveBeenCalled()
  })

  it('keeps going when the settle fails, and tries again on the next idle heartbeat', async () => {
    const { orchestrator, fake } = await connected()
    fake.settleStaleClaims.mockRejectedValueOnce(new Error('D1 busy'))

    await orchestrator.handleWebSocketMessage(activeWs(), heartbeatFrame(capabilities(), null))
    await orchestrator.handleWebSocketMessage(activeWs(), heartbeatFrame(capabilities(), null))

    expect(fake.settleStaleClaims).toHaveBeenCalledTimes(2)
    expect(parseFrames(activeWsFake().sent).filter((f) => f.type === 'heartbeatAck')).toHaveLength(
      2,
    )
  })
})

// worker-pool.md, "A job in flight across a reconnect".
describe('a job in flight across a reconnect', () => {
  const HELD = { jobId: 'mesh-1', gameId: 'runs', attempts: 1, model: 'trellis2' }

  /** A worker back on a new socket, naming `mesh-1`; `given` is what the studio answers for it. */
  const backWith = async (given: typeof HELD | null) => {
    const clock = { now: 1_000_000 }
    const { orchestrator, fake } = makeOrchestrator({ now: () => clock.now })
    fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: await sha256Hex(VALID_TOKEN) })
    fake.giveClaimBack.mockResolvedValue(given)
    fake.findQueuedJobForWorker.mockResolvedValue(makeStubJob({ id: 'other' }))
    fake.claimJobForWorker.mockResolvedValue(true)
    const ws = makeFakeWs()
    await orchestrator.connect(ws.ws, 'w-1')
    await orchestrator.handleWebSocketMessage(
      ws.ws,
      helloFrame(VALID_TOKEN, capabilities(), 'mesh-1'),
    )
    return { orchestrator, fake, ws, clock }
  }
  const framesOf = (ws: ReturnType<typeof makeFakeWs>, type: string) =>
    parseFrames(ws.sent).filter((frame) => frame.type === type)

  it('gives the claim back, says so in the welcome and offers nothing', async () => {
    const { fake, ws } = await backWith(HELD)

    expect(fake.giveClaimBack).toHaveBeenCalledWith({ jobId: 'mesh-1', workerId: 'w-1' })
    expect(framesOf(ws, 'welcome')).toMatchObject([{ currentJobId: 'mesh-1' }])
    expect(framesOf(ws, 'offer')).toEqual([])
    expect(fake.persistHeartbeat).toHaveBeenCalledWith(
      'w-1',
      objectContaining({ machineName: 'rig' }),
      'mesh-1',
      1_000_000,
    )
  })

  it('takes the stage and the failure of the job it gave back, the attempts as before the drop', async () => {
    const { orchestrator, fake, ws } = await backWith(HELD)

    await orchestrator.handleWebSocketMessage(ws.ws, progressFrame('mesh-1', 'texture', 3, 3))
    await orchestrator.handleWebSocketMessage(ws.ws, failFrame('mesh-1', 'boom', true))

    expect(fake.recordJobProgress).toHaveBeenCalledWith(
      objectContaining({ jobId: 'mesh-1', gameId: 'runs', workerId: 'w-1' }),
    )
    expect(fake.failJob).toHaveBeenCalledWith(
      objectContaining({ jobId: 'mesh-1', gameId: 'runs', previousAttempts: 1 }),
    )
    expect(framesOf(ws, 'failAck')).toEqual([{ type: 'failAck', jobId: 'mesh-1' }])
    expect(ws.closes).toEqual([])
  })

  it('takes the JSON result of the job it gave back', async () => {
    const { orchestrator, fake, ws } = await backWith(HELD)

    await orchestrator.handleWebSocketMessage(ws.ws, completeJsonFrame('mesh-1', { text: 'hi' }))

    expect(fake.markJobDoneJson).toHaveBeenCalledWith(objectContaining({ jobId: 'mesh-1' }))
    expect(framesOf(ws, 'completeAck')).toEqual([{ type: 'completeAck', jobId: 'mesh-1' }])
  })

  it('counts nothing it could not give back, and still offers the busy worker nothing', async () => {
    const { orchestrator, fake, ws } = await backWith(null)

    expect(framesOf(ws, 'welcome')).toMatchObject([{ currentJobId: null }])
    expect(framesOf(ws, 'offer')).toEqual([])

    // Its run is over: the idle heartbeat brings it work again.
    await orchestrator.handleWebSocketMessage(ws.ws, heartbeatFrame(capabilities(), null))
    expect(framesOf(ws, 'offer')).toHaveLength(1)
    expect(fake.claimJobForWorker).toHaveBeenCalledTimes(1)
  })

  it('asks for no claim when the hello names no job', async () => {
    const { fake } = await connected()
    expect(fake.giveClaimBack).not.toHaveBeenCalled()
    expect(parseFrames(activeWsFake().sent)[0]).toMatchObject({ currentJobId: null })
  })

  it('releases a job it gave back once the worker is idle on two heartbeats past the grace', async () => {
    const { orchestrator, fake, ws, clock } = await backWith(HELD)
    clock.now += 61_000

    await orchestrator.handleWebSocketMessage(ws.ws, heartbeatFrame(capabilities(), null))
    await orchestrator.handleWebSocketMessage(ws.ws, heartbeatFrame(capabilities(), null))

    expect(fake.requeueJob).toHaveBeenCalledWith({
      jobId: 'mesh-1',
      gameId: 'runs',
      workerId: 'w-1',
      place: 'last',
    })
  })

  it("waits for the old session's release before it gives the claim back", async () => {
    const { orchestrator, fake, job, ws } = await offered()
    const release = Promise.withResolvers<undefined>()
    fake.releaseClaim.mockReturnValueOnce(release.promise)
    const order: string[] = []
    fake.giveClaimBack.mockImplementationOnce(async () => {
      order.push('given back')
      return { ...HELD, jobId: job.id }
    })

    const closing = orchestrator.handleWebSocketClose(ws.ws, 1006, '', false)
    const next = makeFakeWs()
    await orchestrator.connect(next.ws, 'w-1')
    const greeting = orchestrator.handleWebSocketMessage(
      next.ws,
      helloFrame(VALID_TOKEN, capabilities(), job.id),
    )
    // Long enough for a hello that does not wait to have asked for the claim.
    await vi.waitFor(() => expect(fake.loadWorkerAuth).toHaveBeenCalledTimes(2))
    order.push('released')
    release.resolve(undefined)
    await Promise.all([closing, greeting])

    expect(order).toEqual(['released', 'given back'])
    // The old socket's end leaves the new session alone.
    expect(orchestrator.liveWorkers()).toMatchObject([{ workerId: 'w-1', currentJobId: job.id }])
  })
})

describe('accept / reject', () => {
  it('records accept for the offered job (no-op visible side-effect, but no error)', async () => {
    const ctx = await offered()
    await ctx.orchestrator.handleWebSocketMessage(ctx.ws.ws, acceptFrame(ctx.job.id))
    expect(ctx.ws.closes.length).toBe(0)
  })

  it('rejects an `accept` for a different jobId as a protocol violation', async () => {
    const ctx = await offered()
    await ctx.orchestrator.handleWebSocketMessage(ctx.ws.ws, acceptFrame('not-mine'))
    expect(ctx.ws.closes[0]?.code).toBe(4002)
  })

  it('releases the claim and tries another candidate on reject', async () => {
    const ctx = await offered()
    ctx.fake.findQueuedJobForWorker.mockResolvedValue(null)
    await ctx.orchestrator.handleWebSocketMessage(
      ctx.ws.ws,
      rejectFrame(ctx.job.id, 'GPU now busy'),
    )
    expect(ctx.fake.releaseClaim).toHaveBeenCalledWith(
      objectContaining({
        jobId: ctx.job.id,
        gameId: ctx.job.gameId,
        workerId: 'w-1',
        reason: 'GPU now busy',
      }),
    )
    expect(ctx.fake.setWorkerCurrentJob).toHaveBeenLastCalledWith('w-1', null)
  })

  // A worker slow to answer an offer (88 s on PCWebber while a model loaded) heartbeats idle meanwhile,
  // so the studio releases that offer and makes the next; the old offer's reject arrives afterwards.
  it('ignores a reject of an offer it no longer holds, keeping the socket and the current offer', async () => {
    const ctx = await offered()
    await ctx.orchestrator.handleWebSocketMessage(
      ctx.ws.ws,
      rejectFrame('released-earlier', 'insufficient memory', 'insufficient_memory'),
    )
    expect(ctx.ws.closes).toEqual([])
    expect(ctx.fake.requeueJob).not.toHaveBeenCalled()
    expect(ctx.fake.releaseClaim).not.toHaveBeenCalled()
    await ctx.orchestrator.handleWebSocketMessage(ctx.ws.ws, acceptFrame(ctx.job.id))
    expect(ctx.ws.closes).toEqual([])
  })

  it('requeues (no attempt) on a structured transient code regardless of wording', async () => {
    // The worker now sends a structured `code` so the transient
    // classification no longer depends on the exact reason wording.
    const ctx = await offered()
    await ctx.orchestrator.handleWebSocketMessage(
      ctx.ws.ws,
      rejectFrame(ctx.job.id, 'reworded free-text reason', 'paused'),
    )
    expect(ctx.fake.requeueJob).toHaveBeenCalledWith({
      jobId: ctx.job.id,
      gameId: ctx.job.gameId,
      workerId: 'w-1',
      place: 'kept',
    })
    expect(ctx.fake.releaseClaim).not.toHaveBeenCalled()
  })

  it("requeues (no attempt) when the job does not fit next to the worker's loaded models", async () => {
    // studio-worker docs/runtime/model-lifecycle.md: a transient job that does not fit is refused
    // `insufficient_memory` and rejected, so another worker takes it without an attempt counted.
    const ctx = await offered()
    await ctx.orchestrator.handleWebSocketMessage(
      ctx.ws.ws,
      rejectFrame(
        ctx.job.id,
        'insufficient memory: needs 21.00 GiB, 16.39 GiB free (1.00 GiB kept in reserve)',
        'insufficient_memory',
      ),
    )
    expect(ctx.fake.requeueJob).toHaveBeenCalledWith({
      jobId: ctx.job.id,
      gameId: ctx.job.gameId,
      workerId: 'w-1',
      place: 'kept',
    })
    expect(ctx.fake.releaseClaim).not.toHaveBeenCalled()
  })

  it('keeps an offer made while a reject was still being requeued', async () => {
    // PCWebber, reconnecting on 0.4.23: an idle heartbeat began settling stale claims; meanwhile a
    // Qwen3 32B job was offered and rejected `insufficient_memory`. The heartbeat then offered the
    // next job, and the reject, finishing last, wrote back its stale session without it: the
    // worker's accept was "unknown" and the session was closed.
    const ctx = await connected()
    const settle = Promise.withResolvers<void>()
    ctx.fake.settleStaleClaims.mockReturnValueOnce(
      settle.promise.then(() => ({ requeued: [], failed: [] })),
    )
    const requeue = Promise.withResolvers<void>()
    ctx.fake.requeueJob.mockReturnValueOnce(requeue.promise)

    const heartbeat = ctx.orchestrator.handleWebSocketMessage(
      ctx.ws.ws,
      heartbeatFrame(capabilities(), null),
    )
    ctx.fake.claimJobForWorker.mockResolvedValueOnce(true)
    ctx.fake.loadJobForOffer.mockResolvedValueOnce(makeStubJob({ id: 'big' }))
    await ctx.orchestrator.notifyJobCreated({
      jobId: 'big',
      gameId: 'g',
      model: 'synthetic-image',
      vramGbEstimate: 1,
      kind: 'image',
      modelSource: null,
    })
    const reject = ctx.orchestrator.handleWebSocketMessage(
      ctx.ws.ws,
      rejectFrame('big', 'insufficient memory', 'insufficient_memory'),
    )
    ctx.fake.findQueuedJobForWorker.mockResolvedValueOnce(makeStubJob({ id: 'image' }))
    ctx.fake.claimJobForWorker.mockResolvedValueOnce(true)
    settle.resolve()
    await heartbeat
    requeue.resolve()
    await reject

    const offeredIds = () =>
      (
        parseFrames(ctx.ws.sent).filter((frame) => frame.type === 'offer') as {
          claim: { jobId: string }
        }[]
      ).map((offer) => offer.claim.jobId)
    // The heartbeat saw the slot still held by the job being rejected: no second offer raced it.
    expect(offeredIds()).toEqual(['big'])
    // The next idle heartbeat offers the next job, and the worker's accept of it stands.
    await ctx.orchestrator.handleWebSocketMessage(ctx.ws.ws, heartbeatFrame(capabilities(), null))
    expect(offeredIds()).toEqual(['big', 'image'])
    await ctx.orchestrator.handleWebSocketMessage(ctx.ws.ws, acceptFrame('image'))
    expect(ctx.ws.closes).toEqual([])
  })

  it('releases the claim on an unknown structured code', async () => {
    // Forward-compat: a code this studio does not recognise must not
    // silently become transient — fall through to the regex, and when
    // that misses too, treat it as a normal (attempt-counting) reject.
    const ctx = await offered()
    ctx.fake.findQueuedJobForWorker.mockResolvedValueOnce(null)
    await ctx.orchestrator.handleWebSocketMessage(
      ctx.ws.ws,
      rejectFrame(ctx.job.id, 'cannot serve this', 'model_unsupported'),
    )
    expect(ctx.fake.requeueJob).not.toHaveBeenCalled()
    expect(ctx.fake.releaseClaim).toHaveBeenCalled()
  })

  it('requeues (no attempt, no re-offer) on a transient busy reject', async () => {
    // A worker that is busy with another job (e.g. across a DO restart) rejects extra offers. That
    // must NOT count an attempt or spin into the next offer, or queued jobs fail when several are
    // promoted against one busy worker.
    const ctx = await offered()
    ctx.fake.findQueuedJobForWorker.mockResolvedValue(makeStubJob({ id: 'next' }))
    ctx.fake.claimJobForWorker.mockResolvedValue(true)
    const before = parseFrames(ctx.ws.sent).length
    await ctx.orchestrator.handleWebSocketMessage(
      ctx.ws.ws,
      rejectFrame(ctx.job.id, 'worker already has an in-flight job'),
    )
    expect(ctx.fake.requeueJob).toHaveBeenCalledWith({
      jobId: ctx.job.id,
      gameId: ctx.job.gameId,
      workerId: 'w-1',
      place: 'kept',
    })
    expect(ctx.fake.releaseClaim).not.toHaveBeenCalled()
    // No follow-on offer (would spin against the still-busy worker).
    const offers = parseFrames(ctx.ws.sent)
      .slice(before)
      .filter((f) => f.type === 'offer')
    expect(offers).toEqual([])
  })
})

describe('completeJson', () => {
  it('marks the job done, sets currentJob=null, sends ack, offers next', async () => {
    const ctx = await offered()
    ctx.fake.findQueuedJobForWorker.mockResolvedValueOnce(null)
    await ctx.orchestrator.handleWebSocketMessage(
      ctx.ws.ws,
      completeJsonFrame(ctx.job.id, { ok: true }, 'final prompt'),
    )
    expect(ctx.fake.markJobDoneJson).toHaveBeenCalledWith(
      objectContaining({
        jobId: ctx.job.id,
        gameId: ctx.job.gameId,
        resultJson: JSON.stringify({ ok: true }),
        prompt: 'final prompt',
      }),
    )
    expect(ctx.fake.setWorkerCurrentJob).toHaveBeenLastCalledWith('w-1', null)
    const acks = parseFrames(ctx.ws.sent).filter((f) => f.type === 'completeAck')
    expect(acks.length).toBe(1)
    expect((acks[0] as { jobId: string }).jobId).toBe(ctx.job.id)
    expect(ctx.jobEnded).toHaveBeenCalledExactlyOnceWith(ctx.job.id)
  })

  it('rejects a completeJson for a job not currently owned', async () => {
    const ctx = await offered()
    await ctx.orchestrator.handleWebSocketMessage(ctx.ws.ws, completeJsonFrame('not-mine', {}))
    expect(ctx.ws.closes[0]?.code).toBe(4002)
  })

  it('rejects a completeJson before any offer has been made', async () => {
    const ctx = await connected()
    await ctx.orchestrator.handleWebSocketMessage(activeWs(), completeJsonFrame('whatever', {}))
    expect(activeWsFake().closes[0]?.code).toBe(4002)
  })
})

describe('fail', () => {
  it('routes a retryable failure into failJob and notifies the next candidate (none)', async () => {
    const ctx = await offered()
    ctx.fake.findQueuedJobForWorker.mockResolvedValueOnce(null)
    await ctx.orchestrator.handleWebSocketMessage(ctx.ws.ws, failFrame(ctx.job.id, 'oom', true))
    expect(ctx.fake.failJob).toHaveBeenCalledWith(
      objectContaining({
        jobId: ctx.job.id,
        gameId: ctx.job.gameId,
        error: 'oom',
        retryable: true,
        previousAttempts: ctx.job.attempts,
        maxAttempts: 3,
      }),
    )
    expect(ctx.jobEnded).toHaveBeenCalledExactlyOnceWith(ctx.job.id)
    const acks = parseFrames(ctx.ws.sent).filter((f) => f.type === 'failAck')
    expect(acks.length).toBe(1)
  })

  // worker-pool.md, "Another try, another worker".
  it('leaves the job to another worker that could take it, which then gets it', async () => {
    const ctx = await offered()
    const retried = {
      ...ctx.job,
      kind: 'image',
      attempts: 1,
      failedOn: JSON.stringify({ 'w-1': ctx.now() }),
    }
    ctx.fake.findQueuedJobForWorker.mockResolvedValueOnce(null)
    const other = makeFakeWs()
    await ctx.orchestrator.connect(other.ws, 'w-2')
    await ctx.orchestrator.handleWebSocketMessage(other.ws, helloFrame(VALID_TOKEN))
    ctx.fake.claimJobForWorker.mockResolvedValue(true)
    ctx.fake.findQueuedJobForWorker.mockImplementation(
      async (_capabilities, _refused, isLeft: (job: typeof retried) => boolean) =>
        isLeft(retried) ? null : retried,
    )

    await ctx.orchestrator.handleWebSocketMessage(ctx.ws.ws, failFrame(ctx.job.id, 'no uv', true))
    await ctx.orchestrator.handleWebSocketMessage(ctx.ws.ws, heartbeatFrame(capabilities(), null))
    const offersTo = (socket: { sent: string[] }) =>
      parseFrames(socket.sent).filter((frame) => frame.type === 'offer').length
    expect(offersTo(ctx.ws)).toBe(1)

    await ctx.orchestrator.handleWebSocketMessage(other.ws, heartbeatFrame(capabilities(), null))
    expect(offersTo(other)).toBe(1)
  })

  it('rejects a fail for a different jobId as a protocol violation', async () => {
    const ctx = await offered()
    await ctx.orchestrator.handleWebSocketMessage(ctx.ws.ws, failFrame('not-mine', 'e', false))
    expect(ctx.ws.closes[0]?.code).toBe(4002)
  })
})

// worker-pool.md, "Stage progress".
describe('progress', () => {
  it('keeps the stage of the job the worker holds and tells the pages', async () => {
    const ctx = await offered()

    await ctx.orchestrator.handleWebSocketMessage(
      ctx.ws.ws,
      progressFrame(ctx.job.id, 'refine', 2, 3),
    )

    expect(ctx.fake.recordJobProgress).toHaveBeenCalledWith({
      jobId: ctx.job.id,
      gameId: ctx.job.gameId,
      workerId: 'w-1',
      progressJson: stringContaining('"stage":"refine","step":2,"steps":3,"at":"'),
    })
    expect(ctx.ws.closes).toEqual([])
  })

  it('ignores a stage of a job the worker does not hold, and keeps the socket', async () => {
    const ctx = await offered()

    await ctx.orchestrator.handleWebSocketMessage(
      ctx.ws.ws,
      progressFrame('not-mine', 'refine', 2, 3),
    )

    expect(ctx.fake.recordJobProgress).not.toHaveBeenCalled()
    expect(ctx.ws.closes).toEqual([])
  })

  it('ignores a stage the job row no longer takes: the studio took the job back', async () => {
    const ctx = await offered()
    ctx.fake.recordJobProgress.mockResolvedValueOnce(false)

    await ctx.orchestrator.handleWebSocketMessage(
      ctx.ws.ws,
      progressFrame(ctx.job.id, 'shape', 1, 3),
    )

    expect(ctx.ws.closes).toEqual([])
  })

  it('closes on a malformed stage, as on any malformed frame', async () => {
    const ctx = await offered()

    await ctx.orchestrator.handleWebSocketMessage(
      ctx.ws.ws,
      progressFrame(ctx.job.id, 'refine', 4, 3),
    )

    expect(ctx.ws.closes[0]?.code).toBe(4002)
    expect(ctx.fake.recordJobProgress).not.toHaveBeenCalled()
  })
})

describe('logBatch', () => {
  it('forwards entries to the repository', async () => {
    const ctx = await connected()
    const entries = [
      { ts: '2026-05-25T12:00:00Z', level: 'info' as const, category: 'engine', message: 'hi' },
    ]
    await ctx.orchestrator.handleWebSocketMessage(activeWs(), logBatchFrame(entries))
    expect(ctx.fake.ingestLogs).toHaveBeenCalledWith('w-1', entries)
  })

  it('rejects a logBatch from an unauthenticated session', async () => {
    const { orchestrator } = makeOrchestrator()
    const ws = makeFakeWs()
    await orchestrator.connect(ws.ws, 'w-1')
    await orchestrator.handleWebSocketMessage(ws.ws, logBatchFrame([]))
    expect(ws.closes[0]?.code).toBe(4002)
  })
})

describe('readyForMore', () => {
  it('tries to dispatch a new offer (none available → no offer frame)', async () => {
    const ctx = await connected()
    ctx.fake.findQueuedJobForWorker.mockResolvedValueOnce(null)
    const before = parseFrames(activeWsFake().sent).length
    await ctx.orchestrator.handleWebSocketMessage(activeWs(), readyForMoreFrame())
    const after = parseFrames(activeWsFake().sent).slice(before)
    expect(after.filter((f) => f.type === 'offer').length).toBe(0)
  })

  it('dispatches an offer when work is available', async () => {
    const ctx = await connected()
    const job = makeStubJob({ id: 'next' })
    ctx.fake.findQueuedJobForWorker.mockResolvedValueOnce(job)
    ctx.fake.claimJobForWorker.mockResolvedValueOnce(true)
    await ctx.orchestrator.handleWebSocketMessage(activeWs(), readyForMoreFrame())
    const offer = parseFrames(activeWsFake().sent).find((f) => f.type === 'offer') as {
      claim: { jobId: string }
    }
    expect(offer.claim.jobId).toBe('next')
  })
})

describe('protocol failures', () => {
  it('emits protocol_violation on malformed JSON', async () => {
    const ctx = await connected()
    await ctx.orchestrator.handleWebSocketMessage(activeWs(), '{not-json')
    expect(activeWsFake().closes[0]?.code).toBe(4002)
  })

  it('emits protocol_violation on unknown type', async () => {
    const ctx = await connected()
    await ctx.orchestrator.handleWebSocketMessage(activeWs(), JSON.stringify({ type: 'mystery' }))
    expect(activeWsFake().closes[0]?.code).toBe(4002)
  })

  it('rejects a binary frame', async () => {
    const ctx = await connected()
    await ctx.orchestrator.handleWebSocketMessage(activeWs(), new ArrayBuffer(4))
    expect(activeWsFake().closes[0]?.code).toBe(4002)
    expect(ctx.ws.closes[0]?.code).toBe(4002)
  })
})

describe('defaults', () => {
  it('uses Date.now + default thresholds when no overrides given', () => {
    const state = makeFakeDoState()
    const fakeRepository = makeFakeRepository()
    // Construct without clock / staleHeartbeatMs / maxAttempts.
    const o = new WorkerConnectionsOrchestrator({
      state: state.state,
      env: {} as never,
      repository: fakeRepository.repo,
    })
    expect(o).toBeDefined()
  })
})

describe('handleWebSocketClose', () => {
  it('removes the session and does not touch jobs when idle', async () => {
    const ctx = await connected()
    await ctx.orchestrator.handleWebSocketClose(activeWs(), 1000, 'bye', true)
    expect(ctx.fake.releaseClaim).not.toHaveBeenCalled()
  })

  it('releases the claim (retryable) when a job was in flight', async () => {
    const ctx = await offered()
    await ctx.orchestrator.handleWebSocketClose(ctx.ws.ws, 1006, 'gone', false)
    expect(ctx.fake.releaseClaim).toHaveBeenCalledWith(
      objectContaining({
        jobId: ctx.job.id,
        gameId: ctx.job.gameId,
        workerId: 'w-1',
        previousAttempts: ctx.job.attempts,
        isLost: true,
      }),
    )
  })

  it('counts no loss when the worker said goodbye', async () => {
    const ctx = await offered()
    await ctx.orchestrator.handleWebSocketClose(ctx.ws.ws, 1000, 'session ended', true)
    expect(ctx.fake.releaseClaim).toHaveBeenCalledWith(objectContaining({ isLost: false }))
  })

  it('ignores a close for an unknown ws (idempotent)', async () => {
    const { orchestrator } = makeOrchestrator()
    const ghost = makeFakeWs()
    await orchestrator.handleWebSocketClose(ghost.ws, 1000, 'who?', true)
  })

  it('falls back to a default reason when close reason is empty', async () => {
    const ctx = await offered()
    await ctx.orchestrator.handleWebSocketClose(ctx.ws.ws, 1006, '', false)
    expect(ctx.fake.releaseClaim).toHaveBeenCalledWith(
      objectContaining({ reason: 'worker disconnected' }),
    )
  })
})

describe('no-fallback policy on the offer', () => {
  it('marks the job failed when the row has no task JSON', async () => {
    const ctx = await connected()
    ctx.fake.claimJobForWorker.mockResolvedValueOnce(true)
    // loadJobForOffer returns a row whose `task` column is NULL.
    ctx.fake.loadJobForOffer.mockResolvedValueOnce({
      ...makeStubJob({ id: 'j' }),
      task: null,
    })
    await ctx.orchestrator.notifyJobCreated({
      jobId: 'j',
      gameId: 'g',
      model: 'synthetic-image',
      vramGbEstimate: 1,
      kind: 'image',
      modelSource: null,
    })
    expect(parseFrames(activeWsFake().sent).filter((f) => f.type === 'offer')).toEqual([])
    expect(ctx.fake.failJob).toHaveBeenCalledWith(
      objectContaining({
        jobId: 'j',
        retryable: false,
        error: stringMatching(/missing task/),
      }),
    )
  })

  it('fails a task this build cannot read as retryable, saying why (a rollout may be under way)', async () => {
    const ctx = await connected()
    ctx.fake.claimJobForWorker.mockResolvedValueOnce(true)
    ctx.fake.loadJobForOffer.mockResolvedValueOnce({
      ...makeStubJob({ id: 'j' }),
      task: JSON.stringify({ kind: 'music', caption: 'jazz', ext: 'ogg' }),
    })
    await ctx.orchestrator.notifyJobCreated({
      jobId: 'j',
      gameId: 'g',
      model: 'synthetic-image',
      vramGbEstimate: 1,
      kind: 'image',
      modelSource: null,
    })
    expect(parseFrames(activeWsFake().sent).filter((f) => f.type === 'offer')).toEqual([])
    expect(ctx.fake.failJob).toHaveBeenCalledWith(
      objectContaining({
        jobId: 'j',
        retryable: true,
        error: stringMatching(
          /cannot offer: this build cannot read the task \(.+\); another try may/,
        ),
      }),
    )
  })

  it('marks the job failed when the row has no modelSource JSON', async () => {
    const ctx = await connected()
    ctx.fake.claimJobForWorker.mockResolvedValueOnce(true)
    ctx.fake.loadJobForOffer.mockResolvedValueOnce({
      ...makeStubJob({ id: 'j' }),
      modelSource: null,
    })
    await ctx.orchestrator.notifyJobCreated({
      jobId: 'j',
      gameId: 'g',
      model: 'synthetic-image',
      vramGbEstimate: 1,
      kind: 'image',
      modelSource: null,
    })
    expect(parseFrames(activeWsFake().sent).filter((f) => f.type === 'offer')).toEqual([])
    expect(ctx.fake.failJob).toHaveBeenCalledWith(
      objectContaining({
        jobId: 'j',
        retryable: false,
        error: stringMatching(/missing modelSource/),
      }),
    )
  })

  it('rolls the reservation back when the row vanishes between CAS and load', async () => {
    const ctx = await connected()
    ctx.fake.claimJobForWorker.mockResolvedValueOnce(true)
    ctx.fake.loadJobForOffer.mockResolvedValueOnce(null)
    await ctx.orchestrator.notifyJobCreated({
      jobId: 'j',
      gameId: 'g',
      model: 'synthetic-image',
      vramGbEstimate: 1,
      kind: 'image',
      modelSource: null,
    })
    expect(parseFrames(activeWsFake().sent).filter((f) => f.type === 'offer')).toEqual([])
    expect(ctx.fake.failJob).not.toHaveBeenCalled()
  })
})

describe('completeJson default prompt', () => {
  it('passes prompt=null when the worker omitted prompt', async () => {
    const ctx = await offered()
    ctx.fake.findQueuedJobForWorker.mockResolvedValueOnce(null)
    await ctx.orchestrator.handleWebSocketMessage(
      ctx.ws.ws,
      completeJsonFrame(ctx.job.id, { ok: true }),
    )
    expect(ctx.fake.markJobDoneJson).toHaveBeenCalledWith(objectContaining({ prompt: null }))
  })
})

describe('handleAlarm', () => {
  it('closes sessions whose lastHeartbeat is older than staleHeartbeatMs', async () => {
    let now = 1_000_000
    const { orchestrator, state, fake } = makeOrchestrator({ now: () => now })
    const tokenHash = await sha256Hex(VALID_TOKEN)
    fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: tokenHash })
    fake.findQueuedJobForWorker.mockResolvedValue(null)
    const ws = makeFakeWs()
    state.sockets.push(ws.ws)

    await orchestrator.connect(ws.ws, 'w-1')
    await orchestrator.handleWebSocketMessage(ws.ws, helloFrame(VALID_TOKEN))

    now += 60_000 // 60s later → stale
    await orchestrator.handleAlarm()
    expect(ws.closes.length).toBe(1)
  })

  it('releases the job a stale session was holding', async () => {
    let now = 1_000_000
    const ctx = await offered({ now: () => now })

    now += 60_000
    await ctx.orchestrator.handleAlarm()
    // The runtime reports the close after the sweep dropped the session; it must not be needed.
    await ctx.orchestrator.handleWebSocketClose(ctx.ws.ws, 1011, 'heartbeat timeout', true)

    expect(ctx.fake.releaseClaim).toHaveBeenCalledTimes(1)
    expect(ctx.fake.releaseClaim).toHaveBeenCalledWith(
      objectContaining({
        jobId: ctx.job.id,
        workerId: 'w-1',
        reason: 'heartbeat timeout',
        isLost: true,
      }),
    )
    expect(ctx.fake.setWorkerCurrentJob).toHaveBeenLastCalledWith('w-1', null)
  })

  it('keeps fresh sessions alive', async () => {
    let now = 1_000_000
    const { orchestrator, state, fake } = makeOrchestrator({ now: () => now })
    const tokenHash = await sha256Hex(VALID_TOKEN)
    fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: tokenHash })
    fake.findQueuedJobForWorker.mockResolvedValue(null)
    const ws = makeFakeWs()
    state.sockets.push(ws.ws)
    await orchestrator.connect(ws.ws, 'w-1')
    await orchestrator.handleWebSocketMessage(ws.ws, helloFrame(VALID_TOKEN))

    now += 5_000
    await orchestrator.handleAlarm()
    expect(ws.closes.length).toBe(0)
  })

  // worker-pool.md#liveness: the alarm is the sweep deadline of the sessions that remain.
  it('sets the next deadline while a fresh session remains', async () => {
    let now = 1_000_000
    const { orchestrator, state, fake } = makeOrchestrator({ now: () => now })
    fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: await sha256Hex(VALID_TOKEN) })
    fake.findQueuedJobForWorker.mockResolvedValue(null)
    const ws = makeFakeWs()
    state.sockets.push(ws.ws)
    await orchestrator.connect(ws.ws, 'w-1')
    await orchestrator.handleWebSocketMessage(ws.ws, helloFrame(VALID_TOKEN))
    state.spy.setAlarm.mockClear()

    now += 5_000
    await orchestrator.handleAlarm()

    expect(state.spy.setAlarm).toHaveBeenCalledWith(1_000_000 + 30_000 + 1)
  })

  // worker-pool.md#liveness: what a silent worker was last heard at is written once, as it goes idle.
  it('writes when a worker that went quiet was last heard, once', async () => {
    let now = 1_000_000
    const { orchestrator, fake } = await connected({ now: () => now })

    now += 5_000
    await orchestrator.handleAlarm()
    expect(fake.persistLastSeen).not.toHaveBeenCalled()

    now += 15_000
    await orchestrator.handleAlarm()
    now += 1_000
    await orchestrator.handleAlarm()
    expect(fake.persistLastSeen).toHaveBeenCalledExactlyOnceWith('w-1', 1_000_000)
  })
})

describe('notifyJobCompleted', () => {
  const completedBy = (workerId: string) => ({ workerId, jobId: 'job-1', gameId: 'adhoc' })

  it('offers the next job to the named worker if work is available', async () => {
    const ctx = await connected()
    const job = makeStubJob({ id: 'next' })
    ctx.fake.findQueuedJobForWorker.mockResolvedValueOnce(job)
    ctx.fake.claimJobForWorker.mockResolvedValueOnce(true)
    await ctx.orchestrator.notifyJobCompleted(completedBy('w-1'))
    const offers = parseFrames(activeWsFake().sent).filter((f) => f.type === 'offer')
    expect(offers.length).toBe(1)
  })

  it('no-ops when the worker is unknown', async () => {
    const { orchestrator } = makeOrchestrator()
    await orchestrator.notifyJobCompleted(completedBy('ghost'))
    // No throw, no error frame — silent no-op.
  })

  it('no-ops when the worker is connected but not authenticated', async () => {
    const { orchestrator } = makeOrchestrator()
    const ws = makeFakeWs()
    await orchestrator.connect(ws.ws, 'w-1')
    await orchestrator.notifyJobCompleted(completedBy('w-1'))
    expect(parseFrames(ws.sent).length).toBe(0)
  })
})

describe('notifyJobCreated', () => {
  it('picks an idle worker and offers them the job', async () => {
    const ctx = await connected()
    ctx.fake.claimJobForWorker.mockResolvedValueOnce(true)
    await ctx.orchestrator.notifyJobCreated({
      jobId: 'job-3',
      gameId: 'g',
      model: 'synthetic',
      vramGbEstimate: 4,
      kind: 'image',
      modelSource: null,
    })
    const offers = parseFrames(activeWsFake().sent).filter((f) => f.type === 'offer')
    expect(offers.length).toBe(1)
    const offer = offers[0] as { claim: { jobId: string } }
    expect(offer.claim.jobId).toBe('job-3')
  })

  it('exits cleanly when no worker fits', async () => {
    const ctx = await connected()
    await ctx.orchestrator.notifyJobCreated({
      jobId: 'job-3',
      gameId: 'g',
      model: 'flux',
      vramGbEstimate: 999,
      kind: 'image',
      modelSource: null,
    })
    const offers = parseFrames(activeWsFake().sent).filter((f) => f.type === 'offer')
    expect(offers.length).toBe(0)
  })

  it('offers nothing to a paused worker', async () => {
    const ctx = await connected()
    await ctx.orchestrator.setWorkerPaused('w-1', true)
    ctx.fake.claimJobForWorker.mockResolvedValue(true)
    await ctx.orchestrator.notifyJobCreated({
      jobId: 'job-paused',
      gameId: 'g',
      model: 'synthetic',
      vramGbEstimate: 4,
      kind: 'image',
      modelSource: null,
    })
    const offers = parseFrames(activeWsFake().sent).filter((f) => f.type === 'offer')
    expect(offers.length).toBe(0)
    expect(ctx.fake.claimJobForWorker).not.toHaveBeenCalled()
  })

  it('returns when no eligible workers are connected', async () => {
    const { orchestrator } = makeOrchestrator()
    await orchestrator.notifyJobCreated({
      jobId: 'j',
      gameId: 'g',
      model: 'synthetic',
      vramGbEstimate: 1,
      kind: 'image',
      modelSource: null,
    })
    // No throw, no frame written anywhere.
  })

  it('only offers one job per worker even when 3 notifyJobCreated calls land concurrently', async () => {
    // Reproduces the race that fell out of the first dev-run smoke test:
    // three /jobs/promote rows fire notifyJobCreated in rapid succession,
    // all three see the same idle worker before any CAS yields, all three
    // win their CAS (different rows!), and all three offer the same
    // worker different jobs.  Reserving the in-memory slot before
    // yielding fixes it.
    const ctx = await connected()
    ctx.fake.claimJobForWorker.mockResolvedValue(true)
    await Promise.all([
      ctx.orchestrator.notifyJobCreated({
        jobId: 'job-a',
        gameId: 'g',
        model: 'synthetic',
        vramGbEstimate: 4,
        kind: 'image',
        modelSource: null,
      }),
      ctx.orchestrator.notifyJobCreated({
        jobId: 'job-b',
        gameId: 'g',
        model: 'synthetic',
        vramGbEstimate: 4,
        kind: 'image',
        modelSource: null,
      }),
      ctx.orchestrator.notifyJobCreated({
        jobId: 'job-c',
        gameId: 'g',
        model: 'synthetic',
        vramGbEstimate: 4,
        kind: 'image',
        modelSource: null,
      }),
    ])
    const offers = parseFrames(activeWsFake().sent).filter((f) => f.type === 'offer')
    expect(offers.length).toBe(1)
  })

  it('takes turns across idle workers when jobs arrive one at a time (#1458 timeline)', async () => {
    let clock = 1_000_000
    const ctx = makeOrchestrator({ now: () => clock })
    const tokenHash = await sha256Hex(VALID_TOKEN)
    ctx.fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: tokenHash })
    ctx.fake.findQueuedJobForWorker.mockResolvedValue(null)
    ctx.fake.claimJobForWorker.mockResolvedValue(true)
    const sockets = new Map<string, ReturnType<typeof makeFakeWs>>()
    for (const id of ['w-1', 'w-2', 'w-3']) {
      const ws = makeFakeWs()
      sockets.set(id, ws)
      await ctx.orchestrator.connect(ws.ws, id)
      await ctx.orchestrator.handleWebSocketMessage(ws.ws, helloFrame(VALID_TOKEN))
      clock += 10
    }
    const offeredTo = (jobId: string) =>
      [...sockets].find(([, ws]) =>
        parseFrames(ws.sent).some(
          (frame) =>
            frame.type === 'offer' &&
            (frame as { claim?: { jobId?: string } }).claim?.jobId === jobId,
        ),
      )?.[0]

    const order: Array<string | undefined> = []
    for (const jobId of ['job-a', 'job-b', 'job-c', 'job-d']) {
      clock += 1_000
      await ctx.orchestrator.notifyJobCreated({
        jobId,
        gameId: 'g',
        model: 'synthetic',
        vramGbEstimate: 4,
        kind: 'image',
        modelSource: null,
      })
      const worker = offeredTo(jobId)
      order.push(worker)
      // The batch waits for each image before submitting the next.
      await ctx.orchestrator.handleWebSocketMessage(sockets.get(worker!)!.ws, acceptFrame(jobId))
      await ctx.orchestrator.handleWebSocketMessage(
        sockets.get(worker!)!.ws,
        completeJsonFrame(jobId, { ok: true }),
      )
    }

    expect(order).toEqual(['w-1', 'w-2', 'w-3', 'w-1'])
  })

  it('falls through to the next worker when CAS loses the race', async () => {
    // Two connected workers — the first one is offered but loses the CAS.
    const ctx = await connected()
    const wsB = makeFakeWs()
    await ctx.orchestrator.connect(wsB.ws, 'w-2')
    await ctx.orchestrator.handleWebSocketMessage(wsB.ws, helloFrame(VALID_TOKEN))

    ctx.fake.claimJobForWorker.mockResolvedValueOnce(false).mockResolvedValueOnce(true)

    await ctx.orchestrator.notifyJobCreated({
      jobId: 'job-3',
      gameId: 'g',
      model: 'synthetic',
      vramGbEstimate: 4,
      kind: 'image',
      modelSource: null,
    })

    // One of the two workers received an offer.
    const offered =
      parseFrames(activeWsFake().sent).filter((f) => f.type === 'offer').length +
      parseFrames(wsB.sent).filter((f) => f.type === 'offer').length
    expect(offered).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// Setup helpers — connected() + offered() create commonly-used baselines.
// ---------------------------------------------------------------------------

let activeContext: Awaited<ReturnType<typeof connected>> | null = null

beforeEach(() => {
  activeContext = null
})

function activeWs(): WebSocket {
  if (!activeContext) throw new Error('call connected()/offered() first')
  return activeContext.ws.ws
}

function activeWsFake() {
  if (!activeContext) throw new Error('call connected()/offered() first')
  return activeContext.ws
}

/** A single worker, authenticated, no job in flight. */
async function connected(options: Parameters<typeof makeOrchestrator>[0] = {}) {
  const ctx = makeOrchestrator(options)
  const tokenHash = await sha256Hex(VALID_TOKEN)
  ctx.fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: tokenHash })
  ctx.fake.findQueuedJobForWorker.mockResolvedValue(null)
  const ws = makeFakeWs()
  await ctx.orchestrator.connect(ws.ws, 'w-1')
  await ctx.orchestrator.handleWebSocketMessage(ws.ws, helloFrame(VALID_TOKEN))
  const value = { ...ctx, ws }
  activeContext = value
  return value
}

/** A single worker mid-offer. */
async function offered(options: Parameters<typeof makeOrchestrator>[0] = {}) {
  const ctx = makeOrchestrator(options)
  const tokenHash = await sha256Hex(VALID_TOKEN)
  ctx.fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: tokenHash })
  const job = makeStubJob()
  ctx.fake.findQueuedJobForWorker.mockResolvedValueOnce(job)
  ctx.fake.claimJobForWorker.mockResolvedValueOnce(true)
  const ws = makeFakeWs()
  await ctx.orchestrator.connect(ws.ws, 'w-1')
  await ctx.orchestrator.handleWebSocketMessage(ws.ws, helloFrame(VALID_TOKEN))
  await ctx.orchestrator.handleWebSocketMessage(ws.ws, acceptFrame(job.id))
  const value = {
    ...ctx,
    ws,
    job,
    expectedCurrentJob: currentJobOf(job),
  }
  activeContext = value as unknown as Awaited<ReturnType<typeof connected>>
  return value
}

describe('a slot the worker no longer holds', () => {
  async function connectedAt(clock: { now: number }) {
    const ctx = makeOrchestrator({ now: () => clock.now })
    ctx.fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: await sha256Hex(VALID_TOKEN) })
    ctx.fake.findQueuedJobForWorker.mockResolvedValue(null)
    const ws = makeFakeWs()
    await ctx.orchestrator.connect(ws.ws, 'w-1')
    await ctx.orchestrator.handleWebSocketMessage(ws.ws, helloFrame(VALID_TOKEN))
    activeContext = { ...ctx, ws }
    return { ...ctx, ws }
  }

  const offerIds = (ws: ReturnType<typeof makeFakeWs>) =>
    (
      parseFrames(ws.sent).filter((frame) => frame.type === 'offer') as {
        claim: { jobId: string }
      }[]
    ).map((offer) => offer.claim.jobId)

  it('stays free when a heartbeat persisting its state races the reject that freed it', async () => {
    // PCWebber, 22:26Z: an idle heartbeat captured the session while the 32B job was on offer, and
    // wrote that copy back after its D1 write, over the reject that had freed the slot. Nothing was
    // offered to the worker again.
    const clock = { now: 1_000_000 }
    const ctx = await connectedAt(clock)
    ctx.fake.claimJobForWorker.mockResolvedValueOnce(true)
    await ctx.orchestrator.notifyJobCreated({
      jobId: 'big',
      gameId: 'g',
      model: 'synthetic-image',
      vramGbEstimate: 1,
      kind: 'image',
      modelSource: null,
    })
    const persisted = Promise.withResolvers<undefined>()
    ctx.fake.persistHeartbeat.mockReturnValueOnce(persisted.promise)
    const heartbeat = ctx.orchestrator.handleWebSocketMessage(
      ctx.ws.ws,
      heartbeatFrame(capabilities({ vramThresholdGb: 9 }), null),
    )
    await ctx.orchestrator.handleWebSocketMessage(
      ctx.ws.ws,
      rejectFrame('big', 'insufficient memory', 'insufficient_memory'),
    )
    persisted.resolve(undefined)
    await heartbeat

    ctx.fake.findQueuedJobForWorker.mockResolvedValueOnce(makeStubJob({ id: 'next' }))
    ctx.fake.claimJobForWorker.mockResolvedValueOnce(true)
    clock.now += 1_000
    await ctx.orchestrator.handleWebSocketMessage(ctx.ws.ws, heartbeatFrame(capabilities(), null))
    expect(offerIds(ctx.ws)).toEqual(['big', 'next'])
  })

  it('is released when the worker reports idle twice for an offer older than a minute', async () => {
    const clock = { now: 1_000_000 }
    const ctx = await connectedAt(clock)
    ctx.fake.claimJobForWorker.mockResolvedValueOnce(true)
    await ctx.orchestrator.notifyJobCreated({
      jobId: 'lost',
      gameId: 'g',
      model: 'synthetic-image',
      vramGbEstimate: 1,
      kind: 'image',
      modelSource: null,
    })
    const idle = () =>
      ctx.orchestrator.handleWebSocketMessage(ctx.ws.ws, heartbeatFrame(capabilities(), null))

    // Within the minute an idle heartbeat may simply predate the offer: nothing is released.
    clock.now += 30_000
    await idle()
    await idle()
    expect(ctx.fake.requeueJob).not.toHaveBeenCalled()

    // Past it, one idle heartbeat is not enough; the second releases the slot, with no attempt
    // counted (the worker never ran it), and the next job is offered.
    clock.now += 31_000
    await idle()
    expect(ctx.fake.requeueJob).not.toHaveBeenCalled()
    ctx.fake.findQueuedJobForWorker.mockResolvedValueOnce(makeStubJob({ id: 'next' }))
    ctx.fake.claimJobForWorker.mockResolvedValueOnce(true)
    clock.now += 1_000
    await idle()
    expect(ctx.fake.requeueJob).toHaveBeenCalledWith(objectContaining({ jobId: 'lost' }))
    expect(ctx.fake.releaseClaim).not.toHaveBeenCalled()
    expect(offerIds(ctx.ws)).toEqual(['lost', 'next'])
  })

  it('is kept while the worker reports the job it holds', async () => {
    const clock = { now: 1_000_000 }
    const ctx = await connectedAt(clock)
    ctx.fake.claimJobForWorker.mockResolvedValueOnce(true)
    await ctx.orchestrator.notifyJobCreated({
      jobId: 'long',
      gameId: 'g',
      model: 'synthetic-image',
      vramGbEstimate: 1,
      kind: 'image',
      modelSource: null,
    })
    await ctx.orchestrator.handleWebSocketMessage(ctx.ws.ws, acceptFrame('long'))
    for (const _ of [1, 2, 3]) {
      clock.now += 60_000
      await ctx.orchestrator.handleWebSocketMessage(
        ctx.ws.ws,
        heartbeatFrame(capabilities(), 'long'),
      )
    }
    expect(ctx.fake.requeueJob).not.toHaveBeenCalled()
  })
})

// worker-pool.md, "Outcomes": `model_switched_off` requeues with no attempt, and the worker is
// offered no job of that model until it announces anew, reconnects or the refusal ages out.
describe('a model the worker has not switched on', () => {
  const SOUND = 'stable-audio-3-small-sfx'
  const soundCapabilities = (models: readonly string[] = ['synthetic']) =>
    capabilities({
      taskKinds: ['image', 'sound'],
      modelEngines: ['synthetic', 'sa3-cpp'],
      supportedModels: [...models],
    })

  async function refusedAt(clock: { now: number }) {
    const ctx = makeOrchestrator({ now: () => clock.now })
    ctx.fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: await sha256Hex(VALID_TOKEN) })
    const job = makeStubJob({ id: 'sound-1', model: SOUND })
    ctx.fake.findQueuedJobForWorker.mockResolvedValueOnce(job).mockResolvedValue(null)
    ctx.fake.claimJobForWorker.mockResolvedValueOnce(true)
    const ws = makeFakeWs()
    await ctx.orchestrator.connect(ws.ws, 'w-1')
    await ctx.orchestrator.handleWebSocketMessage(
      ws.ws,
      helloFrame(VALID_TOKEN, soundCapabilities()),
    )
    await ctx.orchestrator.handleWebSocketMessage(
      ws.ws,
      rejectFrame(job.id, `model ${SOUND} is switched off`, 'model_switched_off'),
    )
    activeContext = { ...ctx, ws }
    return { ...ctx, ws, job }
  }

  const lastRefused = (ctx: Awaited<ReturnType<typeof refusedAt>>): unknown =>
    ctx.fake.findQueuedJobForWorker.mock.lastCall?.[1] as unknown

  it('requeues the job without counting an attempt', async () => {
    const ctx = await refusedAt({ now: 1_000_000 })

    expect(ctx.fake.requeueJob).toHaveBeenCalledWith({
      jobId: 'sound-1',
      gameId: ctx.job.gameId,
      workerId: 'w-1',
      place: 'kept',
    })
    expect(ctx.fake.releaseClaim).not.toHaveBeenCalled()
  })

  it('offers that worker no job of the model on its next idle heartbeat', async () => {
    const ctx = await refusedAt({ now: 1_000_000 })

    await ctx.orchestrator.handleWebSocketMessage(
      ctx.ws.ws,
      heartbeatFrame(soundCapabilities(), null),
    )

    expect(lastRefused(ctx)).toEqual({ notNow: [SOUND], last: [], first: null })
  })

  it('does not dispatch a new job of the model to that worker', async () => {
    const ctx = await refusedAt({ now: 1_000_000 })
    ctx.fake.claimJobForWorker.mockClear()

    await ctx.orchestrator.notifyJobCreated({
      jobId: 'sound-2',
      gameId: 'g',
      model: SOUND,
      vramGbEstimate: 1,
      kind: 'sound',
      modelSource: null,
    })

    expect(ctx.fake.claimJobForWorker).not.toHaveBeenCalled()
  })

  it('forgets the refusal once the worker announces the model switched on', async () => {
    const ctx = await refusedAt({ now: 1_000_000 })

    await ctx.orchestrator.handleWebSocketMessage(
      ctx.ws.ws,
      heartbeatFrame(soundCapabilities(['synthetic', SOUND]), null),
    )

    expect(lastRefused(ctx)).toEqual({ notNow: [], last: [], first: null })
  })

  it('keeps the refusal through a heartbeat that announces nothing new', async () => {
    const ctx = await refusedAt({ now: 1_000_000 })

    await ctx.orchestrator.handleWebSocketMessage(
      ctx.ws.ws,
      heartbeatFrame({ ...soundCapabilities(), userPresence: 'idle' }, null),
    )

    expect(ctx.ws.getAttachment()?.refusedModels).toEqual({ [SOUND]: 1_000_000 })
  })

  it('forgets the refusal after ten minutes', async () => {
    const clock = { now: 1_000_000 }
    const ctx = await refusedAt(clock)
    clock.now += 10 * 60_000

    await ctx.orchestrator.handleWebSocketMessage(
      ctx.ws.ws,
      heartbeatFrame(soundCapabilities(), null),
    )

    expect(lastRefused(ctx)).toEqual({ notNow: [], last: [], first: null })
  })

  it('logs the refusal with its model', async () => {
    const sink = installTelemetrySink()

    await refusedAt({ now: 1_000_000 })

    sink.expectTelemetry({
      channel: 'trace',
      scope: 'workerConnections',
      message: 'worker refused a switched-off model',
      fieldsContaining: { jobId: 'sound-1', model: SOUND },
    })
    sink.uninstall()
  })
})

// worker-pool.md, "A worker whose GPU is held".
describe('a worker whose GPU other work holds', () => {
  const held = capabilities({ gpuHeldByOthers: true })
  const waiting: QueuedJob = {
    jobId: 'song-1',
    gameId: 'g',
    model: 'm',
    vramGbEstimate: 1,
    kind: 'image',
    modelSource: null,
  }

  /** A connected worker that says other work holds its GPU, with a job waiting in the queue. */
  async function heldWorker() {
    const ctx = makeOrchestrator({ now: () => 1_000_000 })
    ctx.fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: await sha256Hex(VALID_TOKEN) })
    ctx.fake.claimJobForWorker.mockResolvedValue(true)
    const ws = makeFakeWs()
    const says = (frame: string) => ctx.orchestrator.handleWebSocketMessage(ws.ws, frame)
    await ctx.orchestrator.connect(ws.ws, 'w-1')
    await says(helloFrame(VALID_TOKEN))
    await says(heartbeatFrame(held, null))
    ctx.fake.findQueuedJobForWorker.mockImplementation((asked: WorkerCapabilities) =>
      Promise.resolve(isAvailableForWork(asked) ? makeStubJob({ id: 'song-1' }) : null),
    )
    activeContext = { ...ctx, ws }
    return { ...ctx, says }
  }

  it('is offered nothing, by its heartbeats or as a job is created', async () => {
    const ctx = await heldWorker()

    await ctx.says(heartbeatFrame(held, null))
    await ctx.orchestrator.notifyJobCreated(waiting)

    expect(ctx.fake.claimJobForWorker).not.toHaveBeenCalled()
  })

  it('is offered the job on the first heartbeat after its GPU is free', async () => {
    const ctx = await heldWorker()

    await ctx.says(heartbeatFrame(capabilities({ gpuHeldByOthers: false }), null))

    expect(ctx.fake.claimJobForWorker).toHaveBeenCalledExactlyOnceWith(
      objectContaining({ jobId: 'song-1', workerId: 'w-1' }),
    )
  })
})

// worker-pool.md, "Outcomes": `insufficient_memory` requeues with no attempt, and the longer the machine
// is short of memory for a model, the longer it is before it is asked again.
describe('a model the worker has no memory for', () => {
  const SONG = 'ace-music-v1-flash'
  const MINUTE_MS = 60_000

  /** A machine that refused `song-1` for memory now and, still short, once more ten minutes later. */
  async function shortForTenMinutes() {
    const clock = { now: 1_000_000 }
    const ctx = makeOrchestrator({ now: () => clock.now })
    ctx.fake.loadWorkerAuth.mockResolvedValue({ authTokenHash: await sha256Hex(VALID_TOKEN) })
    ctx.fake.claimJobForWorker.mockResolvedValue(true)
    const ws = makeFakeWs()
    const says = (frame: string) => ctx.orchestrator.handleWebSocketMessage(ws.ws, frame)
    const offerSong = () =>
      ctx.fake.findQueuedJobForWorker
        .mockResolvedValueOnce(makeStubJob({ id: 'song-1', model: SONG }))
        .mockResolvedValue(null)
    const refuse = () =>
      says(rejectFrame('song-1', 'insufficient device memory', 'insufficient_memory'))

    offerSong()
    await ctx.orchestrator.connect(ws.ws, 'w-1')
    await says(helloFrame(VALID_TOKEN))
    await refuse()
    for (let minute = 1; minute <= 10; minute++) {
      clock.now += MINUTE_MS
      offerSong()
      await says(heartbeatFrame(capabilities(), null))
      await refuse()
    }
    activeContext = { ...ctx, ws }
    /** The order the worker is asked in when it next heartbeats idle, `ms` later. */
    const askedAfter = async (ms: number): Promise<unknown> => {
      clock.now += ms
      await says(heartbeatFrame(capabilities(), null))
      return ctx.fake.findQueuedJobForWorker.mock.lastCall?.[1]
    }
    return { ...ctx, ws, clock, says, offerSong, askedAfter }
  }

  it('requeues the job in its place, without counting an attempt', async () => {
    const ctx = await shortForTenMinutes()

    expect(ctx.fake.requeueJob).toHaveBeenLastCalledWith(
      objectContaining({ jobId: 'song-1', place: 'kept' }),
    )
    expect(ctx.fake.releaseClaim).not.toHaveBeenCalled()
  })

  it('waits before that worker is asked again, then asks', async () => {
    const ctx = await shortForTenMinutes()

    expect(await ctx.askedAfter(MINUTE_MS - 1)).toEqual({ notNow: [SONG], last: [], first: null })
    expect(await ctx.askedAfter(1)).toEqual({ notNow: [], last: [SONG], first: null })
  })

  it('does not dispatch a new job of the model to that worker meanwhile', async () => {
    const ctx = await shortForTenMinutes()
    ctx.fake.claimJobForWorker.mockClear()

    await ctx.orchestrator.notifyJobCreated({
      jobId: 'song-2',
      gameId: 'g',
      model: SONG,
      vramGbEstimate: 1,
      kind: 'image',
      modelSource: null,
    })

    expect(ctx.fake.claimJobForWorker).not.toHaveBeenCalled()
  })

  it('forgets the shortage once the worker takes a job of the model', async () => {
    const ctx = await shortForTenMinutes()
    ctx.clock.now += MINUTE_MS
    ctx.offerSong()
    await ctx.says(heartbeatFrame(capabilities(), null))

    await ctx.says(acceptFrame('song-1'))

    expect(ctx.ws.getAttachment()?.memoryShortages).toEqual({})
  })

  it('logs how long the worker has been short, with the model', async () => {
    const sink = installTelemetrySink()

    await shortForTenMinutes()

    sink.expectTelemetry({
      channel: 'trace',
      scope: 'workerConnections',
      message: 'worker is short of memory for a model',
      fieldsContaining: { jobId: 'song-1', model: SONG, shortForMs: 10 * MINUTE_MS },
    })
    sink.uninstall()
  })
})
