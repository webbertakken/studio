/**
 * What the open download serves (public-api.md, Asset reads): a finished asset's file of a project that is not
 * private. It names what is open, so a file of any other shape stays private until somebody names it here.
 */
import { moduleApi } from '../../shared/apiPaths'
import { AssetFolder } from './assetFolder'
import { isPrivateAssetKey } from './privateAssets'

const isKey = (key: string): boolean =>
  AssetFolder.holdsFinishedFile(key) && !isPrivateAssetKey(key)

export const OpenAsset = {
  /** Whether anybody who has its address may read `key`. */
  isKey,

  /** Where anybody downloads `key` from, or null when it is not open. */
  pathOf: (key: string): string | null =>
    isKey(key) ? `${moduleApi('generation')}/assets/${key}` : null,
} as const
