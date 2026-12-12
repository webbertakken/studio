/**
 * The browser's canvas as the editing port: Make renders an edit's mask and composites a landed edit
 * onto its picture here. Pictures load through the member's session into blob URLs, which are
 * same-origin, so the canvas is never tainted.
 */
import type { EditShape } from '../../../../shared/types/editShape'
import { compositeEdits, type SourceLoader } from './composite'
import { renderMask } from './mask'
import type { Pictures } from './pictures'

const decodePicture = async (bytes: Blob, name: string): Promise<HTMLImageElement> => {
  const objectUrl = URL.createObjectURL(bytes)
  try {
    return await new Promise((resolve, reject) => {
      const image = new Image()
      image.addEventListener('load', () => resolve(image), { once: true })
      image.addEventListener('error', () => reject(new Error(`could not load picture ${name}`)), {
        once: true,
      })
      image.src = objectUrl
    })
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export const browserPictures: Pictures<ImageData, HTMLCanvasElement> = {
  canvas: (width, height) => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    return canvas
  },
  decode: (bytes) => decodePicture(bytes, 'picture'),
  encode: (canvas, type, quality) =>
    new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error(`${type} render failed`))),
        type,
        quality,
      )
    }),
}

/** A picture's bytes through the member's session cookie. */
export const loadPicture: SourceLoader = async (url) => {
  const response = await fetch(url, { credentials: 'same-origin' })
  if (!response.ok) throw new Error(`could not load ${url}: ${response.status}`)
  return response.blob()
}

/** The mask of one shape at the picture's size, as a PNG: white where the model may change. */
export const renderEditMask = (shape: EditShape, width: number, height: number): Promise<Blob> =>
  renderMask(browserPictures, [shape], width, height)

/** A landed edit's frame clipped to its shape over its picture, as WebP. */
export const compositeEdit = (
  picture: { readonly url: string; readonly width: number; readonly height: number },
  patch: { readonly url: string; readonly shape: EditShape },
): Promise<Blob> =>
  compositeEdits(
    browserPictures,
    picture.url,
    picture.width,
    picture.height,
    [{ patchUrl: patch.url, instruction: patch.shape }],
    loadPicture,
  )
