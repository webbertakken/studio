/**
 * Canvases as the reader sees them (docs/specs/012-reports/reports.md, The picture). A WebGL canvas keeps its picture only
 * until the browser has shown it; read later it comes out blank, and a 3D model at rest may not draw again for a long
 * time. So each canvas is asked to draw, and is read in the same breath.
 */
import { DRAW_AGAIN } from '../../../../shared/drawAgain'
import { telemetry } from '../../../../shared/telemetry'

function readCanvas(canvas: HTMLCanvasElement): string | undefined {
  try {
    canvas.dispatchEvent(new Event(DRAW_AGAIN))
    const url = canvas.toDataURL()
    return url === 'data:,' ? undefined : url
  } catch (error) {
    // It holds a picture of another host, so nobody may read it.
    telemetry.degraded('reports', 'a canvas is missing from the picture of a page', {
      error,
      canvas: canvas.className,
    })
    return undefined
  }
}

/** Every canvas under `root` that can be read, as it is drawn now. */
export const readCanvases = (
  root: Document | HTMLElement,
): ReadonlyMap<HTMLCanvasElement, string> =>
  new Map(
    [...root.querySelectorAll('canvas')].flatMap((canvas) => {
      const url = readCanvas(canvas)
      return url === undefined ? [] : [[canvas, url] as const]
    }),
  )

/**
 * Runs `capture` while each canvas answers `toDataURL()` with its snapshot (the capture library copies a canvas by
 * reading it), and gives every canvas back its own method afterwards.
 */
export async function withCanvasSnapshots<T>(
  snapshots: ReadonlyMap<HTMLCanvasElement, string>,
  capture: () => Promise<T>,
): Promise<T> {
  for (const [canvas, url] of snapshots) {
    Object.defineProperty(canvas, 'toDataURL', { configurable: true, value: () => url })
  }
  try {
    return await capture()
  } finally {
    for (const canvas of snapshots.keys()) Reflect.deleteProperty(canvas, 'toDataURL')
  }
}
