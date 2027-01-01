/* istanbul ignore file -- test fixtures, not production code */
/**
 * Shared test harness for the WorkerConnections orchestrator tests.
 *
 * Builds fake DO state, fake WebSockets, and a fake repository that
 * can be programmed per test.  Kept inside the production tree under
 * a `*.ts` (not `.test-utils.ts`) name so coverage instrumentation
 * doesn't blow up on the helper.  Re-exported only from test files.
 *
 * NB: must end with `.ts` (not `.test.ts`) so it isn't itself picked
 * up as a test file.
 */
import { vi } from 'vitest'
import type { WorkerCapabilities, WorkerContribution, WorkerLogEntry } from '../../../../../shared'
import type { WorkerConnectionsRepository } from '../repository'
import type { CurrentJob, SessionAttachment } from '../sessionStore'

export function capabilities(overrides: Partial<WorkerCapabilities> = {}): WorkerCapabilities {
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

export type FakeWs = {
  ws: WebSocket
  sent: string[]
  closes: { code: number; reason: string }[]
  getAttachment: () => SessionAttachment | null
  spy: {
    send: ReturnType<typeof vi.fn>
    close: ReturnType<typeof vi.fn>
    serializeAttachment: ReturnType<typeof vi.fn>
    deserializeAttachment: ReturnType<typeof vi.fn>
  }
}

export function makeFakeWs(): FakeWs {
  let attachment: SessionAttachment | null = null
  const sent: string[] = []
  const closes: { code: number; reason: string }[] = []
  const spy = {
    send: vi.fn((data: string | ArrayBuffer) => {
      sent.push(typeof data === 'string' ? data : '<binary>')
    }),
    close: vi.fn((code: number, reason: string) => {
      closes.push({ code, reason })
    }),
    serializeAttachment: vi.fn((v: unknown) => {
      attachment = v as SessionAttachment
    }),
    deserializeAttachment: vi.fn(() => attachment),
  }
  return {
    ws: spy as unknown as WebSocket,
    sent,
    closes,
    getAttachment: () => attachment,
    spy,
  }
}

type FakeDoState = {
  state: DurableObjectState
  spy: {
    acceptWebSocket: ReturnType<typeof vi.fn>
    getWebSockets: ReturnType<typeof vi.fn>
    setAlarm: ReturnType<typeof vi.fn>
    getAlarm: ReturnType<typeof vi.fn>
  }
  sockets: WebSocket[]
  /** When the stored alarm is due, as `setAlarm` left it; null when none is set. */
  alarmAt: () => number | null
}

export function makeFakeDoState(
  initialSockets: WebSocket[] = [],
  initialAlarmAt: number | null = null,
): FakeDoState {
  const sockets = [...initialSockets]
  let alarmAt = initialAlarmAt
  // Tag-aware: client sockets are accepted with a `client` tag so the
  // orchestrator's broadcast targets `getWebSockets('client')` without
  // reaching the (untagged) worker sockets. No-tag calls return every
  // socket, matching the runtime's behaviour and the worker-session path.
  const tagsBySocket = new Map<WebSocket, readonly string[]>()
  const spy = {
    acceptWebSocket: vi.fn((ws: WebSocket, tags?: readonly string[]) => {
      sockets.push(ws)
      tagsBySocket.set(ws, tags ?? [])
    }),
    getWebSockets: vi.fn((tag?: string) =>
      tag === undefined
        ? sockets
        : sockets.filter((ws) => (tagsBySocket.get(ws) ?? []).includes(tag)),
    ),
    setAlarm: vi.fn(async (at: number) => {
      alarmAt = at
    }),
    getAlarm: vi.fn(async () => alarmAt),
  }
  return {
    state: {
      acceptWebSocket: spy.acceptWebSocket,
      getWebSockets: spy.getWebSockets,
      storage: { setAlarm: spy.setAlarm, getAlarm: spy.getAlarm },
    } as unknown as DurableObjectState,
    spy,
    sockets,
    alarmAt: () => alarmAt,
  }
}

/** Stateful fake repository — every method can be programmed per test. */
export function makeFakeRepository(): {
  repo: WorkerConnectionsRepository
  loadWorkerAuth: ReturnType<typeof vi.fn>
  persistHeartbeat: ReturnType<typeof vi.fn>
  persistLastSeen: ReturnType<typeof vi.fn>
  setWorkerCurrentJob: ReturnType<typeof vi.fn>
  findQueuedJobForWorker: ReturnType<typeof vi.fn>
  claimJobForWorker: ReturnType<typeof vi.fn>
  releaseClaim: ReturnType<typeof vi.fn>
  settleStaleClaims: ReturnType<typeof vi.fn>
  giveClaimBack: ReturnType<typeof vi.fn>
  requeueJob: ReturnType<typeof vi.fn>
  markJobDoneJson: ReturnType<typeof vi.fn>
  failJob: ReturnType<typeof vi.fn>
  recordJobProgress: ReturnType<typeof vi.fn>
  loadJobForOffer: ReturnType<typeof vi.fn>
  ingestLogs: ReturnType<typeof vi.fn>
  keepLentRuns: ReturnType<typeof vi.fn>
  tagContributions: ReturnType<typeof vi.fn>
  readContribution: ReturnType<typeof vi.fn>
} {
  const loadWorkerAuth = vi.fn(async () => null as { authTokenHash: string } | null)
  const persistHeartbeat = vi.fn(async () => undefined)
  const persistLastSeen = vi.fn(async () => undefined)
  const setWorkerCurrentJob = vi.fn(async () => undefined)
  const findQueuedJobForWorker = vi.fn(async () => null)
  const claimJobForWorker = vi.fn(async () => false)
  const releaseClaim = vi.fn(async () => undefined)
  const settleStaleClaims = vi.fn(async () => ({
    requeued: [] as unknown[],
    failed: [] as string[],
  }))
  const giveClaimBack = vi.fn(
    async (_args: { jobId: string; workerId: string }): Promise<CurrentJob | null> => null,
  )
  const requeueJob = vi.fn(async () => undefined)
  const markJobDoneJson = vi.fn(async () => undefined)
  const failJob = vi.fn(async () => undefined)
  const recordJobProgress = vi.fn(async () => true)
  // Default to returning a fully-populated stub so tests that exercise
  // `notifyJobCreated` without explicitly seeding a D1 row still hit
  // the happy path.  The stub mirrors the requested jobId so the
  // offered claim carries the same id the test asked about.  Tests
  // that want the missing-task fail-out path explicitly override with
  // `mockResolvedValueOnce(null)` or with a stub whose task /
  // modelSource is null.
  const loadJobForOffer = vi.fn(async (jobId: string) => makeStubJob({ id: jobId }) as unknown)
  const ingestLogs = vi.fn(async () => undefined)
  const keepLentRuns = vi.fn(async () => true)
  const tagContributions = vi.fn(async (_workerId: string, _machineId: string) => 0)
  const readContribution = vi.fn(
    async (_workerId: string, _machineId: string | undefined): Promise<WorkerContribution> => ({
      total: {},
      since: null,
      days: {},
    }),
  )

  const repository: WorkerConnectionsRepository = {
    loadWorkerAuth,
    persistHeartbeat,
    persistLastSeen,
    setWorkerCurrentJob,
    findQueuedJobForWorker: findQueuedJobForWorker,
    claimJobForWorker,
    releaseClaim,
    settleStaleClaims: settleStaleClaims as never,
    giveClaimBack,
    requeueJob,
    markJobDoneJson,
    failJob,
    recordJobProgress,
    loadJobForOffer: loadJobForOffer as never,
    ingestLogs,
    keepLentRuns,
    tagContributions,
    readContribution,
  }
  return {
    repo: repository,
    tagContributions,
    readContribution,
    loadWorkerAuth,
    persistHeartbeat,
    persistLastSeen,
    setWorkerCurrentJob,
    findQueuedJobForWorker,
    claimJobForWorker,
    releaseClaim,
    settleStaleClaims,
    giveClaimBack,
    requeueJob,
    markJobDoneJson,
    failJob,
    recordJobProgress,
    loadJobForOffer,
    ingestLogs,
    keepLentRuns,
  }
}

export function inboundJson(body: Record<string, unknown>): string {
  return JSON.stringify(body)
}

export function helloFrame(
  authToken: string,
  caps: WorkerCapabilities = capabilities(),
  currentJobId?: string | null,
): string {
  const body: Record<string, unknown> = { type: 'hello', authToken, capabilities: caps }
  if (currentJobId !== undefined) body.currentJobId = currentJobId
  return inboundJson(body)
}

export function heartbeatFrame(
  caps: WorkerCapabilities = capabilities(),
  currentJobId?: string | null,
): string {
  const body: Record<string, unknown> = { type: 'heartbeat', capabilities: caps }
  if (currentJobId !== undefined) body.currentJobId = currentJobId
  return inboundJson(body)
}

export function acceptFrame(jobId: string): string {
  return inboundJson({ type: 'accept', jobId })
}

export function rejectFrame(jobId: string, reason: string, code?: string): string {
  return inboundJson(
    code ? { type: 'reject', jobId, reason, code } : { type: 'reject', jobId, reason },
  )
}

export function completeJsonFrame(jobId: string, result: unknown, prompt?: string): string {
  const body: Record<string, unknown> = { type: 'completeJson', jobId, result }
  if (prompt !== undefined) body.prompt = prompt
  return inboundJson(body)
}

export function failFrame(jobId: string, error: string, retryable: boolean): string {
  return inboundJson({ type: 'fail', jobId, error, retryable })
}

export function progressFrame(jobId: string, stage: string, step: number, steps: number): string {
  return inboundJson({ type: 'progress', jobId, stage, step, steps })
}

export function logBatchFrame(entries: WorkerLogEntry[]): string {
  return inboundJson({ type: 'logBatch', entries })
}

export function readyForMoreFrame(): string {
  return inboundJson({ type: 'readyForMore' })
}

export function parseFrames(sent: string[]): Array<Record<string, unknown>> {
  return sent.map((s) => JSON.parse(s) as Record<string, unknown>)
}

type StubJob = {
  id: string
  gameId: string
  model: string
  vramGbEstimate: number
  attempts: number
  prompt: string | null
  task: string | null
  modelSource: string | null
}

/**
 * Default queued-job stub.  Comes pre-populated with a valid
 * synthetic-image `task` + `modelSource` so existing tests still pass
 * through the orchestrator's required-fields gate.  Override to
 * `null` to exercise the "missing task / modelSource" failure path.
 */
export function makeStubJob(overrides: Partial<StubJob> = {}): StubJob {
  return {
    id: 'job-1',
    gameId: 'game-of-elements',
    model: 'synthetic-image',
    vramGbEstimate: 4,
    attempts: 0,
    prompt: 'a fox',
    task: JSON.stringify({
      kind: 'image',
      prompt: 'a fox',
      width: 1024,
      height: 1024,
      ext: 'webp',
    }),
    modelSource: JSON.stringify({
      engine: 'synthetic',
      files: [],
      cliDefaults: { cfgScale: 1, steps: 8, width: 1024, height: 1024 },
    }),
    ...overrides,
  }
}

export function currentJobOf(stub: StubJob): CurrentJob {
  return {
    jobId: stub.id,
    gameId: stub.gameId,
    attempts: stub.attempts,
    model: stub.model,
  }
}
