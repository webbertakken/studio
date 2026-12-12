/**
 * Renders the edit mask the studio worker uses: a black canvas with the selected instructions
 * filled white (white = the region the model may change), on any runtime's canvas (`Pictures`).
 *
 * The white region is each shape's removal outline (shadow/glow growth included), dilated by
 * `DILATE_PX` so the masked remover (LaMa) reconstructs clean surroundings past the edge the
 * compositor feathers into. The compositor clips to the undilated outline. The generative remover
 * runs mask-free and ignores this mask.
 */

import { EditShape } from '../../../../shared/types/editShape'
import { type PictureCanvas, type Pictures, type Rgba8Pixels, surfaceOf } from './pictures'

/** Dilation past the removal outline (px); must exceed the compositor's feather + colour band. */
const DILATE_PX = 36

/** Render the given instructions to a PNG mask at the image's natural size. */
export async function renderMask<Pixels extends Rgba8Pixels, Canvas extends PictureCanvas<Pixels>>(
  pictures: Pictures<Pixels, Canvas>,
  instructions: ReadonlyArray<EditShape>,
  width: number,
  height: number,
): Promise<Blob> {
  const canvas = pictures.canvas(width, height)
  const context = surfaceOf(canvas, 'mask')

  context.fillStyle = '#000000'
  context.fillRect(0, 0, width, height)

  context.fillStyle = '#ffffff'
  context.strokeStyle = '#ffffff'
  context.lineJoin = 'round'
  context.lineCap = 'round'

  for (const drawn of instructions) {
    // The removal outline (shadow/glow growth included) is what the model reconstructs.
    const instruction = EditShape.removalShape(drawn)
    // Stroke width is centred on the path, so a 2x-wide stroke dilates by exactly the amount.
    context.lineWidth = DILATE_PX * 2
    const ring = EditShape.outline(instruction)
    context.beginPath()
    ring.forEach((point, index) => {
      const px = point.x * width
      const py = point.y * height
      if (index === 0) context.moveTo(px, py)
      else context.lineTo(px, py)
    })
    context.closePath()
    context.fill()
    context.stroke()
  }

  return pictures.encode(canvas, 'image/png')
}
