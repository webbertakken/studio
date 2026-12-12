/**
 * Composite edit patches onto the picture they edit: draw the picture, then paint each shape's patch
 * back, clipped to its shape with a feathered edge (information-architecture.md, Make: Edit).
 *
 * A generative patch is a full-frame reconstruction of the same photo that may drift the whole
 * frame's tone slightly (a VAE round-trip), which would make the region stand out as a pasted
 * "selection". Each patch is shifted by the per-channel median `original - patch` difference over
 * a ring `COLOUR_MATCH_RING_PX` outside the shape: past the object's own shadow, glow or caustic
 * (which the patch rightly removes) yet local enough to follow a gradient; the median shrugs off
 * any shading that still reaches it. A LaMa patch equals the original outside its mask, so its
 * offset is zero. Runs on any runtime's canvas (`Pictures`).
 */

import { clamp } from '../../../../shared/kernel'
import { telemetry } from '../../../../shared/telemetry'
import { EditShape } from '../../../../shared/types/editShape'
import { alignRgbaToReference } from './align'
import {
  type Drawable,
  type PictureCanvas,
  type Pictures,
  type Rgba8Pixels,
  type Surface2D,
  surfaceOf,
} from './pictures'

/** Fetches a private studio source with the caller's credentials. */
export type SourceLoader = (url: string) => Promise<Blob>

/** Edge feather: the blur sigma (px) of each layer's clip, so regions blend without a hard seam. */
const FEATHER_PX = 8

/**
 * The clip is the shape grown by two feather sigmas before blurring, so it is opaque over the whole
 * shape: a clip blurred at the shape's own edge is only half opaque there, and a small object (a
 * bird, a pole) was half-blended back in as a faded ghost. The seam fades out ~4 sigma (32 px) past
 * the shape, inside the mask dilation (36 px) and the leak check's feather band.
 */
const CLIP_GROWTH_PX = 2 * FEATHER_PX

/**
 * Margin (px) the clip is drawn and blurred with beyond the frame: canvas blur reads outside pixels
 * as transparent, so a shape cut by the frame edge would otherwise feather to half opacity there and
 * let the removed object show through. Three sigmas leave the blur nothing to read past.
 */
const CLIP_BLEED_PX = 3 * FEATHER_PX

/**
 * Ring (px outside the shape) the colour match samples: from past the object's soft shading to
 * still local enough to follow a gradient. A band right at the shape darkened clean patches onto
 * the removed object's shadow (grey ghost discs around glass and studio renders).
 */
const COLOUR_MATCH_RING_PX: readonly [number, number] = [24, 64]

/**
 * Largest per-channel correction (0-255): generous enough to tone-match a drifted frame, while
 * bounding a pathological estimate.
 */
const MAX_COLOUR_SHIFT = 90

export type CompositeLayer = {
  readonly patchUrl: string
  readonly instruction: EditShape
}

/**
 * Draw the original then each layer patch (colour-matched + clipped + feathered to its region).
 * Returns the flat composited image as a webp Blob at the given dimensions.
 */
export async function compositeEdits<
  Pixels extends Rgba8Pixels,
  Canvas extends PictureCanvas<Pixels>,
>(
  pictures: Pictures<Pixels, Canvas>,
  originalUrl: string,
  width: number,
  height: number,
  layers: ReadonlyArray<CompositeLayer>,
  loadSource: SourceLoader,
): Promise<Blob> {
  const canvas = pictures.canvas(width, height)
  const context = surfaceOf(canvas, 'composite')

  const original = await pictures.decode(await loadSource(originalUrl))
  context.drawImage(original, 0, 0, width, height)
  // Pristine original pixels, captured before any layer is drawn, used to colour-match every patch.
  const originalData = context.getImageData(0, 0, width, height).data

  for (const layer of layers) {
    const patch = await pictures.decode(await loadSource(layer.patchUrl))
    // Clip to the removal outline (shadow/glow growth included), not only the drawn object.
    drawLayer(
      pictures,
      context,
      originalData,
      patch,
      EditShape.removalShape(layer.instruction),
      width,
      height,
    )
  }

  return pictures.encode(canvas, 'image/webp', 0.92)
}

/** Paint one colour-matched patch onto the target, keeping only the (feathered) shape region. */
function drawLayer<Pixels extends Rgba8Pixels, Canvas extends PictureCanvas<Pixels>>(
  pictures: Pictures<Pixels, Canvas>,
  target: Surface2D<Pixels>,
  originalData: Uint8ClampedArray,
  patch: Drawable,
  instruction: EditShape,
  width: number,
  height: number,
): void {
  const layerCanvas = pictures.canvas(width, height)
  const context = surfaceOf(layerCanvas, 'layer')

  context.drawImage(patch, 0, 0, width, height)
  const patchImage = context.getImageData(0, 0, width, height)
  // A mask-free generative edit may drift the whole frame by a pixel or two; shift it back so the
  // region-clipped patch does not shear against the original (a no-op for LaMa patches).
  const alignment = alignRgbaToReference(originalData, patchImage.data, width, height)
  if (alignment) {
    patchImage.data.set(alignment.data)
    context.putImageData(patchImage, 0, 0)
    telemetry.trace('playground', 'patch re-aligned to the original', {
      instructionId: instruction.id,
      dx: Number(alignment.applied.dx.toFixed(2)),
      dy: Number(alignment.applied.dy.toFixed(2)),
    })
  }
  const excluded = colourMatchExclusion(pictures, instruction, width, height)
  const offset = medianColourOffset(originalData, patchImage.data, excluded, MAX_COLOUR_SHIFT)
  shiftPatch(patchImage.data, offset)
  context.putImageData(patchImage, 0, 0)

  // Keep only the shape (grown by CLIP_GROWTH_PX, round-joined), blurred for a feathered edge.
  // The clip is drawn whole on its own canvas first: two destination-in draws would multiply.
  const clip = pictures.canvas(width + 2 * CLIP_BLEED_PX, height + 2 * CLIP_BLEED_PX)
  const clipContext = surfaceOf(clip, 'clip')
  clipContext.translate(CLIP_BLEED_PX, CLIP_BLEED_PX)
  clipContext.fillStyle = '#ffffff'
  clipContext.strokeStyle = '#ffffff'
  clipContext.lineJoin = 'round'
  clipContext.lineWidth = CLIP_GROWTH_PX * 2
  traceShapePath(clipContext, instruction, width, height)
  clipContext.fill()
  clipContext.stroke()
  context.globalCompositeOperation = 'destination-in'
  context.filter = `blur(${FEATHER_PX}px)`
  context.drawImage(clip, -CLIP_BLEED_PX, -CLIP_BLEED_PX)

  target.drawImage(layerCanvas, 0, 0)
}

/**
 * Per-channel median `original - patch` delta over the pixels NOT excluded (alpha < 128), clamped
 * to +/- `maxShift`. The median shrugs off the few pixels a regenerated frame reinterprets. Pure so
 * it can be unit-tested without a canvas; zero when every pixel is excluded.
 */
export function medianColourOffset(
  original: Uint8ClampedArray,
  patch: Uint8ClampedArray,
  excluded: Uint8ClampedArray,
  maxShift: number,
): { r: number; g: number; b: number } {
  // Histograms of the per-pixel delta (-255..255) per channel.
  const histograms = [new Uint32Array(511), new Uint32Array(511), new Uint32Array(511)]
  let count = 0
  for (let pixel = 0; pixel < excluded.length; pixel += 4) {
    if ((excluded[pixel + 3] ?? 0) >= 128) continue
    count++
    for (const [channel, histogram] of histograms.entries()) {
      const delta = (original[pixel + channel] ?? 0) - (patch[pixel + channel] ?? 0)
      histogram[delta + 255] = (histogram[delta + 255] ?? 0) + 1
    }
  }
  if (count === 0) return { r: 0, g: 0, b: 0 }
  const histogramMedian = (histogram: Uint32Array): number => {
    let seen = 0
    for (let bin = 0; bin < histogram.length; bin++) {
      seen += histogram[bin] ?? 0
      if (seen * 2 >= count) return bin - 255
    }
    return 0
  }
  const [red, green, blue] = histograms.map((histogram) =>
    clamp(histogramMedian(histogram), -maxShift, maxShift),
  )
  return { r: red ?? 0, g: green ?? 0, b: blue ?? 0 }
}

/** Apply a per-channel colour offset to every pixel of an RGBA buffer in place. */
function shiftPatch(data: Uint8ClampedArray, offset: { r: number; g: number; b: number }): void {
  for (let pixel = 0; pixel < data.length; pixel += 4) {
    data[pixel] = clamp((data[pixel] ?? 0) + offset.r, 0, 255)
    data[pixel + 1] = clamp((data[pixel + 1] ?? 0) + offset.g, 0, 255)
    data[pixel + 2] = clamp((data[pixel + 2] ?? 0) + offset.b, 0, 255)
  }
}

/**
 * Alpha mask of everything EXCEPT a ring `COLOUR_MATCH_RING_PX` outside the shape: the ring is what
 * the colour match samples (local enough to follow a gradient, past the object's soft shading).
 */
function colourMatchExclusion<Pixels extends Rgba8Pixels, Canvas extends PictureCanvas<Pixels>>(
  pictures: Pictures<Pixels, Canvas>,
  instruction: EditShape,
  width: number,
  height: number,
): Uint8ClampedArray {
  const context = surfaceOf(pictures.canvas(width, height), 'colour match')
  const [inner, outer] = COLOUR_MATCH_RING_PX
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  context.lineJoin = 'round'
  context.lineCap = 'round'
  // Punch the ring out: the shape grown by `outer`, minus the shape grown by `inner`.
  context.globalCompositeOperation = 'destination-out'
  context.lineWidth = outer * 2
  traceShapePath(context, instruction, width, height)
  context.fill()
  context.stroke()
  context.globalCompositeOperation = 'source-over'
  context.strokeStyle = '#ffffff'
  context.lineWidth = inner * 2
  traceShapePath(context, instruction, width, height)
  context.fill()
  context.stroke()
  return context.getImageData(0, 0, width, height).data
}

function traceShapePath<Pixels extends Rgba8Pixels>(
  context: Surface2D<Pixels>,
  instruction: EditShape,
  width: number,
  height: number,
): void {
  context.beginPath()
  EditShape.outline(instruction).forEach((point, index) => {
    const px = point.x * width
    const py = point.y * height
    if (index === 0) context.moveTo(px, py)
    else context.lineTo(px, py)
  })
  context.closePath()
}
