// An edit whose run landed is clipped to its shape and blended onto the picture it edits, once, and
// stored as the edit's picture (information-architecture.md, Make: Edit). Make runs it in every mode,
// so a landed edit settles wherever the maker is.
import { useEffect, useRef } from 'react'
import { telemetry } from '../../../../shared/telemetry'
import type { PlaygroundImage } from '../../../../shared/types/playground'
import type { PlaygroundApi } from '../playgroundApi'
import { compositeEdit } from './browser'

/** The landed edits that can be composited now: their picture has landed with its size. */
export const compositableEdits = (images: ReadonlyArray<PlaygroundImage>) =>
  images.flatMap((image) => {
    if (image.status !== 'landed' || !image.shape || !image.picturePath) return []
    const parent = images.find((each) => each.id === image.parentId)
    if (!parent?.picturePath || parent.width === null || parent.height === null) return []
    return [
      {
        edit: image.id,
        picture: { url: parent.picturePath, width: parent.width, height: parent.height },
        patch: { url: image.picturePath, shape: image.shape },
      },
    ]
  })

/** How often a landed edit is tried before the page leaves it for the next visit. */
export const COMPOSITE_TRIES = 3

export const useCompositeLanded = (
  images: ReadonlyArray<PlaygroundImage>,
  api: Pick<PlaygroundApi, 'composite'>,
  onStored: () => Promise<void>,
  composite: typeof compositeEdit = compositeEdit,
): void => {
  // Each edit's tries: one in flight at a time, at most COMPOSITE_TRIES in all.
  const tries = useRef(new Map<string, { inFlight: boolean; count: number }>())
  useEffect(() => {
    for (const { edit, picture, patch } of compositableEdits(images)) {
      const tried = tries.current.get(edit) ?? { inFlight: false, count: 0 }
      if (tried.inFlight || tried.count >= COMPOSITE_TRIES) continue
      tries.current.set(edit, { inFlight: true, count: tried.count + 1 })
      telemetry.trace('playground', 'compositing a landed edit', { imageId: edit })
      void composite(picture, patch)
        .then((blob) => api.composite(edit, blob))
        .then((result) => {
          if (!result.ok) throw new Error(result.error.error)
          return onStored()
        })
        .catch((error: unknown) => {
          telemetry.degraded('playground', 'edit could not be composited', { imageId: edit, error })
          tries.current.set(edit, { inFlight: false, count: tried.count + 1 })
        })
    }
  }, [images, api, onStored, composite])
}
