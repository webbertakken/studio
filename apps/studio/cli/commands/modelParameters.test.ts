import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { ModelParameters, type ParameterValues } from '../../src/shared/types/modelParameters'
import { musicParameters } from '../../src/test/musicParameters'
import { TokenFile } from '../client/index'
import { runCli } from '../main'

const STUDIO = 'https://studio.test'
const MODEL = 'ace-music-v1-flash'
const PATH = `/api/v1/generation/models/${MODEL}/parameters`

/** The overrides by holder: `team`, `mine` or `app:<id>`. */
let overrides: Record<string, ParameterValues>
let sent: { method: string; path: string; body: unknown }[]
let out: string[]
let error: string[]
let tokenFile: TokenFile

const view = (own = 'mine') => ({
  modelId: MODEL,
  own,
  parameters: musicParameters({ team: overrides['team'] ?? {}, own: overrides[own] ?? {} }),
})

const run = (...argv: string[]) =>
  runCli([...argv, '--studio', STUDIO], {
    out: (text) => out.push(text),
    error: (text) => error.push(text),
    fetchImpl: (async (url: string, init?: RequestInit) => {
      const path = decodeURIComponent(url.replace(STUDIO, ''))
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : null
      sent.push({ method, path, body })
      const [route, query = ''] = path.split('?')
      if (method === 'GET' && route === PATH) {
        return Response.json(view(new URLSearchParams(query).get('for') ?? 'mine'))
      }
      if (method === 'PUT' && path.startsWith(`${PATH}/`)) {
        const key = path.slice(PATH.length + 1)
        const { value, for: holder = 'mine' } = body as {
          value: number | string | boolean | null
          for?: string
        }
        const { [key]: _cleared, ...kept } = overrides[holder] ?? {}
        overrides = { ...overrides, [holder]: value === null ? kept : { ...kept, [key]: value } }
        return Response.json({ ...view(holder === 'team' ? 'mine' : holder), changed: true })
      }
      return Response.json({ error: 'not found' }, { status: 404 })
    }) as unknown as typeof fetch,
    tokenFile,
    openBrowser: async () => false,
  })

beforeEach(async () => {
  tokenFile = new TokenFile(join(await mkdtemp(join(tmpdir(), 'studio-cli-params-')), 'token'))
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
  overrides = {
    team: { cfg_scale: 3 },
    mine: { 'sampling.plan.temperature': 0.8 },
    'app:minis': { sampler: 'euler' },
  }
  sent = []
  out = []
  error = []
})

describe('yarn studio model params', () => {
  it("lists each parameter with its original default, the team's, yours and the current value", async () => {
    expect(await run('model', 'params', MODEL)).toBe(0)
    const lines = out.join('\n').split('\n')
    expect(lines[0]).toMatch(/^key\s+level\s+original\s+team\s+yours\s+current$/)
    expect(lines.find((line) => line.startsWith('cfg_scale'))).toMatch(
      /^cfg_scale\s+advanced\s+1\s+3\s+-\s+3$/,
    )
    expect(lines.find((line) => line.startsWith('sampling.plan'))).toMatch(
      /^sampling\.plan\.temperature\s+advanced\s+1\s+-\s+0\.8\s+0\.8$/,
    )
    expect(lines.find((line) => line.startsWith('abc'))).toMatch(/^abc\s+basic\s+on\s+-\s+-\s+on$/)
  })

  it("lists an app's own overrides with --for app:<id>", async () => {
    expect(await run('model', 'params', MODEL, '--for', 'app:minis')).toBe(0)
    const lines = out.join('\n').split('\n')
    expect(lines[0]).toMatch(/^key\s+level\s+original\s+team\s+app:minis\s+current$/)
    expect(lines.find((line) => line.startsWith('sampler'))).toMatch(
      /^sampler\s+advanced\s+ab3\s+-\s+euler\s+euler$/,
    )
  })

  it('prints the studio answer with --json', async () => {
    expect(await run('model', 'params', MODEL, '--json')).toBe(0)
    expect(JSON.parse(out[0] ?? '')).toEqual(view())
  })
})

describe('yarn studio model param set', () => {
  it('refuses without a reason, sending nothing', async () => {
    expect(await run('model', 'param', 'set', MODEL, 'sampler', 'euler50')).toBe(2)
    expect(sent).toEqual([])
    expect(error[1]).toBe(
      `fix: yarn studio model param set ${MODEL} sampler euler50 --reason "<why>"`,
    )
  })

  it('sets your own override, echoing the change and the original', async () => {
    expect(
      await run('model', 'param', 'set', MODEL, 'sampler', 'euler50', '--reason', 'finer'),
    ).toBe(0)
    expect(sent.at(-1)).toEqual({
      method: 'PUT',
      path: `${PATH}/sampler`,
      body: { value: 'euler50', for: 'mine', reason: 'finer' },
    })
    expect(out).toEqual([
      `~ ${MODEL} sampler (yours) ab3 -> euler50 (original ab3) · reason: finer`,
    ])
  })

  it("sets the team's override with --for team", async () => {
    expect(
      await run('model', 'param', 'set', MODEL, 'cfg_scale', '4', '--for', 'team', '--reason', 'x'),
    ).toBe(0)
    expect(sent.at(-1)?.body).toEqual({ value: 4, for: 'team', reason: 'x' })
    expect(out).toEqual([`~ ${MODEL} cfg_scale (the team's) 3 -> 4 (original 1) · reason: x`])
  })

  it("sets an app's override with --for app:<id>", async () => {
    expect(
      await run(
        'model',
        'param',
        'set',
        MODEL,
        'sampling.plan.temperature',
        '0.5',
        '--for',
        'app:minis',
        '--reason',
        'x',
      ),
    ).toBe(0)
    expect(sent.at(0)?.path).toBe(`${PATH}?for=app:minis`)
    expect(sent.at(-1)?.body).toEqual({ value: 0.5, for: 'app:minis', reason: 'x' })
    expect(out).toEqual([
      `~ ${MODEL} sampling.plan.temperature (app:minis) 1 -> 0.5 (original 1) · reason: x`,
    ])
  })

  it('refuses a holder there is no word for, sending nothing', async () => {
    expect(
      await run(
        'model',
        'param',
        'set',
        MODEL,
        'cfg_scale',
        '2',
        '--for',
        'everyone',
        '--reason',
        'x',
      ),
    ).toBe(2)
    expect(sent).toEqual([])
    expect(error[0]).toContain('mine, team or app:<id>')
  })

  it('reads a switch and a number as their parameter takes them', async () => {
    await run('model', 'param', 'set', MODEL, 'abc', 'off', '--reason', 'faster')
    expect(sent.at(-1)?.body).toEqual({ value: false, for: 'mine', reason: 'faster' })
    await run('model', 'param', 'set', MODEL, 'cfg_scale', '4.5', '--reason', 'livelier')
    expect(sent.at(-1)?.body).toEqual({ value: 4.5, for: 'mine', reason: 'livelier' })
  })

  it.each([
    [
      'a value outside its range',
      ['cfg_scale', '0.5'],
      'Guidance (cfg_scale) is a number from 1 to 20',
    ],
    ['a key the model has none of', ['batch', '2'], 'batch is no parameter of ace-music-v1-flash'],
  ])('refuses %s before sending it', async (_name, operands, says) => {
    expect(await run('model', 'param', 'set', MODEL, ...operands, '--reason', 'x')).toBe(2)
    expect(sent.map((request) => request.method)).toEqual(['GET'])
    expect(error[0]).toContain(says)
  })

  it('shows the change only with --dry-run', async () => {
    expect(
      await run('model', 'param', 'set', MODEL, 'sampler', 'euler', '--reason', 'x', '--dry-run'),
    ).toBe(0)
    expect(sent.map((request) => request.method)).toEqual(['GET'])
    expect(out[0]).toContain(
      'would ~ ace-music-v1-flash sampler (yours) ab3 -> euler (original ab3)',
    )
  })
})

describe('yarn studio model param clear', () => {
  it("clears your own override, returning to the team's or the original", async () => {
    expect(
      await run(
        'model',
        'param',
        'clear',
        MODEL,
        'sampling.plan.temperature',
        '--reason',
        'calmer',
      ),
    ).toBe(0)
    expect(sent.at(-1)).toEqual({
      method: 'PUT',
      path: `${PATH}/sampling.plan.temperature`,
      body: { value: null, for: 'mine', reason: 'calmer' },
    })
    expect(out).toEqual([
      `~ ${MODEL} sampling.plan.temperature (yours) 0.8 -> 1 (original) · reason: calmer`,
    ])
    expect(overrides['mine']).toEqual({})
  })

  it("says the team's default is what clearing yours returns to", async () => {
    overrides = { team: { cfg_scale: 3 }, mine: { cfg_scale: 5 } }
    expect(await run('model', 'param', 'clear', MODEL, 'cfg_scale', '--reason', 'x')).toBe(0)
    expect(out).toEqual([`~ ${MODEL} cfg_scale (yours) 5 -> 3 (the team's) · reason: x`])
  })

  it("clears the team's override with --for team", async () => {
    expect(
      await run('model', 'param', 'clear', MODEL, 'cfg_scale', '--for', 'team', '--reason', 'x'),
    ).toBe(0)
    expect(out).toEqual([`~ ${MODEL} cfg_scale (the team's) 3 -> 1 (original) · reason: x`])
    expect(ModelParameters.overridesOf(musicParameters({ team: overrides['team'] ?? {} }))).toEqual(
      {},
    )
  })

  it('says so when there is no override to clear, sending nothing', async () => {
    expect(await run('model', 'param', 'clear', MODEL, 'cfg_scale', '--reason', 'x')).toBe(0)
    expect(sent.map((request) => request.method)).toEqual(['GET'])
    expect(out).toEqual([`${MODEL} cfg_scale has no override of yours; its default is 3.`])
  })
})
