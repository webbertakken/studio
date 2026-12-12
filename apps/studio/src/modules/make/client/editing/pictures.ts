/**
 * The canvas an edited picture is drawn on, as a port: Make binds the browser's
 * canvas, the studio CLI binds a Node canvas, and the mask and the compositor run unchanged on
 * either. Only the drawing calls the mask and the compositor make are named here.
 *
 * Each runtime's surface owns its pixel type (the browser's `ImageData`, the Node canvas's own
 * `ImageData`): a surface writes back only the pixels it read, so the port never builds pixels
 * itself and never has to reconcile the two runtimes' `ImageData` shapes.
 */

/** A decoded picture, or a canvas, that a surface can draw. */
export type Drawable = object

/**
 * The pixels a surface reads, as the mask and the compositor rely on them: RGBA, 8 bits per
 * channel (`getImageData`'s default `rgba-unorm8` format), edited in place.
 */
export type Rgba8Pixels = {
  readonly data: Uint8ClampedArray
  readonly width: number
  readonly height: number
}

/** The 2D drawing calls the mask and the compositor make, on a surface whose pixels are `Pixels`. */
export interface Surface2D<Pixels extends Rgba8Pixels> {
  fillStyle: string | CanvasGradient | CanvasPattern
  strokeStyle: string | CanvasGradient | CanvasPattern
  lineWidth: number
  lineJoin: CanvasLineJoin
  lineCap: CanvasLineCap
  globalCompositeOperation: GlobalCompositeOperation
  filter: string
  fillRect(x: number, y: number, width: number, height: number): void
  beginPath(): void
  moveTo(x: number, y: number): void
  lineTo(x: number, y: number): void
  closePath(): void
  fill(): void
  stroke(): void
  translate(x: number, y: number): void
  drawImage(image: Drawable, dx: number, dy: number): void
  drawImage(image: Drawable, dx: number, dy: number, dw: number, dh: number): void
  getImageData(x: number, y: number, width: number, height: number): Pixels
  putImageData(pixels: Pixels, dx: number, dy: number): void
}

export interface PictureCanvas<Pixels extends Rgba8Pixels> {
  readonly width: number
  readonly height: number
  getContext(contextId: '2d'): Surface2D<Pixels> | null
}

/** The encodings the studio stores: masks as PNG, variants as WebP. */
export type PictureType = 'image/png' | 'image/webp'

/** One runtime's canvas, with its pixels: make a canvas, decode a picture, encode a canvas. */
export type Pictures<Pixels extends Rgba8Pixels, Canvas extends PictureCanvas<Pixels>> = {
  readonly canvas: (width: number, height: number) => Canvas
  readonly decode: (bytes: Blob) => Promise<Drawable>
  readonly encode: (canvas: Canvas, type: PictureType, quality?: number) => Promise<Blob>
}

/** A canvas's 2D surface, or an error naming what could not be drawn. */
export function surfaceOf<Pixels extends Rgba8Pixels>(
  canvas: PictureCanvas<Pixels>,
  purpose: string,
): Surface2D<Pixels> {
  const surface = canvas.getContext('2d')
  if (!surface) throw new Error(`2d canvas context unavailable for the ${purpose}`)
  return surface
}
