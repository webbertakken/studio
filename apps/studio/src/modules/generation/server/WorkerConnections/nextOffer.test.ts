// Rules: worker-pool.md ("Outcomes", "A slot the worker no longer holds"): what brings a worker its next job.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../../test/telemetrySink'
import { makeStudioFloor, offersTo, type StudioFloor } from './test/studioFloor'
import { completeJsonFrame, failFrame, type FakeWs, rejectFrame } from './test/testHarness'

let sink: TelemetrySinkHandle
let floor: StudioFloor
let socket: FakeWs

beforeEach(async () => {
  sink = installTelemetrySink()
  floor = await makeStudioFloor()
  floor.queue('job-1', 'job-2')
  socket = await floor.socketOf('w-1')
  await floor.hello(socket)
})

afterEach(() => sink.uninstall())

const GAME = 'game-of-elements'

const ENDINGS: [string, () => Promise<unknown>][] = [
  ['it answers in JSON', () => floor.say(socket, completeJsonFrame('job-1', { ok: true }))],
  [
    'its file is stored',
    () => floor.orchestrator.notifyJobCompleted({ workerId: 'w-1', jobId: 'job-1', gameId: GAME }),
  ],
  ['it fails the job', () => floor.say(socket, failFrame('job-1', 'no uv', true))],
  ['it cannot run the job', () => floor.say(socket, rejectFrame('job-1', 'unknown engine'))],
  [
    'it has not held the job for over a minute',
    async () => {
      floor.pass(60_001)
      await floor.idle(socket)
      await floor.idle(socket)
    },
  ],
]

describe('a worker is offered its next job at once', () => {
  it.each(ENDINGS)('when %s', async (_, end) => {
    expect(offersTo(socket)).toEqual(['job-1'])

    await end()

    expect(offersTo(socket)).toEqual(['job-1', 'job-2'])
    expect(floor.holds('w-1')).toBe('job-2')
  })

  it('when the studio resumes it', async () => {
    await floor.orchestrator.setWorkerPaused('w-1', true)
    await floor.say(socket, completeJsonFrame('job-1', { ok: true }))
    expect(offersTo(socket)).toEqual(['job-1'])

    await floor.orchestrator.setWorkerPaused('w-1', false)

    expect(offersTo(socket)).toEqual(['job-1', 'job-2'])
  })
})

describe('a worker is offered nothing', () => {
  it.each(['busy', 'paused', 'insufficient_memory', 'model_switched_off'])(
    'right after it refuses a job as %s, but on its next idle heartbeat',
    async (code) => {
      await floor.say(socket, rejectFrame('job-1', 'not now', code))
      expect(offersTo(socket)).toEqual(['job-1'])

      await floor.idle(socket)

      expect(offersTo(socket)).toEqual(['job-1', 'job-2'])
    },
  )

  it('while the studio holds it, though it comes back', async () => {
    floor.holdArrivals()
    const back = await floor.socketOf('w-1')
    await floor.hello(back)
    await floor.idle(back)

    expect(floor.connected()).toEqual(['w-1'])
    expect(offersTo(back)).toEqual([])
  })

  it('once it breaks the protocol, which closes its socket', async () => {
    await floor.say(socket, failFrame('of-another', 'no uv', true))
    await floor.create('job-3')

    expect(socket.closes.map(({ code }) => code)).toEqual([4002])
    expect(floor.connected()).toEqual([])
    expect(offersTo(socket)).toEqual(['job-1'])
  })

  it('once the studio has removed it, whose socket closes for good', async () => {
    await floor.orchestrator.disconnectWorker('w-1')
    await floor.create('job-3')

    expect(socket.closes).toEqual([{ code: 4004, reason: 'worker deleted' }])
    expect(floor.connected()).toEqual([])
    expect(offersTo(socket)).toEqual(['job-1'])
  })
})

it('counts a refusal as a try of the job, never as a machine lost', async () => {
  await floor.say(socket, rejectFrame('job-1', 'unknown engine'))

  expect(floor.fake.releaseClaim).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ jobId: 'job-1', reason: 'unknown engine', isLost: false }),
  )
})

it('takes a pause or a removal of a worker that is not connected', async () => {
  await floor.orchestrator.setWorkerPaused('w-9', false)
  await floor.orchestrator.disconnectWorker('w-9')

  expect(floor.connected()).toEqual(['w-1'])
})
