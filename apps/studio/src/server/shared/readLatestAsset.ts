/**
 * The stored file of an asset key (`<game>/<type>/<name>`), whatever its extension, for the server's own use: a worker
 * run's picture lands as `<assetKey>/latest.<ext>`. A file answered to a browser goes through `serveLatest`.
 */
import { latestKeyOf } from '../storage/latestKeyOf'
import { retryTransientR2Op } from '../storage/retryTransientR2Op'

export const readLatestAsset = async (
  bucket: R2Bucket,
  assetKey: string,
): Promise<Pick<R2ObjectBody, 'arrayBuffer' | 'httpMetadata'> | null> => {
  const key = await latestKeyOf(bucket, assetKey)
  if (key === null) return null
  return retryTransientR2Op(() => bucket.get(key), { label: `get ${key}` })
}
