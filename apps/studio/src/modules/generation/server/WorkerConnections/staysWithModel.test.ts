// Rules: worker-pool.md ("A machine stays with its model"): what a machine did last decides what it is asked for next.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../../test/telemetrySink'
import type { AskingOrder } from './candidateSelection'
import { MOST_STAY_MS } from './modelStay'
import { makeStudioFloor, type StudioFloor } from './test/studioFloor'
import {
  completeJsonFrame,
  failFrame,
  type FakeWs,
  makeStubJob,
  rejectFrame,
} from './test/testHarness'

const GAME = 'game-of-elements'
const SONG = 'song-model'
const PICTURE = 'picture-model'

let sink: TelemetrySinkHandle
let floor: StudioFloor
let machine: FakeWs

const waiting = (id: string, model: string) =>
  floor.fake.findQueuedJobForWorker.mockResolvedValueOnce(makeStubJob({ id, model }))

const askedFirst = () =>
  (floor.fake.findQueuedJobForWorker.mock.lastCall?.[1] as AskingOrder | undefined)?.first

const makes = (jobId: string) => floor.say(machine, completeJsonFrame(jobId, { ok: true }))

beforeEach(async () => {
  sink = installTelemetrySink()
  floor = await makeStudioFloor()
  waiting('song-1', SONG)
  machine = await floor.socketOf('w-1')
  await floor.hello(machine)
})

afterEach(() => sink.uninstall())

describe('a machine is asked first for the model of the job it made', () => {
  it('when that job was answered in JSON', async () => {
    expect(askedFirst()).toBeNull()

    await makes('song-1')

    expect(askedFirst()).toBe(SONG)
  })

  it('when the file of that job was stored', async () => {
    await floor.orchestrator.notifyJobCompleted({ workerId: 'w-1', jobId: 'song-1', gameId: GAME })

    expect(askedFirst()).toBe(SONG)
  })

  it('and for the next one once it made a job of another', async () => {
    waiting('picture-1', PICTURE)
    await makes('song-1')

    await makes('picture-1')

    expect(askedFirst()).toBe(PICTURE)
  })

  it('until it made jobs of it for MOST_STAY_MS', async () => {
    waiting('song-2', SONG)
    floor.pass(MOST_STAY_MS - 1)
    await makes('song-1')
    expect(askedFirst()).toBe(SONG)

    floor.pass(1)
    await makes('song-2')

    expect(askedFirst()).toBeNull()
  })
})

describe('a machine is asked for the job that waited longest', () => {
  beforeEach(async () => {
    waiting('song-2', SONG)
    await makes('song-1')
  })

  it('after a job of the model failed there', async () => {
    await floor.say(machine, failFrame('song-2', 'no uv', true))

    expect(askedFirst()).toBeNull()
  })

  it('after it could not run a job of the model', async () => {
    await floor.say(machine, rejectFrame('song-2', 'unknown engine'))

    expect(askedFirst()).toBeNull()
  })

  it('after an offer it never answered', async () => {
    floor.pass(60_001)
    await floor.idle(machine)
    await floor.idle(machine)

    expect(askedFirst()).toBeNull()
  })
})

it('stays with its model when it is busy with other work for a moment', async () => {
  waiting('song-2', SONG)
  await makes('song-1')

  await floor.say(machine, rejectFrame('song-2', 'busy', 'busy'))
  await floor.idle(machine)

  expect(askedFirst()).toBe(SONG)
})

it('learns nothing from the end of a job that the machine no longer holds', async () => {
  await floor.orchestrator.notifyJobCompleted({ workerId: 'w-1', jobId: 'earlier', gameId: GAME })
  await floor.say(machine, rejectFrame('song-1', 'busy', 'busy'))
  await floor.idle(machine)

  expect(askedFirst()).toBeNull()
})
