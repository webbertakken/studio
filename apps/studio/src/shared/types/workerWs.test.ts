import { describe, expect, it } from 'vitest'
/**
 * Wire-contract round-trip tests for the WebSocket worker channel.
 *
 * Every frame variant — inbound and outbound — must survive
 * `Json.roundTrip(...)` without changing shape, and the
 * `type` discriminant must narrow the union after parsing.
 */
import { Json } from '../kernel'
import type { JobClaimResponse, WorkerCapabilities, WorkerLogEntry } from './worker'
import {
  closeCodeForError,
  WS_CLOSE_AUTH_FAILED,
  WS_CLOSE_DUPLICATE_WORKER,
  WS_CLOSE_NORMAL,
  WS_CLOSE_PROTOCOL_VIOLATION,
  WS_CLOSE_WORKER_DELETED,
  type WorkerErrorCode,
  type WorkerInbound,
  type WorkerOutbound,
  type WsCloseCode,
} from './workerWs'

function roundTrip<T>(value: T): T {
  return Json.roundTrip(value) as T
}

const capabilities: WorkerCapabilities = {
  machineName: 'rig-01',
  username: 'webber',
  agentVersion: '0.2.0',
  engine: 'synthetic',
  vramTotalGb: 24,
  vramThresholdGb: 12,
  autoEnabled: true,
  autoStart: false,
  supportedModels: ['synthetic', 'sdxl'],
}

const sampleClaim: JobClaimResponse = {
  jobId: 'job-1',
  gameId: 'game-of-elements',
  assetName: 'game-of-elements/creatures/aurora-fox',
  model: 'synthetic',
  vramGbEstimate: 4,
  task: {
    kind: 'image',
    prompt: 'an aurora fox at dusk',
    width: 1024,
    height: 1024,
    ext: 'webp',
  },
  modelSource: {
    engine: 'synthetic',
    files: [],
    cliDefaults: { cfgScale: 1, steps: 8, width: 1024, height: 1024 },
  },
}

const sampleLog: WorkerLogEntry = {
  ts: '2026-05-25T12:00:00.000Z',
  level: 'info',
  category: 'engine',
  message: 'starting dispatch',
}

describe('WorkerInbound', () => {
  it('round-trips a hello frame', () => {
    const frame: WorkerInbound = { type: 'hello', authToken: 't0k3n', capabilities }
    const back = roundTrip(frame)
    expect(back).toEqual(frame)
    expect(back.authToken).toBe('t0k3n')
    expect(back.capabilities.machineName).toBe('rig-01')
  })

  it('round-trips a heartbeat frame with a currentJobId', () => {
    const frame: WorkerInbound = { type: 'heartbeat', capabilities, currentJobId: 'job-9' }
    const back = roundTrip(frame)
    expect(back).toEqual(frame)
    expect(back.currentJobId).toBe('job-9')
  })

  it('round-trips a heartbeat frame with currentJobId omitted', () => {
    const frame: WorkerInbound = { type: 'heartbeat', capabilities }
    const back = roundTrip(frame)
    expect(back).toEqual(frame)
    expect(back.currentJobId).toBeUndefined()
  })

  it('round-trips a heartbeat frame with currentJobId explicitly null', () => {
    const frame: WorkerInbound = { type: 'heartbeat', capabilities, currentJobId: null }
    const back = roundTrip(frame)
    expect(back).toEqual(frame)
    expect(back.currentJobId).toBeNull()
  })

  it('round-trips an accept frame', () => {
    const frame: WorkerInbound = { type: 'accept', jobId: 'job-1' }
    const back = roundTrip(frame)
    expect(back).toEqual(frame)
    expect(back.jobId).toBe('job-1')
  })

  it('round-trips a reject frame', () => {
    const frame: WorkerInbound = {
      type: 'reject',
      jobId: 'job-1',
      reason: 'model no longer loaded',
    }
    const back = roundTrip(frame)
    expect(back).toEqual(frame)
    expect(back.reason).toBe('model no longer loaded')
  })

  it('round-trips a completeJson frame with a prompt override', () => {
    const frame: WorkerInbound = {
      type: 'completeJson',
      jobId: 'job-1',
      result: { role: 'assistant', content: 'hi' },
      prompt: 'final composed prompt',
    }
    const back = roundTrip(frame)
    expect(back).toEqual(frame)
    expect(back.result).toEqual({ role: 'assistant', content: 'hi' })
    expect(back.prompt).toBe('final composed prompt')
  })

  it('round-trips a completeJson frame with array result + no prompt', () => {
    const frame: WorkerInbound = {
      type: 'completeJson',
      jobId: 'job-2',
      result: [{ text: 'token a' }, { text: 'token b' }],
    }
    const back = roundTrip(frame)
    expect(back).toEqual(frame)
    expect(Array.isArray(back.result)).toBe(true)
    expect(back.prompt).toBeUndefined()
  })

  it('round-trips a fail frame', () => {
    const frame: WorkerInbound = {
      type: 'fail',
      jobId: 'job-1',
      error: 'out of memory',
      retryable: true,
    }
    const back = roundTrip(frame)
    expect(back).toEqual(frame)
    expect(back.retryable).toBe(true)
  })

  it('round-trips a logBatch frame', () => {
    const frame: WorkerInbound = { type: 'logBatch', entries: [sampleLog] }
    const back = roundTrip(frame)
    expect(back).toEqual(frame)
    expect(back.entries.length).toBe(1)
    expect(back.entries[0]?.message).toBe('starting dispatch')
  })

  it('round-trips a logBatch frame with zero entries', () => {
    const frame: WorkerInbound = { type: 'logBatch', entries: [] }
    const back = roundTrip(frame)
    expect(back).toEqual(frame)
    expect(back.entries.length).toBe(0)
  })

  it('round-trips a readyForMore frame', () => {
    const frame: WorkerInbound = { type: 'readyForMore' }
    const back = roundTrip(frame)
    expect(back).toEqual(frame)
    expect(back.type).toBe('readyForMore')
  })

  it('exhaustively narrows every inbound variant', () => {
    const variants: WorkerInbound[] = [
      { type: 'hello', authToken: 'x', capabilities },
      { type: 'heartbeat', capabilities },
      { type: 'accept', jobId: 'j' },
      { type: 'reject', jobId: 'j', reason: 'r' },
      { type: 'completeJson', jobId: 'j', result: null },
      { type: 'fail', jobId: 'j', error: 'e', retryable: false },
      { type: 'logBatch', entries: [] },
      { type: 'readyForMore' },
      { type: 'progress', jobId: 'j', stage: 'refine', step: 2, steps: 3 },
      { type: 'lentRuns', runs: [] },
    ]
    for (const v of variants) {
      switch (v.type) {
        case 'hello':
          expect(v.authToken).toBeTypeOf('string')
          break
        case 'heartbeat':
          expect(v.capabilities).toBeDefined()
          break
        case 'accept':
        case 'reject':
        case 'completeJson':
        case 'fail':
        case 'progress':
          expect(v.jobId).toBeTypeOf('string')
          break
        case 'logBatch':
          expect(Array.isArray(v.entries)).toBe(true)
          break
        case 'readyForMore':
          expect(v.type).toBe('readyForMore')
          break
        case 'lentRuns':
          expect(Array.isArray(v.runs)).toBe(true)
          break
        default: {
          const exhaustive: never = v
          throw new Error(`unhandled inbound: ${JSON.stringify(exhaustive)}`)
        }
      }
    }
    expect(variants.length).toBe(10)
  })
})

describe('WorkerOutbound', () => {
  it('round-trips a welcome frame', () => {
    const frame: WorkerOutbound = {
      type: 'welcome',
      workerId: 'w-1',
      serverTime: '2026-05-25T12:00:00.000Z',
      currentJobId: 'mesh-1',
    }
    const back = roundTrip(frame)
    expect(back).toEqual(frame)
    expect(back.workerId).toBe('w-1')
  })

  it('round-trips an offer frame', () => {
    const frame: WorkerOutbound = { type: 'offer', claim: sampleClaim }
    const back = roundTrip(frame)
    expect(back).toEqual(frame)
    expect(back.claim.jobId).toBe('job-1')
  })

  it('round-trips a heartbeatAck frame', () => {
    const frame: WorkerOutbound = { type: 'heartbeatAck' }
    const back = roundTrip(frame)
    expect(back).toEqual(frame)
    expect(back.type).toBe('heartbeatAck')
  })

  it('round-trips a completeAck frame', () => {
    const frame: WorkerOutbound = { type: 'completeAck', jobId: 'job-1' }
    const back = roundTrip(frame)
    expect(back).toEqual(frame)
    expect(back.jobId).toBe('job-1')
  })

  it('round-trips a failAck frame', () => {
    const frame: WorkerOutbound = { type: 'failAck', jobId: 'job-1' }
    const back = roundTrip(frame)
    expect(back).toEqual(frame)
    expect(back.jobId).toBe('job-1')
  })

  it('round-trips an error frame for every known error code', () => {
    const codes: WorkerErrorCode[] = [
      'auth_failed',
      'protocol_violation',
      'duplicate_worker',
      'worker_deleted',
      'internal_error',
    ]
    for (const code of codes) {
      const frame: WorkerOutbound = { type: 'error', code, message: 'kaboom' }
      const back = roundTrip(frame)
      expect(back).toEqual(frame)
      expect(back.code).toBe(code)
    }
  })

  it('exhaustively narrows every outbound variant', () => {
    const variants: WorkerOutbound[] = [
      { type: 'welcome', workerId: 'w', serverTime: 't', currentJobId: null },
      { type: 'offer', claim: sampleClaim },
      { type: 'heartbeatAck' },
      { type: 'completeAck', jobId: 'j' },
      { type: 'failAck', jobId: 'j' },
      { type: 'error', code: 'auth_failed', message: 'm' },
    ]
    for (const v of variants) {
      switch (v.type) {
        case 'welcome':
          expect(v.workerId).toBeTypeOf('string')
          break
        case 'offer':
          expect(v.claim).toBeDefined()
          break
        case 'heartbeatAck':
          expect(v.type).toBe('heartbeatAck')
          break
        case 'completeAck':
        case 'failAck':
          expect(v.jobId).toBeTypeOf('string')
          break
        case 'error':
          expect(v.message).toBeTypeOf('string')
          break
        default: {
          const exhaustive: never = v
          throw new Error(`unhandled outbound: ${JSON.stringify(exhaustive)}`)
        }
      }
    }
    expect(variants.length).toBe(6)
  })
})

describe('WsCloseCode constants', () => {
  it('matches the RFC 6455 + private-use numeric assignments', () => {
    expect(WS_CLOSE_NORMAL).toBe(1000)
    expect(WS_CLOSE_AUTH_FAILED).toBe(4001)
    expect(WS_CLOSE_PROTOCOL_VIOLATION).toBe(4002)
    expect(WS_CLOSE_DUPLICATE_WORKER).toBe(4003)
    expect(WS_CLOSE_WORKER_DELETED).toBe(4004)
  })

  it('admits every constant under the WsCloseCode union', () => {
    const codes: WsCloseCode[] = [
      WS_CLOSE_NORMAL,
      WS_CLOSE_AUTH_FAILED,
      WS_CLOSE_PROTOCOL_VIOLATION,
      WS_CLOSE_DUPLICATE_WORKER,
      WS_CLOSE_WORKER_DELETED,
    ]
    expect(new Set(codes).size).toBe(codes.length)
  })
})

describe('closeCodeForError', () => {
  it('maps each error code to its private-use close code', () => {
    expect(closeCodeForError.auth_failed).toBe(WS_CLOSE_AUTH_FAILED)
    expect(closeCodeForError.protocol_violation).toBe(WS_CLOSE_PROTOCOL_VIOLATION)
    expect(closeCodeForError.duplicate_worker).toBe(WS_CLOSE_DUPLICATE_WORKER)
    expect(closeCodeForError.worker_deleted).toBe(WS_CLOSE_WORKER_DELETED)
  })

  it('falls back to a normal close for internal errors', () => {
    expect(closeCodeForError.internal_error).toBe(WS_CLOSE_NORMAL)
  })

  it('has an entry for every WorkerErrorCode', () => {
    const codes: WorkerErrorCode[] = [
      'auth_failed',
      'protocol_violation',
      'duplicate_worker',
      'worker_deleted',
      'internal_error',
    ]
    for (const code of codes) {
      expect(closeCodeForError[code]).toBeTypeOf('number')
    }
    expect(Object.keys(closeCodeForError).length).toBe(codes.length)
  })
})
