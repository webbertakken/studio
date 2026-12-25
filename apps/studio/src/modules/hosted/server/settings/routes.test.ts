import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { migratedDatabase } from '../../../../server/test/migratedDatabase'
import {
  decodeHostedProviderAnswer,
  decodeHostedProvidersAnswer,
} from '../../../../shared/hosted/views'
import { requireDecodedBody } from '../../../../shared/kernel'
import { aGameId, aPlayerUid } from '../../../../shared/kernel/testing'
import { decodeProviderKeysAnswer } from '../../../../shared/providers/providerKeys'
import type { Role } from '../../../../shared/roles'
import { installTelemetrySink } from '../../../../test/telemetrySink'
import { HostedRepository } from '../repository'
import { settingsRoutes } from './routes'
import type { SettingsApp } from './types'

let sink: ReturnType<typeof installTelemetrySink>
let repository: HostedRepository

const NOW = '2026-10-07T09:00:00.000Z'

const app = ({
  role = 'owner',
  configured = ['bfl'],
}: { role?: Role; configured?: string[] } = {}) =>
  new Hono<SettingsApp>()
    .use('/*', async (c, next) => {
      c.set('uid', aPlayerUid('webber'))
      c.set('role', role)
      c.set('hostedRepository', repository)
      c.set('configuredProviders', new Set(configured))
      c.set('now', () => NOW)
      await next()
    })
    .route('/', settingsRoutes)

const putCap = (provider: string, body: unknown, options = {}) =>
  app(options).request(`/hosted/providers/${provider}/cap`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

beforeEach(() => {
  sink = installTelemetrySink()
  repository = new HostedRepository(migratedDatabase().d1)
})

afterEach(() => sink.uninstall())

describe('GET /hosted/providers', () => {
  it('shows each provider with its key state, cap, this month spend and last calls', async () => {
    const call = {
      provider: 'bfl' as const,
      modelId: 'flux-3',
      endpoint: 'flux-3-image',
      mode: 'removal' as const,
      gameId: aGameId('findTheDifferences'),
      requestedBy: 'webber',
      maker: 'member:webber',
      estimateMicroUsd: 24_000,
      month: '2026-10',
    }
    await repository.reserve({
      ...call,
      id: 'a',
      assetName: 'g/t/a',
      createdAt: '2026-10-07T08:00:00.000Z',
    })
    await repository.refuse(
      { ...call, id: 'b', assetName: 'g/t/b', createdAt: '2026-10-07T08:01:00.000Z' },
      'cap-reached',
      'cap reached',
    )
    await repository.reserve({
      ...call,
      id: 'last-month',
      assetName: 'g/t/c',
      month: '2026-09',
      createdAt: '2026-09-30T08:00:00.000Z',
    })

    const response = await app({ role: 'member' }).request('/hosted/providers')

    expect(response.status).toBe(200)
    const answer = await requireDecodedBody(response, decodeHostedProvidersAnswer, 'Providers')
    expect(answer.month).toBe('2026-10')
    expect(answer.providers.map((provider) => provider.provider)).toEqual(['bfl', 'replicate'])
    const [bfl, replicate] = answer.providers
    expect(bfl).toMatchObject({
      label: 'Black Forest Labs',
      configured: true,
      capCents: 1000,
      spentMicroUsd: 24_000,
      calls: 2,
      refused: 1,
      failed: 0,
    })
    expect(bfl?.recent.map((entry) => entry.createdAt)).toEqual([
      '2026-10-07T08:01:00.000Z',
      '2026-10-07T08:00:00.000Z',
      '2026-09-30T08:00:00.000Z',
    ])
    expect(replicate).toMatchObject({ configured: false, capCents: 500, calls: 0, recent: [] })
  })
})

describe('PUT /hosted/providers/:provider/cap', () => {
  it('lets an admin change a cap and logs before and after', async () => {
    const response = await putCap('replicate', { capEur: 7.5 })

    expect(response.status).toBe(200)
    const { provider } = await requireDecodedBody(response, decodeHostedProviderAnswer, 'Cap')
    expect(provider).toMatchObject({ capCents: 750, capUpdatedBy: 'webber', capUpdatedAt: NOW })
    sink.expectTelemetry({
      scope: 'hosted',
      message: 'hosted cap changed',
      fieldsContaining: { provider: 'replicate', beforeEur: 5, afterEur: 7.5, by: 'webber' },
    })
  })

  it('refuses a creator', async () => {
    const response = await putCap('bfl', { capEur: 50 }, { role: 'member' })

    expect(response.status).toBe(403)
    expect((await repository.cap('bfl'))?.capCents).toBe(1000)
  })

  it.each([
    ['fal', { capEur: 5 }, 'unknown provider "fal"'],
    ['bfl', { capEur: '5' }, 'capEur must be a number of euros'],
    ['bfl', {}, 'capEur must be a number of euros'],
    ['bfl', { capEur: 1001 }, 'capEur must be from 0 to 1000'],
    ['bfl', { capEur: 2.345 }, 'capEur takes at most two decimals'],
  ])('rejects %s %j', async (provider, body, error) => {
    const response = await putCap(provider, body)

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error })
    sink.expectTelemetry({ message: 'hosted cap rejected', fieldsContaining: { reason: error } })
  })
})

describe('GET /providers/keys', () => {
  it('lists every provider key the studio uses and whether it is configured, never a value', async () => {
    const response = await app({ role: 'member' }).request(
      '/providers/keys',
      {},
      { ELEVENLABS_API_KEY: '', BFL_API_KEY: 'secret-value' },
    )

    expect(response.status).toBe(200)
    const text = await response.clone().text()
    const body = await requireDecodedBody(response, decodeProviderKeysAnswer, 'Keys')
    expect(body.keys.map(({ secret, configured }) => [secret, configured])).toEqual([
      ['ELEVENLABS_API_KEY', false],
      ['APIFRAME_API_KEY', false],
      ['BFL_API_KEY', true],
      ['REPLICATE_API_TOKEN', false],
    ])
    expect(text).not.toContain('secret-value')
  })
})
