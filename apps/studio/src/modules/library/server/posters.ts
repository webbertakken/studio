// The pictures of 3D models (information-architecture.md, Library): a browser that shows a model draws it, and the
// first picture is kept for the whole team. A Worker cannot draw a model itself.
import { retryTransientR2Op } from '../../../server/storage/retryTransientR2Op'
import { PictureFormat, PictureSize } from '../../../shared/kernel'
import { POSTER_MAX_BYTES } from '../../../shared/library'

/** The largest side of a kept picture, in pixels: twice what a tile shows. */
const POSTER_MAX_SIDE = 1024

export type Poster = {
  readonly bytes: Uint8Array
  readonly format: PictureFormat
  readonly size: PictureSize
}

type Refused = { readonly status: 413 | 422; readonly reason: string }

export const Posters = {
  /** The picture in `bytes`, or why it is not one to keep. */
  read: (bytes: Uint8Array): Poster | Refused => {
    if (bytes.byteLength > POSTER_MAX_BYTES)
      return { status: 413, reason: `the picture is over ${POSTER_MAX_BYTES} bytes` }
    const format = PictureFormat.sniff(bytes)
    const size = PictureSize.ofHeader(bytes)
    if (!format || !size)
      return { status: 422, reason: 'the picture is not a readable PNG, JPEG or WebP' }
    return Math.max(size.width, size.height) > POSTER_MAX_SIDE
      ? { status: 422, reason: `the picture is over ${POSTER_MAX_SIDE} pixels wide or high` }
      : { bytes, format, size }
  },

  /** Keeps `poster` as the picture of `asset`, unless it has one; answers whether it was kept. */
  keep: async (
    env: { readonly STUDIO_DB: D1Database; readonly STUDIO_ASSETS: R2Bucket },
    asset: string,
    poster: Poster,
    by: { readonly uid: string; readonly at: string },
  ): Promise<boolean> => {
    // Each picture has a key of its own, so of two kept at once the row names one and the other is dropped whole.
    const posterKey = `${asset}/poster-${crypto.randomUUID()}.${PictureFormat.extensionOf(poster.format)}`
    await retryTransientR2Op(
      () =>
        env.STUDIO_ASSETS.put(posterKey, poster.bytes, {
          httpMetadata: { contentType: PictureFormat.contentTypeOf(poster.format) },
        }),
      { label: `put ${posterKey}` },
    )
    const kept = await env.STUDIO_DB.prepare(
      `INSERT OR IGNORE INTO assetPoster (asset, posterKey, width, height, createdBy, createdAt)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
      .bind(asset, posterKey, poster.size.width, poster.size.height, by.uid, by.at)
      .run()
    if (kept.meta.changes > 0) return true
    await retryTransientR2Op(() => env.STUDIO_ASSETS.delete(posterKey), {
      label: `delete ${posterKey}`,
    })
    return false
  },
} as const
