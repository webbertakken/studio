/**
 * Functions for reading assets and listing versions from R2.
 */
import type { AssetMeta } from '../../shared/types/asset'
import { getAssetMeta } from './assetMeta'

/**
 * Builds the public R2 URL for an asset.
 * If no version specified, returns the latest alias URL.
 */

/** Reads _meta.json and returns the full version list for an asset. */
export const listVersions = async (
  bucket: R2Bucket,
  game: string,
  type: string,
  name: string,
): Promise<AssetMeta | null> => getAssetMeta(bucket, game, type, name)
