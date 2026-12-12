import { Codec, type Decoder } from '../kernel'

/**
 * R2 asset path following the convention: {game}/{assetType}/{name}/v{version}.{ext}
 * e.g. "game-of-elements/creatures/t2-golem-stone/v1.webp"
 */

/** Creates a branded AssetPath from a string */

/** Single version entry in asset metadata */
type AssetVersion = {
  readonly version: number
  readonly createdAt: string
  readonly createdBy: string
}

/** Metadata stored as _meta.json sibling in R2 for each asset path */
export type AssetMeta = {
  readonly currentVersion: number
  readonly versions: readonly AssetVersion[]
}

/** Reads a stored `_meta.json` body: what its writer stored, refused when it does not read. */
export const decodeAssetMeta: Decoder<AssetMeta> = Codec.object({
  currentVersion: Codec.number,
  versions: Codec.array(
    Codec.object({ version: Codec.number, createdAt: Codec.string, createdBy: Codec.string }),
  ),
})
