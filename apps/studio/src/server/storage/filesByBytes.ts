// Files named by their bytes, under a folder that no public route reads: what a name shows never changes, so whoever
// brings files in asks which are missing and sends those alone.
import { Result, sha256Hex } from '../../shared/kernel'
import { AssetMedia } from './assetMedia'
import { retryTransientR2Op } from './retryTransientR2Op'
import { serveObject } from './serveObject'

/** In the browser of its one reader alone, where it never goes stale. */
const KEPT = 'private, max-age=604800, immutable'

export const keysUnder = async (bucket: R2Bucket, prefix: string): Promise<readonly string[]> => {
  const keys: string[] = []
  let cursor: string | undefined
  do {
    const page: R2Objects = await retryTransientR2Op(
      () => bucket.list({ prefix, ...(cursor === undefined ? {} : { cursor }) }),
      { label: `list ${prefix}` },
    )
    keys.push(...page.objects.map(({ key }) => key))
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor !== undefined)
  return keys
}

export const filesByBytes = (folder: string, type: 'sound' | 'image') => ({
  /** Those of `files` that are not here yet. */
  missing: async (bucket: R2Bucket, files: readonly string[]): Promise<readonly string[]> => {
    if (files.length === 0) return []
    const here = new Set(await keysUnder(bucket, folder))
    return files.filter((file) => !here.has(folder + file))
  },

  /** Keeps a file under the name its bytes give it, or says why it is none. */
  keep: async (
    bucket: R2Bucket,
    file: string,
    data: ArrayBuffer,
  ): Promise<Result<null, string>> => {
    const [hash, ext = ''] = file.split('.')
    if ((await sha256Hex(data)) !== hash) return Result.fail('These bytes have another name')
    const contentType = AssetMedia.contentTypeOf({ type, ext, data })
    if (!contentType.ok) return Result.fail(contentType.violation)
    await retryTransientR2Op(
      () => bucket.put(folder + file, data, { httpMetadata: { contentType: contentType.value } }),
      { label: `put a file in ${folder}` },
    )
    return Result.ok(null)
  },

  serve: (
    bucket: R2Bucket,
    file: string,
    {
      range = null,
      cache = KEPT,
    }: { readonly range?: string | null; readonly cache?: string } = {},
  ) =>
    serveObject(bucket, folder + file, { range, cacheHeaders: () => ({ 'Cache-Control': cache }) }),
})
