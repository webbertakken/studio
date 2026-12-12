import { describe, expect, it, vi } from 'vitest'
import { Codec } from '../../src/shared/kernel'
import { StudioClient } from './studioClient'

const staticTokens = { get: async () => 'tok-123' }

const OK = Codec.object({ ok: Codec.boolean })

describe('StudioClient.request', () => {
  it('sends the bearer token and JSON', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ ok: true }))
    const client = new StudioClient('https://studio.test/', staticTokens, fetchImpl)

    await client.postJson('/x', { a: 1 }, OK)

    expect(fetchImpl).toHaveBeenCalledWith('https://studio.test/x', {
      method: 'POST',
      headers: { authorization: 'Bearer tok-123', 'content-type': 'application/json' },
      body: '{"a":1}',
    })
  })

  it('sends raw bytes with their content type', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ ok: true }))
    const client = new StudioClient('https://studio.test', staticTokens, fetchImpl)
    const bytes = new Uint8Array([1, 2, 3])

    await client.putBytes('/x', { bytes, contentType: 'image/png' }, OK)

    expect(fetchImpl).toHaveBeenCalledWith('https://studio.test/x', {
      method: 'PUT',
      headers: { authorization: 'Bearer tok-123', 'content-type': 'image/png' },
      body: bytes,
    })
  })

  it('retries once with a fresh token after the studio refuses one', async () => {
    let token = 'old'
    const tokens = { get: async () => token, invalidate: vi.fn(() => (token = 'new')) }
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ error: 'expired' }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ ok: true }))
    const client = new StudioClient('https://studio.test', tokens, fetchImpl)

    expect(await client.getJson('/x', OK)).toEqual({ ok: true })
    expect(tokens.invalidate).toHaveBeenCalledTimes(1)
    expect(fetchImpl.mock.calls[1]?.[1]?.headers).toMatchObject({ authorization: 'Bearer new' })
  })

  it.each([
    [400, 'usage'],
    [401, 'auth'],
    [403, 'auth'],
    [404, 'notFound'],
    [409, 'conflict'],
    [429, 'rateLimited'],
    [503, 'network'],
  ] as const)("turns a %s into a %s error with the studio's words", async (status, kind) => {
    const client = new StudioClient('https://studio.test', staticTokens, async () =>
      Response.json({ error: 'A reason is required', code: 'reasonRequired' }, { status }),
    )
    await expect(client.postJson('/x', {}, OK)).rejects.toMatchObject({
      kind,
      status,
      message: `POST /x -> ${status}: A reason is required`,
      body: { code: 'reasonRequired' },
    })
  })

  it('names an answer that does not read an unexpected error', async () => {
    const client = new StudioClient('https://studio.test', staticTokens, async () =>
      Response.json({ ok: 'yes' }),
    )
    await expect(client.getJson('/x', OK)).rejects.toMatchObject({
      kind: 'unexpected',
      status: 200,
      message: 'GET /x: the answer does not read: ok: Expected boolean, got string',
    })
  })

  it('names an unreachable studio a network error', async () => {
    const client = new StudioClient('https://studio.test', staticTokens, async () => {
      throw new TypeError('fetch failed')
    })
    await expect(client.getJson('/x', OK)).rejects.toMatchObject({ kind: 'network' })
  })
})

describe('StudioClient.download', () => {
  it('reads an asset by its path, sending the token', async () => {
    const fetchImpl = vi.fn(async (_url: string) => new Response(new Uint8Array([1, 2])))
    const client = new StudioClient('https://studio.test', staticTokens, fetchImpl as typeof fetch)

    expect(await client.download('/api/v1/generation/assets/adhoc/image/j1/latest.png')).toEqual(
      new Uint8Array([1, 2]),
    )
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      'https://studio.test/api/v1/generation/assets/adhoc/image/j1/latest.png',
    )
  })
})
