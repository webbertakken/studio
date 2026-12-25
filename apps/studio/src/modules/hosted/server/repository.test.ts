import { describe, expect, it } from 'vitest'
import { migratedDatabase } from '../../../server/test/migratedDatabase'
import { HostedRepository, type NewHostedCall } from './repository'

const call = (overrides: Partial<NewHostedCall> = {}): NewHostedCall => ({
  id: 'call-1',
  provider: 'replicate',
  modelId: 'gemini-nano-banana-2-1',
  endpoint: 'google/nano-banana-2.1',
  mode: 'removal',
  gameId: 'findTheDifferences',
  requestedBy: 'webber',
  maker: 'member:webber',
  assetName: 'findTheDifferences/image/call-1',
  estimateMicroUsd: 33_600,
  month: '2026-10',
  createdAt: '2026-10-07T08:00:00.000Z',
  ...overrides,
})

const repository = () => new HostedRepository(migratedDatabase().d1)

describe('HostedRepository.reserve', () => {
  it('reserves a call that fits the cap as submitted', async () => {
    const store = repository()

    expect(await store.reserve(call())).toBe(true)

    expect(await store.get('call-1')).toMatchObject({
      status: 'submitted',
      costMicroUsd: null,
      estimateMicroUsd: 33_600,
      uploads: [],
    })
  })

  it('refuses the call that would cross the cap, and nothing is written for it', async () => {
    const store = repository()
    // €5 holds 5 / 0.92 / 0.0336 = 161.7 calls.
    for (let index = 0; index < 161; index++) {
      expect(await store.reserve(call({ id: `c${index}` }))).toBe(true)
    }

    expect(await store.reserve(call({ id: 'one-too-many' }))).toBe(false)
    expect(await store.get('one-too-many')).toBeNull()
    expect((await store.spend('replicate', '2026-10')).spentMicroUsd).toBe(161 * 33_600)
  })

  it('counts each month on its own', async () => {
    const store = repository()
    await store.setCap('replicate', 4, 'webber', '2026-10-07T00:00:00.000Z')
    expect(await store.reserve(call({ id: 'october' }))).toBe(true)

    expect(await store.reserve(call({ id: 'still-october' }))).toBe(false)
    expect(await store.reserve(call({ id: 'november', month: '2026-11' }))).toBe(true)
  })

  it('finds its own row when the insert is retried', async () => {
    const store = repository()
    expect(await store.reserve(call())).toBe(true)

    expect(await store.reserve(call())).toBe(true)
    expect(await store.reserve(call({ createdAt: '2026-10-07T09:00:00.000Z' }))).toBe(false)
  })
})

describe('HostedRepository spend', () => {
  it('counts settled costs, reserved estimates and nothing for refusals', async () => {
    const store = repository()
    await store.reserve(call({ id: 'running' }))
    await store.reserve(call({ id: 'done' }))
    await store.settle('done', {
      status: 'succeeded',
      reason: null,
      error: null,
      costMicroUsd: 30_000,
      resultKey: 'findTheDifferences/image/done/v1.webp',
      at: '2026-10-07T08:01:00.000Z',
    })
    await store.reserve(call({ id: 'refunded' }))
    await store.settle('refunded', {
      status: 'failed',
      reason: 'provider-failed',
      error: 'Content Moderated',
      costMicroUsd: 0,
      resultKey: null,
      at: '2026-10-07T08:01:00.000Z',
    })
    await store.refuse(call({ id: 'no-key' }), 'no-key', 'Replicate has no API key')

    expect(await store.spend('replicate', '2026-10')).toEqual({
      calls: 4,
      refused: 1,
      failed: 1,
      spentMicroUsd: 33_600 + 30_000,
    })
    expect(await store.spend('bfl', '2026-10')).toEqual({
      calls: 0,
      refused: 0,
      failed: 0,
      spentMicroUsd: 0,
    })
  })
})

describe('HostedRepository lifecycle', () => {
  it('stores the provider task, its uploads and its quoted cost', async () => {
    const store = repository()
    await store.reserve(call())

    await store.accept('call-1', {
      taskId: 'task-9',
      pollingUrl: 'https://api.example/poll/9',
      uploads: ['https://files/1'],
      quotedMicroUsd: 24_000,
    })

    expect(await store.get('call-1')).toMatchObject({
      taskId: 'task-9',
      pollingUrl: 'https://api.example/poll/9',
      uploads: ['https://files/1'],
      estimateMicroUsd: 24_000,
    })
  })

  it('never changes a call that already ended', async () => {
    const store = repository()
    await store.reserve(call())
    const settled = {
      status: 'succeeded' as const,
      reason: null,
      error: null,
      costMicroUsd: 1,
      resultKey: 'k',
      at: '2026-10-07T08:01:00.000Z',
    }
    await store.settle('call-1', settled)

    const again = await store.settle('call-1', { ...settled, status: 'failed', costMicroUsd: 9 })
    await store.stampPolled('call-1', '2026-10-07T09:00:00.000Z')

    expect(again).toMatchObject({ status: 'succeeded', costMicroUsd: 1, polledAt: null })
  })

  it('lists calls in flight oldest first and a provider newest first', async () => {
    const store = repository()
    await store.reserve(call({ id: 'b', createdAt: '2026-10-07T08:02:00.000Z' }))
    await store.reserve(call({ id: 'a', createdAt: '2026-10-07T08:01:00.000Z' }))
    await store.refuse(call({ id: 'c', createdAt: '2026-10-07T08:03:00.000Z' }), 'no-key', 'x')

    expect((await store.listInFlight(10)).map((entry) => entry.id)).toEqual(['a', 'b'])
    expect((await store.listInFlight(1)).map((entry) => entry.id)).toEqual(['a'])
    expect((await store.recent('replicate', 2)).map((entry) => entry.id)).toEqual(['c', 'b'])
  })
})

describe('HostedRepository caps', () => {
  it('reads the seeded caps and records who changed one', async () => {
    const store = repository()

    await store.setCap('bfl', 2500, 'webber', '2026-10-07T10:00:00.000Z')

    expect(await store.caps()).toEqual([
      {
        provider: 'bfl',
        capCents: 2500,
        updatedBy: 'webber',
        updatedAt: '2026-10-07T10:00:00.000Z',
      },
      {
        provider: 'replicate',
        capCents: 500,
        updatedBy: null,
        updatedAt: '2026-10-07T00:00:00.000Z',
      },
    ])
    expect((await store.cap('bfl'))?.capCents).toBe(2500)
  })
})
