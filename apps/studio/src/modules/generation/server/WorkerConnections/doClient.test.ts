/**
 * Tests for the DO RPC helper.
 *
 * The helper is a thin wrapper that locates the singleton
 * `WorkerConnections` DO via `idFromName('global')`, attaches a
 * standard set of headers, and dispatches `/notify-job-*` POSTs.
 *
 * Tests use a fake `DurableObjectNamespace` that captures the request
 * the helper would have sent.
 */
import { describe, expect, it, vi } from 'vitest'
import {
  buildClientConnectRequest,
  buildConnectRequest,
  forwardClientConnect,
  forwardConnect,
  notifyJobCompleted,
  notifyJobCreated,
  notifyWorkerDeleted,
  readLiveWorkers,
} from './doClient'

function makeFakeNamespace() {
  const captures: { url: string; method: string; body?: unknown }[] = []
  const stub = {
    fetch: vi.fn(async (input: Request | string, init?: RequestInit) => {
      const req = typeof input === 'string' ? new Request(input, init) : input
      const url = req.url
      const method = req.method
      let body: unknown = undefined
      if (method === 'POST') {
        try {
          body = await req.clone().json()
        } catch {
          body = await req.clone().text()
        }
      }
      captures.push({ url, method, body })
      return new Response(null, { status: 204 })
    }),
  }
  const namespace = {
    idFromName: vi.fn((name: string) => ({ _idForName: name })),
    get: vi.fn(() => stub),
  }
  return {
    namespace: namespace as unknown as DurableObjectNamespace,
    captures,
    stub,
  }
}

describe('notifyJobCreated', () => {
  it('forwards the job descriptor to the singleton DO', async () => {
    const fake = makeFakeNamespace()
    await notifyJobCreated(fake.namespace, {
      jobId: 'j',
      gameId: 'g',
      model: 'synthetic',
      vramGbEstimate: 4,
      kind: 'image',
      modelSource: null,
      taskInput: null,
    })
    expect(fake.namespace.idFromName).toHaveBeenCalledWith('global')
    expect(fake.captures[0]?.url).toContain('/notify-job-created')
    expect(fake.captures[0]?.method).toBe('POST')
    expect(fake.captures[0]?.body).toEqual({
      jobId: 'j',
      gameId: 'g',
      model: 'synthetic',
      vramGbEstimate: 4,
      kind: 'image',
      modelSource: null,
      taskInput: null,
    })
  })

  it('does not throw on a non-2xx response (best-effort)', async () => {
    const fake = makeFakeNamespace()
    fake.stub.fetch.mockResolvedValueOnce(new Response('boom', { status: 500 }))
    await notifyJobCreated(fake.namespace, {
      jobId: 'j',
      gameId: 'g',
      model: 'synthetic',
      vramGbEstimate: 4,
      kind: 'image',
      modelSource: null,
      taskInput: null,
    })
    // No exception bubbles up — the caller wraps in waitUntil and we
    // don't want to take the route down on a transient DO failure.
  })

  it('swallows network errors', async () => {
    const fake = makeFakeNamespace()
    fake.stub.fetch.mockRejectedValueOnce(new Error('net'))
    await expect(
      notifyJobCreated(fake.namespace, {
        jobId: 'j',
        gameId: 'g',
        model: 'synthetic',
        vramGbEstimate: 4,
        kind: 'image',
        modelSource: null,
        taskInput: null,
      }),
    ).resolves.toBeUndefined()
  })
})

describe('notifyJobCompleted', () => {
  const completed = { workerId: 'w-1', jobId: 'job-1', gameId: 'game-of-elements' }

  it('posts the worker, the job and its game to the singleton DO', async () => {
    const fake = makeFakeNamespace()
    await notifyJobCompleted(fake.namespace, completed)
    expect(fake.captures[0]?.url).toContain('/notify-job-completed')
    expect(fake.captures[0]?.body).toEqual(completed)
  })

  it('swallows fetch errors', async () => {
    const fake = makeFakeNamespace()
    fake.stub.fetch.mockRejectedValueOnce(new Error('net'))
    await expect(notifyJobCompleted(fake.namespace, completed)).resolves.toBeUndefined()
  })
})

describe('notifyWorkerDeleted', () => {
  it('posts the workerId to /notify-worker-deleted on the singleton DO', async () => {
    const fake = makeFakeNamespace()
    await notifyWorkerDeleted(fake.namespace, 'w-1')
    expect(fake.namespace.idFromName).toHaveBeenCalledWith('global')
    expect(fake.captures[0]?.url).toContain('/notify-worker-deleted')
    expect(fake.captures[0]?.method).toBe('POST')
    expect(fake.captures[0]?.body).toEqual({ workerId: 'w-1' })
  })

  it('swallows fetch errors (best-effort)', async () => {
    const fake = makeFakeNamespace()
    fake.stub.fetch.mockRejectedValueOnce(new Error('net'))
    await expect(notifyWorkerDeleted(fake.namespace, 'w-1')).resolves.toBeUndefined()
  })
})

describe('forwardClientConnect', () => {
  it('rewrites to /connect-client and echoes a clean subprotocol (no token)', async () => {
    const fake = makeFakeNamespace()
    fake.stub.fetch.mockResolvedValueOnce(new Response(null, { status: 200 }))
    const original = new Request('https://ignored/graphics/api/realtime', {
      method: 'GET',
      headers: { Upgrade: 'websocket', 'Sec-WebSocket-Protocol': 'studio-realtime, secret-token' },
    })
    const response = await forwardClientConnect(fake.namespace, original, 'studio-realtime')
    expect(response.status).toBe(200)
    const forwarded = fake.stub.fetch.mock.calls[0]?.[0] as Request
    expect(new URL(forwarded.url).pathname).toBe('/connect-client')
    expect(forwarded.headers.get('Sec-WebSocket-Protocol')).toBe('studio-realtime')
    expect(forwarded.headers.get('Upgrade')).toBe('websocket')
  })
})

describe('buildClientConnectRequest', () => {
  it('strips the token, keeping only the marker subprotocol', () => {
    const original = new Request('https://ignored/graphics/api/realtime', {
      method: 'GET',
      headers: { Upgrade: 'websocket', 'Sec-WebSocket-Protocol': 'studio-realtime, secret-token' },
    })
    const forwarded = buildClientConnectRequest(original, 'studio-realtime')
    expect(forwarded.headers.get('Sec-WebSocket-Protocol')).toBe('studio-realtime')
    expect(new URL(forwarded.url).pathname).toBe('/connect-client')
  })

  it('leaves the subprotocol header unset when the request had none', () => {
    const original = new Request('https://ignored/graphics/api/realtime', {
      method: 'GET',
      headers: { Upgrade: 'websocket' },
    })
    const forwarded = buildClientConnectRequest(original, 'studio-realtime')
    expect(forwarded.headers.get('Sec-WebSocket-Protocol')).toBeNull()
  })
})

describe('forwardConnect', () => {
  it('hands the rewritten upgrade Request to the DO and returns its Response', async () => {
    const fake = makeFakeNamespace()
    // 101 isn't constructible in node-fetch, so use 200 as the
    // simulated DO response and assert the path through forwardConnect.
    fake.stub.fetch.mockResolvedValueOnce(new Response(null, { status: 200 }))
    const original = new Request('https://ignored/graphics/api/workers/w-1/connect', {
      method: 'GET',
      headers: { Upgrade: 'websocket', Authorization: 'Bearer t' },
    })
    const response = await forwardConnect(fake.namespace, original, 'w-1')
    expect(response.status).toBe(200)
    const forwarded = fake.stub.fetch.mock.calls[0]?.[0] as Request
    expect(forwarded.headers.get('X-Worker-Id')).toBe('w-1')
    expect(forwarded.headers.get('Upgrade')).toBe('websocket')
  })
})

describe('buildConnectRequest', () => {
  it('preserves the upgrade headers and adds X-Worker-Id', () => {
    const original = new Request('https://ignored/graphics/api/workers/w-1/connect', {
      method: 'GET',
      headers: {
        Upgrade: 'websocket',
        'Sec-WebSocket-Key': 'k',
        'Sec-WebSocket-Version': '13',
        Authorization: 'Bearer t',
      },
    })
    const forwarded = buildConnectRequest(original, 'w-1')
    expect(forwarded.headers.get('Upgrade')).toBe('websocket')
    expect(forwarded.headers.get('Sec-WebSocket-Key')).toBe('k')
    expect(forwarded.headers.get('X-Worker-Id')).toBe('w-1')
    // Path is rewritten to the DO's /connect route.
    expect(new URL(forwarded.url).pathname).toBe('/connect')
  })
})

describe('readLiveWorkers', () => {
  function namespaceAnswering(answer: () => Promise<Response>) {
    const fetch = vi.fn(async (_input: string) => answer())
    const namespace = { idFromName: vi.fn(() => ({})), get: vi.fn(() => ({ fetch })) }
    return { namespace: namespace as unknown as DurableObjectNamespace, fetch }
  }

  it('reads the live sessions from the singleton DO', async () => {
    const capabilities = {
      machineName: 'weaver',
      username: 'webber',
      agentVersion: '1.2.3',
      engine: 'comfy',
      vramTotalGb: 24,
      vramThresholdGb: 20,
      autoEnabled: true,
      autoStart: false,
      supportedModels: ['flux'],
    }
    const live = [{ workerId: 'w-1', capabilities, lastHeartbeatAt: 5, currentJobId: null }]
    const fake = namespaceAnswering(async () => Response.json({ workers: live }))
    expect(await readLiveWorkers(fake.namespace)).toEqual(live)
    expect(fake.fetch.mock.calls[0]?.[0]).toBe('https://do/live-workers')
  })

  it('throws naming the field when the DO answers a session that does not read', async () => {
    const live = [{ workerId: 'w-1', capabilities: {}, lastHeartbeatAt: 5, currentJobId: null }]
    const fake = namespaceAnswering(async () => Response.json({ workers: live }))
    await expect(readLiveWorkers(fake.namespace)).rejects.toThrow(
      'live workers: workers[0].capabilities.machineName: Expected string, got undefined',
    )
  })

  it('throws when the DO answers an error, so the caller never guesses', async () => {
    const fake = namespaceAnswering(async () => new Response('boom', { status: 500 }))
    await expect(readLiveWorkers(fake.namespace)).rejects.toThrow('Live workers failed: HTTP 500')
  })

  it('throws when the DO cannot be reached', async () => {
    const fake = namespaceAnswering(async () => {
      throw new Error('unreachable')
    })
    await expect(readLiveWorkers(fake.namespace)).rejects.toThrow('unreachable')
  })
})
