// Rules: worker-pool.md ("Outcomes": a handler acts on the session as it is after its awaits).
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../../test/telemetrySink'
import { HEARTBEAT_PERSIST_INTERVAL_MS } from './liveness'
import { makeStudioFloor, offersTo, type StudioFloor } from './test/studioFloor'
import {
  acceptFrame,
  completeJsonFrame,
  failFrame,
  type FakeWs,
  makeStubJob,
  readyForMoreFrame,
} from './test/testHarness'

let sink: TelemetrySinkHandle
let floor: StudioFloor
let socket: FakeWs

beforeEach(async () => {
  sink = installTelemetrySink()
  floor = await makeStudioFloor()
  socket = await floor.socketOf('w-1')
  await floor.hello(socket)
})

afterEach(() => sink.uninstall())

/** What happens to the worker while D1 writes its claim on `job`. */
const whileClaiming = async (job: string, act: () => Promise<unknown>) => {
  const written = Promise.withResolvers<boolean>()
  floor.fake.claimJobForWorker.mockReturnValueOnce(written.promise)
  const created = floor.create(job)
  await act()
  written.resolve(true)
  await created
}

describe('a worker that goes away while its claim is written', () => {
  it('is not connected afterwards, and the job goes back', async () => {
    await whileClaiming('job-1', () => floor.drop(socket))

    expect(floor.connected()).toEqual([])
    expect(floor.fake.releaseClaim).toHaveBeenLastCalledWith(
      expect.objectContaining({ jobId: 'job-1', workerId: 'w-1', isLost: false }),
    )
  })

  it('is given no other job', async () => {
    await whileClaiming('job-1', () => floor.drop(socket))
    floor.fake.claimJobForWorker.mockClear()

    await floor.create('job-2')

    expect(floor.fake.claimJobForWorker).not.toHaveBeenCalled()
  })

  it('keeps the session that it came back with', async () => {
    let back: FakeWs | undefined
    await whileClaiming('job-1', async () => {
      back = await floor.socketOf('w-1')
      socket.spy.send.mockImplementation(() => {
        throw new TypeError("Can't call WebSocket send() after close().")
      })
    })
    if (back === undefined) throw new Error('the worker did not come back')
    await floor.hello(back)

    expect(back.closes).toEqual([])
    expect(floor.connected()).toEqual(['w-1'])
    await floor.create('job-2')
    expect(offersTo(back)).toEqual(['job-2'])
  })
})

/** A hello of `w-2` whose socket closes while D1 answers it. */
const helloCutShort = async (
  heldJobId: string | null,
  meanwhile: () => Promise<unknown> = async () => undefined,
) => {
  const written = Promise.withResolvers<void>()
  const writing = Promise.withResolvers<void>()
  const again = await floor.socketOf('w-2')
  floor.fake.persistHeartbeat.mockImplementationOnce(() => {
    writing.resolve()
    return written.promise
  })
  const hello = floor.hello(again, heldJobId)
  await writing.promise
  await floor.drop(again)
  await meanwhile()
  written.resolve()
  await hello
}

describe('a worker that goes away while its hello is read', () => {
  it('is not connected afterwards, and is offered nothing', async () => {
    floor.fake.findQueuedJobForWorker.mockClear()

    await helloCutShort(null)

    expect(floor.connected()).toEqual(['w-1'])
    expect(floor.fake.findQueuedJobForWorker).not.toHaveBeenCalled()
  })

  it('does not keep the job that it named', async () => {
    floor.fake.giveClaimBack.mockResolvedValueOnce({ jobId: 'job-1', gameId: 'g', attempts: 1 })

    await helloCutShort('job-1')

    expect(floor.fake.releaseClaim).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        jobId: 'job-1',
        workerId: 'w-2',
        previousAttempts: 1,
        isLost: true,
      }),
    )
  })
})

describe('a worker that goes away while its heartbeat is read', () => {
  it.each([
    ['its row is written', () => floor.fake.persistHeartbeat],
    ['its stale claims are settled', () => floor.fake.settleStaleClaims],
  ])('is not connected afterwards, and is offered nothing: %s', async (_, write) => {
    const written = Promise.withResolvers<unknown>()
    const writing = Promise.withResolvers<void>()
    floor.pass(HEARTBEAT_PERSIST_INTERVAL_MS)
    write().mockImplementationOnce(() => {
      writing.resolve()
      return written.promise
    })
    const heartbeat = floor.idle(socket)
    await writing.promise
    await floor.drop(socket)
    floor.fake.findQueuedJobForWorker.mockClear()

    written.resolve({ requeued: [], failed: [] })
    await heartbeat

    expect(floor.connected()).toEqual([])
    expect(floor.fake.findQueuedJobForWorker).not.toHaveBeenCalled()
  })
})

describe('a worker that is back before its first hello is read', () => {
  it('keeps the job that both of its sessions named', async () => {
    floor.fake.giveClaimBack.mockResolvedValue({ jobId: 'job-1', gameId: 'g', attempts: 1 })

    await helloCutShort('job-1', async () => floor.hello(await floor.socketOf('w-2'), 'job-1'))

    expect(floor.holds('w-2')).toBe('job-1')
    expect(floor.fake.releaseClaim).not.toHaveBeenCalled()
  })
})

describe('a worker paused while its claim is written', () => {
  it('makes that job and gets no other', async () => {
    await whileClaiming('job-1', () => floor.orchestrator.setWorkerPaused('w-1', true))
    expect(offersTo(socket)).toEqual(['job-1'])
    floor.queue('job-2')

    await floor.say(socket, acceptFrame('job-1'))
    await floor.say(socket, completeJsonFrame('job-1', { ok: true }))
    await floor.idle(socket)

    expect(offersTo(socket)).toEqual(['job-1'])
  })
})

describe('a worker for which a job is looked up', () => {
  const whileLookingUp = async (act: () => Promise<unknown>) => {
    const found = Promise.withResolvers<ReturnType<typeof makeStubJob>>()
    floor.fake.findQueuedJobForWorker.mockReturnValueOnce(found.promise)
    const looking = floor.say(socket, readyForMoreFrame())
    await act()
    floor.fake.claimJobForWorker.mockClear()
    found.resolve(makeStubJob({ id: 'found' }))
    await looking
  }

  it.each([
    ['goes away meanwhile', () => floor.drop(socket)],
    ['is paused meanwhile', () => floor.orchestrator.setWorkerPaused('w-1', true)],
    ['is offered another job meanwhile', () => floor.create('job-1')],
  ])('does not claim it when it %s', async (_, act) => {
    await whileLookingUp(act)

    expect(floor.fake.claimJobForWorker).not.toHaveBeenCalled()
  })
})

describe('a slot whose job is never offered', () => {
  it.each([
    [
      'another worker took it first',
      () => floor.fake.claimJobForWorker.mockResolvedValueOnce(false),
    ],
    [
      'its socket closed, which nobody told the studio yet',
      () =>
        socket.spy.send.mockImplementationOnce(() => {
          throw new TypeError("Can't call WebSocket send() after close().")
        }),
    ],
    ['its row is gone', () => floor.fake.loadJobForOffer.mockResolvedValueOnce(null)],
    [
      'its row has no task',
      () => floor.fake.loadJobForOffer.mockResolvedValueOnce({ ...makeStubJob(), task: null }),
    ],
    [
      'this build cannot read its task',
      () =>
        floor.fake.loadJobForOffer.mockResolvedValueOnce({
          ...makeStubJob(),
          task: JSON.stringify({ kind: 'hologram' }),
        }),
    ],
  ])('is free for the next job: %s', async (_, go) => {
    go()
    await floor.create('job-1')
    expect(offersTo(socket)).toEqual([])

    await floor.create('job-2')

    expect(offersTo(socket)).toEqual(['job-2'])
  })
})

describe('the end of a job', () => {
  it('counts on from the tries that its row had', async () => {
    floor.fake.loadJobForOffer.mockResolvedValueOnce(makeStubJob({ id: 'job-1', attempts: 2 }))
    await floor.create('job-1')

    await floor.say(socket, failFrame('job-1', 'no uv', true))

    expect(floor.fake.failJob).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ jobId: 'job-1', previousAttempts: 2 }),
    )
  })

  it('leaves the slot alone once it holds another job', async () => {
    await floor.create('job-2')
    floor.queue('job-3')

    await floor.orchestrator.notifyJobCompleted({ workerId: 'w-1', jobId: 'job-1', gameId: 'g' })

    expect(floor.holds('w-1')).toBe('job-2')
    expect(offersTo(socket)).toEqual(['job-2'])
  })
})
