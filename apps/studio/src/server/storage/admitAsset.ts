import { refuse } from '../errors'
import { AssetFolder } from './assetFolder'
import { AssetMedia, type IncomingFile } from './assetMedia'

/** A file and where it is to be kept. */
export type IncomingAsset = AssetFolder & IncomingFile

/** The type `asset` is stored as; refuses the request when its path is out of shape or the studio keeps no such file. */
export const admitAsset = (asset: IncomingAsset): string => {
  AssetFolder.hold(asset)
  const contentType = AssetMedia.contentTypeOf(asset)
  return contentType.ok ? contentType.value : refuse(415, 'bad_asset', contentType.violation)
}
