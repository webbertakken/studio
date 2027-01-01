// Rules: worker-pool.md: a page shows what the queue does without a refresh, so each change is told.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../../test/telemetrySink'
import { makeStudioFloor, STALE_AFTER_MS, type StudioFloor, toldBy } from './test/studioFloor'
import {
  completeJsonFrame,
  failFrame,
  type FakeWs,
  makeStubJob,
  progressFrame,
  rejectFrame,
} from './test/testHarness'

const GAME = 'game-of-elements'
const jobsOf = (gameId: string) => ({ type: 'jobsChanged', gameId })
const WORKERS = { type: 'workersChanged' }

let sink: TelemetrySinkHandle
let floor: StudioFloor
let socket: FakeWs

beforeEach(async () => {
  sink = installTelemetrySink()
  floor = await makeStudioFloor()
  floor.queue('job-1')
  socket = await floor.socketOf('w-1')
  await floor.hello(socket)
})

afterEach(() => sink.uninstall())

it('greets a page with the time of the studio', () => {
  expect(JSON.parse(floor.page.sent[0] ?? '')).toEqual({
    type: 'hello',
    serverTime: new Date(1_000_000).toISOString(),
  })
})

describe('the pages are told of the job', () => {
  it.each<[string, () => Promise<unknown>]>([
    ['is answered in JSON', () => floor.say(socket, completeJsonFrame('job-1', { ok: true }))],
    ['fails', () => floor.say(socket, failFrame('job-1', 'no uv', true))],
    ['is refused', () => floor.say(socket, rejectFrame('job-1', 'busy', 'busy'))],
    ['reaches a stage', () => floor.say(socket, progressFrame('job-1', 'Refine', 2, 3))],
    [
      'has its file stored, its worker gone by then',
      () =>
        floor.orchestrator.notifyJobCompleted({ workerId: 'w-9', jobId: 'job-1', gameId: GAME }),
    ],
    [
      'is taken back from a worker that does not hold it',
      async () => {
        floor.pass(60_001)
        await floor.idle(socket)
        await floor.idle(socket)
      },
    ],
  ])('that %s', async (_, act) => {
    expect(await toldBy(floor, act)).toEqual([jobsOf(GAME)])
  })

  it('that is created, and again as a worker takes it', async () => {
    await floor.say(socket, completeJsonFrame('job-1', { ok: true }))

    expect(await toldBy(floor, () => floor.create('job-2'))).toEqual([jobsOf(GAME), jobsOf(GAME)])
  })

  it.each([
    ['has no task', null],
    ['has a task that this build cannot read', JSON.stringify({ kind: 'hologram' })],
  ])('that %s, as it is created and as it fails', async (_, task) => {
    await floor.say(socket, completeJsonFrame('job-1', { ok: true }))
    floor.fake.loadJobForOffer.mockResolvedValueOnce({ ...makeStubJob({ id: 'job-2' }), task })

    expect(await toldBy(floor, () => floor.create('job-2'))).toEqual([jobsOf(GAME), jobsOf(GAME)])
  })

  it('that a worker is given back', async () => {
    floor.fake.giveClaimBack.mockResolvedValueOnce({ jobId: 'job-7', gameId: 'poker', attempts: 0 })
    const again = await floor.socketOf('w-2')

    expect(await toldBy(floor, () => floor.hello(again, 'job-7'))).toEqual([
      jobsOf('poker'),
      WORKERS,
    ])
  })

  it('that a stale claim held, once for each game', async () => {
    await floor.say(socket, completeJsonFrame('job-1', { ok: true }))
    floor.fake.settleStaleClaims.mockResolvedValueOnce({
      requeued: [
        { jobId: 'a', gameId: 'poker' },
        { jobId: 'b', gameId: 'poker' },
        { jobId: 'c', gameId: 'chess' },
      ],
      failed: [],
    })

    expect(await toldBy(floor, () => floor.idle(socket))).toEqual([
      jobsOf('poker'),
      jobsOf('chess'),
    ])
  })
})

describe('what a worker runs for another machine', () => {
  const lentRunsFrame = JSON.stringify({
    type: 'lentRuns',
    runs: [
      {
        id: 'r1',
        lentTo: 'Desk',
        name: 'vitest',
        repository: 'repo',
        startedAt: '2027-01-02T12:00:00Z',
      },
    ],
  })

  it('is told to the pages when it changed', async () => {
    expect(await toldBy(floor, () => floor.say(socket, lentRunsFrame))).toEqual([jobsOf('_lent')])
  })

  it('is not told again when it is as it was', async () => {
    floor.fake.keepLentRuns.mockResolvedValueOnce(false)

    expect(await toldBy(floor, () => floor.say(socket, lentRunsFrame))).toEqual([])
  })

  it('ends no session when it could not be kept', async () => {
    floor.fake.keepLentRuns.mockRejectedValueOnce(new Error('D1 is busy'))

    expect(await toldBy(floor, () => floor.say(socket, lentRunsFrame))).toEqual([])
    expect(floor.connected()).toEqual(['w-1'])
  })

  it('ends the session when it is malformed', async () => {
    await floor.say(socket, JSON.stringify({ type: 'lentRuns', runs: [{ id: 'r1' }] }))

    expect(socket.closes).toHaveLength(1)
  })
})

describe('the pages are told that the workers changed', () => {
  it('as one says hello', async () => {
    const other = await floor.socketOf('w-2')

    expect(await toldBy(floor, () => floor.hello(other))).toEqual([WORKERS])
  })

  it('as one goes, after its job', async () => {
    expect(await toldBy(floor, () => floor.drop(socket))).toEqual([jobsOf(GAME), WORKERS])
  })

  it('once, as silent ones are swept', async () => {
    await floor.say(socket, completeJsonFrame('job-1', { ok: true }))
    await floor.hello(await floor.socketOf('w-2'))
    floor.pass(STALE_AFTER_MS + 1)

    expect(await toldBy(floor, () => floor.orchestrator.handleAlarm())).toEqual([WORKERS])
  })
})

it('tells the pages nothing of a sweep that finds every worker well', async () => {
  floor.pass(STALE_AFTER_MS)

  expect(await toldBy(floor, () => floor.orchestrator.handleAlarm())).toEqual([])
  expect(socket.closes).toEqual([])
})

it('goes on when a page is closing', async () => {
  floor.page.spy.send.mockImplementation(() => {
    throw new TypeError("Can't call WebSocket send() after close().")
  })

  await floor.say(socket, completeJsonFrame('job-1', { ok: true }))

  expect(floor.holds('w-1')).toBeNull()
})
