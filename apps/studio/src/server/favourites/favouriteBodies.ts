import { Codec } from '../../shared/kernel'

/** The body that adds or removes one favourite: `{ assetPath }`. */
export const favouriteBody = Codec.object({ assetPath: Codec.string })

/** The body that asks for the favourite state of many assets: `{ assetPaths }`. */
export const bulkFavouriteBody = Codec.object({ assetPaths: Codec.array(Codec.string) })
