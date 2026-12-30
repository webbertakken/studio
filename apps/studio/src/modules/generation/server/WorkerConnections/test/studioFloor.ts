/**
 * An orchestrator with workers that said hello and a page that listens, for tests of what the queue
 * does over several frames. D1 is the fake repository; the clock moves only when a test moves it.
 */
import { sha256Hex } from '../../../../../shared/kernel'
import { WorkerConnectionsOrchestrator } from '../orchestrator'
import {
  type FakeWs,
  heartbeatFrame,
  capabilities,
  helloFrame,
  makeFakeDoState,
  makeFakeRepository,
  makeFakeWs,
  makeStubJob,
  parseFrames,
} from './testHarness'

const TOKEN = '0123456789abcdef'
export const STALE_AFTER_MS = 30_000

type Frame = Record<string, unknown>

export type StudioFloor = Awaited<ReturnType<typeof makeStudioFloor>>

export async function makeStudioFloor() {
  let now = 1_000_000
  const { state, spy } = makeFakeDoState()
  const fake = makeFakeRepository()
  const authTokenHash = await sha256Hex(TOKEN)
  fake.loadWorkerAuth.mockResolvedValue({ authTokenHash })
  fake.claimJobForWorker.mockResolvedValue(true)
  const orchestrator = new WorkerConnectionsOrchestrator({
    state,
    env: {} as never,
    repository: fake.repo,
    clock: () => now,
    staleHeartbeatMs: STALE_AFTER_MS,
    maxAttempts: 3,
  })
  const page = makeFakeWs()
  await orchestrator.connectClient(page.ws)

  const say = (socket: FakeWs, frame: string) =>
    orchestrator.handleWebSocketMessage(socket.ws, frame)

  return {
    orchestrator,
    fake,
    page,
    setAlarm: spy.setAlarm,
    say,
    pass: (ms: number) => {
      now += ms
    },
    /** A socket of `workerId` that has not said hello. */
    socketOf: async (workerId: string): Promise<FakeWs> => {
      const socket = makeFakeWs()
      await orchestrator.connect(socket.ws, workerId)
      return socket
    },
    hello: (socket: FakeWs, heldJobId: string | null = null) =>
      say(socket, helloFrame(TOKEN, capabilities(), heldJobId)),
    idle: (socket: FakeWs) => say(socket, heartbeatFrame(capabilities(), null)),
    /** The studio holds the workers that say hello from now on: they arrive paused. */
    holdArrivals: () => fake.loadWorkerAuth.mockResolvedValue({ authTokenHash, paused: true }),
    /** The socket is gone: a send throws as the runtime's does, and the close is reported. */
    drop: async (socket: FakeWs) => {
      socket.spy.send.mockImplementation(() => {
        throw new TypeError("Can't call WebSocket send() after close().")
      })
      await orchestrator.handleWebSocketClose(socket.ws, 1006, '', false)
    },
    /** The jobs that the next free workers find, one each. */
    queue: (...ids: string[]) => {
      for (const id of ids) fake.findQueuedJobForWorker.mockResolvedValueOnce(makeStubJob({ id }))
    },
    create: (jobId: string) =>
      orchestrator.notifyJobCreated({
        jobId,
        gameId: 'game-of-elements',
        model: 'synthetic-image',
        vramGbEstimate: 1,
        kind: 'image',
        modelSource: null,
      }),
    connected: () => orchestrator.liveWorkers().map(({ workerId }) => workerId),
    holds: (workerId: string) =>
      orchestrator.liveWorkers().find((worker) => worker.workerId === workerId)?.currentJobId,
  }
}

export const offersTo = (socket: FakeWs): string[] =>
  parseFrames(socket.sent)
    .filter((frame) => frame.type === 'offer')
    .map((frame) => (frame.claim as { jobId: string }).jobId)

/** What the page is told as `act` runs. */
export const toldBy = async (
  { page }: StudioFloor,
  act: () => Promise<unknown>,
): Promise<Frame[]> => {
  const before = page.sent.length
  await act()
  return parseFrames(page.sent.slice(before))
}
