/**
 * Tests for the inbound JSON → `WorkerInbound` parser.
 *
 * The parser is the only place untrusted bytes enter the orchestrator,
 * so it must reject malformed payloads cleanly and never throw.
 */
import { describe, expect, it } from 'vitest'
import { parseInbound } from './parseInbound'

describe('parseInbound', () => {
  it('rejects non-string input', () => {
    const result = parseInbound(new ArrayBuffer(8))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe('non_text_frame')
  })

  it('rejects invalid JSON', () => {
    const result = parseInbound('{not json')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe('not_json')
  })

  it('rejects JSON that is not an object', () => {
    expect(parseInbound('"hello"').ok).toBe(false)
    expect(parseInbound('42').ok).toBe(false)
    expect(parseInbound('null').ok).toBe(false)
    expect(parseInbound('[]').ok).toBe(false)
  })

  it('rejects objects without a string `type` field', () => {
    expect(parseInbound('{}').ok).toBe(false)
    expect(parseInbound('{"type":42}').ok).toBe(false)
    const r = parseInbound('{"type":""}')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('missing_type')
  })

  it('rejects unknown `type` values', () => {
    const r = parseInbound('{"type":"madeUp"}')
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.reason).toBe('unknown_type')
      expect(r.detail).toContain('madeUp')
    }
  })

  it('parses a well-formed hello frame', () => {
    const json = JSON.stringify({
      type: 'hello',
      authToken: 't0k3n',
      capabilities: {
        machineName: 'rig',
        username: 'webber',
        agentVersion: '0.2.0',
        engine: 'synthetic',
        vramTotalGb: 24,
        vramThresholdGb: 12,
        autoEnabled: true,
        autoStart: false,
        supportedModels: ['synthetic'],
      },
    })
    const r = parseInbound(json)
    expect(r.ok).toBe(true)
    if (r.ok && r.frame.type === 'hello') {
      expect(r.frame.authToken).toBe('t0k3n')
      expect(r.frame.capabilities.machineName).toBe('rig')
    }
  })

  it('parses the job a hello names, and one that names none', () => {
    const hello = { type: 'hello', authToken: 't', capabilities: minimalCaps() }
    const named = parseInbound(JSON.stringify({ ...hello, currentJobId: 'mesh-1' }))
    const none = parseInbound(JSON.stringify({ ...hello, currentJobId: null }))
    expect(named).toMatchObject({ ok: true, frame: { currentJobId: 'mesh-1' } })
    expect(none).toMatchObject({ ok: true, frame: { currentJobId: null } })
    const silent = parseInbound(JSON.stringify(hello))
    expect(silent.ok && 'currentJobId' in silent.frame).toBe(false)
    expect(parseInbound(JSON.stringify({ ...hello, currentJobId: 42 }))).toMatchObject({
      ok: false,
      detail: 'hello.currentJobId',
    })
  })

  it('rejects a hello with missing authToken', () => {
    const json = JSON.stringify({ type: 'hello', capabilities: {} })
    const r = parseInbound(json)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('invalid_payload')
  })

  it('rejects a hello with missing capabilities', () => {
    const json = JSON.stringify({ type: 'hello', authToken: 't' })
    const r = parseInbound(json)
    expect(r.ok).toBe(false)
  })

  it('parses a heartbeat with currentJobId', () => {
    const json = JSON.stringify({
      type: 'heartbeat',
      capabilities: {
        machineName: 'r',
        username: 'u',
        agentVersion: 'v',
        engine: 'synthetic',
        vramTotalGb: 1,
        vramThresholdGb: 1,
        autoEnabled: true,
        autoStart: false,
        supportedModels: [],
      },
      currentJobId: 'job-1',
    })
    const r = parseInbound(json)
    if (!r.ok) throw new Error('expected ok')
    expect(r.frame.type).toBe('heartbeat')
    if (r.frame.type === 'heartbeat') {
      expect(r.frame.currentJobId).toBe('job-1')
    }
  })

  it('parses a heartbeat with currentJobId null + omitted', () => {
    const a = parseInbound(
      JSON.stringify({
        type: 'heartbeat',
        capabilities: minimalCaps(),
        currentJobId: null,
      }),
    )
    expect(a.ok).toBe(true)
    const b = parseInbound(JSON.stringify({ type: 'heartbeat', capabilities: minimalCaps() }))
    expect(b.ok).toBe(true)
  })

  it('parses a structured reject code and degrades unknown codes to undefined', () => {
    const busy = parseInbound(
      JSON.stringify({ type: 'reject', jobId: 'j', reason: 'r', code: 'busy' }),
    )
    expect(busy.ok && busy.frame.type === 'reject' && busy.frame.code).toBe('busy')

    const paused = parseInbound(
      JSON.stringify({ type: 'reject', jobId: 'j', reason: 'r', code: 'paused' }),
    )
    expect(paused.ok && paused.frame.type === 'reject' && paused.frame.code).toBe('paused')

    const memory = parseInbound(
      JSON.stringify({ type: 'reject', jobId: 'j', reason: 'r', code: 'insufficient_memory' }),
    )
    expect(memory.ok && memory.frame.type === 'reject' && memory.frame.code).toBe(
      'insufficient_memory',
    )

    const switchedOff = parseInbound(
      JSON.stringify({ type: 'reject', jobId: 'j', reason: 'r', code: 'model_switched_off' }),
    )
    expect(switchedOff.ok && switchedOff.frame.type === 'reject' && switchedOff.frame.code).toBe(
      'model_switched_off',
    )

    // Forward-compat: a code from a newer worker must not fail the
    // frame nor leak through as a transient classification.
    const future = parseInbound(
      JSON.stringify({ type: 'reject', jobId: 'j', reason: 'r', code: 'model_unsupported' }),
    )
    expect(future.ok).toBe(true)
    expect(future.ok && future.frame.type === 'reject' ? future.frame.code : 'set').toBe(undefined)
  })

  it('parses accept / reject / fail / completeJson / logBatch / readyForMore', () => {
    expect(parseInbound(JSON.stringify({ type: 'accept', jobId: 'j' })).ok).toBe(true)
    expect(parseInbound(JSON.stringify({ type: 'reject', jobId: 'j', reason: 'r' })).ok).toBe(true)
    expect(
      parseInbound(JSON.stringify({ type: 'fail', jobId: 'j', error: 'e', retryable: false })).ok,
    ).toBe(true)
    expect(parseInbound(JSON.stringify({ type: 'completeJson', jobId: 'j', result: {} })).ok).toBe(
      true,
    )
    expect(parseInbound(JSON.stringify({ type: 'logBatch', entries: [] })).ok).toBe(true)
    expect(parseInbound(JSON.stringify({ type: 'readyForMore' })).ok).toBe(true)
  })

  it('parses a progress frame to its job and stage, and nothing more', () => {
    const parsed = parseInbound(
      JSON.stringify({ type: 'progress', jobId: 'j', stage: 'refine', step: 2, steps: 3, more: 1 }),
    )

    expect(parsed).toEqual({
      ok: true,
      frame: { type: 'progress', jobId: 'j', stage: 'refine', step: 2, steps: 3 },
    })
  })

  it('rejects a progress frame without a job, or with a stage out of order', () => {
    const without = parseInbound(
      JSON.stringify({ type: 'progress', stage: 'refine', step: 1, steps: 3 }),
    )
    const outOfOrder = parseInbound(
      JSON.stringify({ type: 'progress', jobId: 'j', stage: 'refine', step: 4, steps: 3 }),
    )

    expect(without).toMatchObject({ ok: false, reason: 'invalid_payload' })
    expect(outOfOrder).toMatchObject({ ok: false, reason: 'invalid_payload' })
  })

  it('rejects an accept without jobId', () => {
    const r = parseInbound(JSON.stringify({ type: 'accept' }))
    expect(r.ok).toBe(false)
  })

  it('rejects a reject without reason', () => {
    const r = parseInbound(JSON.stringify({ type: 'reject', jobId: 'j' }))
    expect(r.ok).toBe(false)
  })

  it('rejects a fail with non-bool retryable', () => {
    const r = parseInbound(
      JSON.stringify({ type: 'fail', jobId: 'j', error: 'e', retryable: 'yes' }),
    )
    expect(r.ok).toBe(false)
  })

  it('rejects a completeJson without result field', () => {
    const r = parseInbound(JSON.stringify({ type: 'completeJson', jobId: 'j' }))
    expect(r.ok).toBe(false)
  })

  it('rejects a logBatch whose entries field is not an array', () => {
    const r = parseInbound(JSON.stringify({ type: 'logBatch', entries: 'oops' }))
    expect(r.ok).toBe(false)
  })

  it('rejects a logBatch whose entry is malformed', () => {
    const r = parseInbound(
      JSON.stringify({
        type: 'logBatch',
        entries: [{ ts: 't', level: 'info', category: 'c' }], // missing message
      }),
    )
    expect(r.ok).toBe(false)
  })

  it('rejects a logBatch whose entry has a bad level', () => {
    const r = parseInbound(
      JSON.stringify({
        type: 'logBatch',
        entries: [{ ts: 't', level: 'verbose', category: 'c', message: 'm' }],
      }),
    )
    expect(r.ok).toBe(false)
  })

  it.each([
    ['ts non-string', { ts: 1, level: 'info', category: 'c', message: 'm' }],
    ['category non-string', { ts: 't', level: 'info', category: 1, message: 'm' }],
    ['message non-string', { ts: 't', level: 'info', category: 'c', message: 1 }],
    ['jobId non-string', { ts: 't', level: 'info', category: 'c', message: 'm', jobId: 1 }],
    ['non-object', 'not-an-object'],
  ])('rejects logBatch entry %s', (_label, entry) => {
    const r = parseInbound(JSON.stringify({ type: 'logBatch', entries: [entry] }))
    expect(r.ok).toBe(false)
  })

  it.each([
    ['missing machineName', { ...minimalCaps(), machineName: 1 }],
    ['missing username', { ...minimalCaps(), username: 1 }],
    ['missing agentVersion', { ...minimalCaps(), agentVersion: 1 }],
    ['missing engine', { ...minimalCaps(), engine: 1 }],
    ['vramTotalGb not number', { ...minimalCaps(), vramTotalGb: 'x' }],
    ['vramThresholdGb not number', { ...minimalCaps(), vramThresholdGb: 'x' }],
    ['autoEnabled not bool', { ...minimalCaps(), autoEnabled: 'no' }],
    ['autoStart not bool', { ...minimalCaps(), autoStart: 'yes' }],
    ['supportedModels not array', { ...minimalCaps(), supportedModels: 'x' }],
    ['supportedModels has non-string', { ...minimalCaps(), supportedModels: [1] }],
    ['capabilities is array', []],
    ['capabilities is null', null],
  ])('rejects hello whose capabilities are %s', (_label, caps) => {
    const r = parseInbound(JSON.stringify({ type: 'hello', authToken: 't', capabilities: caps }))
    expect(r.ok).toBe(false)
  })

  it('rejects heartbeat with non-string non-null currentJobId', () => {
    const r = parseInbound(
      JSON.stringify({
        type: 'heartbeat',
        capabilities: minimalCaps(),
        currentJobId: 42,
      }),
    )
    expect(r.ok).toBe(false)
  })

  it('parses a completeJson with a prompt override', () => {
    const r = parseInbound(
      JSON.stringify({
        type: 'completeJson',
        jobId: 'j',
        result: { a: 1 },
        prompt: 'p',
      }),
    )
    if (!r.ok) throw new Error('expected ok')
    if (r.frame.type === 'completeJson') {
      expect(r.frame.prompt).toBe('p')
    }
  })

  it('rejects completeJson with non-string jobId', () => {
    const r = parseInbound(JSON.stringify({ type: 'completeJson', jobId: 42, result: {} }))
    expect(r.ok).toBe(false)
  })

  it('rejects reject with non-string jobId', () => {
    const r = parseInbound(JSON.stringify({ type: 'reject', jobId: 42, reason: 'r' }))
    expect(r.ok).toBe(false)
  })

  it('rejects fail with non-string jobId', () => {
    const r = parseInbound(JSON.stringify({ type: 'fail', jobId: 42, error: 'e', retryable: true }))
    expect(r.ok).toBe(false)
  })

  it('rejects fail with non-string error', () => {
    const r = parseInbound(JSON.stringify({ type: 'fail', jobId: 'j', error: 1, retryable: true }))
    expect(r.ok).toBe(false)
  })

  it('rejects heartbeat with malformed capabilities', () => {
    const r = parseInbound(JSON.stringify({ type: 'heartbeat', capabilities: 'oops' }))
    expect(r.ok).toBe(false)
  })

  it('accepts a logBatch with a valid entry (covers isLogEntry true-path)', () => {
    const r = parseInbound(
      JSON.stringify({
        type: 'logBatch',
        entries: [
          {
            ts: '2026-05-25T12:00:00Z',
            level: 'info',
            category: 'engine',
            message: 'hi',
            jobId: 'j',
          },
        ],
      }),
    )
    if (!r.ok) throw new Error('expected ok')
    if (r.frame.type === 'logBatch') {
      expect(r.frame.entries[0]?.jobId).toBe('j')
    }
  })
})

function minimalCaps() {
  return {
    machineName: 'r',
    username: 'u',
    agentVersion: 'v',
    engine: 'synthetic',
    vramTotalGb: 1,
    vramThresholdGb: 1,
    autoEnabled: true,
    autoStart: false,
    supportedModels: [],
  }
}

describe('parseInbound worker settings', () => {
  const capabilities = (extra: Record<string, unknown>) => ({
    machineName: 'rig',
    username: 'webber',
    agentVersion: '0.4.14',
    engine: 'multi',
    vramTotalGb: 24,
    vramThresholdGb: 12,
    autoEnabled: true,
    autoStart: true,
    supportedModels: [],
    ...extra,
  })

  const heartbeatSettings = (extra: Record<string, unknown>) => {
    const result = parseInbound(
      JSON.stringify({ type: 'heartbeat', capabilities: capabilities(extra) }),
    )
    if (!result.ok || result.frame.type !== 'heartbeat') throw new Error('not parsed')
    const { autoUpdate, startMinimised, userPresence, onlyWhenIdle } = result.frame.capabilities
    return { autoUpdate, startMinimised, userPresence, onlyWhenIdle }
  }

  it('keeps autoUpdate and startMinimised when a worker reports them', () => {
    expect(
      heartbeatSettings({
        autoUpdate: true,
        startMinimised: false,
        userPresence: 'active',
        onlyWhenIdle: true,
      }),
    ).toEqual({
      autoUpdate: true,
      startMinimised: false,
      userPresence: 'active',
      onlyWhenIdle: true,
    })
  })

  it('reads them as unknown when an older worker leaves them out', () => {
    expect(heartbeatSettings({})).toEqual({
      autoUpdate: undefined,
      startMinimised: undefined,
      userPresence: undefined,
      onlyWhenIdle: undefined,
    })
  })

  // worker-pool.md#machine-id: exactly 32 lowercase hex characters, anything else unknown.
  it('keeps a well-formed machine id and reads any other as unknown', () => {
    const machineIdOf = (machineId: unknown) => {
      const result = parseInbound(
        JSON.stringify({ type: 'heartbeat', capabilities: capabilities({ machineId }) }),
      )
      if (!result.ok || result.frame.type !== 'heartbeat') throw new Error('not parsed')
      return result.frame.capabilities.machineId
    }
    const id = '0123456789abcdef0123456789abcdef'
    expect(machineIdOf(id)).toBe(id)
    for (const odd of [id.toUpperCase(), id.slice(1), `${id}0`, 42, null, undefined]) {
      expect(machineIdOf(odd)).toBeUndefined()
    }
  })

  // worker-pool.md, "A worker whose GPU is held".
  it('keeps whether other work holds the GPU, and reads anything but a boolean as unknown', () => {
    const heldOf = (gpuHeldByOthers: unknown) => {
      const result = parseInbound(
        JSON.stringify({ type: 'heartbeat', capabilities: capabilities({ gpuHeldByOthers }) }),
      )
      if (!result.ok || result.frame.type !== 'heartbeat') throw new Error('not parsed')
      return result.frame.capabilities.gpuHeldByOthers
    }
    expect(heldOf(true)).toBe(true)
    expect(heldOf(false)).toBe(false)
    for (const odd of ['yes', 1, null, undefined]) expect(heldOf(odd)).toBeUndefined()
  })

  it('reads a non-boolean value as unknown and never fails the frame', () => {
    expect(
      heartbeatSettings({
        autoUpdate: 'yes',
        startMinimised: null,
        userPresence: 'away',
        onlyWhenIdle: 1,
      }),
    ).toEqual({
      autoUpdate: undefined,
      startMinimised: undefined,
      userPresence: undefined,
      onlyWhenIdle: undefined,
    })
  })
})
