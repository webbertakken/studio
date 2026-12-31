import { describe, expect, it, vi } from 'vitest'
import { REPORT_LIMITS } from '../../../../shared/reports/reportsApi'
import {
  encodeCanvas,
  SCREENSHOT_MAX_SIDE,
  ScreenshotTooLargeError,
  scaledSize,
  type EncodableCanvas,
} from './screenshot'

/** A canvas whose `toBlob` returns `sizeAt(type, quality)` bytes of `typeOut(type)`. */
function fakeCanvas(
  sizeAt: (type: string, quality: number) => number,
  typeOut: (type: string) => string = (type) => type,
): EncodableCanvas & { calls: Array<[string, number]> } {
  const calls: Array<[string, number]> = []
  return {
    calls,
    toBlob(callback, type = 'image/png', quality = 1) {
      calls.push([type, quality])
      callback(new Blob([new Uint8Array(sizeAt(type, quality))], { type: typeOut(type) }))
    },
  }
}

describe('scaledSize', () => {
  it('keeps a size within the limit', () => {
    expect(scaledSize(1280, 720)).toEqual({ width: 1280, height: 720 })
  })

  it('scales the longer side down to the limit, keeping the aspect', () => {
    expect(scaledSize(3200, 1800)).toEqual({ width: SCREENSHOT_MAX_SIDE, height: 900 })
    expect(scaledSize(1170, 2532)).toEqual({ width: 739, height: SCREENSHOT_MAX_SIDE })
  })

  it('never returns a zero side', () => {
    expect(scaledSize(10_000, 1)).toEqual({ width: SCREENSHOT_MAX_SIDE, height: 1 })
  })
})

describe('encodeCanvas', () => {
  it('returns the first WebP that fits', async () => {
    const canvas = fakeCanvas((_type, quality) =>
      quality > 0.6 ? REPORT_LIMITS.pictureBytes + 1 : 1000,
    )

    const blob = await encodeCanvas(canvas)

    expect(blob.type).toBe('image/webp')
    expect(blob.size).toBe(1000)
    expect(canvas.calls).toEqual([
      ['image/webp', 0.85],
      ['image/webp', 0.7],
      ['image/webp', 0.55],
    ])
  })

  it('falls back to JPEG where the browser cannot write WebP', async () => {
    const canvas = fakeCanvas(
      () => 500,
      (type) => (type === 'image/webp' ? 'image/png' : type),
    )

    const blob = await encodeCanvas(canvas)

    expect(blob.type).toBe('image/jpeg')
    expect(canvas.calls.at(-1)).toEqual(['image/jpeg', 0.85])
  })

  it('gives up when nothing fits', async () => {
    const canvas = fakeCanvas(() => REPORT_LIMITS.pictureBytes + 1)

    await expect(encodeCanvas(canvas)).rejects.toBeInstanceOf(ScreenshotTooLargeError)
  })

  it('treats a missing blob as a failed step', async () => {
    const canvas: EncodableCanvas = {
      toBlob: vi.fn<HTMLCanvasElement['toBlob']>((callback) => callback(null)),
    }

    await expect(encodeCanvas(canvas)).rejects.toBeInstanceOf(ScreenshotTooLargeError)
  })
})
