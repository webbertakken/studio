import { afterEach, describe, expect, it } from 'vitest'
import { DRAW_AGAIN } from '../../../../shared/drawAgain'
import { installTelemetrySink } from '../../../../test/telemetrySink'
import { readCanvases, withCanvasSnapshots } from './canvasSnapshots'

describe('readCanvases', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('asks each canvas to draw, and reads it before the browser took its picture away', () => {
    const canvas = document.createElement('canvas')
    let isDrawn = false
    canvas.addEventListener(DRAW_AGAIN, () => {
      isDrawn = true
    })
    canvas.toDataURL = () => (isDrawn ? 'data:image/png;base64,SCENE' : 'data:,')
    document.body.append(canvas)

    expect(readCanvases(document.body)).toEqual(new Map([[canvas, 'data:image/png;base64,SCENE']]))
  })

  it('says which canvas it cannot read, and leaves it out', () => {
    const sink = installTelemetrySink()
    const tainted = document.createElement('canvas')
    tainted.className = 'lane'
    tainted.toDataURL = () => {
      throw new DOMException('Tainted canvases may not be exported.', 'SecurityError')
    }
    const empty = document.createElement('canvas')
    empty.toDataURL = () => 'data:,'
    document.body.append(tainted, empty)

    expect(readCanvases(document.body).size).toBe(0)
    sink.expectTelemetry({
      channel: 'degraded',
      scope: 'reports',
      fieldsContaining: { canvas: 'lane' },
    })
    sink.uninstall()
  })
})

describe('withCanvasSnapshots', () => {
  it('lends each canvas its snapshot for the capture, then gives the canvas back', async () => {
    const canvas = document.createElement('canvas')
    const original = canvas.toDataURL

    const seen = await withCanvasSnapshots(
      new Map([[canvas, 'data:image/png;base64,SCENE']]),
      async () => canvas.toDataURL(),
    )

    expect(seen).toBe('data:image/png;base64,SCENE')
    expect(canvas.toDataURL).toBe(original)
    expect(Object.hasOwn(canvas, 'toDataURL')).toBe(false)
  })

  it('gives the canvas back when the capture fails', async () => {
    const canvas = document.createElement('canvas')

    await expect(
      withCanvasSnapshots(new Map([[canvas, 'data:image/png;base64,SCENE']]), async () => {
        throw new Error('capture failed')
      }),
    ).rejects.toThrow('capture failed')

    expect(Object.hasOwn(canvas, 'toDataURL')).toBe(false)
  })
})
