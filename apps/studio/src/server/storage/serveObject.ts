// An asset served from R2 (asset-storage, seeking): the whole file, or the one byte range a media player asks, so a
// take can be scrubbed without downloading it from the start.
import { ByteRange } from './byteRange'
import { retryTransientR2Op } from './retryTransientR2Op'

/** The stored Content-Type, else opaque bytes. */
const contentTypeOf = (object: R2Object): string =>
  object.httpMetadata?.contentType ?? 'application/octet-stream'

/**
 * `key` from `bucket` as the answer to a request with `rangeHeader`: 200 with the whole file, 206 with the asked bytes,
 * 416 for a range past its end, or null when there is no such object. Every answer says ranges are taken.
 */
export async function serveObject(
  bucket: R2Bucket,
  key: string,
  rangeHeader: string | null,
  cacheHeaders: (etag: string) => Record<string, string>,
): Promise<Response | null> {
  const range = ByteRange.parse(rangeHeader)
  if (range === null) {
    const object = await retryTransientR2Op(() => bucket.get(key), { label: `get ${key}` })
    if (!object) return null
    return new Response(object.body, {
      headers: {
        'Content-Type': contentTypeOf(object),
        'Content-Length': String(object.size),
        'Accept-Ranges': 'bytes',
        ...cacheHeaders(object.etag),
      },
    })
  }
  const head = await retryTransientR2Op(() => bucket.head(key), { label: `head ${key}` })
  if (!head) return null
  const answered = ByteRange.answered(range, head.size)
  if (answered === null) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${head.size}`, 'Accept-Ranges': 'bytes' },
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
      'Content-Type': contentTypeOf(object),
      'Content-Length': String(length),
      'Content-Range': `bytes ${answered.start}-${answered.end}/${head.size}`,
      'Accept-Ranges': 'bytes',
      ...cacheHeaders(object.etag),
    },
  })
}
