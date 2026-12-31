import { afterEach, describe, expect, it, vi } from 'vitest'
import { objectContaining } from '../../../../shared/kernel/testing'
// @own-process: hands Node's Blob to the DOM's FileReader, which takes one of its own realm alone
import { telemetry } from '../../../../shared/telemetry'
import { fetchCaptureImage, readAsDataUrl, readCaptureImage } from './captureImages'

const PAGE = 'http://localhost:3000'
const PHOTO = 'https://files.studio.test/pictures/reader/photo.jpg'

describe('fetchCaptureImage', () => {
  afterEach(() => vi.restoreAllMocks())

  it.each([
    ['a picture of the page itself', `${PAGE}/assets/art.webp`],
    ['a data URL', 'data:image/png;base64,AAAA'],
    ['a blob URL', `blob:${PAGE}/1234`],
  ])('leaves %s to the library', async (_name, url) => {
    const fetcher = vi.fn<typeof fetch>()

    await expect(fetchCaptureImage(url, PAGE, fetcher)).resolves.toBe(false)

    expect(fetcher).not.toHaveBeenCalled()
  })

  it('leaves the id of a part inside a drawn picture as it is', async () => {
    const fetcher = vi.fn<typeof fetch>()

    // The library resolves `url(%23grain)` on the page it stands on.
    await expect(fetchCaptureImage(`${PAGE}/%23grain`, PAGE, fetcher)).resolves.toBe('%23grain')
    await expect(fetchCaptureImage(`${PAGE}/room/%23grain`, PAGE, fetcher)).resolves.toBe(
      '%23grain',
    )

    expect(fetcher).not.toHaveBeenCalled()
  })

  it('fetches a picture from another origin afresh, in CORS mode, as a data URL', async () => {
    const fetcher = vi.fn<typeof fetch>(
      async () => new Response('photo', { headers: { 'content-type': 'image/jpeg' } }),
    )

    const dataUrl = await fetchCaptureImage(PHOTO, PAGE, fetcher)

    expect(fetcher).toHaveBeenCalledWith(PHOTO, { mode: 'cors', cache: 'reload' })
    expect(dataUrl).toBe(`data:image/jpeg;base64,${btoa('photo')}`)
  })

  it('says so and leaves the picture to the library when the fetch fails', async () => {
    const degraded = vi.spyOn(telemetry, 'degraded').mockImplementation(() => {})
    const fetcher = vi.fn<typeof fetch>(async () => {
      throw new TypeError('Failed to fetch')
    })

    await expect(fetchCaptureImage(PHOTO, PAGE, fetcher)).resolves.toBe(false)

    expect(degraded).toHaveBeenCalledWith(
      'reports',
      'Screenshot picture not fetched',
      objectContaining({ origin: 'https://files.studio.test' }),
    )
  })

  it('treats an answer other than 2xx as a failed fetch', async () => {
    const degraded = vi.spyOn(telemetry, 'degraded').mockImplementation(() => {})
    const fetcher = vi.fn<typeof fetch>(async () => new Response('gone', { status: 404 }))

    await expect(fetchCaptureImage(PHOTO, PAGE, fetcher)).resolves.toBe(false)

    expect(degraded).toHaveBeenCalledTimes(1)
  })
})

describe('readCaptureImage', () => {
  afterEach(() => vi.restoreAllMocks())

  it.each([
    ["the page's own from what it holds", `${PAGE}/assets/paper.avif`, undefined],
    ['one from another origin afresh, in CORS mode', PHOTO, { mode: 'cors', cache: 'reload' }],
  ])('reads %s, as a data URL', async (_name, url, asked) => {
    const fetcher = vi.fn<typeof fetch>(
      async () => new Response('x', { headers: { 'content-type': 'image/avif' } }),
    )

    await expect(readCaptureImage(url, PAGE, fetcher)).resolves.toBe(
      `data:image/avif;base64,${btoa('x')}`,
    )

    expect(fetcher.mock.calls).toEqual([[url, asked]])
  })

  it('says so in the log when a picture does not come, and answers nothing', async () => {
    const degraded = vi.spyOn(telemetry, 'degraded').mockImplementation(() => {})
    const fetcher = vi.fn<typeof fetch>(async () => new Response('gone', { status: 404 }))

    await expect(readCaptureImage(`${PAGE}/gone.avif`, PAGE, fetcher)).resolves.toBe(false)

    expect(degraded).toHaveBeenCalledTimes(1)
  })
})

describe('readAsDataUrl', () => {
  it('reads a blob as a data URL of its own type', async () => {
    await expect(readAsDataUrl(new Blob(['x'], { type: 'image/webp' }))).resolves.toBe(
      `data:image/webp;base64,${btoa('x')}`,
    )
  })
})
