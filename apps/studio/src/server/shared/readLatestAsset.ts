/**
 * The stored file of an asset key (`<game>/<type>/<name>`), whatever its extension: a worker run's
 * picture lands as `<assetKey>/latest.<ext>`.
 */
import { retryTransientR2Op } from '../../shared/storage/retryTransientR2Op'

export const readLatestAsset = async (
  bucket: R2Bucket,
  assetKey: string,
): Promise<R2ObjectBody | null> => {
  const listed = await retryTransientR2Op(() => bucket.list({ prefix: `${assetKey}/latest.` }), {
    label: `list ${assetKey}`,
  })
  const key = listed.objects[0]?.key
  if (!key) return null
  return retryTransientR2Op(() => bucket.get(key), { label: `get ${key}` })
}
