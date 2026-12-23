// The small version of a picture (information-architecture.md, Library): the browser that first shows a large picture
// as a tile makes it small from what it has loaded already, and the studio keeps it for every tile after that.
import { telemetry } from '../../../shared/telemetry'
import { type LibraryApi, libraryApi } from './libraryApi'

/** The longest side of a small version, in pixels: over twice what most tiles show, as a 3D model's picture. */
const LONGEST_SIDE = 640
const QUALITY = 0.8
const WEBP = 'image/webp'

/** Another browser gave it first: the picture has its small version, which is all that was wanted. */
const ALREADY_KEPT = 409

/** A picture as the page shows it, at its own size. */
export type ShownPicture = Pick<HTMLImageElement, 'naturalWidth' | 'naturalHeight'>

/** The size of the small version of `picture`; null when it is no larger than one. */
export const smallSizeOf = ({
  naturalWidth,
  naturalHeight,
}: ShownPicture): { readonly width: number; readonly height: number } | null => {
  const longest = Math.max(naturalWidth, naturalHeight)
  if (longest <= LONGEST_SIDE) return null
  const sized = (side: number) => Math.max(1, Math.round((side * LONGEST_SIDE) / longest))
  return { width: sized(naturalWidth), height: sized(naturalHeight) }
}

/** Draws `image` small, as WebP; null when this browser writes none (it would answer a PNG, larger than wanted). */
const shrinkInBrowser = async (image: HTMLImageElement): Promise<Blob | null> => {
  const size = smallSizeOf(image)
  if (!size) return null
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d')
  if (!context) return null
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, size.width, size.height)
  const drawn = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, WEBP, QUALITY))
  return drawn?.type === WEBP ? drawn : null
}

export type SmallPictures<Picture extends ShownPicture> = {
  /** Keeps a small version of the picture `id`, shown as `picture`; settles once it is kept or left as it is. */
  readonly offer: (id: string, picture: Picture) => Promise<void>
}

/** Makes small versions one at a time, each picture once, so a wall full of large ones stays quick. */
export const createSmallPictures = <Picture extends ShownPicture>(
  api: Pick<LibraryApi, 'keepPoster'>,
  shrink: (picture: Picture) => Promise<Blob | null>,
): SmallPictures<Picture> => {
  const offered = new Set<string>()
  let last: Promise<void> = Promise.resolve()

  const keep = async (id: string, picture: Picture): Promise<void> => {
    try {
      const small = await shrink(picture)
      if (small === null) {
        telemetry.degraded('library', 'this browser made no small version; the picture stays', {
          id,
        })
        return
      }
      const kept = await api.keepPoster(id, small)
      if (kept.ok || kept.status === ALREADY_KEPT) return
      telemetry.degraded('library', 'the small version of a picture was not kept', {
        id,
        status: kept.status,
        reason: kept.error.error,
      })
    } catch (error) {
      telemetry.degraded('library', 'a picture could not be made small', { id, error })
    }
  }

  return {
    offer: (id, picture) => {
      if (!offered.has(id) && smallSizeOf(picture) !== null) {
        offered.add(id)
        last = last.then(() => keep(id, picture))
      }
      return last
    },
  }
}

/** The page's own: what its tiles show, made small in the browser. */
export const smallPictures = createSmallPictures(libraryApi, shrinkInBrowser)
