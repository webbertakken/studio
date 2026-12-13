import { describe, expect, it } from 'vitest'
import { boundedBytes, boundedJson } from './boundedBody'

const encoder = new TextEncoder()

/** A message whose body streams `chunks` without declaring its length, as a chunked upload does. */
const chunked = (chunks: readonly string[]): Response => {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
  return new Response(body)
}

/** A message that declares `declared` bytes and streams `body`, whatever the two say. */
const declaring = (declared: string, body: string) => ({
  headers: new Headers({ 'Content-Length': declared }),
  body: new Response(body).body,
})

describe('boundedBytes', () => {
  it('reads a body within the limit', async () => {
    const bytes = await boundedBytes(
      new Request('https://minis.test', { method: 'POST', body: 'abc' }),
      3,
    )

    expect(bytes).toEqual(encoder.encode('abc'))
  })

  it('reads an absent body as no bytes', async () => {
    expect(await boundedBytes(new Request('https://minis.test'), 3)).toEqual(new Uint8Array())
  })

  it('refuses a declared length over the limit before reading', async () => {
    const message = declaring('4', 'ab')

    expect(await boundedBytes(message, 3)).toBeNull()
    expect(message.body?.locked).toBe(false)
  })

  it('counts a chunked body as it streams and refuses it once over', async () => {
    expect(await boundedBytes(chunked(['ab', 'cd']), 3)).toBeNull()
    expect(await boundedBytes(chunked(['ab', 'c']), 3)).toEqual(encoder.encode('abc'))
  })

  it('refuses a body that streams more than its declared length says', async () => {
    expect(await boundedBytes(declaring('1', 'abcd'), 3)).toBeNull()
  })

  it.each(['-1', '1e9', 'abc', '+2', '0x2', ''])(
    'reads the declared length %j as no declaration',
    async (declared) => {
      expect(await boundedBytes(declaring(declared, 'ab'), 3)).toEqual(encoder.encode('ab'))
    },
  )

  it('counts bytes, never UTF-16 code units', async () => {
    const twoCharactersSixBytes = '€€'

    expect(await boundedBytes(chunked([twoCharactersSixBytes]), 5)).toBeNull()
  })

  it('reads a declared Response body as it reads a Request', async () => {
    expect(await boundedBytes(new Response('abcd'), 3)).toBeNull()
  })
})

describe('boundedJson', () => {
  it('reads a JSON body within the limit', async () => {
    expect(await boundedJson(chunked(['{"a":', '1}']), 32)).toEqual({
      ok: true,
      value: { a: 1 },
    })
  })

  it('refuses a body over the limit as tooLarge', async () => {
    expect(await boundedJson(chunked(['{"a":1}']), 3)).toEqual({
      ok: false,
      refusal: 'tooLarge',
    })
  })

  it.each(['', '{', 'nope'])('refuses %j as notJson', async (text) => {
    expect(await boundedJson(chunked([text]), 32)).toEqual({ ok: false, refusal: 'notJson' })
  })

  it('decodes multi-byte text whose characters straddle chunks', async () => {
    const euro = encoder.encode('"€"')
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(euro.slice(0, 2))
        controller.enqueue(euro.slice(2))
        controller.close()
      },
    })

    expect(await boundedJson(new Response(body), 32)).toEqual({ ok: true, value: '€' })
  })
})
