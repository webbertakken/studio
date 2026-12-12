/**
 * Pure functions for building R2 object keys following the naming convention:
 * {game}/{assetType}/{name}/v{version}.{ext}
 */

/** Builds a versioned R2 key, e.g. "game-of-elements/creatures/golem-stone/v3.webp" */
export const buildVersionedKey = (
  game: string,
  type: string,
  name: string,
  version: number,
  extension: string,
): string => `${game}/${type}/${name}/v${version}.${extension}`

/** Builds the latest alias key, e.g. "game-of-elements/creatures/golem-stone/latest.webp" */
export const buildLatestKey = (
  game: string,
  type: string,
  name: string,
  extension: string,
): string => `${game}/${type}/${name}/latest.${extension}`

/** Builds the metadata key, e.g. "game-of-elements/creatures/golem-stone/_meta.json" */
export const buildMetaKey = (game: string, type: string, name: string): string =>
  `${game}/${type}/${name}/_meta.json`

/** Extracts the asset directory prefix from any key (strips the filename) */
export const getAssetPrefix = (game: string, type: string, name: string): string =>
  `${game}/${type}/${name}/`
