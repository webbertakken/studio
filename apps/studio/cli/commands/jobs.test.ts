// Rules: generation-queue.md (Resolved failures): `jobs resolve` marks failed jobs resolved with a
// reason; `jobs list` leaves them out unless `--resolved` asks; `jobs show` finds them.
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import type { GlobalJobView } from '../../src/shared/types/worker'
import { TokenFile } from '../client/index'
import { runCli } from '../main'

const STUDIO = 'https://studio.test'
const JOBS = '/api/v1/generation/jobs'
const FIRST = '0696a795-0c22-4e28-8e3f-39d1f9135cab'
const SECOND = '860174c2-1888-44e8-8c72-d2dee39793e6'

const job = (overrides: Partial<GlobalJobView>): GlobalJobView => ({
  id: FIRST,
  isPrivate: false,
  gameId: '__prototype__',
  kind: 'svg',
  model: 'unlimited-svg',
  vramGbEstimate: 14,
  status: 'failed',
  attempts: 1,
  retryAt: null,
  claimedBy: null,
  lastWorkerId: null,
  claimedAt: null,
  startedAt: null,
  completedAt: null,
  updatedAt: '2026-12-13T22:27:22.666Z',
  lastError: 'out of device memory',
  prompt: null,
  progress: null,
  resultPath: null,
  resolvedAt: null,
  resolvedBy: null,
  resolution: null,
  lent: null,
  ...overrides,
})

let jobs: GlobalJobView[]
let total: number
let sent: { method: string; path: string; body: unknown }[]
let out: string[]
let error: string[]
let tokenFile: TokenFile

/** The addresses that were asked, by name: a list and its count go out together, in either order. */
const asked = (): string[] => sent.map(({ path }) => path).toSorted()

const run = (...argv: string[]) =>
  runCli([...argv, '--studio', STUDIO], {
    out: (text) => out.push(text),
    error: (text) => error.push(text),
    fetchImpl: (async (url: string, init?: RequestInit) => {
      const path = url.replace(STUDIO, '')
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : null
      sent.push({ method, path, body })
      if (method === 'GET' && path.startsWith(`${JOBS}/all`)) return Response.json({ jobs })
      if (method === 'GET' && path.startsWith(`${JOBS}/counts`)) {
        const { gameId, status, lastWorkerId } = job({})
        return Response.json({ counts: [{ gameId, status, lastWorkerId, jobs: total }] })
      }
      if (method === 'POST' && path === `${JOBS}/resolve`) {
        const { ids } = body as { ids: string[] }
        return Response.json({ resolved: ids, unchanged: [] })
      }
      return Response.json({ error: 'not found' }, { status: 404 })
    }) as unknown as typeof fetch,
    tokenFile,
    openBrowser: async () => false,
  })

beforeEach(async () => {
  tokenFile = new TokenFile(join(await mkdtemp(join(tmpdir(), 'studio-cli-jobs-')), 'token'))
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
  jobs = [job({ id: FIRST }), job({ id: SECOND, lastError: 'no SVG in the output' })]
  total = jobs.length
  sent = []
  out = []
  error = []
})

describe('jobs list', () => {
  it('asks for open jobs only by default', async () => {
    expect(await run('jobs', 'list', '--status', 'failed')).toBe(0)

    expect(asked()).toEqual([`${JOBS}/all?status=failed`, `${JOBS}/counts?status=failed`])
  })

  it('says how many jobs there are, not how many it read', async () => {
    total = 20_015

    expect(await run('jobs', 'list')).toBe(0)

    expect(out.join('\n')).toContain('… 20013 more of 20015')
  })

  it('lists resolved failures with who resolved them and why', async () => {
    jobs = [
      job({
        resolvedAt: '2026-12-14T05:00:00.000Z',
        resolvedBy: 'agent-cli (on behalf of 7d3e91ab)',
        resolution: 'fixed in studio-worker 0.4.49',
      }),
    ]

    expect(await run('jobs', 'list', '--resolved', 'only')).toBe(0)

    expect(asked()[0]).toBe(`${JOBS}/all?resolved=only`)
    expect(out.join('\n')).toContain(
      'resolved 2026-12-14 05:00 by agent-cli (on behalf of 7d3e91ab): fixed in studio-worker 0.4.49',
    )
  })

  it('refuses a resolved filter it does not know', async () => {
    expect(await run('jobs', 'list', '--resolved', 'yes')).toBe(2)

    expect(sent).toEqual([])
  })
})

describe('jobs show', () => {
  it('finds a resolved job and shows its resolution', async () => {
    jobs = [
      job({ resolvedAt: '2026-12-14T05:00:00.000Z', resolvedBy: 'Webber', resolution: 'no fault' }),
    ]

    expect(await run('jobs', 'show', '0696')).toBe(0)

    expect(asked()[0]).toBe(`${JOBS}/all?resolved=include`)
    expect(out.join('\n')).toContain('resolved  2026-12-14 05:00 by Webber: no fault')
  })
})

describe('jobs resolve', () => {
  it('resolves failed jobs named by id or prefix, with the reason', async () => {
    expect(await run('jobs', 'resolve', '0696', SECOND, '--reason', 'fixed')).toBe(0)

    expect(sent).toEqual([
      { method: 'GET', path: `${JOBS}/all?status=failed`, body: null },
      { method: 'POST', path: `${JOBS}/resolve`, body: { ids: [FIRST, SECOND], reason: 'fixed' } },
    ])
    expect(out.join('\n')).toContain('resolved 2 jobs: fixed')
  })

  it('looks only in the project it is given', async () => {
    expect(
      await run('jobs', 'resolve', '0696', '--project', '__prototype__', '--reason', 'r'),
    ).toBe(0)

    expect(asked()[0]).toBe(`${JOBS}/all?project=__prototype__&status=failed`)
  })

  it('requires a reason, and sends nothing without one', async () => {
    expect(await run('jobs', 'resolve', '0696')).toBe(2)

    expect(error.join('\n')).toContain('A reason is required')
    expect(sent).toEqual([])
  })

  it('names a reference no open failure starts with, and resolves nothing', async () => {
    expect(await run('jobs', 'resolve', '0696', 'ffff', '--reason', 'fixed')).toBe(3)

    expect(error.join('\n')).toContain('No open failure starts with ffff')
    expect(sent.filter((request) => request.method === 'POST')).toEqual([])
  })

  it('refuses a reference that names more than one failure', async () => {
    jobs = [job({ id: 'bench-v1-g02' }), job({ id: 'bench-v1-g08' })]

    expect(await run('jobs', 'resolve', 'bench-v1', '--reason', 'fixed')).toBe(2)

    expect(sent.filter((request) => request.method === 'POST')).toEqual([])
  })

  it('shows what it would resolve on a dry run, and sends nothing', async () => {
    expect(await run('jobs', 'resolve', '0696', '--reason', 'fixed', '--dry-run')).toBe(0)

    expect(out.join('\n')).toContain('would resolve 1 job: fixed (dry run; nothing was sent)')
    expect(sent.filter((request) => request.method === 'POST')).toEqual([])
  })
})
