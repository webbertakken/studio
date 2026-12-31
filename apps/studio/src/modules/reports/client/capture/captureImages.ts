/**
 * The pictures a screen capture embeds (docs/specs/012-reports/reports.md, The picture).
 * A picture from another origin (reader' photos on the live origin) is fetched afresh for the
 * capture: the copy the page showed was loaded by a plain `<img>`, without CORS, and the live origin
 * answers such a request with no `Access-Control-Allow-Origin` and no `Vary: Origin`, so the
 * browser's cached copy fails the capture's CORS check and the picture would be left blank.
 */
import { requireOk } from '../../../../shared/kernel'
import { telemetry } from '../../../../shared/telemetry'

/** Read a blob as a `data:` URL of its own type. */
export function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener('load', () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('Read did not produce a data URL')),
    )
    reader.addEventListener('error', () => reject(reader.error ?? new Error('Read failed')))
    reader.readAsDataURL(blob)
  })
}

/** A picture the page serves itself, or holds already, which the library fetches from the cache. */
const isOwnPicture = (url: URL, pageOrigin: string): boolean =>
  url.protocol === 'data:' || url.protocol === 'blob:' || url.origin === pageOrigin

/**
 * The id of a part inside a drawn picture (`filter='url(%23grain)'` in a `data:image/svg+xml`). The library takes it
 * for an address on the page, fetches that and writes the answer over the id, so the picture lost the part: the
 * dashboard the grain of its wood.
 */
const partInsidePicture = (url: URL): string | undefined => /\/(%23[^/]+)$/.exec(url.pathname)?.[1]

/** A picture as a `data:` URL, or `false` when it does not come. */
async function fetchAsDataUrl(
  rawUrl: string,
  fetcher: typeof fetch,
  request?: RequestInit,
): Promise<string | false> {
  try {
    const response = await fetcher(rawUrl, request)
    requireOk(response, 'Screenshot picture')
    return await readAsDataUrl(await response.blob())
  } catch (error) {
    telemetry.degraded('reports', 'Screenshot picture not fetched', {
      error,
      origin: new URL(rawUrl, globalThis.location.origin).origin,
    })
    return false
  }
}

/**
 * `modern-screenshot`'s `fetchFn`: a `data:` URL of a picture from another origin, fetched afresh in
 * CORS mode, or `false` to leave the picture to the library (the page's own, or one that would not
 * fetch, which the library then tries itself before its placeholder). The id of a part inside a
 * picture stands as it was.
 */
export async function fetchCaptureImage(
  rawUrl: string,
  pageOrigin: string = globalThis.location.origin,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<string | false> {
  const url = new URL(rawUrl, pageOrigin)
  if (isOwnPicture(url, pageOrigin)) return partInsidePicture(url) ?? false
  return fetchAsDataUrl(rawUrl, fetcher, { mode: 'cors', cache: 'reload' })
}

/** Any picture as a `data:` URL, for what the library leaves out: the page's own too, from the cache. */
export async function readCaptureImage(
  rawUrl: string,
  pageOrigin: string = globalThis.location.origin,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<string | false> {
  return isOwnPicture(new URL(rawUrl, pageOrigin), pageOrigin)
    ? fetchAsDataUrl(rawUrl, fetcher)
    : fetchCaptureImage(rawUrl, pageOrigin, fetcher)
}
