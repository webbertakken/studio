import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { migratedDatabase } from '../../../server/test/migratedDatabase'
import type { HostedCall } from '../../../shared/hosted/calls'
import { objectContaining } from '../../../shared/kernel/testing'
import { installTelemetrySink } from '../../../test/telemetrySink'
import {
  createHostedGateway,
  HOSTED_CALL_TIMEOUT_MS,
  HOSTED_POLL_INTERVAL_MS,
  type HostedSubmitInput,
} from './gateway'
import type { HostedProviderClient, ProviderPoll, ProviderSubmit } from './port'
import { HostedRepository } from './repository'

/** A provider whose answers the test scripts; it records what it was asked. */
const scriptedProvider = (provider: 'bfl' | 'replicate') => {
  const submits: ProviderSubmit[] = []
  const polls: Array<ProviderPoll | Error> = []
  const downloads: Array<Uint8Array | Error> = []
  const asked = { submits: 0, polls: 0, downloads: 0, cleanups: [] as string[][] }
  let cleanupFails = false
  const client: HostedProviderClient = {
    provider,
    submit: async () => {
      asked.submits += 1
      const next = submits.shift()
      if (!next) throw new Error('no scripted submit')
      return next
    },
    poll: async () => {
      asked.polls += 1
      const next = polls.shift() ?? { kind: 'pending' }
      if (next instanceof Error) throw next
      return next
    },
    download: async () => {
      asked.downloads += 1
      const next = downloads.shift() ?? new Uint8Array([1])
      if (next instanceof Error) throw next
      return next
    },
    cleanup: async (uploads) => {
      asked.cleanups.push([...uploads])
      if (cleanupFails) throw new Error('cleanup failed')
    },
  }
  return {
    client,
    asked,
    submits,
    polls,
    downloads,
    failCleanup: () => {
      cleanupFails = true
    },
  }
}

const accepted = (overrides: Partial<Extract<ProviderSubmit, { kind: 'accepted' }>> = {}) =>
  ({
    kind: 'accepted',
    taskId: 'task-1',
    pollingUrl: 'https://api.bfl.ai/v1/get_result?id=task-1',
    uploads: [],
    quotedMicroUsd: null,
    ...overrides,
  }) as const

const removalWith = (
  modelId: string,
  overrides: Partial<HostedSubmitInput> = {},
): HostedSubmitInput => ({
  id: 'job-1',
  modelId,
  mode: 'removal',
  gameId: 'findTheDifferences',
  requestedBy: 'webber',
  maker: 'member:webber',
  assetName: 'findTheDifferences/image/job-1',
  request: {
    mode: 'removal',
    box: { left: 0.1, top: 0.1, right: 0.2, bottom: 0.2 },
    instruction: 'remove the mug',
    prompt: null,
    seed: 3,
  },
  pictures: { image: new Uint8Array([1]), mask: new Uint8Array([2]) },
  ...overrides,
})

let sink: ReturnType<typeof installTelemetrySink>
let clock: number
let repository: HostedRepository
let bfl: ReturnType<typeof scriptedProvider>
let replicate: ReturnType<typeof scriptedProvider>
let stored: Array<{ call: HostedCall; bytes: Uint8Array }>
let storeFails: boolean

const tick = (milliseconds: number) => {
  clock += milliseconds
}

const gateway = (
  clients: Parameters<typeof createHostedGateway>[0]['clients'] = {
    bfl: bfl.client,
    replicate: replicate.client,
  },
) =>
  createHostedGateway({
    repository,
    clients,
    storeResult: async (call, bytes) => {
      if (storeFails) throw new Error('R2 blip')
      stored.push({ call, bytes })
      return `${call.assetName}/v1.webp`
    },
    now: () => new Date(clock).toISOString(),
  })

beforeEach(() => {
  sink = installTelemetrySink()
  clock = Date.parse('2026-10-07T08:00:00.000Z')
  repository = new HostedRepository(migratedDatabase().d1)
  bfl = scriptedProvider('bfl')
  replicate = scriptedProvider('replicate')
  stored = []
  storeFails = false
})

afterEach(() => sink.uninstall())

describe('submitting a hosted call', () => {
  it('reserves the listed price, sends the call and keeps the quoted cost', async () => {
    bfl.submits.push(accepted({ quotedMicroUsd: 24_000 }))

    const result = await gateway().submit(removalWith('flux-3'))

    expect(result).toMatchObject({
      ok: true,
      call: { status: 'submitted', provider: 'bfl', endpoint: 'flux-3-image', taskId: 'task-1' },
    })
    expect((await repository.spend('bfl', '2026-10')).spentMicroUsd).toBe(24_000)
    sink.expectTelemetry({ scope: 'hosted', message: 'hosted call submitted', channel: 'trace' })
  })

  it('refuses a provider without a key and records the refusal', async () => {
    const result = await gateway({}).submit(removalWith('flux-3'))

    expect(result).toEqual({
      ok: false,
      reason: 'no-key',
      message: 'Black Forest Labs has no API key in this environment',
      call: objectContaining({ status: 'refused', reason: 'no-key', costMicroUsd: 0 }),
    })
    sink.expectTelemetry({
      channel: 'degraded',
      scope: 'hosted',
      message: 'hosted call refused',
      fieldsContaining: { reason: 'no-key', provider: 'bfl' },
    })
  })

  it('refuses a call that would cross the cap, saying how much is spent', async () => {
    await repository.setCap('bfl', 2, 'webber', '2026-10-07T00:00:00.000Z')

    const result = await gateway().submit(removalWith('flux-3'))

    expect(result).toMatchObject({
      ok: false,
      reason: 'cap-reached',
      message:
        "Black Forest Labs's monthly cap is reached: €0.00 of €0.02 spent, this call needs €0.02",
    })
    expect(bfl.asked.submits).toBe(0)
    sink.expectTelemetry({
      message: 'hosted call refused',
      fieldsContaining: { reason: 'cap-reached', capEur: 0.02 },
    })
  })

  it('refuses a request the route cannot make before paying', async () => {
    const result = await gateway().submit(
      removalWith('flux-fill-pro', { pictures: { image: new Uint8Array([1]), mask: null } }),
    )

    expect(result).toMatchObject({
      ok: false,
      reason: 'invalid-request',
      message: 'flux-pro-1.0-fill needs the mask',
      call: { status: 'refused' },
    })
    expect(bfl.asked.submits).toBe(0)
  })

  it('refuses a model without a hosted route for the mode without writing a call', async () => {
    const result = await gateway().submit(removalWith('lama'))

    expect(result).toEqual({
      ok: false,
      reason: 'invalid-request',
      message: 'lama has no hosted route for removal',
      call: null,
    })
    expect(await repository.get('job-1')).toBeNull()
  })

  it('fails a call the provider rejects, at no cost, and cleans its uploads', async () => {
    replicate.submits.push({
      kind: 'rejected',
      status: 422,
      message: '422: Invalid input',
      uploads: ['https://api.replicate.com/v1/files/f'],
    })

    const result = await gateway().submit(removalWith('gemini-nano-banana-2-1'))

    expect(result).toMatchObject({
      ok: false,
      reason: 'provider-rejected',
      message: 'Replicate: 422: Invalid input',
      call: { status: 'failed', costMicroUsd: 0 },
    })
    expect(replicate.asked.cleanups).toEqual([['https://api.replicate.com/v1/files/f']])
    sink.expectTelemetry({
      message: 'hosted call rejected by provider',
      fieldsContaining: { status: 422 },
    })
  })

  it('keeps the estimate of a call that never got an answer', async () => {
    bfl.submits.push({ kind: 'unreachable', message: 'fetch failed', uploads: [] })

    const result = await gateway().submit(removalWith('flux-3'))

    expect(result).toMatchObject({
      ok: false,
      reason: 'unreachable',
      call: { status: 'failed', reason: 'unreachable', costMicroUsd: 24_000 },
    })
    sink.expectTelemetry({ channel: 'degraded', message: 'hosted call unreachable' })
  })
})

describe('advancing a hosted call', () => {
  const submitted = async (modelId = 'flux-3', submit = accepted()) => {
    const provider = modelId === 'flux-3' ? bfl : replicate
    provider.submits.push(submit)
    const result = await gateway().submit(removalWith(modelId))
    if (!result.ok) throw new Error('submit failed')
    return result.call
  }

  it('stores the finished picture under the asset and settles the provider cost', async () => {
    await submitted()
    bfl.polls.push({
      kind: 'ready',
      pictureUrl: 'https://delivery.bfl.ai/p.png',
      settledMicroUsd: 24_000,
    })
    bfl.downloads.push(new Uint8Array([7, 7]))

    const after = await gateway().advance('job-1')

    expect(after).toMatchObject({
      status: 'succeeded',
      costMicroUsd: 24_000,
      resultKey: 'findTheDifferences/image/job-1/v1.webp',
    })
    expect(stored[0]?.bytes).toEqual(new Uint8Array([7, 7]))
    sink.expectTelemetry({ message: 'hosted call succeeded', fieldsContaining: { costUsd: 0.024 } })
  })

  it('settles a Replicate success at its listed price and deletes its uploads', async () => {
    await submitted(
      'gemini-nano-banana-2-1',
      accepted({ uploads: ['https://api.replicate.com/v1/files/f'] }),
    )
    replicate.polls.push({
      kind: 'ready',
      pictureUrl: 'https://replicate.delivery/o.png',
      settledMicroUsd: null,
    })

    const after = await gateway().advance('job-1')

    expect(after).toMatchObject({ status: 'succeeded', costMicroUsd: 33_600 })
    expect(replicate.asked.cleanups).toEqual([['https://api.replicate.com/v1/files/f']])
  })

  it('polls at most once per interval', async () => {
    await submitted()
    const hosted = gateway()

    await hosted.advance('job-1')
    tick(HOSTED_POLL_INTERVAL_MS - 1)
    await hosted.advance('job-1')
    tick(1)
    await hosted.advance('job-1')

    expect(bfl.asked.polls).toBe(2)
  })

  it('fails a call the provider ended without a picture, at the settled cost', async () => {
    await submitted()
    bfl.polls.push({ kind: 'failed', message: 'BFL ended Content Moderated', settledMicroUsd: 0 })

    const after = await gateway().advance('job-1')

    expect(after).toMatchObject({
      status: 'failed',
      reason: 'provider-failed',
      error: 'BFL ended Content Moderated',
      costMicroUsd: 0,
    })
    sink.expectTelemetry({ channel: 'degraded', message: 'hosted call failed' })
  })

  it('keeps a call submitted through a failed poll, download or store', async () => {
    await submitted()
    const hosted = gateway()
    bfl.polls.push(new Error('BFL poll answered 503'))
    expect((await hosted.advance('job-1'))?.status).toBe('submitted')
    sink.expectTelemetry({ channel: 'transient', message: 'hosted poll failed' })

    tick(HOSTED_POLL_INTERVAL_MS)
    bfl.polls.push({
      kind: 'ready',
      pictureUrl: 'https://delivery.bfl.ai/p.png',
      settledMicroUsd: null,
    })
    bfl.downloads.push(new Error('download failed 403'))
    expect((await hosted.advance('job-1'))?.status).toBe('submitted')

    tick(HOSTED_POLL_INTERVAL_MS)
    storeFails = true
    bfl.polls.push({
      kind: 'ready',
      pictureUrl: 'https://delivery.bfl.ai/p.png',
      settledMicroUsd: null,
    })
    expect((await hosted.advance('job-1'))?.status).toBe('submitted')
    sink.expectTelemetry({ channel: 'transient', message: 'hosted result not stored yet' })

    tick(HOSTED_POLL_INTERVAL_MS)
    storeFails = false
    bfl.polls.push({
      kind: 'ready',
      pictureUrl: 'https://delivery.bfl.ai/p.png',
      settledMicroUsd: null,
    })
    expect(await hosted.advance('job-1')).toMatchObject({
      status: 'succeeded',
      costMicroUsd: 24_000,
    })
  })

  it('times out a call that is still unfinished after the limit, keeping its estimate', async () => {
    await submitted()
    tick(HOSTED_CALL_TIMEOUT_MS + 1)

    const after = await gateway().advance('job-1')

    expect(after).toMatchObject({ status: 'failed', reason: 'timed-out', costMicroUsd: 24_000 })
    expect(bfl.asked.polls).toBe(0)
    sink.expectTelemetry({ channel: 'degraded', message: 'hosted call timed out' })
  })

  it('leaves a final call and an unknown call alone', async () => {
    await gateway({}).submit(removalWith('flux-3'))

    expect((await gateway().advance('job-1'))?.status).toBe('refused')
    expect(await gateway().advance('missing')).toBeNull()
  })

  it('logs a failed upload cleanup without changing the call', async () => {
    await submitted('gemini-nano-banana-2-1', accepted({ uploads: ['u'] }))
    replicate.failCleanup()
    replicate.polls.push({
      kind: 'ready',
      pictureUrl: 'https://replicate.delivery/o.png',
      settledMicroUsd: null,
    })

    expect((await gateway().advance('job-1'))?.status).toBe('succeeded')
    sink.expectTelemetry({ channel: 'transient', message: 'hosted upload cleanup failed' })
  })
})

describe('sweeping hosted calls', () => {
  it('advances every call in flight and counts those that ended', async () => {
    bfl.submits.push(accepted({ taskId: 'a' }), accepted({ taskId: 'b' }))
    await gateway().submit(removalWith('flux-3', { id: 'one' }))
    await gateway().submit(removalWith('flux-3', { id: 'two' }))
    bfl.polls.push({
      kind: 'ready',
      pictureUrl: 'https://delivery.bfl.ai/1.png',
      settledMicroUsd: 24_000,
    })
    bfl.polls.push({ kind: 'pending' })

    expect(await gateway().sweep()).toEqual({ advanced: 1 })
    sink.expectTelemetry({
      message: 'hosted sweep',
      fieldsContaining: { inFlight: 2, advanced: 1 },
    })
  })
})
