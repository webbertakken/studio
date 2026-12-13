import { describe, expect, it } from 'vitest'
import { downloadPicture } from './port'

/** A picture response that streams `size` bytes without declaring its length, as a chunked one does. */
const streamed = (size: number): Response =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(size))
        controller.close()
      },
    }),
  )

const fetching =
  (response: Response): typeof fetch =>
  async () =>
    response

describe('downloadPicture', () => {
  it('reads a picture within the limit', async () => {
    const bytes = await downloadPicture(fetching(streamed(8)), 'https://files/p', 8)
    expect(bytes.byteLength).toBe(8)
  })

  it('refuses a picture that streams past the limit without declaring its length', async () => {
    await expect(downloadPicture(fetching(streamed(9)), 'https://files/p', 8)).rejects.toThrow(
      'picture is over the limit of 8 bytes',
    )
  })

  it('refuses a declared length over the limit before reading', async () => {
    const response = new Response(new Uint8Array(4), { headers: { 'content-length': '9' } })
    await expect(downloadPicture(fetching(response), 'https://files/p', 8)).rejects.toThrow(
      'picture is over the limit of 8 bytes',
    )
  })
})
