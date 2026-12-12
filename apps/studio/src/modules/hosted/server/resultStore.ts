/**
 * Where a finished hosted picture goes (docs/specs/015-studio/hosted-models.md, "Results"): decoded
 * and re-encoded as WebP in the Worker, then stored through the versioned asset storage under the
 * asset the caller named, exactly where a local worker's result lands.
 */

import type { HostedCall } from '../../../shared/hosted/calls'
import { uploadAsset } from '../../../shared/storage'
import type { DecodedPicture } from '../../../server/shared/codecs/decodedPicture'

/** Above the served photos' 85: a hosted patch is composited again before it is served. */
export const HOSTED_RESULT_WEBP_QUALITY = 92

export type PictureCodec = {
  readonly decode: (bytes: Uint8Array) => Promise<DecodedPicture>
  readonly encode: (picture: DecodedPicture, quality: number) => Promise<Uint8Array>
}

/** Store a picture for a call; answers the stored version's R2 key. */
export type HostedResultStore = (call: HostedCall, bytes: Uint8Array) => Promise<string>

/** Split a `{game}/{type}/{name}` asset name; the game may itself hold slashes. */
export const splitAssetName = (assetName: string): { game: string; type: string; name: string } => {
  const parts = assetName.split('/')
  const name = parts.pop() ?? ''
  const type = parts.pop() ?? ''
  const game = parts.join('/')
  if (!game || !type || !name)
    throw new Error(`asset name "${assetName}" is not {game}/{type}/{name}`)
  return { game, type, name }
}

export const createHostedResultStore =
  (
    bucket: R2Bucket,
    codec: PictureCodec,
    upload: typeof uploadAsset = uploadAsset,
  ): HostedResultStore =>
  async (call, bytes) => {
    const webp = await codec.encode(await codec.decode(bytes), HOSTED_RESULT_WEBP_QUALITY)
    const { game, type, name } = splitAssetName(call.assetName)
    const stored = await upload(bucket, {
      game,
      type,
      name,
      data: webp.slice().buffer,
      contentType: 'image/webp',
      ext: 'webp',
      createdBy: `hosted:${call.provider}`,
    })
    return stored.versionedKey
  }
