import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import type { WorkerView } from '../../src/shared/types/worker'
import { TokenFile } from '../client/index'
import { runCli } from '../main'

const STUDIO = 'https://studio.test'
const HELD_ID = 'b1adff14-a81c-4404-a65b-b56060fb2e32'
const FREE_ID = 'c2bd0e25-0000-4000-8000-000000000000'
const OFFLINE_ID = '34fe7c72-0000-4000-8000-000000000000'
const REASON = 'RAM pressure: sd-cli holds 21-27 GB'

const worker = (overrides: Partial<WorkerView>): WorkerView => ({
  id: FREE_ID,
  machineName: 'LAPTOP',
  username: 'webber',
  agentVersion: '0.4.20',
  engine: 'multi',
  vramTotalGb: 23.988281,
  vramThresholdGb: 20,
  autoEnabled: true,
  autoStart: true,
  supportedModels: [],
  status: 'idle',
  lastHeartbeatAt: '2026-10-21T14:00:00.000Z',
  registeredAt: '2026-06-01T10:00:00.000Z',
  currentJobId: null,
  freshnessSeconds: 12,
  paused: false,
  ...overrides,
})

let workers: WorkerView[]
let releasedJobIds: string[]
let sent: { method: string; path: string; body: unknown }[]
let out: string[]
let error: string[]
let tokenFile: TokenFile

const run = (...argv: string[]) =>
  runCli([...argv, '--studio', STUDIO], {
    out: (text) => out.push(text),
    error: (text) => error.push(text),
    fetchImpl: (async (url: string, init?: RequestInit) => {
      const path = url.replace(STUDIO, '')
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : null
      sent.push({ method, path, body })
      if (method === 'GET' && path === '/api/v1/generation/workers')
        return Response.json({ workers })
      if (method === 'PATCH' && path.startsWith('/api/v1/generation/workers/')) {
        const { paused, reason } = body as { paused: boolean; reason?: string }
        return Response.json({
          ok: true,
          paused,
          pausedAt: paused ? '2026-10-21T14:30:00.000Z' : null,
          pauseReason: paused ? (reason ?? null) : null,
          pausedBy: paused ? 'agent-cli (on behalf of 7d3e91ab)' : null,
        })
      }
      if (method === 'DELETE' && path === `/api/v1/generation/workers/${OFFLINE_ID}`)
        return Response.json({ ok: true, releasedJobIds })
      return Response.json({ error: 'not found' }, { status: 404 })
    }) as unknown as typeof fetch,
    tokenFile,
    openBrowser: async () => false,
  })

beforeEach(async () => {
  tokenFile = new TokenFile(join(await mkdtemp(join(tmpdir(), 'studio-cli-workers-')), 'token'))
  await tokenFile.write({
    version: 1,
    studio: STUDIO,
    tokenId: 'a1b2c3d4-0000-0000-0000-000000000000',
    label: 'agent-cli',
    accessToken: 'msa_secret_access',
    accessExpiresAt: '2999-01-01T00:00:00.000Z',
    refreshToken: 'msr_secret_refresh',
    refreshExpiresAt: '2999-01-01T00:00:00.000Z',
  })
  workers = [
    worker({ id: FREE_ID }),
    worker({
      id: HELD_ID,
      machineName: 'PCWebber',
      status: 'online',
      paused: true,
      pausedAt: '2026-10-21T12:05:00.000Z',
      pauseReason: REASON,
      pausedBy: 'agent-cli (on behalf of 7d3e91ab)',
    }),
  ]
  releasedJobIds = []
  sent = []
  out = []
  error = []
})

describe('yarn studio workers list', () => {
  it('prints one line per worker, a held one with its reason', async () => {
    expect(await run('workers', 'list')).toBe(0)

    const lines = out.join('\n').split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatch(/^c2bd0e25 {2}LAPTOP {4}idle {4}24 GB {2}seen 12s ago {2}-$/)
    expect(lines[1]).toContain('b1adff14  PCWebber  online')
    expect(lines[1]).toContain(
      `paused 2026-10-21 12:05 by agent-cli (on behalf of 7d3e91ab) · reason: ${REASON}`,
    )
  })

  it('says so when the studio has no workers', async () => {
    workers = []
    expect(await run('workers', 'list')).toBe(0)
    expect(out).toEqual(['No workers.'])
  })

  it('prints the studio answer with --json', async () => {
    expect(await run('workers', 'list', '--json')).toBe(0)
    expect(JSON.parse(out[0] ?? '')).toEqual({ workers })
  })
})

describe('yarn studio workers pause', () => {
  it('refuses without a reason, sending nothing', async () => {
    expect(await run('workers', 'pause', 'c2bd')).toBe(2)
    expect(sent).toEqual([])
    expect(error).toEqual([
      'A reason is required to pause a worker; nothing was sent',
      'fix: yarn studio workers pause c2bd --reason "<why>"',
    ])
  })

  it('pauses with the reason by a unique prefix, echoing the change', async () => {
    expect(await run('workers', 'pause', 'c2bd', '--reason', REASON)).toBe(0)

    expect(out).toEqual([`~ c2bd0e25 LAPTOP paused no -> yes · reason: ${REASON}`])
    expect(sent.at(-1)).toEqual({
      method: 'PATCH',
      path: `/api/v1/generation/workers/${FREE_ID}`,
      body: { paused: true, reason: REASON },
    })
  })

  it('shows the change on --dry-run and writes nothing', async () => {
    expect(await run('workers', 'pause', 'c2bd', '--reason', REASON, '--dry-run')).toBe(0)

    expect(out).toEqual([
      `would ~ c2bd0e25 LAPTOP paused no -> yes · reason: ${REASON} (dry run; nothing was sent)`,
    ])
    expect(sent.map((request) => request.method)).toEqual(['GET'])
  })

  it('refuses an unknown id with the list as the fix', async () => {
    expect(await run('workers', 'pause', 'ffff', '--reason', REASON)).toBe(3)
    expect(error).toEqual([
      'No worker starts with ffff; nothing was sent',
      'fix: yarn studio workers list',
    ])
    expect(sent.map((request) => request.method)).toEqual(['GET'])
  })

  it('refuses a prefix shorter than four characters', async () => {
    expect(await run('workers', 'pause', 'c2', '--reason', REASON)).toBe(2)
    expect(error).toEqual([
      '"c2" is no worker id: give at least 4 of its characters; nothing was sent',
      'fix: yarn studio workers list',
    ])
    expect(sent).toEqual([])
  })

  it('refuses an ambiguous prefix with its candidates', async () => {
    workers = [worker({ id: 'c2bd0e25-1111' }), worker({ id: 'c2bd9999-2222', machineName: 'NAS' })]
    expect(await run('workers', 'pause', 'c2bd', '--reason', REASON)).toBe(2)
    expect(error).toEqual([
      'c2bd names 2 workers: c2bd0e25 LAPTOP; c2bd9999 NAS; nothing was sent',
      'fix: give more characters of the id',
    ])
  })
})

describe('yarn studio workers remove', () => {
  beforeEach(() => {
    workers = [...workers, worker({ id: OFFLINE_ID, machineName: 'bb-c9', status: 'offline' })]
  })

  it('removes an offline worker by a unique prefix, naming it', async () => {
    expect(await run('workers', 'remove', '34fe')).toBe(0)

    expect(out).toEqual(['- 34fe7c72 bb-c9'])
    expect(sent.at(-1)).toEqual({
      method: 'DELETE',
      path: `/api/v1/generation/workers/${OFFLINE_ID}`,
      body: null,
    })
  })

  it('removes a disabled worker, which is offered nothing', async () => {
    workers = [worker({ id: OFFLINE_ID, machineName: 'bb-c9', status: 'disabled' })]
    expect(await run('workers', 'remove', '34fe')).toBe(0)
    expect(sent.map((request) => request.method)).toEqual(['GET', 'DELETE'])
  })

  it('names the jobs the studio took back from it', async () => {
    releasedJobIds = ['62ca10f2-3c0f-45c8-9931-96d4172da15c']
    expect(await run('workers', 'remove', '34fe')).toBe(0)
    expect(out).toEqual(['- 34fe7c72 bb-c9 · back in the queue: 62ca10f2'])
  })

  it('prints the studio answer with --json', async () => {
    expect(await run('workers', 'remove', '34fe', '--json')).toBe(0)
    expect(JSON.parse(out[0] ?? '')).toEqual({ workerId: OFFLINE_ID, releasedJobIds: [] })
  })

  it('shows the change on --dry-run and writes nothing', async () => {
    expect(await run('workers', 'remove', '34fe', '--dry-run')).toBe(0)
    expect(out).toEqual(['would - 34fe7c72 bb-c9 (dry run; nothing was sent)'])
    expect(sent.map((request) => request.method)).toEqual(['GET'])
  })

  it.each(['online', 'idle'] as const)('refuses a worker that is %s', async (status) => {
    workers = [worker({ id: HELD_ID, machineName: 'PCWebber', status })]
    expect(await run('workers', 'remove', 'b1ad')).toBe(2)
    expect(error).toEqual([
      `PCWebber is ${status}: a worker is removed while it is offline; nothing was sent`,
      'fix: yarn studio workers pause b1adff14 --reason "<why>"',
    ])
    expect(sent.map((request) => request.method)).toEqual(['GET'])
  })

  it('refuses an offline worker that still holds a job', async () => {
    workers = [
      worker({ id: OFFLINE_ID, machineName: 'bb-c9', status: 'offline', currentJobId: 'job-1' }),
    ]
    expect(await run('workers', 'remove', '34fe')).toBe(2)
    expect(error[0]).toBe('bb-c9 still holds job job-1; nothing was sent')
    expect(sent.map((request) => request.method)).toEqual(['GET'])
  })

  it('refuses an unknown id with the list as the fix', async () => {
    expect(await run('workers', 'remove', 'ffff')).toBe(3)
    expect(error).toEqual([
      'No worker starts with ffff; nothing was sent',
      'fix: yarn studio workers list',
    ])
  })
})

describe('yarn studio workers resume', () => {
  it('resumes a held worker, echoing the change', async () => {
    expect(await run('workers', 'resume', 'b1adff14')).toBe(0)

    expect(out).toEqual(['~ b1adff14 PCWebber paused yes -> no'])
    expect(sent.at(-1)).toEqual({
      method: 'PATCH',
      path: `/api/v1/generation/workers/${HELD_ID}`,
      body: { paused: false },
    })
  })

  it('passes an optional reason along', async () => {
    expect(await run('workers', 'resume', 'b1ad', '--reason', 'gpu slots landed')).toBe(0)

    expect(out).toEqual(['~ b1adff14 PCWebber paused yes -> no · reason: gpu slots landed'])
    expect(sent.at(-1)?.body).toEqual({ paused: false, reason: 'gpu slots landed' })
  })

  it('shows the change on --dry-run and writes nothing', async () => {
    expect(await run('workers', 'resume', 'b1ad', '--dry-run')).toBe(0)
    expect(out).toEqual(['would ~ b1adff14 PCWebber paused yes -> no (dry run; nothing was sent)'])
    expect(sent.map((request) => request.method)).toEqual(['GET'])
  })
})
