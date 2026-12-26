// An asset served from R2 (public-api.md, Asset files): the one way a stored file leaves the studio. The whole file, or
// the one byte range a media player asks, so a take can be scrubbed without downloading it from the start.
import { AssetMedia } from './assetMedia'
import { ByteRange } from './byteRange'
import { latestKeyOf } from './latestKeyOf'
import { retryTransientR2Op } from './retryTransientR2Op'

/** No browser takes a file for another type than the one it is served as. */
const NEVER_SNIFFED = { 'X-Content-Type-Options': 'nosniff' } as const

/** A file opened by itself runs nothing and asks for nothing. */
const SANDBOX = {
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
} as const

/** A sound or a film cannot hold script, and a sandbox stops it from playing when it is opened by itself. */
const isPlayed = (contentType: string): boolean => /^(?:audio|video)\//.test(contentType)

const DRAWING_CONTENT_TYPE = 'image/svg+xml; charset=utf-8'

export type Serving = {
  readonly cacheHeaders: (etag: string) => Record<string, string>
  /** The request's `Range` header. */
  readonly range?: string | null
  /** The file is a drawing, which storage keeps as opaque bytes: it is named as SVG. */
  readonly drawing?: boolean
}

/**
 * `key` from `bucket` as an answer: 200 with the whole file, 206 with the asked bytes, 416 for a range past its end,
 * or null when there is no such object. Every answer says ranges are taken.
 */
export async function serveObject(
  bucket: R2Bucket,
  key: string,
  { cacheHeaders, range: rangeHeader = null, drawing = false }: Serving,
): Promise<Response | null> {
  const headersOf = (object: R2Object): Record<string, string> => {
    const contentType = drawing ? DRAWING_CONTENT_TYPE : AssetMedia.servedTypeOf(object)
    return {
      ...NEVER_SNIFFED,
      ...(isPlayed(contentType) ? {} : SANDBOX),
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      ...cacheHeaders(object.etag),
    }
  }
  const range = ByteRange.parse(rangeHeader)
  if (range === null) {
    const object = await retryTransientR2Op(() => bucket.get(key), { label: `get ${key}` })
    if (!object) return null
    return new Response(object.body, {
      headers: { ...headersOf(object), 'Content-Length': String(object.size) },
    })
  }
  const head = await retryTransientR2Op(() => bucket.head(key), { label: `head ${key}` })
  if (!head) return null
  const answered = ByteRange.answered(range, head.size)
  if (answered === null) {
    return new Response(null, {
      status: 416,
      headers: {
        ...NEVER_SNIFFED,
        'Content-Range': `bytes */${head.size}`,
        'Accept-Ranges': 'bytes',
      },
    })
  }
  const length = answered.end - answered.start + 1
  const object = await retryTransientR2Op(
    () => bucket.get(key, { range: { offset: answered.start, length } }),
    { label: `get ${key} ${answered.start}-${answered.end}` },
  )
  if (!object) return null
  return new Response(object.body, {
    status: 206,
    headers: {
      ...headersOf(object),
      'Content-Length': String(length),
      'Content-Range': `bytes ${answered.start}-${answered.end}/${head.size}`,
    },
  })
}

/** The newest file of `folder` (`<project>/<kind>/<name>`) as an answer, whatever its extension; null when it has none. */
export async function serveLatest(
  bucket: R2Bucket,
  folder: string,
  serving: Serving,
): Promise<Response | null> {
  const key = await latestKeyOf(bucket, folder)
  return key === null ? null : serveObject(bucket, key, serving)
}
