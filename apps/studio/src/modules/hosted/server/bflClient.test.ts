import { describe, expect, it } from 'vitest'
import type { HostedRequestInput } from '../../../shared/hosted/requests'
import { hostedRouteOf } from '../../../shared/hosted/routes'
import { createBflClient } from './bflClient'
import { fakeFetch } from './fakeFetch'

const flux3 = hostedRouteOf('flux-3', 'removal')!
const removal: HostedRequestInput = {
  mode: 'removal',
  box: { left: 0.1, top: 0.1, right: 0.2, bottom: 0.2 },
  instruction: 'remove the mug',
  prompt: null,
  seed: 1,
}
const pictures = { image: new Uint8Array([1, 2, 3]), mask: null }

const client = () => {
  const network = fakeFetch()
  return { network, bfl: createBflClient({ key: 'secret-key', fetch: network.fetch }) }
}

describe('BFL submit', () => {
  it('posts the body with the key to the endpoint and books the quoted credits', async () => {
    const { network, bfl } = client()
    network.on(
      'POST',
      'https://api.bfl.ai/v1/flux-3-image',
      Response.json({
        id: 'task-1',
        polling_url: 'https://api.us1.bfl.ai/v1/get_result?id=task-1',
        cost: 2.4,
      }),
    )

    const submitted = await bfl.submit(flux3, removal, pictures)

    expect(submitted).toEqual({
      kind: 'accepted',
      taskId: 'task-1',
      pollingUrl: 'https://api.us1.bfl.ai/v1/get_result?id=task-1',
      uploads: [],
      quotedMicroUsd: 24_000,
    })
    const [request] = network.requests
    expect(request?.headers.get('x-key')).toBe('secret-key')
    expect(JSON.parse(request?.body as string)).toMatchObject({
      images: ['AQID'],
      resolution: '1k',
    })
  })

  it('reports a provider refusal with its status and message', async () => {
    const { network, bfl } = client()
    network.on('POST', /flux-3-image$/, new Response('Insufficient credits', { status: 402 }))

    expect(await bfl.submit(flux3, removal, pictures)).toEqual({
      kind: 'rejected',
      status: 402,
      message: '402: Insufficient credits',
      uploads: [],
    })
  })

  it('reports a dropped connection as unreachable', async () => {
    const { network, bfl } = client()
    network.on('POST', /flux-3-image$/, new TypeError('fetch failed'))

    expect(await bfl.submit(flux3, removal, pictures)).toMatchObject({ kind: 'unreachable' })
  })

  it('treats an answer without a task id as a refusal', async () => {
    const { network, bfl } = client()
    network.on('POST', /flux-3-image$/, Response.json({}))

    expect(await bfl.submit(flux3, removal, pictures)).toMatchObject({
      kind: 'rejected',
      message: 'BFL accepted the call without a task id',
    })
  })
})

describe('BFL poll', () => {
  const call = { taskId: 'task-1', pollingUrl: 'https://api.us1.bfl.ai/v1/get_result?id=task-1' }

  it('waits while BFL is still working', async () => {
    const { network, bfl } = client()
    network.on('GET', call.pollingUrl, Response.json({ id: 'task-1', status: 'Generating' }))

    expect(await bfl.poll(call)).toEqual({ kind: 'pending' })
    expect(network.requests[0]?.headers.get('x-key')).toBe('secret-key')
  })

  it('returns the sample and the settled credits when ready', async () => {
    const { network, bfl } = client()
    network.on(
      'GET',
      call.pollingUrl,
      Response.json({
        status: 'Ready',
        result: { sample: 'https://delivery.bfl.ai/x.png' },
        cost: 2.4,
      }),
    )

    expect(await bfl.poll(call)).toEqual({
      kind: 'ready',
      pictureUrl: 'https://delivery.bfl.ai/x.png',
      settledMicroUsd: 24_000,
    })
  })

  it('fails a moderated task with nothing to pay', async () => {
    const { network, bfl } = client()
    network.on(
      'GET',
      call.pollingUrl,
      Response.json({ status: 'Content Moderated', details: { why: 'x' } }),
    )

    expect(await bfl.poll(call)).toEqual({
      kind: 'failed',
      message: 'BFL ended Content Moderated {"why":"x"}',
      settledMicroUsd: 0,
    })
  })

  it('fails a ready task without a picture', async () => {
    const { network, bfl } = client()
    network.on('GET', call.pollingUrl, Response.json({ status: 'Ready', result: null }))

    expect(await bfl.poll(call)).toMatchObject({
      kind: 'failed',
      message: 'BFL ended without a picture',
    })
  })

  it('never sends the key to a polling address outside BFL', async () => {
    const { network, bfl } = client()
    network.on(
      'GET',
      'https://api.bfl.ai/v1/get_result?id=task-1',
      Response.json({ status: 'Pending' }),
    )

    await bfl.poll({ taskId: 'task-1', pollingUrl: 'https://evil.example/steal' })

    expect(network.requests.map((request) => request.url)).toEqual([
      'https://api.bfl.ai/v1/get_result?id=task-1',
    ])
  })

  it('throws when BFL cannot answer now, so the next poll tries again', async () => {
    const { network, bfl } = client()
    network.on('GET', call.pollingUrl, new Response('busy', { status: 503 }))

    await expect(bfl.poll(call)).rejects.toThrow('BFL poll answered 503')
  })
})

describe('BFL download', () => {
  it('downloads the sample without the key', async () => {
    const { network, bfl } = client()
    network.on('GET', 'https://delivery.bfl.ai/x.png', new Response(new Uint8Array([9, 9])))

    expect(await bfl.download('https://delivery.bfl.ai/x.png')).toEqual(new Uint8Array([9, 9]))
    expect(network.requests[0]?.headers.get('x-key')).toBeNull()
  })

  it('throws on a failed download', async () => {
    const { network, bfl } = client()
    network.on('GET', 'https://delivery.bfl.ai/x.png', new Response('gone', { status: 403 }))

    await expect(bfl.download('https://delivery.bfl.ai/x.png')).rejects.toThrow(
      'Picture download failed: HTTP 403',
    )
  })
})
