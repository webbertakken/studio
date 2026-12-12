import { describe, expect, it } from 'vitest'
import type { HostedRequestInput } from '../../../shared/hosted/requests'
import { hostedRouteOf } from '../../../shared/hosted/routes'
import { fakeFetch } from './fakeFetch'
import { createReplicateClient } from './replicateClient'

const nanoBanana = hostedRouteOf('gemini-nano-banana-2-1', 'removal')!
const removal: HostedRequestInput = {
  mode: 'removal',
  box: { left: 0.1, top: 0.1, right: 0.2, bottom: 0.2 },
  instruction: 'remove the mug',
  prompt: null,
  seed: 1,
}
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
const FILE = 'https://api.replicate.com/v1/files/file-1'

const client = () => {
  const network = fakeFetch()
  return {
    network,
    replicate: createReplicateClient({ key: 'secret-token', fetch: network.fetch }),
  }
}

describe('Replicate submit', () => {
  it('uploads the base, then creates a prediction on the official model', async () => {
    const { network, replicate } = client()
    network.on(
      'POST',
      'https://api.replicate.com/v1/files',
      Response.json({ urls: { get: FILE } }, { status: 201 }),
    )
    network.on(
      'POST',
      'https://api.replicate.com/v1/models/google/nano-banana-2.1/predictions',
      Response.json(
        {
          id: 'p-1',
          status: 'starting',
          urls: { get: 'https://api.replicate.com/v1/predictions/p-1' },
        },
        { status: 201 },
      ),
    )

    const submitted = await replicate.submit(nanoBanana, removal, { image: png, mask: null })

    expect(submitted).toEqual({
      kind: 'accepted',
      taskId: 'p-1',
      pollingUrl: 'https://api.replicate.com/v1/predictions/p-1',
      uploads: [FILE],
      quotedMicroUsd: null,
    })
    const [upload, prediction] = network.requests
    expect(upload?.headers.get('authorization')).toBe('Bearer secret-token')
    expect(JSON.parse(prediction?.body as string)).toMatchObject({
      input: { image_input: [FILE], resolution: '1K' },
    })
  })

  it('keeps the uploads of a refused prediction so they are cleaned up', async () => {
    const { network, replicate } = client()
    network.on('POST', /\/files$/, Response.json({ urls: { get: FILE } }, { status: 201 }))
    network.on('POST', /predictions$/, new Response('{"detail":"Invalid input"}', { status: 422 }))

    expect(await replicate.submit(nanoBanana, removal, { image: png, mask: null })).toEqual({
      kind: 'rejected',
      status: 422,
      message: '422: {"detail":"Invalid input"}',
      uploads: [FILE],
    })
  })

  it('reports a failed upload as unreachable before any prediction', async () => {
    const { network, replicate } = client()
    network.on('POST', /\/files$/, new Response('nope', { status: 500 }))

    expect(await replicate.submit(nanoBanana, removal, { image: png, mask: null })).toMatchObject({
      kind: 'unreachable',
      uploads: [],
    })
    expect(network.requests).toHaveLength(1)
  })
})

describe('Replicate poll', () => {
  const call = { taskId: 'p-1', pollingUrl: 'https://api.replicate.com/v1/predictions/p-1' }

  it('waits while the prediction runs', async () => {
    const { network, replicate } = client()
    network.on('GET', call.pollingUrl, Response.json({ status: 'processing' }))

    expect(await replicate.poll(call)).toEqual({ kind: 'pending' })
  })

  it('returns the first output when it succeeded', async () => {
    const { network, replicate } = client()
    network.on(
      'GET',
      call.pollingUrl,
      Response.json({ status: 'succeeded', output: ['https://replicate.delivery/o.png'] }),
    )

    expect(await replicate.poll(call)).toEqual({
      kind: 'ready',
      pictureUrl: 'https://replicate.delivery/o.png',
      settledMicroUsd: null,
    })
  })

  it('fails with the prediction error and nothing to pay', async () => {
    const { network, replicate } = client()
    network.on(
      'GET',
      call.pollingUrl,
      Response.json({ status: 'failed', error: 'NSFW content detected' }),
    )

    expect(await replicate.poll(call)).toEqual({
      kind: 'failed',
      message: 'Replicate failed: NSFW content detected',
      settledMicroUsd: 0,
    })
  })

  it('never sends the token outside the API host', async () => {
    const { network, replicate } = client()
    network.on(
      'GET',
      'https://api.replicate.com/v1/predictions/p-1',
      Response.json({ status: 'starting' }),
    )

    await replicate.poll({ taskId: 'p-1', pollingUrl: 'https://evil.example/p-1' })

    expect(network.requests[0]?.url).toBe('https://api.replicate.com/v1/predictions/p-1')
  })

  it('throws when Replicate cannot answer now', async () => {
    const { network, replicate } = client()
    network.on('GET', call.pollingUrl, new Response('busy', { status: 503 }))

    await expect(replicate.poll(call)).rejects.toThrow('Replicate poll 503: busy')
  })
})

describe('Replicate cleanup', () => {
  it('deletes each uploaded file, a missing one included', async () => {
    const { network, replicate } = client()
    network.on('DELETE', FILE, new Response(null, { status: 204 }))
    network.on('DELETE', `${FILE}-2`, new Response(null, { status: 404 }))

    await replicate.cleanup([FILE, `${FILE}-2`, 'https://elsewhere.example/file'])

    expect(network.requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      `DELETE ${FILE}`,
      `DELETE ${FILE}-2`,
    ])
  })

  it('throws when a delete fails', async () => {
    const { network, replicate } = client()
    network.on('DELETE', FILE, new Response('no', { status: 500 }))

    await expect(replicate.cleanup([FILE])).rejects.toThrow('Replicate file delete 500: no')
  })
})
